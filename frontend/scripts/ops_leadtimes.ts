// Who notices a fault when? Every component of every plant fails in every way of the library, nobody repairs it, and the
// clock is stopped for the agents, for a usual limit alarm and for a crew that walks its rounds.
//   npx vite-node scripts/ops_leadtimes.ts [first seed] [seeds] [usual | bench | real | noise | ...]      -> src/ops/lead.json (read by
// the component lab), or reports/ops_rough_lead.json for a rough plant (ROUGH in src/ops/truth.ts)
// `bench`: only the parts that none of the three plants has, each on a test bench (src/ops/bench.ts). Their rows are marked and do not
// count for the sum over all.
// `inside`: how often the real stop fell into the range that was given when the part was first named. Honest would be 0.8.
// Times are shares of the way from the first damage (0) to the stop (1), because the demo squeezes weeks into hours.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { benchOf, ELSEWHERE } from "../src/ops/bench";
import { LIBRARY, mayUse, MODES } from "../src/ops/library";
import { complete, PACKS } from "../src/ops/pack";
import { LIMIT } from "../src/ops/policies";
import { Session } from "../src/ops/session";
import { ROUGH } from "../src/ops/truth";
import { Rng } from "../src/ops/world";

const first = Number(process.argv[2] ?? 101), seeds = Number(process.argv[3] ?? 5), kind = process.argv[4] ?? "usual", bench = kind === "bench", rough = ROUGH[kind]?.how, START = 200, t0 = Date.now(), FILE = process.env.OUT ?? "src/ops/lead.json";
interface Row { saw: number; named: number; limit: number; could: number; person: number; inside: number; wrong: number }        // could: somebody stands beside it all day
const rows: Record<string, Row[]> = {};
for (const pack of bench ? ELSEWHERE.map((t) => benchOf([t])) : PACKS) {
  const plant = complete(pack);
  for (const c of plant.comps) if (!bench || c.id === "part") for (const m of LIBRARY[c.type].modes) for (let seed = first; seed < first + seeds; seed++) {
    const rng = new Rng(seed * 101 + c.index * 7 + m.code.length), hours = rng.between(...m.hours);
    const s = new Session(plant, { id: "", title: "", story: "", lesson: "", plant: pack.id, hours: 120, seed: seed * 1000 + c.index, happenings: [{ at: START, do: "wear", comp: c.key, mode: m.code, hours }], rough });
    (s.agents as unknown as { propose: () => void }).propose = () => undefined;       // only watching and thinking, no plans
    const at = { saw: NaN, named: NaN, limit: NaN, could: NaN, person: NaN }; let range: [number, number] | null = null, wrong = 0; const over = plant.signals.map(() => 0);
    let stop = NaN;
    while (!s.over && Number.isNaN(stop)) {
      s.step();
      const w = s.world, x = w.wear[c.index];
      if (w.failures) { stop = s.t; break; }
      const k = s.agents!.open(c.station)[0], top = k?.suspects[0];
      if (k && Number.isNaN(at.saw) && s.t > START) at.saw = s.t;
      if (top?.kind === "part" && top.comp === c.index && top.mode === m.code && top.p >= 0.9 && Number.isNaN(at.named)) { at.named = s.t; if (k!.forecast) range = [k!.forecast.early, k!.forecast.late]; }
      if (top?.kind === "part" && top.p >= 0.9 && !wrong && !w.wear[top.comp] && k!.drifts.length > 1) wrong = 1;       // sure of a healthy part
      if (k?.ask && !s.tasks.length) { const p = plant.pack.crew.find((p) => w.cal.onDuty(p, s.t) && mayUse(p, k.ask!.tool)); if (p) s.send(p.id, k.ask.comp, k.ask.tool, k.id); }
      if (s.t % 5 === 0) { const o = s.observe(), last = o.times.length - 1; plant.signals.forEach((g, j) => { if (g.station !== c.station) return; const v = Math.exp(o.r[j][last]); over[j] = v > LIMIT[g.measure][0] || v < LIMIT[g.measure][1] ? over[j] + 1 : 0; if (over[j] === 3 && Number.isNaN(at.limit)) at.limit = s.t; }); }
      if (x && x.d >= m.notice && Number.isNaN(at.could)) at.could = s.t;
      if (x && Number.isNaN(at.person) && w.cal.minute(s.t) % 240 === 140 && plant.pack.crew.some((p) => w.cal.onDuty(p, s.t)) && rng.next() < (x.d - m.notice) / 0.2) at.person = s.t;
    }
    if (Number.isNaN(stop)) continue;
    const share = (t: number) => (Number.isNaN(t) ? 1 : Math.min(1, (t - START) / (stop - START)));
    (rows[m.code] ??= []).push({ saw: share(at.saw), named: share(at.named), limit: share(at.limit), could: share(at.could), person: share(at.person), inside: range ? Number(stop >= range[0] && stop <= range[1]) : NaN, wrong });
  }
}
const mid = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2; }, r2 = (x: number) => Math.round(x * 100) / 100;
const row = (a: Row[]) => ({ runs: a.length, ...Object.fromEntries((["saw", "named", "limit", "could", "person"] as const).map((k) => [k, r2(mid(a.map((r) => r[k])))])) });
const modes = Object.fromEntries(Object.keys(MODES).filter((k) => rows[k]).map((k) => [k, row(rows[k])]));
const all = Object.values(rows).flat(), sum = { ...row(all), inside: r2(all.filter((r) => !Number.isNaN(r.inside)).reduce((a, r, _, x) => a + r.inside / x.length, 0)), sureOfHealthy: all.filter((r) => r.wrong).length, missed: { agents: all.filter((r) => r.saw >= 1).length, limit: all.filter((r) => r.limit >= 1).length, person: all.filter((r) => r.person >= 1).length } };
for (const [k, v] of Object.entries(modes)) console.log(k.padEnd(11), JSON.stringify(v));
console.log("all", JSON.stringify(sum), `${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (rough) { const file = process.env.OUT ?? "../reports/ops_rough_lead.json", old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}; writeFileSync(file, JSON.stringify({ ...old, [kind]: { name: ROUGH[kind].name, first, seeds, ...sum } }, null, 1) + "\n"); }
else if (first > 100) {
  const old = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { first, seeds, all: sum, modes: {} }, other = Object.entries(old.modes as Record<string, { bench?: boolean }>).filter(([, v]) => !!v.bench !== bench), mine = Object.entries(modes).map(([k, v]) => [k, bench ? { ...v, bench } : v] as const), both = Object.fromEntries<object>([...other, ...mine]);       // the other kind of rows stays as it is
  writeFileSync(FILE, JSON.stringify({ note: "Simulation (scripts/ops_leadtimes.ts). Share of the way from the first damage to the stop at which each one notices, median. 1 = not before the stop. bench: a part that none of the three plants has, on a test bench.", first: bench ? old.first : first, seeds: bench ? old.seeds : seeds, all: bench ? old.all : sum, modes: Object.fromEntries(Object.keys(MODES).filter((k) => both[k]).map((k) => [k, both[k]])) }, null, 1) + "\n");
}
