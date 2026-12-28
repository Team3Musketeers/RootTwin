// A plant that does not keep to the library. The first simulator and the agents share one component library, which flatters the
// agents. Here the plant goes its own way: noise that remembers, warm afternoons, products that load the machines differently,
// lost readings, parts that answer half as much or twice as much as expected, wear that rests, jumps, runs away or creeps in
// from nothing. The agents are the same and are told none of it. scripts/ops_rough.ts measures how they do; in the game it is
// a choice under "Your own trouble". All sizes are assumptions, chosen before the agents were tested on them.
import { MEASURE, MODES, type Measure, type PartType, type Tool } from "./library";
import { door, expected, holds, normalOf, reach, SAMPLE, type Readings, LEARN, WEEK } from "./sensors";
import { D0, Rng, World } from "./world";
import type { Plant } from "./pack";

/** How wear grows. usual: as the library believes · line: rubbing · rests: pauses and jumps · crack: after Paris, slow and then sudden ·
 *  knee: flat, then steep · creep: the usual way in the usual time, but from nothing (0.2 %): half of that time nobody can see anything. */
export type Law = "usual" | "line" | "rests" | "crack" | "knee" | "creep";
export interface Rough {
  memory?: number;              // how much of the noise of one reading is still there in the next, five minutes later (0 to 0.95)
  day?: number;                 // °C: how far the hall swings around its mean, warmest at 15:00. The hall thermometer tells the agents
  products?: number;            // 1: every 3 to 9 hours another of four products, each loads the machines differently. The controller tells which one runs
  load?: number;                // 1: at one station the load changes for good, once. Nobody tells the agents
  grid?: number;                // share by which the mains voltage moves every motor current over the day. Nobody tells
  lost?: number; gaps?: number; // share of readings that get lost; outages of a whole station (1 to 4 h) per day
  law?: Law;
  gain?: number; sign?: number; // each effect of a fault on a signal is off by up to this share; chance that a small one goes the other way
  life?: number;                // factor on how long parts last
}
/** A plant as a maintenance team would describe it: a bit of everything. */
export const REAL: Rough = { memory: 0.6, day: 3, products: 0.5, lost: 0.05, gaps: 0.3, gain: 0.3, law: "creep" };
/** One difficulty at a time, to see which one hurts. */
export const ROUGH: Record<string, { name: string; how: Rough }> = {
  real: { name: "A bit of everything", how: REAL },
  noise: { name: "Noise that remembers", how: { memory: 0.8 } },
  hall: { name: "Hall ±4 °C over the day", how: { day: 4 } },
  products: { name: "Four products", how: { products: 1 } },
  gaps: { name: "A fifth of the readings lost, outages", how: { lost: 0.2, gaps: 0.5 } },
  effects: { name: "Effects off by up to a half, some with the other sign", how: { gain: 0.5, sign: 0.3 } },
  rests: { name: "Wear that pauses and jumps", how: { law: "rests" } },
  crack: { name: "Wear that runs away at the end", how: { law: "crack" } },
  fast: { name: "Parts last half as long", how: { life: 0.5 } },
  load: { name: "The load of one station changes for good", how: { load: 1 } },
};
const PRODUCT: Record<Measure, number> = { current: 0.04, temperature: 0.015, vibration: 0.06, cycle: 0.015, pressure: 0.03, flow: 0.03, particles: 0 };
const LOAD: Partial<Record<Measure, number>> = { current: 0.08, temperature: 0.03, vibration: 0.05 };
/** Parts that joined the library after the numbers in reports/ were measured. They throw dice of their own: a longer library must
 *  not change the luck of the plants in those reports. */
const LATER = new Set<PartType>(["fan", "chain", "brake", "gripper", "heater", "hose", "guide", "cooler"]);

