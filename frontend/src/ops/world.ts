// The plant in motion, minute by minute: parts flow through stations and buffers, components wear, people lock out and
// repair, spares travel, orders fall due, money is counted. Built from any plant pack, no graphics, no randomness besides
// its own seed, and cheap to copy: the agents try a plan by copying the world and letting it run (see planner.ts).
//
// `wear` is the truth and nobody may look at it: agents only get what observe() in sensors.ts hands out.
import { MODES } from "./library";
import { clock, type Order, type Person, type Plant } from "./pack";

export interface Wear { mode: string; d: number; k: number; jitter: number }        // damage 0..1, growth per running minute at nominal speed
export type JobState = "planned" | "locking" | "working" | "clearing" | "done" | "cancelled";
export type Finding = "confirmed" | "nothing";
export interface Job {
  id: number; comp: number; mode: string; kind: "planned" | "breakdown"; state: JobState;
  at: number;                                    // earliest start (minute); waits longer for a person or a part
  who: string | null; left: number; minutes: number; from: number; finding?: Finding; locked: boolean;
}
export interface Delivery { part: string; at: number; express: boolean }             // part: a key of plant.spares, "bearing" or "bearing 6310"
export interface Entry { t: number; kind: "stop" | "warn" | "job" | "part" | "order" | "info"; text: string; comp?: number }
/** An order in the book: due time (min), cumulated units after which it is complete, minutes late. */
export interface Booked extends Order { due: number; until: number; late: number; done: number | null }
export interface Money { lost: number; parts: number; labour: number; express: number; backup: number; late: number }

export const DAY = 1440, LOCK_MIN = 8, CLEAR_MIN = 6;
const BREAKDOWN_TIME = 1.7, BREAKDOWN_PARTS = 1.8;      // a broken part damages its neighbours: assumption, see PROTOTYPE_LIMITS.md
const ARRIVE_MIN = 60;                                   // a person called in from home
export const D0 = 0.04;                                  // damage at which a fault starts

