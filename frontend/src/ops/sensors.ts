// What the plant can be seen through. Sensors turn the hidden wear into noisy readings every five minutes, and observe()
// is the only door for the agents: readings, stock, people, orders and a way to try things in a copy. Never the wear.
import { MEASURE, MODES, type Measure, type Tool } from "./library";
import type { Plant } from "./pack";
import { Rng, World, type Calendar, type Delivery, type Job } from "./world";

export const SAMPLE = 5;                                 // minutes between two readings
export const LEARN = 72, WEEK = 2016;                         // readings of normal operation before the start: six hours, and a week where parts last for weeks

/** Healthy value of a signal when its station runs at `speed`. The agents use the same law to compare like with like. */
export function expected(m: Measure, normal: number, speed: number) {
  switch (m) {
    case "vibration": case "flow": return normal * speed;
    case "current": return normal * (0.35 + 0.65 * speed);
    case "cycle": return normal / speed;
    case "temperature": return 22 + (normal - 22) * (0.5 + 0.5 * speed);
    default: return normal;
  }
}
/** Share of a component's effect that a signal shows: all of it on the component itself, less from a neighbour. */
export const reach = (plant: Plant, signal: number, comp: number) => {
  const s = plant.signals[signal], c = plant.comps[comp];
  return s.station !== c.station ? 0 : s.component === comp ? 1 : MEASURE[s.measure].near;
};

/** What "normal" means for one signal, learned from readings of normal work (NaN: no reading).
 *  phi: how much one reading says about the next, 0 for pure chance. Real readings remember each other, and then ten of them
 *  prove less than ten. Corrected for the bias of a short series, 0 unless it is clearly there (two standard errors). From a
 *  dozen readings nobody can tell. */
export function normalOf(a: readonly number[]): { mean: number; sd: number; phi: number } {
  const ok = a.filter((v) => !Number.isNaN(v)), mean = ok.reduce((s, v) => s + v, 0) / Math.max(1, ok.length), sd = Math.sqrt(ok.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, ok.length - 1));
  let xy = 0, xx = 0, n = 0;
  for (let i = 1; i < a.length; i++) { const p = a[i - 1] - mean, q = a[i] - mean; if (Number.isNaN(p + q)) continue; xy += p * q; xx += p * p; n++; }
  const f = n > 15 && xx > 0 ? (n * (xy / xx) + 1) / (n - 4) : 0, se = Math.sqrt(Math.max(0.02, 1 - f * f) / Math.max(1, n)), phi = f > 2 * se ? Math.min(0.97, f + se) : 0;
  if (!phi) return { mean, sd: Math.max(1e-3, sd), phi };
  let e = 0;                                             // a short series that wanders looks calmer than it is: the scatter comes from its steps
  for (let i = 1; i < a.length; i++) { const x = a[i] - mean - phi * (a[i - 1] - mean); if (!Number.isNaN(x)) e += x * x; }
  return { mean, sd: Math.max(1e-3, sd, Math.sqrt(e / Math.max(1, n - 1) / (1 - phi * phi))), phi };
}

/** A fault somebody believes in: it can be tried in a copy of the plant. */
export interface Belief { comp: number; mode: string; d: number; k: number }
export interface Observation {
  readonly t: number; readonly plant: Plant; readonly cal: Calendar;
  /** Per signal: ln(reading / healthy value at that speed), NaN while the station stands still; with its normal mean and scatter. */
  readonly r: readonly number[][]; readonly times: readonly number[]; readonly mean: readonly number[]; readonly sd: readonly number[];
  readonly phi: readonly number[];                       // memory of the noise, see normalOf()
  readonly ran: readonly number[][];                     // per station: speed at each reading, 0 = stood still
  readonly known?: readonly number[];                    // per signal: from how many readings its normal was learned, 72 if not said
  readonly silent?: readonly boolean[];                  // per station: it has stopped talking
  /** What some plants tell besides: air temperature in the hall (°C), the product that runs. `normal`: while the agents learned.
   *  `felt`: worked out from the housings themselves, so they are not an hour behind it. */
  readonly hall?: { readonly now: readonly number[]; readonly normal: number; readonly felt?: boolean }; readonly product?: { readonly now: readonly (string | number)[]; readonly normal: string | number };
  readonly speed: readonly number[]; readonly jobs: readonly Job[]; readonly deliveries: readonly Delivery[]; readonly supplierDelay: number; readonly rate: number;
  stock(part: string): number;
  /** When the spare for a component can be in the hand. */
  partFor(comp: number): number;
  people(skill: string, t: number): { id: string; name: string; duty: boolean }[];
  /** A copy of the plant in which exactly these faults exist, and nothing else is wrong. */
  fork(beliefs: Belief[], seed: number): World;
}

