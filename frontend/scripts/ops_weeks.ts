// The honest question of the jury: does a good crew need agents at all? In the game weeks are squeezed into hours. Here nothing is
// squeezed: a bearing lasts 30 to 46 days (Plant.life = 24), a stretch 72 days. The crews differ in how often somebody looks at
// every single part. `heard`: a person near the machine always hears the last stage (above 90 % damage, about a day before the stop).
//   npx vite-node scripts/ops_weeks.ts [stretches per plant] [first seed] [plant id | all] [usual | real]      -> reports/ops_weeks.json, or the file in OUT
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { complete, EXAMPLES, PACKS } from "../src/ops/pack";
import { agents, limits, rounds, type Policy } from "../src/ops/policies";
import { anything } from "../src/ops/scenarios";
import { Session } from "../src/ops/session";
import { ROUGH } from "../src/ops/truth";

const n = Number(process.argv[2] ?? 40), first = Number(process.argv[3] ?? 1), only = process.argv[4] === "all" ? undefined : process.argv[4], kind = process.argv[5] ?? "usual", rough = ROUGH[kind]?.how, LIFE = 24, t0 = Date.now(), out: Record<string, unknown> = {};
const both = (a: Policy, b: Policy): Policy => (s) => { a(s); b(s); };
const CREWS: Record<string, (seed: number) => Policy> = {
  "4h": (s) => rounds(s), day: (s) => rounds(s, 1), week: (s) => rounds(s, 7), month: (s) => rounds(s, 28),
  "day, not heard": (s) => rounds(s, 1, false), "week, not heard": (s) => rounds(s, 7, false), "month, not heard": (s) => rounds(s, 28, false),
  "limits, week": (s) => limits(s, 7), agents: () => agents(),
  "limits, week, not heard": (s) => limits(s, 7, false),
  // the same crew goes on looking once a week, above all at what has no sensor
  "agents, week": (s) => both(rounds(s, 7), agents()), "agents, week, not heard": (s) => both(rounds(s, 7, false), agents()),
};
for (const pack of EXAMPLES.filter((p) => (only ? p.id === only : PACKS.includes(p)))) {
  const plant = complete({ ...pack, life: LIFE }), sum: Record<string, { breakdowns: number; stop: number; cost: number; swapped: number; checks: number }> = {};
  let faults = 0;
  for (let i = 0; i < n; i++) {
    const seed = first + i, sc = { ...anything(plant, seed), rough }, calm = new Session(plant, { ...sc, happenings: sc.happenings.filter((h) => h.do === "rush") }, false).run(1e7).world.spent();
    faults += sc.happenings.filter((h) => h.do === "wear").length;
    for (const [name, make] of Object.entries(CREWS)) {
      const s = new Session(plant, sc, name.startsWith("agents")), p = make(seed), a = (sum[name] ??= { breakdowns: 0, stop: 0, cost: 0, swapped: 0, checks: 0 });
      s.run(1e7, () => p(s));
      a.breakdowns += s.world.failures; a.stop += s.world.stopMin / n; a.cost += (s.world.spent() - calm) / n; a.swapped += s.world.wasted; a.checks += s.checks;
    }
  }
  out[pack.id] = { stretches: n, days: 3 * LIFE, faults, ...Object.fromEntries(Object.entries(sum).map(([k, a]) => [k, { ...a, stop: Math.round(a.stop), cost: Math.round(a.cost) }])) };
  console.log(pack.id, n, "stretches of", 3 * LIFE, "days,", faults, "worn parts");
  for (const [k, a] of Object.entries(sum)) console.log("  ", k.padEnd(16), `breakdowns ${a.breakdowns} | stop ${Math.round(a.stop)} min | cost ${Math.round(a.cost)} | healthy parts swapped ${a.swapped} | checks ${a.checks}`);
}
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
const file = process.env.OUT ?? "../reports/ops_weeks.json", old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
writeFileSync(file, JSON.stringify({ note: "Simulation with invented prices, in real time spans. Shows the method, not savings in a real plant.", first, life: LIFE, kinds: { ...old?.kinds, [kind]: { name: rough ? ROUGH[kind].name : "As the library believes", plants: { ...old?.kinds?.[kind]?.plants, ...out } } } }, null, 1) + "\n");
