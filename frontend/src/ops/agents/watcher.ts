// Watcher: notices that a signal has left its own normal, long before any fixed limit. It first takes out of a reading what
// has nothing to do with wear: the speed (sensors.ts), the warmth of the hall, the product that runs. What is left it adds up
// (CUSUM): noise cancels out, a slow drift does not. Readings that remember each other count for less. It knows no causes.
import { SAMPLE, type Observation } from "../sensors";

export interface Drift { signal: number; since: number; up: boolean; size: number }          // size: mean change now, relative
const SLACK = 1.1, LIMIT = 10;                           // in standard deviations. With steady random noise: one false alarm per plant in a year or two
const COUPLING = 0.85, UNSURE = 0.2, LAG = SAMPLE / 60;  // how strongly a housing follows the air of the hall before that is learned per signal; with about an hour of delay (assumptions)
const HOUR = 12;                                         // readings after which the normal of a new product is known well enough
interface Product { n: number; sum: number; base: number }

export class Watcher {
  readonly drifts = new Map<number, Drift>();
  /** What is left of every reading, 0 is normal. The other agents read this, see `view`. */
  readonly clean: number[][];
  private hi: number[]; private lo: number[]; private hiAt: number[]; private loAt: number[]; private last: number[];
  private follows: number[]; private doubt: number[];    // share of the hall in each signal, and how uncertain it is (variance)
  private base: number[];                                // what people have called the new normal since
  private air = NaN; private products: Map<string | number, Product>[];
  constructor(n: number) {
    const all = (v: number) => Array(n).fill(v) as number[];
    this.hi = all(0); this.lo = all(0); this.hiAt = all(0); this.loAt = all(0); this.last = all(NaN); this.follows = all(COUPLING); this.doubt = all(UNSURE ** 2); this.base = all(0);
    this.clean = Array.from({ length: n }, () => []); this.products = Array.from({ length: n }, () => new Map());
  }

  /** Looks at the newest reading of every signal; returns the drifts that are new. */
  look(o: Observation): Drift[] {
    const fresh: Drift[] = [], last = o.times.length - 1;
    if (o.hall) { const x = o.hall.now[last]; if (Number.isNaN(this.air)) this.air = o.hall.normal; if (!Number.isNaN(x)) this.air += (x - this.air) * (o.hall.felt ? 1 : LAG); }
    for (let j = 0; j < o.r.length; j++) {
      const a = this.clean[j], f = o.phi[j], sd = o.sd[j], honest = (sd * sd * (1 + f)) / (1 - f);          // honest: variance that a mean of many such readings would have, times their number
      while (a.length < last) a.push(o.r[j][a.length] - o.mean[j] - this.base[j]);                                          // from before the watcher came
      while (a.length > last) a.shift();                                                                     // the history was cut
      let e = o.r[j][last] - o.mean[j] - this.base[j], extra = 0;                                                           // extra: variance of what is taken out without being sure
      const warm = o.hall && o.plant.signals[j].measure === "temperature" ? (this.air - o.hall.normal) / o.plant.signals[j].normal : 0;
      e -= this.follows[j] * warm; extra += this.doubt[j] * warm * warm;
      if (o.product && o.product.now[last] !== o.product.normal && !Number.isNaN(e)) {
        const id = o.product.now[last]; let p = this.products[j].get(id);
        if (!p) this.products[j].set(id, (p = { n: 0, sum: 0, base: this.drifts.has(j) ? this.level(j) : 0 }));      // never seen: its first hour tells what is normal for it, on top of a drift that was there before
        if (p.n < HOUR) { p.sum += e - p.base; p.n++; e = NaN; } else {
          const m = p.sum / p.n;
          e -= m; extra += honest / p.n;
          if (p.n < 72 && this.calm(j, LIMIT / 2)) { p.sum += e + m; p.n++; }
        }
      }
      a.push(e);
      const was = this.last[j]; this.last[j] = e;
      if (Number.isNaN(e)) continue;
      const own = Math.sqrt(1 - f * f), z = Math.max(-6, Math.min(6, (Number.isNaN(was) ? e * own : e - f * was) / Math.hypot(sd * own, Math.sqrt(extra) * (1 - f))));      // only what the last reading did not already say
      if (warm && this.calm(j, LIMIT / 3)) { const g = (this.doubt[j] * warm) / (this.doubt[j] * warm * warm + 2 * honest); this.follows[j] += g * e; this.doubt[j] = Math.max(9e-4, this.doubt[j] * (1 - g * warm)); }
      const hi = Math.max(0, this.hi[j] + z - SLACK), lo = Math.max(0, this.lo[j] - z - SLACK);
      if (hi > 0 && this.hi[j] === 0) this.hiAt[j] = o.t;
      if (lo > 0 && this.lo[j] === 0) this.loAt[j] = o.t;
      this.hi[j] = Math.min(hi, LIMIT * 4); this.lo[j] = Math.min(lo, LIMIT * 4);
      const known = this.drifts.get(j), up = hi > lo;
      if (Math.max(hi, lo) > LIMIT) {
        const d: Drift = { signal: j, since: up ? this.hiAt[j] : this.loAt[j], up, size: Math.exp(this.level(j)) - 1 };
        if (known) known.size = d.size; else { this.drifts.set(j, d); fresh.push(d); }
      } else if (known && Math.max(hi, lo) === 0) this.drifts.delete(j);
    }
    return fresh;
  }
  private calm(j: number, limit: number) { return !this.drifts.has(j) && Math.max(this.hi[j], this.lo[j]) < limit; }
  private level(j: number) { return mean(this.clean[j], 6, 0); }
  /** The observation as the other agents should read it: hall and product are out, normal is 0. */
  view(o: Observation): Observation { return { ...o, r: this.clean, mean: this.clean.map(() => 0) }; }
  /** The normal of a signal has changed: past readings are looked at again with the new one. */
  relearn(j: number) { this.clean[j].length = 0; this.last[j] = NaN; this.base[j] = 0; }
  /** Somebody has changed the load or a setting: where the signal is now is its normal from now on, and the past counts no more. */
  accept(j: number) { this.base[j] += this.level(j); this.clean[j].fill(NaN); this.last[j] = NaN; this.forget([j]); }
  /** After a repair the normal is found again from zero. */
  forget(signals: number[]) { for (const j of signals) { this.hi[j] = this.lo[j] = 0; this.drifts.delete(j); } }
}
function mean(a: readonly number[], n: number, none: number) {
  let sum = 0, k = 0;
  for (let i = a.length - 1; i >= 0 && k < n; i--) if (!Number.isNaN(a[i])) { sum += a[i]; k++; }
  return k ? sum / k : none;
}
/** Mean of the last valid readings (about half an hour). */
export const recent = (o: Observation, j: number, n = 6) => mean(o.r[j], n, o.mean[j]);
