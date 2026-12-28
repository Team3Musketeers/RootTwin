// Compares the three ways to run a plant (src/ops/policies.ts) on the same random shifts.
//   npx vite-node scripts/ops_benchmark.ts [shifts per plant] [first seed] [plant id | all] [usual | real | noise | ...]
// "usual": the plant keeps to the library of the agents -> reports/ops_benchmark.json. Any other name: a rough plant that goes its
// own way (ROUGH in src/ops/truth.ts) -> reports/ops_rough.json. Rows are added to the file, so several runs can go side by side
// (each with its own file: set OUT). GitHub does all of it after every change of the agents, see .github/workflows/numbers.yml.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { complete, EXAMPLES, PACKS } from "../src/ops/pack";
import { agents, limits, rounds, type Policy } from "../src/ops/policies";
import { anything } from "../src/ops/scenarios";
import { Session } from "../src/ops/session";
import { ROUGH } from "../src/ops/truth";

const n = Number(process.argv[2] ?? 40), first = Number(process.argv[3] ?? 1), only = process.argv[4] === "all" ? undefined : process.argv[4], kind = process.argv[5] ?? "usual", rough = ROUGH[kind]?.how, out: Record<string, unknown> = {};
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), t0 = Date.now();
for (const pack of EXAMPLES.filter((p) => (only ? p.id === only : PACKS.includes(p)))) {
  const plant = complete(pack), rows: Record<string, { cost: number; failures: number; stop: number; wasted: number; late: number; checks: number }[]> = { rounds: [], limits: [], agents: [] };
  let faults = 0;
  for (let i = 0; i < n; i++) {
    const seed = first + i, sc = { ...anything(plant, seed), rough }, calm = new Session(plant, { ...sc, happenings: sc.happenings.filter((h) => h.do === "rush") }, false).run(1e6).world.spent();
    faults += sc.happenings.filter((h) => h.do === "wear").length;
    for (const [name, make] of Object.entries({ rounds: () => rounds(seed), limits: () => limits(seed), agents: () => agents() }) as [string, () => Policy][]) {
      const s = new Session(plant, sc, name === "agents"), p = make();
      s.run(1e6, () => p(s));
      const w = s.world;
      rows[name].push({ cost: w.spent() - calm, failures: w.failures, stop: w.stopMin, wasted: w.wasted, late: w.orders.reduce((a, o) => a + o.late, 0), checks: s.checks });
    }
  }
  out[pack.id] = { shifts: n, hours: 72, faults, ...Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, {
    breakdowns: r.reduce((a, x) => a + x.failures, 0), stopMinPerShift: +mean(r.map((x) => x.stop)).toFixed(1), costPerShift: Math.round(mean(r.map((x) => x.cost))),
    wastedJobs: r.reduce((a, x) => a + x.wasted, 0), lateMinPerShift: +mean(r.map((x) => x.late)).toFixed(1), checks: r.reduce((a, x) => a + x.checks, 0) }])) };
  const res = out[pack.id] as Record<string, Record<string, number>>;
  console.log(pack.id, n, "shifts,", faults, "faults");
  for (const k of ["rounds", "limits", "agents"]) console.log(k.padEnd(7), Object.entries(res[k]).map(([a, b]) => `${a} ${b}`).join(" | "));
}
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
const file = process.env.OUT ?? (rough ? "../reports/ops_rough.json" : "../reports/ops_benchmark.json"), old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null, note = "Simulation with invented prices. Shows the method, not savings in a real plant.";
writeFileSync(file, JSON.stringify(rough ? { note, first, kinds: { ...old?.kinds, [kind]: { name: ROUGH[kind].name, plants: { ...old?.kinds?.[kind]?.plants, ...out } } } } : { note, first, plants: { ...(only ? old?.plants : {}), ...out } }, null, 2) + "\n");
