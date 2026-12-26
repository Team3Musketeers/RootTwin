// What the plant can be seen through. Sensors turn the hidden wear into noisy readings every five minutes, and observe()
// is the only door for the agents: readings, stock, people, orders and a way to try things in a copy. Never the wear.
import { MEASURE, MODES, type Measure, type PartType, type Tool } from "./library";
import type { Plant } from "./pack";
import { Rng, World, type Calendar, type Delivery, type Job } from "./world";

export const SAMPLE = 5;                                 // minutes between two readings
const LEARN = 72;                                        // readings of normal operation before the start (six hours)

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

/** A fault somebody believes in: it can be tried in a copy of the plant. */
export interface Belief { comp: number; mode: string; d: number; k: number }
export interface Observation {
  readonly t: number; readonly plant: Plant; readonly cal: Calendar;
  /** Per signal: ln(reading / healthy value at that speed), NaN while the station stands still; with its normal mean and scatter. */
  readonly r: readonly number[][]; readonly times: readonly number[]; readonly mean: readonly number[]; readonly sd: readonly number[];
  readonly ran: readonly number[][];                     // per station: speed at each reading, 0 = stood still
  readonly speed: readonly number[]; readonly jobs: readonly Job[]; readonly deliveries: readonly Delivery[]; readonly supplierDelay: number; readonly rate: number;
  stock(part: PartType): number;
  partAt(part: PartType): number;
  people(skill: string, t: number): { id: string; name: string; duty: boolean }[];
  /** A copy of the plant in which exactly these faults exist, and nothing else is wrong. */
  fork(beliefs: Belief[], seed: number): World;
}

export class Sensors {
  readonly times: number[] = [];
  readonly r: number[][]; readonly x: number[][]; readonly ran: number[][];
  readonly mean: number[]; readonly sd: number[];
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
    for (let i = -LEARN; i < 0; i++) this.take(i * SAMPLE, true);
    this.mean = this.r.map((a) => a.reduce((s, v) => s + v, 0) / a.length);
    this.sd = this.r.map((a, j) => Math.max(1e-3, Math.sqrt(a.reduce((s, v) => s + (v - this.mean[j]) ** 2, 0) / (a.length - 1))));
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
  /** The door for the agents. */
  observe(): Observation {
    const w = this.world, s = this;
    return {
      t: w.t, plant: w.plant, cal: w.cal, r: s.r, times: s.times, mean: s.mean, sd: s.sd, ran: s.ran,
      speed: w.speed, jobs: w.jobs, deliveries: w.deliveries, supplierDelay: w.supplierDelay, rate: w.rate,
      stock: (part) => w.stock[part] ?? 0,
      partAt: (part) => w.partAt(part),
      people: (skill, t) => w.people(skill, t).map((x) => ({ id: x.p.id, name: x.p.name, duty: x.duty })),
      fork: (beliefs, seed) => {
        const c = w.copy(seed);
        c.wear.fill(null);                                // the copy knows what the agents believe, not what is true
        for (const b of beliefs) c.wear[b.comp] = { mode: b.mode, d: Math.min(0.999, b.d), k: b.k, jitter: 0.1 * Math.sqrt(b.k * 3.2) };
        return c;
      },
    };
  }
  /** A person holds a tool on a component of the running machine. The right tool finds a real fault nearly always. */
  probe(comp: number, tool: Tool): boolean {
    const w = this.world.wear[comp], right = !!w && MODES[w.mode].tool === tool;
    return this.rng.next() < (right ? (w!.d > 0.06 ? 0.95 : 0.5) : w && w.d > 0.1 ? 0.3 : 0.04);
  }
}