export class RoughWorld extends World {
  private way = new Map<number, { u: number; minutes: number; rate: number; until: number }>(); private luck: Rng;       // u: share of the way to the stop
  constructor(plant: Plant, seed: number, readonly how: Rough) { super(plant, seed); this.luck = new Rng(seed * 5 + 3); }
  damage(comp: number, mode: string, hours: number, d = D0) {
    const h = hours * (this.how.life ?? 1);
    super.damage(comp, mode, h, d);
    if (this.how.law === "creep") { const w = this.wear[comp]!; w.k *= Math.log(1 / 0.002) / Math.log(1 / D0); w.d = 0.002; }
    this.way.set(comp, { u: 0, minutes: h * 60, rate: 1, until: 0 });
  }
  protected grow(dt: number) {
    const law = this.how.law ?? "usual";
    if (law === "usual" || law === "creep") { super.grow(dt); return; }
    const own: [NonNullable<World["wear"][number]>, number, number][] = [];
    this.wear.forEach((w, c) => {
      const i = this.plant.comps[c].station, x = this.way.get(c);
      if (!w || !x || this.down[i] >= 0 || this.jobs.some((j) => j.comp === c && /ing$/.test(j.state))) return;       // stands still
      if (law === "rests" && this.t >= x.until) { const r = this.luck.next(); x.rate = r < 0.45 ? 0 : r < 0.8 ? 1 : 4.5; x.until = this.t + this.luck.between(60, 360); if (this.luck.next() < 0.15) x.u += 0.08; }
      x.u += (dt / x.minutes) * this.speed[i] ** MODES[w.mode].stress * x.rate * (1 + (0.3 * this.luck.normal()) / Math.sqrt(dt));
      const u = Math.max(0, x.u), d = law === "line" ? D0 + (1 - D0) * u : law === "crack" ? (u >= 1 ? 1 : D0 / (1 - u * (1 - Math.sqrt(D0))) ** 2) : law === "knee" ? D0 + (1 - D0) * u ** 3.25 : D0 ** (1 - u);
      w.d = u >= 1 ? 1.0001 : Math.max(w.d, Math.min(0.9999, d));
      own.push([w, w.k, w.jitter]); w.k = w.jitter = 0;                         // the engine only looks whether it broke
    });
    super.grow(dt);
    for (const [w, k, jitter] of own) { w.k = k; w.jitter = jitter; }
  }
}

export class RoughSensors implements Readings {
  readonly times: number[] = []; readonly r: number[][]; readonly x: number[][]; readonly ran: number[][];
  readonly mean: number[]; readonly sd: number[]; readonly phi: number[]; readonly known?: number[]; creep: number[];
  private readonly hall: number[] = []; private readonly product: number[] = [];
  private wrong: number[]; private noise: number[]; private next = 0; private air = NaN;
  private rng: Rng; private env: Rng;                      // the sensors, and what goes on around them
  private readonly gain: Record<string, Partial<Record<Measure, number>>>; private readonly vary: number[]; private readonly follows: number[];
  private readonly loads: number[][]; private now = 0; private until = 0;      // four products: change of every signal; the one that runs
  private readonly step: { at: number; station: number }; private readonly outages: { from: number; to: number; station: number }[] = [];

