import { expect, it } from "vitest";
import { milling, watch } from "./recorded";

// Real measurements (milling tools, University of California, Berkeley), no simulation: a change in the agents must not break this.
it.each([[1, 17, 3, 11], [5, 6, 2, 4]] as const)("a real milling tool, case %i with %i runs: noticed in run %i, measured as worn out in run %i", async (which, runs, seen, worn) => {
  const rec = await milling(which), w = watch(rec), run = (i: number) => +rec.time[i];
  expect(run(rec.time.length - 1)).toBe(runs);
  expect(run(Math.min(...w.findings.filter((f) => f).map((f) => f!.seen)))).toBe(seen);
  expect(run(rec.truth!.at)).toBe(worn);
});
