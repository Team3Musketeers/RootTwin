// Forecaster: how long will it last? Four laws of growth compete, because nobody knows beforehand how a part wears: rubbing
// (a straight line), a slow start with a knee, damage that feeds itself, a crack that runs away. Each law is fitted from every
// possible beginning. How well it fits, and how long such a part usually lasts, give its odds. The answer is a range, never a
// date. When no law fits, it says so and the range gets wider.
//   damage(tau) = A (1 + (p-1) r tau)^(-1/(p-1))      tau: running minutes before now · A: damage now · r: growth now, relative
//   minutes left = (1 - A^(p-1)) / ((p-1) r)          p = 0 rubbing · 0.7 knee (as u^3.25) · 1 exponential, -ln A / r · 1.5 crack after Paris (m = 3)
import { MODES } from "../library";
import { reach, SAMPLE, type Belief, type Observation } from "../sensors";
import { D0, Rng } from "../world";
import type { Ledger } from "./ledger";

export interface Forecast {
  comp: number; mode: string;
  d: number;                                             // damage now, best guess
  k: number;                                             // growth per running minute at nominal speed, as an exponential that ends at the same time
  early: number; likely: number; late: number;           // clock time (minute) of the stop: 10 %, 50 %, 90 %
  seen: number;                                          // when the damage began, looking back along the line
  samples: Belief[];                                     // equally likely versions of the truth, for the planner
  points: number;                                        // readings behind it
  fits: boolean;                                         // false: no law of growth explains the readings, the range is wider for it
  steady: number;                                        // chance that it is no wear at all: the signals jumped once and have not grown since
}
const LAWS = [0, 0.7, 1, 1.5], ODDS = [0.2, 0.2, 0.35, 0.25];        // the exponential is the usual case for signals of machines, the others are not rare
const WINDOW = 288, BIN = 6, RATES = 22;                 // the last 24 hours, half hours, growth rates tried. Where parts last longer, as many times longer (Plant.life)
export const MONTH = 8640;                               // readings of thirty days: nobody looks back further
const WANDER = 0.1, LEVEL = 0.2, SOFT = 2;               // wear wanders by a tenth on its way; damage at which a part stops, ±20 %; neighbouring readings wander together and count half
const JUMP = 0.1, HOLDS = 6;                             // odds that a change is a jump that stays (another load, a new setting), looked for once it lasts three hours
const FLOOR = 0.003;                                     // where half a day of readings is averaged, noise is gone: what stays is how well the normal is known (ln)
const NEAR = 10, ONSET = 4;                              // possible beginnings: each of the last ten half hours, then every fourth
const SPAN = Math.log(1 / D0), MAX = LAWS.length * RATES * 50;
const R = new Float64Array(MAX), A = new Float64Array(MAX), V = new Float64Array(MAX), W = new Float64Array(MAX), X = new Float64Array(MAX), P = new Uint8Array(MAX);      // candidates: rate, damage now, its variance, weight, misfit, law
const shape = (p: number, x: number) => { if (p === 1) return Math.exp(-x); const b = 1 + (p - 1) * x; return b <= 0 ? 0 : p === 0 ? b : p === 1.5 ? 1 / (b * b) : b ** (-1 / (p - 1)); };
const left = (p: number, a: number, r: number) => (p === 1 ? -Math.log(a) / r : (1 - a ** (p - 1)) / ((p - 1) * r));
const middle = (x: number[]) => x.sort((a, b) => a - b)[Math.floor(x.length / 2)];

