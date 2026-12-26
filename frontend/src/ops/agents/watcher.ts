// Watcher: notices that a signal has left its own normal, long before any fixed limit. For each signal it adds up how far
// the readings lie from their usual place (CUSUM): noise cancels out, a slow drift does not. It knows nothing of causes.
import type { Observation } from "../sensors";

export interface Drift { signal: number; since: number; up: boolean; size: number }          // size: mean change now, relative
const SLACK = 1.1, LIMIT = 10;                           // in standard deviations. With steady random noise: one false alarm per plant in a year or two

export class Watcher {
  private hi: number[]; private lo: number[]; private hiAt: number[]; private loAt: number[];
  readonly drifts = new Map<number, Drift>();
  constructor(n: number) { this.hi = Array(n).fill(0); this.lo = Array(n).fill(0); this.hiAt = Array(n).fill(0); this.loAt = Array(n).fill(0); }

  /** Looks at the newest reading of every signal; returns the drifts that are new. */
  look(o: Observation): Drift[] {
    const fresh: Drift[] = [], last = o.times.length - 1;
    for (let j = 0; j < o.r.length; j++) {
      const v = o.r[j][last];
      if (Number.isNaN(v)) continue;
      const z = Math.max(-6, Math.min(6, (v - o.mean[j]) / o.sd[j]));
      const hi = Math.max(0, this.hi[j] + z - SLACK), lo = Math.max(0, this.lo[j] - z - SLACK);
      if (hi > 0 && this.hi[j] === 0) this.hiAt[j] = o.t;
      if (lo > 0 && this.lo[j] === 0) this.loAt[j] = o.t;
      this.hi[j] = Math.min(hi, LIMIT * 4); this.lo[j] = Math.min(lo, LIMIT * 4);
      const known = this.drifts.get(j), up = hi > lo;
      if (Math.max(hi, lo) > LIMIT) {
        const d: Drift = { signal: j, since: up ? this.hiAt[j] : this.loAt[j], up, size: Math.exp(recent(o, j) - o.mean[j]) - 1 };
        if (known) known.size = d.size; else { this.drifts.set(j, d); fresh.push(d); }
      } else if (known && Math.max(hi, lo) === 0) this.drifts.delete(j);
    }
    return fresh;
  }
  /** After a repair the normal is found again from zero. */
  forget(signals: number[]) { for (const j of signals) { this.hi[j] = this.lo[j] = 0; this.drifts.delete(j); } }
}
/** Mean of the last valid readings (about half an hour). */
export function recent(o: Observation, j: number, n = 6) {
  let sum = 0, k = 0;
  for (let i = o.r[j].length - 1; i >= 0 && k < n; i--) if (!Number.isNaN(o.r[j][i])) { sum += o.r[j][i]; k++; }
  return k ? sum / k : o.mean[j];
}
