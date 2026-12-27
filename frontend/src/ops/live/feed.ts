// From telemetry to the readings of the agents. Messages come when they want, from many machines, late, twice or not at all.
// This file turns them into one row every five minutes, exactly as the agents know it from the simulation:
//   r     ln(reading / healthy value at that speed), NaN while the machine stands still, warms up, or says nothing
//   ran   the speed, 0 = it stood still
// The clock is the clock of the data (`ts` of the messages), never the clock of this computer: a recording, a plant that runs
// 300 times faster for a demonstration, and a real plant all take the same way through this file.
import type { Measure } from "../library";
import { clock, HALL, type Plant } from "../pack";
import { expected, SAMPLE } from "../sensors";

/** What a controller says about its machine. */
export interface Run { on?: boolean; speed?: number; count?: number; product?: string }
/** One message of the connector: factory/<pack id>/<STATION>/telemetry (roottwin/enterprise/connector.py). */
export interface Telemetry { ts: string | number; sensors: Record<string, number>; source?: string; bad?: string[]; run?: Run }
/** One closed window. `heard`: the station sent something. `made`: units since the last window, null = no counter. */
export interface Slot { t: number; r: number[]; x: number[]; ran: number[]; heard: boolean[]; made: (number | null)[]; hall: number; product: string }

/** Minutes after a restart until a measure is itself again (assumption). Iron warms up slowly: temperatures have their own rule in live.ts. */
const SETTLE: Record<Measure, number> = { vibration: 10, temperature: 0, current: 10, cycle: 5, pressure: 10, flow: 10, particles: 30 };
const AHEAD = 12, OLDER = 3;                             // windows (an hour) that a station may be ahead of the others; messages in a row from the past until that is the time now
const LATE = 2, SILENT = 3;                              // windows that wait for the slowest station; windows without a word until a station counts as lost
export const sensorName = (p: Plant, j: number) => { const s = p.signals[j]; return s.component === null ? s.measure : `${p.comps[s.component].id}.${s.measure}`; };
/** Logarithm of a ratio; for values that may be zero or negative the relative difference, which is the same for small changes. */
const ratio = (x: number, e: number) => (x > 0 && e > 0 ? Math.log(x / e) : (x - e) / (Math.abs(e) || 1));

const DAY = 86_400_000, wall = (y: number, m: number, d: number, h: number, i: number, s: number) => Date.UTC(y, m - 1, d, h, i, s);
/** Minutes on the clock on the wall of the plant since the first start of the day (`startsAt`), so that shifts and planned stops
 *  fall on the right hour also after the change to summer time: one hour is missing then, and in autumn one is there twice
 *  (its second half hour of readings is taken for a repetition and left out). */