/** Where readings come from: the simulated sensors below, a rough plant (truth.ts), a real one (live/). */
export interface Readings {
  readonly times: number[]; readonly r: number[][]; readonly x: number[][]; readonly ran: number[][];          // x: in units of the signal
  readonly mean: number[]; readonly sd: number[]; readonly phi: number[]; creep: number[];
  /** Has somebody changed something at this station, and what? For the person who is asked. */
  changed?(station: number): string | null;
  update(): boolean; replace(signal: number): void; probe(comp: number, tool: Tool): boolean; observe(): Observation;
}
/** The door for the agents. */
export const door = (w: World, s: Pick<Readings, "times" | "r" | "ran" | "mean" | "sd" | "phi">, more: Pick<Observation, "hall" | "product" | "known" | "silent"> = {}): Observation => ({
  t: w.t, plant: w.plant, cal: w.cal, r: s.r, times: s.times, mean: s.mean, sd: s.sd, phi: s.phi, ran: s.ran, ...more,
  speed: w.speed, jobs: w.jobs, deliveries: w.deliveries, supplierDelay: w.supplierDelay, rate: w.rate,
  stock: (part) => w.stock[part] ?? 0,
  partFor: (comp) => w.partFor(comp),
  people: (skill, t) => w.people(skill, t).map((x) => ({ id: x.p.id, name: x.p.name, duty: x.duty })),
  fork: (beliefs, seed) => {
    const c = w.copy(seed);
    c.wear.fill(null);                                    // the copy knows what the agents believe, not what is true
    for (const b of beliefs) c.wear[b.comp] = { mode: b.mode, d: Math.min(0.999, b.d), k: b.k, jitter: 0.1 * Math.sqrt(b.k * 3.2) };
    return c;
  },
});
/** The same observation of a plant that stands still in time: for work that is spread over many frames while the clock goes on. */
export const frozen = (o: Observation, w: World): Observation => door(w.copy(0), o as unknown as Parameters<typeof door>[1], { hall: o.hall, product: o.product, known: o.known });
/** A person holds a tool on a component of the running machine. The right tool finds a real fault nearly always. */
export const holds = (w: World, comp: number, tool: Tool, rng: Rng) => {
  const x = w.wear[comp], right = !!x && MODES[x.mode].tool === tool;
  return rng.next() < (right ? (x!.d > 0.06 ? 0.95 : 0.5) : x && x.d > 0.1 ? 0.3 : 0.04);
};

export class Sensors implements Readings {
  readonly times: number[] = [];
  readonly r: number[][]; readonly x: number[][]; readonly ran: number[][];
  readonly mean: number[]; readonly sd: number[]; readonly phi: number[]; readonly known?: number[];
  creep: number[];                                       // sensor faults: relative error that grows per hour, per signal
  private wrong: number[];
  private vary: number[];                                // real machines do not follow the library exactly
  private rng: Rng;
  private next = 0;

  constructor(private readonly world: World, seed = 1) {
    const { plant } = world, n = plant.signals.length;
    this.rng = new Rng(seed ^ 0x5bd1e995);
    this.vary = plant.signals.map(() => this.rng.between(0.8, 1.2));
    this.creep = Array(n).fill(0); this.wrong = Array(n).fill(0);
    this.r = plant.signals.map(() => []); this.x = plant.signals.map(() => []); this.ran = plant.stations.map(() => []);
    if (plant.life >= 12) this.known = plant.signals.map(() => WEEK);
    for (let i = this.known ? -WEEK : -LEARN; i < 0; i++) this.take(i * SAMPLE, true);
    const normal = this.r.map(normalOf);
    this.mean = normal.map((x) => x.mean); this.sd = normal.map((x) => x.sd); this.phi = normal.map((x) => x.phi);
  }
  /** Call every step: takes a reading when one is due. True when it did. */
  update() {
    if (this.world.t < this.next) return false;
    this.next = this.world.t + SAMPLE;
    for (let j = 0; j < this.creep.length; j++) this.wrong[j] += (this.creep[j] * SAMPLE) / 60;
    this.take(this.world.t, false);
    return true;
  }
  /** A new sensor. */
  replace(signal: number) { this.creep[signal] = this.wrong[signal] = 0; }

  private take(t: number, healthy: boolean) {
    const w = this.world, { plant } = w, stop = !healthy && w.cal.inStop(t);
    this.times.push(t);
    for (const s of plant.stations) this.ran[s.index].push(healthy ? 1 : stop || w.running(s.index) <= 0 || w.idle[s.index] > 3 ? 0 : w.speed[s.index]);
    plant.signals.forEach((s, j) => {
      const at = this.ran[s.station], speed = at[at.length - 1], m = MEASURE[s.measure];
      if (!speed) { this.r[j].push(NaN); this.x[j].push(NaN); return; }
      let k = 1;
      if (!healthy) for (const c of plant.stations[s.station].comps) {
        const wear = w.wear[c], g = wear && MODES[wear.mode].gain[s.measure];
        if (wear && g) k += g * reach(plant, j, c) * wear.d * this.vary[j];
      }
      const factor = Math.max(0.05, k) * (1 + m.noise * 0.6 * this.rng.normal()) * (1 + this.wrong[j]);      // 0.6: mean of five one-minute values that follow each other
      this.r[j].push(Math.log(factor)); this.x[j].push(expected(s.measure, s.normal, speed) * factor);
    });
  }
  observe() { return door(this.world, this, { known: this.known }); }
  probe(comp: number, tool: Tool) { return holds(this.world, comp, tool, this.rng); }
}