/** Small seeded generator (mulberry32) whose state is one number, so a copied world repeats itself. */
export class Rng {
  constructor(public s: number) {}
  next() { let t = (this.s = (this.s + 0x6d2b79f5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  normal() { return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next()); }
  between(a: number, b: number) { return a + (b - a) * this.next(); }
}
/** What never changes for one plant: the daily pattern of stops and shifts, minute by minute. */
export class Calendar {
  readonly stop = new Uint8Array(DAY);                  // 1 + index of the planned stop
  readonly shift = new Uint8Array(DAY);                 // index of the shift
  readonly free = new Uint16Array(DAY);                 // minutes until the next planned stop begins, 0 while one lasts
  constructor(readonly plant: Plant) {
    const { shifts, stops } = plant.pack.calendar;
    stops.forEach((s, i) => { for (let m = 0; m < s.minutes; m++) this.stop[(clock(s.at) + m) % DAY] = i + 1; });
    for (let k = 0, left = DAY; k < 2 * DAY; k++) { const m = DAY - 1 - (k % DAY); left = this.stop[m] ? 0 : Math.min(DAY, left + 1); this.free[m] = left; }
    for (let m = 0; m < DAY; m++) this.shift[m] = Math.max(0, shifts.findIndex((s) => { const a = clock(s.from), b = clock(s.to); return a < b ? m >= a && m < b : m >= a || m < b; }));
  }
  minute(t: number) { return (((Math.floor(t) + this.plant.start) % DAY) + DAY) % DAY; }
  inStop(t: number) { return this.stop[this.minute(t)] > 0; }
  shiftName(t: number) { return this.plant.pack.calendar.shifts[this.shift[this.minute(t)]].name; }
  /** Start of the next planned stop that is at least `min` minutes long, not before `t`. */
  nextStop(t: number, min = 1): { at: number; minutes: number; name: string } | null {
    const { stops } = this.plant.pack.calendar;
    let best: { at: number; minutes: number; name: string } | null = null;
    for (const s of stops) {
      if (s.minutes < min) continue;
      const at = t + ((clock(s.at) - this.minute(t) + DAY) % DAY);
      if (!best || at < best.at) best = { at, minutes: s.minutes, name: s.name };
    }
    return best;
  }
  /** How a day is called: counted in a game, by its name on a live plant (live/live.ts). */
  day = (d: number) => (d ? `Day ${d + 1}` : "");
  label(t: number) { const m = this.minute(t), d = this.day(Math.floor((t + this.plant.start) / DAY)); return `${d ? `${d} ` : ""}${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }
  /** Nobody, as long as a live plant has not said what time it is. */
  onDuty(p: Person, t: number) { return Number.isNaN(t) ? false : p.duty ? p.duty.some(([a, b]) => t >= a * 60 && t < b * 60) : p.shift === this.shiftName(t); }
}

export class World {
  t = 0;
  wear: (Wear | null)[];
  speed: number[]; backup: boolean[]; buf: number[]; idle: number[];                 // idle: minutes this station had nothing to do or nowhere to put it
  down: number[];                                 // failed component per station, or -1
  jobs: Job[] = [];
  stock: Record<string, number> = {};
  deliveries: Delivery[] = [];
  away = new Map<string, [number, number]>();     // people who are missing, from - to
  raw = Infinity; rawAt = 0;                      // units of raw material left, and when the next truck comes
  supplierDelay = 0;                              // hours added to every new purchase
  good = 0; scrap = 0; shipped = 0; plan = 0;
  money: Money = { lost: 0, parts: 0, labour: 0, express: 0, backup: 0, late: 0 };
  stopMin = 0; failures = 0; wasted = 0;          // unplanned minutes without output, breakdowns, jobs that found nothing
  orders: Booked[] = []; private base = 0;         // base: good units that belong to no order of the list
  log: Entry[] | null = [];
  rng: Rng;
  private seq = 1;
  readonly rate: number;                          // nominal output, units a minute
  private readonly beat: number;                  // longest step (min) that does not empty or fill a buffer
  private even = false;                           // everything runs and no buffer changes: the output is known without going through the line

  constructor(readonly plant: Plant, seed = 1, readonly cal = new Calendar(plant)) {
    const n = plant.stations.length;
    this.rng = new Rng(seed);
    this.wear = plant.comps.map(() => null);
    this.speed = Array(n).fill(1); this.backup = Array(n).fill(false); this.down = Array(n).fill(-1); this.idle = Array(n).fill(0);
    this.buf = plant.stations.map((s) => s.buffer * 0.5);
    for (const [k, s] of Object.entries(plant.spares)) this.stock[k] = s.stock;
    for (const o of plant.pack.orders) this.accept(o);
    this.rate = Math.min(...plant.stations.map((s) => 60 / s.cycleSec));
    this.beat = Math.max(0.25, Math.min(...plant.stations.map((s, i) => (i < n - 1 && s.buffer ? s.buffer : Infinity))) / this.rate / 3);
  }
  /** An independent copy that keeps no log. */
  copy(seed: number): World {
    const w = Object.create(World.prototype) as World;
    Object.assign(w, this);
    w.wear = this.wear.map((x) => (x ? { ...x } : null));
    w.speed = this.speed.slice(); w.backup = this.backup.slice(); w.buf = this.buf.slice(); w.idle = this.idle.slice(); w.down = this.down.slice();
    w.jobs = this.jobs.filter((j) => j.state !== "done" && j.state !== "cancelled").map((j) => ({ ...j }));
    w.stock = { ...this.stock }; w.deliveries = this.deliveries.map((d) => ({ ...d })); w.away = new Map(this.away);
    w.orders = this.orders.map((o) => ({ ...o })); w.money = { ...this.money }; w.log = null; w.rng = new Rng(seed);
    return w;
  }
  note(kind: Entry["kind"], text: string, comp?: number) { this.log?.push({ t: this.t, kind, text, comp }); }
  spent() { const m = this.money; return m.lost + m.parts + m.labour + m.express + m.backup + m.late; }

  // ------------------------------------------------------------ what people and agents can do
  setSpeed(station: number, v: number) { this.speed[station] = Math.max(0.5, Math.min(1.1, v)); this.even = false; }
  setBackup(station: number, on: boolean) { if (this.plant.stations[station].backup && this.backup[station] !== on) { this.backup[station] = on; this.even = false; } }
  buy(part: string, express = false): Delivery {
    const s = this.plant.spares[part], d = { part, express, at: this.t + (express ? s.expressHours : s.leadHours) * 60 + this.supplierDelay * 60 * (express ? 0.5 : 1) };
    this.deliveries.push(d);
    if (express) this.money.express += s.expressFee;
    this.note("part", `${express ? "Express order" : "Order"}: ${part}, arrives ${this.cal.label(d.at)}`);
    return d;
  }
  /** When this spare can be in the hand: now, or with the first delivery nobody else is waiting for. */
  partAt(part: string, skip?: Job): number {
    const wanted = this.jobs.filter((j) => j !== skip && (j.state === "planned" || j.state === "locking") && this.plant.comps[j.comp].spare === part).length;
    const all = [...Array(Math.max(0, this.stock[part] ?? 0)).fill(this.t), ...this.deliveries.filter((d) => d.part === part).map((d) => d.at).sort((a, b) => a - b)];
    return all[wanted] ?? Infinity;
  }
  /** When the spare for this component can be in the hand. Its own planned work order, which waits for that very spare, does not stand in its way. */
  partFor(comp: number) { return this.partAt(this.plant.comps[comp].spare, this.jobs.find((j) => j.comp === comp && j.state === "planned")); }
  schedule(comp: number, mode: string, at: number, who: string | null): Job {
    const old = this.jobs.find((j) => j.comp === comp && j.state === "planned");
    if (old) old.state = "cancelled";
    const j: Job = { id: this.seq++, comp, mode, kind: "planned", state: "planned", at, who, left: 0, minutes: MODES[mode].minutes, from: this.t, locked: true };
    this.jobs.push(j);
    this.note("job", `Work order ${j.id}: ${this.plant.comps[comp].name}, ${this.cal.label(at)}`, comp);
    return j;
  }
  /** A planned work order gets another cause: other steps, another length. */
  recause(comp: number, mode: string) { const j = this.jobs.find((x) => x.comp === comp && x.state === "planned" && x.kind === "planned"); if (j) { j.mode = mode; j.minutes = MODES[mode].minutes; } return j; }
  cancel(j: Job) { if (j.state === "planned") { j.state = "cancelled"; this.note("job", `Work order ${j.id} cancelled`, j.comp); } }
  /** People with the skill and the authorisation who are free at `t`: on duty first. */
  people(skill: string, t = this.t): { p: Person; duty: boolean }[] {
    const busy = new Set(this.jobs.filter((j) => j.state === "locking" || j.state === "working" || j.state === "clearing").map((j) => j.who));
    return this.plant.pack.crew.filter((p) => p.authorised && p.skills.includes(skill as Person["skills"][number]) && !busy.has(p.id) && !this.isAway(p.id, t))
      .map((p) => ({ p, duty: this.cal.onDuty(p, t) })).sort((a, b) => Number(b.duty) - Number(a.duty));
  }
  isAway(id: string, t = this.t) { const a = this.away.get(id); return !!a && t >= a[0] && t < a[1]; }
  /** Starts a fault. `hours`: running time from first damage to the stop. */
  damage(comp: number, mode: string, hours: number, d = D0) {
    const minutes = hours * 60, span = Math.log(1 / D0);
    this.wear[comp] = { mode, d, k: span / minutes, jitter: (0.1 * span) / Math.sqrt(minutes) };
  }

  /** A new order: made in the order of the due dates, after what is already complete. */
  accept(o: Order) {
    this.orders = [...this.orders, { ...o, due: o.dueHour * 60, until: 0, late: 0, done: null }].sort((a, b) => a.due - b.due);
    let sum = this.base;
    for (const x of this.orders) x.until = sum += x.units;
  }
  /** The list of open orders has been read anew (live plant): what is made from now on goes to them. */
  reorder(list: Order[]) { this.orders = []; this.base = this.good; for (const o of list) this.accept(o); this.even = false; }

  // ------------------------------------------------------------ one step
  step(dt = 1) {
    const { stations } = this.plant, stopped = this.cal.inStop(this.t);
    for (let i = this.deliveries.length - 1; i >= 0; i--) if (this.deliveries[i].at <= this.t) {
      const [d] = this.deliveries.splice(i, 1);
      this.stock[d.part] = (this.stock[d.part] ?? 0) + 1;
      this.note("part", `Delivered: ${d.part}`);
    }
    if (this.raw <= 0 && this.t >= this.rawAt) { this.raw = Infinity; this.note("info", "The material truck is here"); }
    this.work(dt, stopped);
    if (!stopped) this.grow(dt);
    const made = stopped ? 0 : this.even && this.raw === Infinity ? this.rate * dt : this.flow(dt, stations.length);
    if (!stopped) {
      let bad = 0;
      for (const w of this.wear) if (w) { const x = MODES[w.mode].scrap; if (x) bad = Math.max(bad, x * w.d * w.d); }
      const good = made * (1 - bad), due = this.rate * dt;
      this.good += good; this.scrap += made * bad; this.plan += due;
      this.money.lost += Math.max(0, due - good) * this.plant.pack.money.marginPerUnit;
      if (made < due * 0.1) this.stopMin += dt;
    }
    this.ship(dt);
    this.t += dt;
  }
  run(until: number, dt = 5) { while (this.t < until) this.step(Math.min(this.calm(dt), until - this.t)); return this; }
  /** A step that is as long as nothing can happen in it: the line runs evenly, nothing wears, nothing arrives, no stop and no
   *  due date comes. Most of a trial run is like that, and the agents try hundreds of runs for one plan. */
  private calm(dt: number): number {
    if (!this.even || this.raw !== Infinity) return dt;
    let far = this.cal.free[this.cal.minute(this.t)] - (this.t % 1);
    if (far <= dt || this.wear.some(Boolean) || this.jobs.some((j) => j.state !== "done" && j.state !== "cancelled") || this.away.size) return dt;
    for (const o of this.orders) if (o.done === null) { far = Math.min(far, Math.max(dt, (o.until - this.good) / this.rate)); if (this.t < o.due) { far = Math.min(far, o.due - this.t); break; } }        // sorted by due date: the later ones come later in every way
    for (const d of this.deliveries) far = Math.min(far, d.at - this.t);
    return Math.max(dt, Math.floor(far));
  }

  /** Units that leave the line in `dt` minutes. Last station first: a unit leaves before the next one comes in. */
  private flow(dt: number, n: number) {
    const { stations } = this.plant, parts = Math.max(1, Math.ceil(dt / this.beat)), bit = dt / parts, caps: number[] = [], outs: number[] = [];
    for (let i = 0; i < n; i++) { const s = stations[i], out = this.running(i); outs.push(out); caps.push((60 / s.cycleSec) * bit * (out > 0 ? this.speed[i] * out : this.backup[i] ? s.backup!.rate : 0)); }
    let made = 0, moved = 0;
    for (let k = 0; k < parts; k++) {
      moved = 0;
      for (let i = n - 1; i >= 0; i--) {
        const s = stations[i], cap = caps[i], have = i ? this.buf[i - 1] : this.raw, room = i === n - 1 ? Infinity : s.buffer - this.buf[i], q = Math.max(0, Math.min(cap, have, room));
        this.idle[i] = cap > 0 && q < cap * 0.2 ? this.idle[i] + bit : 0;
        if (i) this.buf[i - 1] -= q; else this.raw -= q;
        if (i < n - 1) this.buf[i] += q; else made += q;
        if (outs[i] <= 0 && q > 0) this.money.backup += q * s.backup!.costPerUnit;
        moved = Math.max(moved, Math.abs(q - this.rate * bit));
      }
    }
    this.even = moved < 1e-9 && outs.every((x) => x > 0);
    return made;
  }
  /** Share of the nominal output a station can give with the machines that run. */
  /** Nothing to do, or nowhere to put it. */
  waits(i: number) { return this.idle[i] > 3; }
  running(i: number) {
    const s = this.plant.stations[i];
    let off = this.down[i] >= 0 ? 1 : 0;
    for (const j of this.jobs) if ((j.state === "locking" || j.state === "working" || j.state === "clearing") && this.plant.comps[j.comp].station === i && this.down[i] !== j.comp) off++;
    return Math.max(0, Math.min(1, (s.units - off) / s.need));
  }
  protected grow(dt: number) {
    for (let c = 0; c < this.wear.length; c++) {
      const w = this.wear[c];
      if (!w) continue;
      const i = this.plant.comps[c].station;
      if (this.down[i] >= 0 || this.jobs.some((j) => j.comp === c && j.state !== "planned" && j.state !== "done" && j.state !== "cancelled")) continue;       // stands still
      w.d *= Math.exp(w.k * dt * this.speed[i] ** MODES[w.mode].stress + w.jitter * Math.sqrt(dt) * this.rng.normal());
      if (w.d < 1) continue;
      w.d = 1; this.down[i] = c; this.failures++; this.even = false;
      this.note("stop", `${this.plant.stations[i].name}: ${this.plant.comps[c].name} failed`, c);
      const j = this.jobs.find((x) => x.comp === c && x.state === "planned") ?? this.schedule(c, w.mode, this.t, null);
      j.kind = "breakdown"; j.mode = w.mode; j.at = this.t; j.who = null; j.minutes = MODES[w.mode].minutes * BREAKDOWN_TIME;
      const part = this.plant.comps[c].spare;
      if (this.partAt(part, j) > this.t + this.plant.spares[part].expressHours * 60) this.buy(part, true);
    }
  }
  protected work(dt: number, stopped: boolean) {
    const { money } = this.plant.pack;
    for (const j of this.jobs) {
      if (j.state === "done" || j.state === "cancelled") continue;
      const c = this.plant.comps[j.comp];
      if (j.state === "planned") {
        if (this.t < j.at || (this.stock[c.spare] ?? 0) < 1) continue;
        const skill = MODES[j.mode].skill, free = this.people(skill), pick = free.find((x) => x.p.id === j.who) ?? free[0];
        if (!pick) continue;                                                    // everybody is busy or away
        if (!pick.duty && j.kind === "planned" && j.who !== pick.p.id && !stopped && this.t < j.at + 240) continue;     // a planned job waits for the shift
        this.stock[c.spare]--;
        j.who = pick.p.id; j.state = "locking"; this.even = false; j.left = (j.locked ? LOCK_MIN : 0) + (pick.duty ? 0 : ARRIVE_MIN);
        const spare = this.plant.spares[c.spare], hours = (j.minutes + LOCK_MIN + CLEAR_MIN) / 60;
        this.money.parts += spare.price * (j.kind === "breakdown" ? BREAKDOWN_PARTS : 1);
        this.money.labour += hours * money.labourPerHour * (pick.duty ? 1 : 1.5) + (pick.duty ? 0 : money.callOut ?? 0);
        this.note("job", `${pick.p.name} ${pick.duty ? "locks out" : "is called in for"} ${this.plant.stations[c.station].name}`, j.comp);
        continue;
      }
      j.left -= dt;
      if (j.left > 0) continue;
      if (j.state === "locking") { j.state = "working"; j.left += j.minutes; }
      else if (j.state === "working") {
        const w = this.wear[j.comp];
        j.finding = w ? "confirmed" : "nothing"; if (!w) this.wasted++;
        this.wear[j.comp] = null; j.state = "clearing"; j.left += CLEAR_MIN;
      } else {
        j.state = "done"; this.even = false;
        if (this.down[c.station] === j.comp) this.down[c.station] = -1;
        this.note("job", `${c.name} replaced, ${j.finding === "confirmed" ? "the worn part confirms it" : "the old part was fine"}`, j.comp);
      }
    }
  }
  private ship(dt: number) {
    for (const o of this.orders) {
      if (o.done !== null) continue;
      if (this.good >= o.until) { o.done = this.t; this.note("order", `${o.id} complete${o.late ? `, ${Math.round(o.late)} min late` : ", on time"}`); continue; }
      if (this.t < o.due) break;                         // sorted by due date and filled one after the other: neither done nor late are the later ones. A company has thousands
      if (!o.late) this.note("order", `${o.id} is late`);
      o.late += dt; this.money.late += ((o.latePerHour ?? 0) / 60) * dt;
    }
  }
}