export function forecast(o: Observation, comp: number, mode: string, speed?: number, n = 120, ledger?: Ledger): Forecast {
  const { plant } = o, st = plant.comps[comp].station, m = MODES[mode], pace = ledger?.pace ?? { factor: 1, sd: 0.5 }, usual = ((m.hours[0] + m.hours[1]) / 2) * 60 * pace.factor * plant.life;
  // in a demonstration the library is right by definition. In a plant nobody knows beforehand how long parts last: the odds get wider
  const slow = plant.life > 1, window = Math.min(WINDOW * plant.life, MONTH), bin = Math.round(window / WINDOW * BIN), usually = slow ? Math.hypot(pace.sd, 0.6) : pace.sd, [least, span0] = slow ? [0.05, 400] : [0.12, 75];
  const use = plant.signals.map((s, j) => ({ j, g: s.station === st ? (m.gain[s.measure] ?? 0) * reach(plant, j, comp) : 0 })).filter((x) => Math.abs(x.g) > 0.02).map(({ j, g }) => ({ j, g, w: ((g / o.sd[j]) ** 2 * (1 - o.phi[j])) / (1 + o.phi[j]) }));
  // ---- readings as damage, averaged over half hours: time before now, damage, weight
  const bt: number[] = [], by: number[] = [], bw: number[] = [];
  let run = 0, k = 0, c = 0, a = 0, b = 0, points = 0;   // run: wear clock, running minutes weighted by the speed
  const floor = slow ? (FLOOR / Math.max(0.02, ...use.map((x) => Math.abs(x.g)))) ** 2 : 0, push = () => { bt.push(c / k); by.push(a / b); bw.push(b / (1 + b * floor)); k = c = a = b = 0; };
  for (let i = Math.max(0, o.times.length - window); i < o.times.length; i++) {
    const v = o.ran[st][i];
    if (!v) continue;
    run += SAMPLE * (v === 1 ? 1 : v ** m.stress);
    let any = false;
    for (const { j, g, w } of use) { const r = o.r[j][i]; if (Number.isNaN(r)) continue; a += w * ((Math.exp(r - o.mean[j]) - 1) / g); b += w; any = true; }
    if (!any) continue;
    c += run; k++; points++;
    if (k === bin) push();
  }
  if (k) push();
  const N = bt.length, walk = (WANDER * SPAN) ** 2 / usual, s = new Float64Array(N);
  let count = 0, all = 0;
  for (let j = 0; j < N; j++) { bt[j] = run - bt[j]; all += bw[j] * by[j] ** 2; }
  // ---- every law, growth rate and beginning. Before the beginning the damage was zero. The damage now follows exactly.
  LAWS.forEach((p, q) => {
    const span = p === 1 ? 0 : (D0 ** (1 - p) - 1) / ((p - 1) * usual);
    for (let i = 0; i < RATES; i++) {
      const r = (SPAN / usual) * least * span0 ** (i / (RATES - 1));
      let ys = 0, ss = 0;
      for (let j = 0; j < N; j++) { s[j] = shape(p, r * bt[j]); if (j >= N - 12) { ys += bw[j] * by[j] * s[j]; ss += bw[j] * s[j] * s[j]; } }
      const guess = Math.max(0.02, Math.min(1, ss ? ys / ss : 0.1));
      let yy = 0, before = all, ld = 0;
      ys = ss = 0;
      for (let j = N - 1; j >= 0; j--) {
        const e = (guess * s[j]) ** 2 * (walk * bt[j] + 0.0004), w = bw[j] / (1 + bw[j] * e);                       // old readings count less: the wear has wandered since
        ys += w * by[j] * s[j]; ss += w * s[j] * s[j]; yy += w * by[j] ** 2; before -= bw[j] * by[j] ** 2; ld += 0.5 * Math.log(w / bw[j]);
        if ((N - j < 2 && N > 2) || (N - j > NEAR && j % ONSET && j > 0) || count >= MAX) continue;
        const now = ys / ss, chi = yy - now * ys + Math.max(0, before);
        if (!(now >= 0.004)) continue;
        const x = Math.min(0.98, now), z = Math.log(r / (p === 1 ? SPAN / usual : x ** (p - 1) * span)) / usually;    // how unusual is this pace for such a part?
        P[count] = q; R[count] = r; A[count] = x; V[count] = 1 / ss; X[count] = chi;
        W[count++] = Math.log(ODDS[q]) + ld - 0.5 * chi - 0.5 * z * z - 0.5 * Math.log(ss) - Math.log(Math.max(0.02, x)) - (now > 1.1 ? 0.5 * ((now - 1.1) / 0.15) ** 2 : 0);
      }
    }
  });
  // ---- the other story: it jumped at some moment and stays where it is
  let jump = 0, best = 0;
  const flat: number[] = [];
  for (let j = N - 1, ys = 0, ss = 0, yy = 0, ld = 0, before = all; j >= 0; j--) {
    const w = bw[j] / (1 + bw[j] * 0.0004 * by[j] ** 2);
    ys += w * by[j]; ss += w; yy += w * by[j] ** 2; before -= bw[j] * by[j] ** 2; ld += 0.5 * Math.log(w / bw[j]);
    const now = ys / ss;
    if (N - j >= HOLDS && now >= 0.004) flat.push(Math.log(JUMP) + ld - 0.5 * (yy - now * ys + Math.max(0, before)) - 0.5 * Math.log(ss) - Math.log(Math.max(0.02, Math.min(0.98, now))));
  }
  // ---- equally likely truths, drawn from all candidates
  const rng = new Rng(comp * 977 + Math.round(o.t)), found: { b: Belief; left: number }[] = [];
  let chi = 0;
  if (count) {
    let sum = 0;
    for (let i = 1; i < count; i++) if (W[i] > W[best]) best = i;
    chi = X[best] / Math.max(1, N - 3);
    const top = W[best], soft = Math.max(SOFT, chi), wide = 0.35 * Math.log(Math.max(1, chi));
    for (let i = 0; i < count; i++) sum += W[i] = Math.exp((W[i] - top) / soft);
    const still = flat.reduce((p, x) => p + Math.exp(Math.min(50, (x - top) / soft)), 0) / Math.max(1, flat.length), moving = sum / count;       // means, not sums: the many growth rates tried are one story
    jump = still / (still + moving);
    for (let x = 0, sofar = 0, u = 0.5 / n; x < count; x++) {
      sofar += W[x] / sum;
      for (; found.length < n && u < sofar; u += 1 / n) {
        const d = Math.max(0.005, Math.min(0.99, (A[x] + Math.sqrt(V[x] * Math.max(1, chi)) * rng.normal()) * Math.exp(LEVEL * rng.normal())));
        const t = Math.max(1, left(LAWS[P[x]], d, R[x]) * Math.exp(Math.min(0.6, Math.hypot(WANDER * Math.sqrt(SPAN / Math.max(0.1, -Math.log(d))), wide)) * rng.normal()));
        found.push({ b: { comp, mode, d, k: -Math.log(d) / t }, left: t });
      }
    }
  }
  while (found.length < n) { const d = Math.min(0.95, 0.06 * Math.exp(0.6 * rng.normal())), g = (SPAN / usual) * Math.exp(-usually * rng.normal()); found.push({ b: { comp, mode, d, k: g }, left: -Math.log(d) / g }); }      // nothing to see yet: what the library says
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [found[i], found[j]] = [found[j], found[i]]; }
  const v = speed ?? o.speed[st], sorted = found.map((x) => x.left).sort((x, y) => x - y), at = (q: number) => ahead(o, Math.max(1, sorted[Math.floor(q * (n - 1))]) / v ** m.stress);
  const d = middle(found.map((x) => x.b.d)), grow = middle(found.map((x) => x.b.k));
  return { comp, mode, d, k: grow, early: at(0.1), likely: at(0.5), late: at(0.9), seen: o.t - Math.max(0, Math.log(d / D0) / grow), samples: found.map((x) => x.b), points, fits: chi < 2, steady: jump };
}
/** Clock time after `running` more minutes of work: planned stops do not count. */
export function ahead(o: Observation, running: number) {
  let t = o.t, left = running;
  if (o.plant.life > 1 && left > 2880) {                 // weeks: every day has the same stops
    let day = 0; for (let x = 0; x < 1440; x += SAMPLE) if (!o.cal.inStop(o.t + x)) day += SAMPLE;
    const n = Math.max(0, Math.ceil(left / day) - 1); left -= n * day; t += n * 1440;
  }
  while (left > 0 && t < o.t + 30 * 1440 * o.plant.life) { if (!o.cal.inStop(t)) left -= SAMPLE; t += SAMPLE; }
  return t;
}
/** Running minutes between now and a later time. */
export function runningUntil(o: Observation, until: number) {
  let run = 0;
  for (let x = o.t; x < until; x += SAMPLE) if (!o.cal.inStop(x)) run += Math.min(SAMPLE, until - x);
  return run;
}
/** Chance that the part stops before `until` when its station runs at `speed`: counted over all versions of the truth. */
export function riskUntil(o: Observation, f: Forecast, until: number, speed: number) {
  const run = runningUntil(o, until) * speed ** MODES[f.mode].stress;
  return f.samples.filter((s) => -Math.log(s.d) / s.k <= run).length / f.samples.length;
}
/** Damage of the best guess at a later time, for the part's "time machine". */
export const damageAt = (o: Observation, f: Forecast, t: number, speed = 1) => Math.min(1, f.d * Math.exp(f.k * runningUntil(o, t) * speed ** MODES[f.mode].stress));