  constructor(private readonly world: World, seed: number, private readonly how: Rough) {
    const { plant } = world, n = plant.signals.length, none = () => Array(n).fill(0) as number[];
    this.rng = new Rng(seed ^ 0x5bd1e995); const env = (this.env = new Rng(seed * 13 + 77));
    this.creep = none(); this.wrong = none(); this.noise = none().map(() => this.rng.normal());
    this.r = plant.signals.map(() => []); this.x = plant.signals.map(() => []); this.ran = plant.stations.map(() => []);
    this.vary = none().map(() => this.rng.between(0.8, 1.2)); this.follows = none().map(() => env.between(0.6, 1.1));
    this.loads = [0, 1, 2, 3].map((q) => { const at: Record<string, number> = {}; return plant.signals.map((s) => (q && how.products ? (at[`${s.station}${s.measure}`] ??= how.products * PRODUCT[s.measure] * env.normal()) * env.between(0.8, 1.2) : 0)); });
    this.step = { at: how.load ? env.between(360, 1440) * plant.life : Infinity, station: Math.floor(env.next() * plant.stations.length) };
    if (how.gaps) for (const s of plant.stations) for (let day = 0; day < 12 * plant.life; day++) if (env.next() < how.gaps) { const from = (day + env.next()) * 1440; this.outages.push({ from, to: from + env.between(60, 240), station: s.index }); }
    const later = new Rng(seed * 13 + 78);
    this.gain = Object.fromEntries(Object.values(MODES).map((m) => {
      const main = Math.max(...Object.values(m.gain).map(Math.abs)), dice = LATER.has(m.type) ? later : env;
      return [m.code, Object.fromEntries(Object.entries(m.gain).map(([k, v]) => { const x = v * (1 + (how.gain ?? 0) * (2 * dice.next() - 1)); return [k, how.sign && Math.abs(v) < main && dice.next() < how.sign ? Math.max(-0.6, -x) : x]; }))];
    }));
    if (plant.life >= 12) this.known = plant.signals.map(() => WEEK);
    for (let i = this.known ? -WEEK : -LEARN; i < 0; i++) this.take(i * SAMPLE, true);
    const normal = this.r.map(normalOf);
    this.mean = normal.map((x) => x.mean); this.sd = normal.map((x) => x.sd); this.phi = normal.map((x) => x.phi);
  }
  update() {
    if (this.world.t < this.next) return false;
    this.next = this.world.t + SAMPLE;
    for (let j = 0; j < this.creep.length; j++) this.wrong[j] += (this.creep[j] * SAMPLE) / 60;
    this.take(this.world.t, false);
    return true;
  }
  replace(signal: number) { this.creep[signal] = this.wrong[signal] = 0; }
  changed(station: number) { return this.how.load && station === this.step.station && this.world.t >= this.step.at ? `the material is harder since ${this.world.cal.label(this.step.at)}, the machine is fine` : null; }
  observe() { const n = this.known ? WEEK : LEARN; return door(this.world, this, { known: this.known, ...(this.how.day ? { hall: { now: this.hall, normal: this.hall.slice(0, n).reduce((a, v) => a + v, 0) / n } } : {}), ...(this.how.products ? { product: { now: this.product, normal: 0 } } : {}) }); }
  probe(comp: number, tool: Tool) { return holds(this.world, comp, tool, this.rng); }

  private take(t: number, healthy: boolean) {
    const w = this.world, { plant } = w, { how, env } = this, stop = !healthy && w.cal.inStop(t), f = how.memory ?? 0, minute = w.cal.minute(t);
    if (how.products && !healthy && t >= this.until) { this.until = t + env.between(180, 540); this.now = (this.now + 1 + Math.floor(env.next() * 3)) % 4; }
    const sun = (how.day ?? 0) * Math.cos((2 * Math.PI * (minute - 900)) / 1440);
    this.air = Number.isNaN(this.air) ? sun : this.air + (sun - this.air) * (SAMPLE / 60);        // machines follow the hall with an hour of delay
    this.hall.push(22 + sun + 0.3 * env.normal()); this.product.push(this.now); this.times.push(t);
    for (const s of plant.stations) this.ran[s.index].push(healthy ? 1 : stop || w.running(s.index) <= 0 || w.idle[s.index] > 3 ? 0 : w.speed[s.index]);
    plant.signals.forEach((s, j) => {
      this.noise[j] = f * this.noise[j] + Math.sqrt(1 - f * f) * this.rng.normal();
      const at = this.ran[s.station], speed = at[at.length - 1], m = MEASURE[s.measure];
      if (!speed || (how.lost && env.next() < how.lost) || this.outages.some((o) => o.station === s.station && t >= o.from && t < o.to)) { this.r[j].push(NaN); this.x[j].push(NaN); return; }
      let wear = 1, around = 1 + this.loads[this.now][j];
      if (!healthy) for (const c of plant.stations[s.station].comps) { const x = w.wear[c]; if (x) wear += (this.gain[x.mode][s.measure] ?? 0) * reach(plant, j, c) * x.d * this.vary[j]; }
      const should = expected(s.measure, s.normal, speed);
      if (s.measure === "temperature") around += (this.follows[j] * this.air) / should;
      if (s.measure === "current") around += (how.grid ?? 0) * Math.cos((2 * Math.PI * (minute - 200)) / 1440);
      if (t >= this.step.at && s.station === this.step.station) around += (how.load ?? 0) * (LOAD[s.measure] ?? 0);
      const factor = Math.max(0.01, Math.max(0.05, wear) * around * (1 + m.noise * 0.6 * this.noise[j]) * (1 + this.wrong[j]));
      this.r[j].push(Math.log(factor)); this.x[j].push(should * factor);
    });
  }
}
