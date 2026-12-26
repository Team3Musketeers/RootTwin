// Who notices a fault when? Every component of every plant fails in every way of the library, nobody repairs it, and the
// clock is stopped for the agents, for a usual limit alarm and for a crew that walks its rounds.
//   npx vite-node scripts/ops_leadtimes.ts [first seed] [seeds]      -> src/ops/lead.json (read by the component lab)
// Times are shares of the way from the first damage (0) to the stop (1), because the demo squeezes weeks into hours.
import { writeFileSync } from "node:fs";
import { LIBRARY, MODES } from "../src/ops/library";
import { complete, PACKS } from "../src/ops/pack";
import { LIMIT } from "../src/ops/policies";
import { Session } from "../src/ops/session";
import { Rng } from "../src/ops/world";

const first = Number(process.argv[2] ?? 101), seeds = Number(process.argv[3] ?? 5), START = 200, t0 = Date.now();
interface Row { saw: number; named: number; limit: number; could: number; person: number }        // could: somebody stands beside it all day
const rows: Record<string, Row[]> = {};
for (const pack of PACKS) {
  const plant = complete(pack);
  for (const c of plant.comps) for (const m of LIBRARY[c.type].modes) for (let seed = first; seed < first + seeds; seed++) {
    const rng = new Rng(seed * 101 + c.index * 7 + m.code.length), hours = rng.between(...m.hours);
    const s = new Session(plant, { id: "", title: "", story: "", lesson: "", plant: pack.id, hours: 120, seed: seed * 1000 + c.index, happenings: [{ at: START, do: "wear", comp: c.key, mode: m.code, hours }] });
    (s.agents as unknown as { propose: () => void }).propose = () => undefined;       // only watching and thinking, no plans
    const at: Record<keyof Row, number> = { saw: NaN, named: NaN, limit: NaN, could: NaN, person: NaN }, over = plant.signals.map(() => 0);
    let stop = NaN;
    while (!s.over && Number.isNaN(stop)) {
      s.step();
      const w = s.world, x = w.wear[c.index];
      if (w.failures) { stop = s.t; break; }
      const k = s.agents!.open(c.station)[0], top = k?.suspects[0];
      if (k && Number.isNaN(at.saw) && s.t > START) at.saw = s.t;
      if (top?.kind === "part" && top.comp === c.index && top.mode === m.code && top.p >= 0.9 && Number.isNaN(at.named)) at.named = s.t;
      if (k?.ask && !s.tasks.length) { const p = plant.pack.crew.find((p) => w.cal.onDuty(p, s.t)); if (p) s.send(p.id, k.ask.comp, k.ask.tool, k.id); }
      if (s.t % 5 === 0) { const o = s.observe(), last = o.times.length - 1; plant.signals.forEach((g, j) => { if (g.station !== c.station) return; const v = Math.exp(o.r[j][last]); over[j] = v > LIMIT[g.measure][0] || v < LIMIT[g.measure][1] ? over[j] + 1 : 0; if (over[j] === 3 && Number.isNaN(at.limit)) at.limit = s.t; }); }
      if (x && x.d >= m.notice && Number.isNaN(at.could)) at.could = s.t;
      if (x && Number.isNaN(at.person) && w.cal.minute(s.t) % 240 === 140 && plant.pack.crew.some((p) => w.cal.onDuty(p, s.t)) && rng.next() < (x.d - m.notice) / 0.2) at.person = s.t;
    }
    if (Number.isNaN(stop)) continue;
    const share = (t: number) => (Number.isNaN(t) ? 1 : Math.min(1, (t - START) / (stop - START)));
    (rows[m.code] ??= []).push({ saw: share(at.saw), named: share(at.named), limit: share(at.limit), could: share(at.could), person: share(at.person) });
  }
}
const mid = (a: number[]) => { const b = [...a].sort((x, y) => x - y); return b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2; }, r2 = (x: number) => Math.round(x * 100) / 100;
const row = (a: Row[]) => ({ runs: a.length, ...Object.fromEntries((["saw", "named", "limit", "could", "person"] as const).map((k) => [k, r2(mid(a.map((r) => r[k])))])) });
const modes = Object.fromEntries(Object.keys(MODES).filter((k) => rows[k]).map((k) => [k, row(rows[k])]));
const all = Object.values(rows).flat(), sum = { ...row(all), missed: { agents: all.filter((r) => r.saw >= 1).length, limit: all.filter((r) => r.limit >= 1).length, person: all.filter((r) => r.person >= 1).length } };
for (const [k, v] of Object.entries(modes)) console.log(k.padEnd(11), JSON.stringify(v));
console.log("all", JSON.stringify(sum), `${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (first > 100) writeFileSync("src/ops/lead.json", JSON.stringify({ note: "Simulation (scripts/ops_leadtimes.ts). Share of the way from the first damage to the stop at which each one notices, median. 1 = not before the stop.", first, seeds, all: sum, modes }, null, 1) + "\n");
