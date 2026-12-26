// Forecaster: how long will it last? Damage feeds itself, so its logarithm grows in a straight line. The readings give the
// line, the component library gives a first idea of its slope, and both are weighed by how sure they are. The answer is a
// range, never a date, and it changes with the speed that is planned.
import { MODES } from "../library";
import { reach, SAMPLE, type Belief, type Observation } from "../sensors";
import { D0, Rng } from "../world";

export interface Forecast {
  comp: number; mode: string;
  d: number;                                             // damage now, best guess
  k: number;                                             // growth per running minute at nominal speed
  early: number; likely: number; late: number;           // clock time (minute) of the stop: 10 %, 50 %, 90 %
  seen: number;                                          // when the damage began, looking back along the line
  samples: Belief[];                                     // equally likely versions of the truth, for the planner
  points: number;                                        // readings behind it
}

export function forecast(o: Observation, comp: number, mode: string, speed?: number, n = 120): Forecast {
  const { plant } = o, st = plant.comps[comp].station, m = MODES[mode], span = Math.log(1 / D0);
  const use = plant.signals.map((s, j) => ({ j, g: s.station === st ? (m.gain[s.measure] ?? 0) * reach(plant, j, comp) : 0 })).filter((x) => Math.abs(x.g) > 0.02);
  const from = Math.max(0, o.times.length - 144), clock: number[] = [], y: number[] = [], w: number[] = [];                    // the last 12 hours
  let run = 0;                                           // wear clock: running minutes, weighted by the speed
  for (let i = from; i < o.times.length; i++) {
    const v = o.ran[st][i];
    run += v > 0 ? SAMPLE * v ** m.stress : 0;
    if (!v) continue;
    let a = 0, b = 0;
    for (const { j, g } of use) { const r = o.r[j][i]; if (Number.isNaN(r)) continue; const q = (g / o.sd[j]) ** 2; a += q * ((Math.exp(r - o.mean[j]) - 1) / g); b += q; }
    if (!b) continue;
    const d = a / b, se = 1 / Math.sqrt(b);
    if (d > 1.5 * se && d > 0.02) { clock.push(run); y.push(Math.log(Math.min(1.2, d))); w.push((d / se) ** 2); }
  }
  // straight line through ln(damage), with the library as a first guess of the slope
  const hours = (m.hours[0] + m.hours[1]) / 2, k0 = span / (hours * 60), s0 = 0.35 * k0;
  let k = k0, sk = s0, a = Math.log(0.08), sa = 0.6;
  if (y.length >= 4) {
    const W = w.reduce((p, x) => p + x, 0), mx = clock.reduce((p, x, i) => p + w[i] * x, 0) / W, my = y.reduce((p, x, i) => p + w[i] * x, 0) / W;
    const xx = clock.reduce((p, x, i) => p + w[i] * (x - mx) ** 2, 0), slope = xx ? clock.reduce((p, x, i) => p + w[i] * (x - mx) * (y[i] - my), 0) / xx : k0;
    const res = Math.sqrt(y.reduce((p, x, i) => p + w[i] * (x - my - slope * (clock[i] - mx)) ** 2, 0) / Math.max(1, y.length - 2)), ss = xx ? Math.max(1, res) / Math.sqrt(xx) : Infinity;
    const p1 = 1 / ss ** 2, p0 = 1 / s0 ** 2;
    k = (slope * p1 + k0 * p0) / (p1 + p0); sk = 1 / Math.sqrt(p1 + p0);
    a = my + k * (run - mx); sa = Math.hypot(Math.max(1, res) / Math.sqrt(W), 0.12);                                 // 0.12: the library's gains are not exact
  }
  k = Math.max(0.25 * k0, Math.min(5 * k0, k)); a = Math.min(-0.01, a);
  const rng = new Rng(comp * 977 + Math.round(o.t)), samples: Belief[] = [];
  for (let i = 0; i < n; i++) samples.push({ comp, mode, d: Math.exp(Math.min(-0.005, a + sa * rng.normal())), k: Math.max(0.2 * k0, k + sk * rng.normal()) });
  const v = speed ?? o.speed[st], left = samples.map((s) => (-Math.log(s.d) / s.k) * (1 + 0.1 * rng.normal())).sort((p, q) => p - q);
  const at = (q: number) => ahead(o, Math.max(1, left[Math.floor(q * (n - 1))]) / v ** m.stress);
  return { comp, mode, d: Math.exp(a), k, early: at(0.1), likely: at(0.5), late: at(0.9), seen: o.t - Math.max(0, (a + span) / k), samples, points: y.length };
}
/** Clock time after `running` more minutes of work: planned stops do not count. */
export function ahead(o: Observation, running: number) {
  let t = o.t, left = running;
  while (left > 0 && t < o.t + 30 * 1440) { if (!o.cal.inStop(t)) left -= SAMPLE; t += SAMPLE; }
  return t;
}
/** Damage of the best guess at a later time, for the part's "time machine". */
export function damageAt(o: Observation, f: Forecast, t: number, speed = 1) {
  let run = 0;
  for (let x = o.t; x < t; x += SAMPLE) if (!o.cal.inStop(x)) run += SAMPLE;
  return Math.min(1, f.d * Math.exp(f.k * run * speed ** MODES[f.mode].stress));
}
