// Watcher: notices that a signal has left its own normal, long before any fixed limit. It first takes out of a reading what
// has nothing to do with wear: the speed (sensors.ts), the warmth of the hall, the product that runs. What is left it adds up
// (CUSUM): noise cancels out, a slow drift does not. Readings that remember each other count for less. It knows no causes.
import { normalOf, SAMPLE, type Observation } from "../sensors";

export interface Drift { signal: number; since: number; up: boolean; size: number }          // size: mean change now, relative
const SLACK = 1.1, LIMIT = 10;                           // in standard deviations. With steady random noise: one false alarm per plant in a year or two
// Readings that remember each other say less, each one. Counted only by what is new in it (that keeps false alarms away), a signal with a long memory
// has to move three times as far until a sum begins to grow. So a second sum runs beside the first: its slack is as much smaller as its limit is
// higher, which leaves the rate of false alarms where it was. It is slower and sees what the quick one never will.
const COUPLING = 0.85, UNSURE = 0.2, LAG = SAMPLE / 60;  // how strongly a housing follows the air of the hall before that is learned per signal; with about an hour of delay (assumptions)
const HOUR = 12;                                         // readings after which the normal of a new product is known well enough
interface Product { n: number; sum: number; base: number }

export class Watcher {
  readonly drifts = new Map<number, Drift>();
  /** What is left of every reading, 0 is normal. The other agents read this, see `view`. */
  readonly clean: number[][];
  private hi: number[]; private lo: number[]; private hiAt: number[]; private loAt: number[]; private last: number[];
  private up: number[]; private down: number[]; private upAt: number[]; private downAt: number[];                        // the second, patient sum
  private follows: number[]; private doubt: number[];    // share of the hall in each signal, and how uncertain it is (variance)
  private base: number[];                                // what people have called the new normal since
  private air = NaN; private products: Map<string | number, Product>[];
  constructor(n: number) {
    const all = (v: number) => Array(n).fill(v) as number[];
    this.hi = all(0); this.lo = all(0); this.hiAt = all(0); this.loAt = all(0); this.up = all(0); this.down = all(0); this.upAt = all(0); this.downAt = all(0); this.last = all(NaN); this.follows = all(COUPLING); this.doubt = all(UNSURE ** 2); this.base = all(0);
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
      const weight = Math.sqrt((1 - f) / (1 + f)), rise = f ? Math.max(0, this.up[j] + weight * (z - SLACK * weight)) : hi, fall = f ? Math.max(0, this.down[j] + weight * (-z - SLACK * weight)) : lo;      // in units of LIMIT
      if (rise > 0 && this.up[j] === 0) this.upAt[j] = o.t;
      if (fall > 0 && this.down[j] === 0) this.downAt[j] = o.t;
      this.up[j] = Math.min(rise, LIMIT * 4); this.down[j] = Math.min(fall, LIMIT * 4);
      const known = this.drifts.get(j), quick = Math.max(hi, lo) > LIMIT, slow = Math.max(rise, fall) > LIMIT, up = quick ? hi > lo : rise > fall;
      if (quick || slow) {
        const d: Drift = { signal: j, since: quick ? (up ? this.hiAt[j] : this.loAt[j]) : up ? this.upAt[j] : this.downAt[j], up, size: Math.exp(this.level(j)) - 1 };
        if (known) known.size = d.size; else { this.drifts.set(j, d); fresh.push(d); }
      } else if (known && Math.max(hi, lo) === 0 && Math.max(rise, fall) < LIMIT / 2) this.drifts.delete(j);
    }
    return fresh;
  }
  private calm(j: number, limit: number) { return !this.drifts.has(j) && Math.max(this.hi[j], this.lo[j], this.up[j], this.down[j]) < limit; }
  private level(j: number) { return mean(this.clean[j], 6, 0); }
  /** The observation as the other agents should read it: hall and product are out, normal is 0. */
  view(o: Observation): Observation { return { ...o, r: this.clean, mean: this.clean.map(() => 0) }; }
  /** The normal of a signal has changed: past readings are looked at again with the new one. */
  relearn(j: number) { this.clean[j].length = 0; this.last[j] = NaN; this.base[j] = 0; }
  /** What is normal, worked out again from the last `n` readings. Null: there are not so many yet, or something moves. */
  normal(j: number, n: number) {
    const a = this.clean[j]; let k = 0, i = a.length;
    if (!this.calm(j, LIMIT / 2)) return null;
    while (i > 0 && k < n) if (!Number.isNaN(a[--i])) k++;
    return k < n ? null : normalOf(a.slice(i));
  }
  /** The middle is known better now, it lies `by` higher. Nothing has happened at the machine. */
  refine(j: number, by: number) { const a = this.clean[j]; for (let i = 0; i < a.length; i++) a[i] -= by; this.last[j] -= by; }
  /** Somebody has changed the load or a setting: where the signal is now is its normal from now on, and the past counts no more. */
  accept(j: number) { this.base[j] += this.level(j); this.clean[j].fill(NaN); this.last[j] = NaN; this.forget([j]); }
  /** After a repair the normal is found again from zero. */
  forget(signals: number[]) { for (const j of signals) { this.hi[j] = this.lo[j] = this.up[j] = this.down[j] = 0; this.drifts.delete(j); } }
}
function mean(a: readonly number[], n: number, none: number) {
  let sum = 0, k = 0;
  for (let i = a.length - 1; i >= 0 && k < n; i--) if (!Number.isNaN(a[i])) { sum += a[i]; k++; }
  return k ? sum / k : none;
}
/** Mean of the last valid readings (about half an hour). */
export const recent = (o: Observation, j: number, n = 6) => mean(o.r[j], n, o.mean[j]);
/** Scatter of the mean of n readings that remember each other. phi = 0: the usual one over the root, one less than n to be careful. */
export function scatter(phi: number, n: number) {
  let v = 1;
  if (n > 12) v = (1 + phi) / (1 - phi) - (2 * phi * (1 - phi ** n)) / (n * (1 - phi) ** 2); else for (let k = 1; k < n; k++) v += 2 * (1 - k / n) * phi ** k;
  return Math.sqrt(v / (n - 1));
}
const LONG = 72, SOME = 24;                              // six hours, two hours
/** How far a signal is from its normal now, and how sure that is. Half an hour is enough where a part lasts two days. Where it lasts
 *  for weeks six hours are taken, and two hours where the noise remembers itself and half an hour says next to nothing: as long as the
 *  last half hour does not say something else. */
export function level(o: Observation, j: number): { y: number; s: number } {
  const y = recent(o, j), s = o.sd[j] * scatter(o.phi[j], 6) + 0.002;
  const slow = o.plant.life >= 12, most = slow ? LONG : o.phi[j] > 0.3 ? SOME : 0;
  if (most) {
    let n = 0; for (let i = o.r[j].length - 1; i >= 0 && n < most; i--) if (!Number.isNaN(o.r[j][i])) n++;
    const long = recent(o, j, most);
    if (n > 6 && Math.abs(y - long) < 3 * s) return { y: long - o.mean[j], s: o.sd[j] * (slow ? Math.hypot(scatter(o.phi[j], n), scatter(o.phi[j], o.known?.[j] ?? LONG)) : scatter(o.phi[j], n)) + (slow ? 0.003 : 0.002) };      // the normal is not known exactly either
  }
  return { y: y - o.mean[j], s };
}