export class PlantClock {
  epoch = NaN;                                           // the wall clock at minute 0, in ms as if it were UTC
  private quarter = NaN; private ahead = 0; private readonly shows: Intl.DateTimeFormat;
  constructor(private readonly plant: Plant) { this.shows = new Intl.DateTimeFormat("en-GB", { timeZone: plant.pack.calendar.zone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" }); }
  /** How far the wall clock is ahead of UTC at a moment (ms). Zones change on a quarter of an hour at the most. */
  private offset(ms: number) {
    const q = Math.floor(ms / 900_000);
    if (q !== this.quarter) { const p = this.shows.formatToParts(ms), n = (k: string) => Number(p.find((x) => x.type === k)!.value); this.quarter = q; this.ahead = wall(n("year"), n("month"), n("day"), n("hour"), n("minute"), n("second")) - Math.floor(ms / 1000) * 1000; }
    return this.ahead;
  }
  t(ts: string | number) {
    const ms = typeof ts === "number" ? (ts < 1e11 ? ts * 1000 : ts) : Date.parse(ts);
    if (Number.isNaN(ms)) return NaN;
    const now = ms + this.offset(ms), start = clock(this.plant.pack.calendar.startsAt) * 60_000;
    if (Number.isNaN(this.epoch)) this.epoch = Math.floor((now - start) / DAY) * DAY + start;
    return (now - this.epoch) / 60_000;
  }
  /** Plant minutes of a wall clock time (ms as if it were UTC), as the lists of a company write it. */
  at(time: number) { return (time - this.epoch) / 60_000; }
  iso(t: number) { const w = this.epoch + t * 60_000, near = w - this.offset(w); return new Date(w - this.offset(near)).toISOString(); }
}

interface Window { sum: number[]; raw: number[]; n: number[]; on: number[]; off: number[]; speed: number[]; heard: boolean[]; count: (number | null)[]; hall: number; halls: number; product: string }
export class Feed {
  readonly clock: PlantClock;
  readonly unknown = new Set<string>();                  // names in messages that the pack does not have
  counts = { read: 0, late: 0, repeated: 0, bad: 0, gaps: 0, odd: 0 };         // odd: from a clock that nobody else confirms
  now = -Infinity;                                       // newest moment heard of, plant minutes
  readonly asked: number[];                              // speed that somebody has set: used when the controller does not tell it
  private readonly names: Map<string, number>[];         // per station: name in the message -> signal
  private last: number[]; private slot = NaN; private open = new Map<number, Window>();
  private runs: boolean[]; private since: number[]; private quiet: number[]; private meter: (number | null)[]; private speed: number[]; private product = "";
  private far: number[]; private older: number[];         // per station: the moment ahead that it claims; messages in a row that are older than what is known
  constructor(readonly plant: Plant) {
    const all = <T>(v: T) => Array(plant.stations.length).fill(v) as T[];
    this.clock = new PlantClock(plant);
    this.names = plant.stations.map(() => new Map()); plant.signals.forEach((s, j) => { if (!s.virtual) this.names[s.station].set(sensorName(plant, j), j); });
    this.asked = all(1); this.last = all(-Infinity); this.runs = all(true); this.since = all(-1e9); this.quiet = all(0); this.meter = all(null); this.speed = all(1); this.far = all(NaN); this.older = all(0);
  }
  private window(k: number): Window {
    let w = this.open.get(k);
    if (!w) { const n = this.plant.stations.length, zero = (m: number) => Array(m).fill(0) as number[], s = this.plant.signals.length; this.open.set(k, (w = { sum: zero(s), raw: zero(s), n: zero(s), on: zero(n), off: zero(n), speed: zero(n), heard: Array(n).fill(false) as boolean[], count: Array(n).fill(null) as null[], hall: 0, halls: 0, product: "" })); }
    return w;
  }
  /** Takes one message in, gives back the windows that are complete now, oldest first. `station`: its id. */
  push(station: string, m: Telemetry): Slot[] {
    if (!m || typeof m !== "object" || (m.sensors && typeof m.sensors !== "object")) { this.counts.bad++; return []; }
    const t = this.clock.t(m.ts), k = Math.floor(t / SAMPLE), v = m.sensors ?? {}, bad = Array.isArray(m.bad) ? m.bad : [];
    if (!Number.isFinite(t)) { this.counts.bad++; return []; }
    if (Number.isNaN(this.slot)) this.slot = k;
    if (station === HALL) { if (k >= this.slot && Number.isFinite(v.hall)) { const w = this.window(k); w.hall += v.hall; w.halls++; } return []; }
    const i = this.plant.stations.findIndex((s) => s.id === station);
    if (i < 0) { this.unknown.add(station); return []; }
    if ((t <= this.last[i] || k < this.slot) && !this.back(i, k)) { if (t <= this.last[i]) this.counts.repeated++; else this.counts.late++; return []; }      // the same or an older message once more
    if (k > this.slot + AHEAD && !this.jump(i, t, k)) { this.counts.odd++; return []; }
    this.far[i] = NaN; this.older[i] = 0; this.last[i] = t; this.now = Math.max(this.now, t); this.counts.read++;
    const w = this.window(k), run = m.run && typeof m.run === "object" ? m.run : {};
    w.heard[i] = true;
    if (typeof run.count === "number") w.count[i] = run.count;
    if (run.product !== undefined) w.product = this.product = String(run.product);
    const told = run.speed !== undefined && run.speed > 0.02 ? run.speed : undefined, speed = told ?? this.asked[i], on = this.isRunning(i, v, run);
    if (on !== this.runs[i]) { this.runs[i] = on; if (on) this.since[i] = t; }
    if (on) { w.on[i]++; w.speed[i] += speed; } else w.off[i]++;
    for (const [name, value] of Object.entries(v)) {
      const j = this.names[i].get(name);
      if (j === undefined) { this.unknown.add(`${station}.${name}`); continue; }
      if (typeof value !== "number" || !Number.isFinite(value) || bad.includes(name)) { this.counts.bad++; continue; }
      const s = this.plant.signals[j];
      if (!on || t - this.since[i] < SETTLE[s.measure]) continue;
      w.sum[j] += ratio(value, expected(s.measure, s.normal, speed)); w.raw[j] += value; w.n[j]++;
    }
    const out: Slot[] = [], ready = Math.min(...this.last.map((x, q) => (this.quiet[q] >= SILENT ? Infinity : x)));      // the slowest station that still talks
    while (this.slot < k - LATE || (this.slot < k && ready >= (this.slot + 1) * SAMPLE)) out.push(this.close(this.slot++));
    return out;
  }
  private get talking() { return Math.max(1, this.last.filter((x, i) => x > -Infinity || this.far[i] === this.far[i] || this.older[i] > 0).length); }
  /** A moment far ahead. One station alone has a wrong clock; when most of them say it the plant has jumped: a weekend without a word. */
  private jump(i: number, t: number, k: number): boolean {
    this.far[i] = t;
    if (this.far.filter((x) => Math.abs(x - t) < AHEAD * SAMPLE).length * 2 <= this.talking) return false;
    this.open.clear(); this.slot = k; this.far.fill(NaN); return true;
  }
  /** A moment that has passed already. One station alone repeats itself or is late; when most of them do, again and again, that is the time now. */
  private back(i: number, k: number): boolean {
    this.older[i]++;
    if (this.older.filter((n) => n >= OLDER).length * 2 <= this.talking) return false;
    this.open.clear(); this.slot = k; this.last.fill(-Infinity); this.older.fill(0); this.now = -Infinity; return true;
  }
  /** Does the machine run? What the controller says; else whether anything that needs motion is there. */
  private isRunning(i: number, v: Record<string, number>, run: Run): boolean {
    if (run.on !== undefined) return run.on;
    if (run.speed !== undefined && run.speed <= 0.02) return false;
    let live = 0, dead = 0;
    for (const [name, value] of Object.entries(v)) { const j = this.names[i].get(name); if (j === undefined) continue; const s = this.plant.signals[j]; if (s.measure !== "temperature" && s.measure !== "particles") { if (value < 0.3 * s.normal) dead++; else live++; } }
    return live + dead ? live >= dead : this.runs[i];
  }
  private close(k: number): Slot {
    const w = this.open.get(k), out: Slot = { t: (k + 1) * SAMPLE, r: [], x: [], ran: [], heard: [], made: [], hall: w?.halls ? w.hall / w.halls : NaN, product: w?.product || this.product };
    this.open.delete(k);
    if (!w) this.counts.gaps++;
    this.plant.stations.forEach((_, i) => {
      const heard = !!w?.heard[i];
      this.quiet[i] = heard ? 0 : this.quiet[i] + 1;
      if (heard && w!.on[i]) this.speed[i] = w!.speed[i] / w!.on[i];
      out.heard.push(heard);
      out.ran.push(heard ? (w!.on[i] >= w!.off[i] ? this.speed[i] : 0) : this.runs[i] ? this.speed[i] : 0);          // silent: it probably goes on as before, so the wear goes on too
      const c = w?.count[i] ?? null, was = this.meter[i];
      out.made.push(c === null || was === null ? null : c >= was ? c - was : c);                                      // a counter that was reset starts at zero
      if (c !== null) this.meter[i] = c;
    });
    this.plant.signals.forEach((s, j) => { const ok = !!w && w.n[j] > 0 && out.ran[s.station] > 0; out.r.push(ok ? w.sum[j] / w.n[j] : NaN); out.x.push(ok ? w.raw[j] / w.n[j] : NaN); });
    return out;
  }
  /** Has this station stopped talking? */
  lost(i: number) { return this.quiet[i] >= SILENT; }
}
