// The agents on a real plant. The same agents as in the simulation, the same powers for people, another source: readings come
// from telemetry (feed.ts), and a shadow of the plant follows it for planning. The shadow has no wear of its own: what is worn
// is only what the agents believe, and what is broken is only what a person or the controller says. It runs in the night watch
// on the server (brain.ts); browsers hold a mirror of it (state.ts).
import { Agents, type Case, type Option, type Wish } from "../agents";
import { MONTH } from "../agents/forecaster";
import { scatter } from "../agents/watcher";
import type { Level } from "../agents/ledger";
import { MODES, TOOL, low, type Measure, type Tool } from "../library";
import { shelve, type Order, type Person, type Plant, type Spare } from "../pack";
import { door, normalOf, SAMPLE, type Observation, type Readings } from "../sensors";
import type { Task } from "../session";
import { World, type Job } from "../world";
import { Feed, type Slot, type Telemetry } from "./feed";

const LEARN = 72, AGAIN = 24;                            // readings of the normal (six hours of work); of a new part (two hours)
const BETTER = [288, 864, 2016];                         // readings after which the normal is worked out again: a day of work, three days, a week
const BLIND = 1e3;                                       // scatter of a signal that says nothing yet
/** Readings that are kept: a week, and more where wear takes weeks. */
export const keep = (p: Plant) => Math.min(MONTH, Math.max(2016, 288 * p.life + 72));
/** How far a healthy machine may lie from the value in the plant file (logarithmic). Further away its state is not believed to be
 *  its normal: it may be worn already when the agents come. A person can say that it is fine (act "normal"). */
const TOLERANCE: Record<Measure, number> = { vibration: 0.2, temperature: 0.08, current: 0.1, cycle: 0.04, pressure: 0.1, flow: 0.1, particles: 0.3 };
const WARM = 240;                                        // minutes after a stop until a temperature counts again at the latest

/** Follows the plant: what runs, what is made. Repairs, deliveries and breakdowns are told by people. Its copies are ordinary
 *  worlds in which work goes on by the clock: the agents plan in them. */
export class Shadow extends World {
  halt = this.plant.stations.map(() => false);           // stands still and nobody has said why
  follow(s: Slot) {
    const n = this.plant.stations.length, before = this.buf.slice(), good = this.good;
    if (Number.isNaN(this.t) || Math.abs(s.t - this.t) > 1440) this.t = s.t - SAMPLE;                       // the first word, or a day without one: not worth working out
    s.ran.forEach((v, i) => {
      const work = this.jobs.some((j) => j.state === "working" && this.plant.comps[j.comp].station === i);
      this.halt[i] = v === 0 && !work && this.down[i] < 0; if (v > 0 && v !== this.speed[i]) this.setSpeed(i, v);
    });
    for (const d of this.deliveries) d.at = Math.max(d.at, s.t + 30);                                       // promised, not yet here: any moment now
    while (this.t < s.t) this.step(Math.min(1, s.t - this.t));
    if (s.made[n - 1] !== null) this.good = good + s.made[n - 1]!;                                          // a counter knows better than a calculation
    for (let i = 0; i < n - 1; i++) if (s.made[i] !== null && s.made[i + 1] !== null) this.buf[i] = Math.max(0, Math.min(this.plant.stations[i].buffer, before[i] + s.made[i]! - s.made[i + 1]!));
  }
  running(i: number) { return this.halt?.[i] ? 0 : super.running(i); }
  waits(i: number) { return !!this.halt?.[i] || super.waits(i); }
  protected work() { /* people work, not the clock */ }
}

export type LiveAct =
  | { do: "approve"; case: number; option: string } | { do: "decline"; case: number; why: string }
  | { do: "send"; case: number | null; who: string; comp: number; tool: Tool } | { do: "answer"; task: number; positive: boolean }
  | { do: "explain"; task: number; comp: number; name: string; worn: number } | { do: "settle"; task: number; what: string }      // answers to an open question: this is broken; nothing is, but this has changed
  | { do: "start"; job: number } | { do: "finish"; job: number; worn: boolean; other: string; far: number }      // locked out and at work; done. far: how far gone the old part was
  | { do: "sensor"; case: number; bad: boolean } | { do: "normal"; signal: number }
  | { do: "arrived"; part: string } | { do: "broke"; station: number; comp: number }
  | { do: "risk"; value: number } | { do: "ceiling"; value: Level }
  | { do: "import"; anchor: number; spares?: Spare[]; orders?: Order[]; crew?: Person[] };        // the lists of the company (erp.ts), hours counted from the wall clock time `anchor`
/** A work order for the maintenance system of the company (roottwin/enterprise/outbox.py). */
export interface WorkOrder { key: string; approvedBy: string; title: string; text: string; station: string; part: string; start: string; end: string; minutes: number; person: string; asset?: string; priority: 1 | 2 | 3; down: boolean }
/** What the outside has to do. Nothing of it touches a machine without a person. */
export type Out = { do: "speed"; station: string; speed: number } | { do: "order"; part: string; express: boolean; hours: number } | { do: "work"; order: WorkOrder } | { do: "hold"; job: number; station: string; part: string } | { do: "cause"; job: number; cause: string };

class Signals implements Readings {
  times: number[] = []; r: number[][]; x: number[][]; ran: number[][]; mean: number[]; sd: number[]; phi: number[]; creep: number[] = [];
  hall: number[] = []; product: string[] = [];
  constructor(p: Plant, readonly observe: () => Observation) { const n = p.signals.length; this.r = p.signals.map(() => []); this.x = p.signals.map(() => []); this.ran = p.stations.map(() => []); this.mean = Array(n).fill(0); this.sd = Array(n).fill(BLIND); this.phi = Array(n).fill(0); }
  update() { return false; } replace() { /* a person changes it */ } probe() { return false; }
}

export class LiveSession {
  readonly feed: Feed; readonly world: Shadow; readonly sensors: Signals; readonly agents: Agents;
  /** Readings of the normal so far, per signal. */
  learned: number[];
  /** Per signal: readings since its normal was learned, how often that was refined, and from how many readings it comes. */
  fresh: number[]; stage: number[]; known: number[];
  /** Signals that did not start at the usual value: what they showed. */
  odd = new Map<number, number>();
  tasks: Task[] = []; result: { t: number; comp: number; tool: Tool; positive: boolean } | null = null; checks = 0; readonly safety: { t: number; text: string; points: number }[] = [];
  out: Out[] = []; readonly end = Infinity; readonly over = false;
  hallNormal = 22; productNormal = "";
  /** What has replaced the plant file since: people and spares from the lists of the company. */
  company: { spares: Spare[] | null; crew: Person[] | null; from: string } = { spares: null, crew: null, from: "" };
  /** Counts how often past readings were changed: a browser then needs the whole picture, not only the new rows. */
  rewritten = 0;
  private queue: ({ slot: Slot } | { act: LiveAct; who: string; done: (why: string | null) => void })[] = []; private wishes: Wish[] = [];
  private seq = 1; private slowed = new Map<number, Case>(); private still: number[]; private cold = new Map<number, number>(); private old = new Map<number, number>();
  constructor(readonly plant: Plant, readonly learn = LEARN) {
    this.feed = new Feed(plant); this.world = new Shadow(plant, 1); this.world.t = NaN;
    const names = new Map<string, string>(), { clock } = this.feed;
    this.world.cal.day = (d) => {                          // "Thu" within a week, "14 Jan" beyond it
      if (Number.isNaN(clock.epoch + d)) return "";
      const near = !(Math.abs(d - (this.world.t + plant.start) / 1440 + 0.5) > 6), key = `${near}${d}`;
      if (!names.has(key)) names.set(key, new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...(near ? { weekday: "short" } : { day: "numeric", month: "short" }) }).format(clock.epoch + (d * 1440 - plant.start + 720) * 60_000));
      return names.get(key)!;
    };
    this.sensors = new Signals(plant, () => this.observe()); this.learned = plant.signals.map(() => 0); this.fresh = plant.signals.map(() => 0); this.stage = plant.signals.map(() => 0); this.known = plant.signals.map(() => LEARN); this.still = plant.stations.map(() => 0);
    this.agents = new Agents(this.observe()); this.agents.patient = true;
  }
  get t() { return this.world.t; }
  comp(key: string) { return this.plant.comps.findIndex((c) => c.key === key); }
  name(id: string) { return this.plant.pack.crew.find((p) => p.id === id)?.name ?? id; }
  jobOf(c: Case): Job | undefined { const comp = c.suspects[0]?.comp; return this.world.jobs.find((j) => j.comp === comp && j.state !== "done" && j.state !== "cancelled"); }
  /** Has the agent team seen enough of this station to say anything? */
  ready(station: number) { return this.plant.signals.every((s, j) => s.station !== station || s.virtual || this.learned[j] >= this.learn || !this.sensors.r[j].some((v) => !Number.isNaN(v))); }

  /** The door for the agents. Nothing in it moves while they think: they plan on a copy of the shadow. */
  observe(): Observation {
    const s = this.sensors, w = this.world.copy(0), blind = (j: number) => this.learned[j] < this.learn || this.feed.lost(this.plant.signals[j].station);
    w.jobs = this.world.jobs;
    return door(w, { times: s.times, r: s.r, ran: s.ran, mean: s.mean, phi: s.phi, sd: s.sd.map((v, j) => (blind(j) ? BLIND : v)) }, { hall: { now: s.hall, normal: this.hallNormal, felt: !this.plant.pack.ambient }, product: { now: s.product, normal: this.productNormal }, known: this.known });
  }

  /** A message from the plant, an act of a person. Both wait in one line: the next one is taken when the agents have finished thinking about the last. */
  tell(station: string, m: Telemetry) { for (const slot of this.feed.push(station, m)) this.queue.push({ slot }); }
  /** Null: done. A sentence: why not. */
  act(a: LiveAct, who: string): Promise<string | null> { return new Promise((done) => this.queue.push({ act: a, who, done })); }
  /** Works for about `ms` milliseconds. True while there is more to do. */
  pump(ms = 20): boolean {
    const until = performance.now() + ms;
    do {
      if (this.agents.busy) { this.agents.think(Math.max(1, until - performance.now())); if (!this.agents.busy) this.allow(); continue; }
      const x = this.queue.shift();
      if (!x) return false;
      if ("slot" in x) this.read(x.slot); else x.done(this.perform(x.act, x.who));
    } while (performance.now() < until);
    return this.queue.length > 0 || this.agents.busy;
  }

  // ------------------------------------------------------------ the plant speaks
  private read(n: Slot) {
    const w = this.world, s = this.sensors;
    w.follow(n);
    this.warmUp(n);
    s.hall.push(this.plant.pack.ambient ? n.hall : 22 + this.felt(n)); s.product.push(n.product);
    s.times.push(n.t); n.r.forEach((v, j) => { s.r[j].push(v); s.x[j].push(n.x[j]); }); n.ran.forEach((v, i) => s.ran[i].push(v));
    if (s.times.length > keep(this.plant)) for (const a of [s.times, s.hall, s.product, ...s.r, ...s.x, ...s.ran]) a.shift();
    n.r.forEach((v, j) => { if (!Number.isNaN(v) && this.learned[j] < this.learn && (this.old.has(j) || n.product === (this.productNormal ||= n.product)) && ++this.learned[j] === this.learn) this.settle(j); else if (!Number.isNaN(v) && this.learned[j] >= this.learn) this.refine(j); });
    for (const [st, c] of this.slowed) { const j = this.jobOf(c); if (c.state === "closed" || !j || j.state !== "planned") { this.setSpeed(st, 1); this.slowed.delete(st); } }
    n.ran.forEach((v, i) => { this.still[i] = v === 0 && w.halt[i] && n.heard[i] && !w.cal.inStop(n.t - 1) ? this.still[i] + 1 : 0; });
    const odd = this.unexplained; if (odd >= 0 && this.still[odd] === 3) this.stopped(odd);
    if (n.heard.some(Boolean)) { this.wishes = this.agents.tick(this.observe()); if (!this.agents.busy) this.allow(); }
  }
  /** Without a thermometer in the hall: what all housings have in common is the hall, not a fault. In °C against the time of learning. */
  private felt(n: Slot) {
    const d = this.plant.signals.map((g, j) => ({ g, j })).filter(({ g, j }) => g.measure === "temperature" && !Number.isNaN(n.r[j]) && this.learned[j] >= this.learn && !this.cold.has(j)).map(({ j }) => n.x[j] - n.x[j] * Math.exp(this.sensors.mean[j] - n.r[j])).sort((a, b) => a - b);
    return d.length >= 3 ? d[Math.floor(d.length / 2)] : d.length === 2 && d[0] * d[1] > 0 ? (Math.abs(d[0]) < Math.abs(d[1]) ? d[0] : d[1]) : 0;
  }
  /** After a stop a temperature counts again when it has reached its normal, or after four hours. A machine that overheats gets there sooner, so nothing is missed. */
  private warmUp(n: Slot) {
    const { mean, sd } = this.sensors;
    this.plant.signals.forEach((g, j) => {
      if (g.measure !== "temperature") return;
      if (n.ran[g.station] === 0) { this.cold.set(j, Infinity); return; }
      const since = this.cold.get(j); if (since === undefined) return;
      if (since === Infinity) this.cold.set(j, n.t);
      if ((this.learned[j] < this.learn && !this.old.has(j) && n.t - this.cold.get(j)! > 60) || n.t - this.cold.get(j)! > WARM || (this.learned[j] >= this.learn && n.r[j] >= mean[j] - sd[j])) this.cold.delete(j); else n.r[j] = NaN;
    });
  }
  /** The normal of one signal is known. After a swap it stays near the old one, with the old scatter. */
  private settle(j: number) {
    const s = this.sensors, before = this.old.get(j), a = s.r[j].filter((v) => !Number.isNaN(v)).slice(before === undefined ? -this.learn : -AGAIN), m = normalOf(a), given = this.plant.pack.signals.find((x) => x.tag === this.plant.signals[j].tag)?.normal !== undefined, tol = TOLERANCE[this.plant.signals[j].measure];
    if (before === undefined) { s.sd[j] = m.sd; s.phi[j] = m.phi; if (this.plant.signals[j].measure === "temperature" && this.plant.pack.ambient) { const h = s.hall.slice(-this.learn).filter((x) => !Number.isNaN(x)); if (h.length) this.hallNormal = h.reduce((p, x) => p + x, 0) / h.length; } }
    const base = before ?? 0;
    s.mean[j] = before !== undefined || given ? Math.max(base - tol, Math.min(base + tol, m.mean)) : m.mean;
    if (s.mean[j] !== m.mean) this.odd.set(j, m.mean); else this.odd.delete(j);
    this.old.delete(j); this.agents.relearned(j); this.fresh[j] = this.stage[j] = 0; this.known[j] = before === undefined ? this.learn : AGAIN;
  }
  /** Six hours say roughly what is normal. A day, three days and a week say it better, above all how much a signal scatters. Then it stays
   *  as it is: a normal that followed for ever would follow the wear. */
  private refine(j: number) {
    const s = this.sensors, n = BETTER[this.stage[j]];
    if (++this.fresh[j] < n || !n || this.agents.open(this.plant.signals[j].station).length) return;
    const m = this.agents.normal(j, n); if (!m) return;
    if (Math.abs(m.mean) < 3 * s.sd[j] * scatter(s.phi[j], this.known[j])) { s.mean[j] += m.mean; this.agents.refined(j, m.mean); this.known[j] = n; }      // further away it is not better known, it has moved
    s.sd[j] = m.sd; s.phi[j] = m.phi; this.stage[j]++;
  }
  /** The station that stands still outside the plan without a known reason, or -1. A line stops as a whole: whoever waits for a
   *  machine that is broken, in repair, or stopped earlier has nothing to explain. */
  get unexplained(): number {
    const w = this.world, known = w.down.some((c) => c >= 0) || w.jobs.some((j) => j.state === "working"), most = Math.max(...this.still);
    if (known || most < 3 || w.cal.inStop(this.t)) return -1;
    const first = this.still.map((_, i) => i).filter((i) => this.still[i] === most);                       // in the same five minutes: the one with an open case
    return first.find((i) => this.agents.open(i).some((c) => c.forecast)) ?? first[0];
  }
  /** If the agents expected it here they know which part; else a person has to say it. */
  private stopped(i: number) { const c = this.agents.open(i).find((x) => x.forecast && x.suspects[0]?.p > 0.6); if (c) this.broke(i, c.forecast!.comp, c.forecast!.mode); }
  private broke(i: number, comp: number, mode: string) {
    const w = this.world, j = w.jobs.find((x) => x.comp === comp && x.state === "planned") ?? w.schedule(comp, mode, w.t, null);
    w.halt[i] = false; w.down[i] = comp; w.failures++;
    j.kind = "breakdown"; j.at = w.t; j.minutes = MODES[mode].minutes * 1.7;
    this.agents.failed(this.observe(), comp);
  }
  /** What the agents would like to do by themselves, if their record allows it. */
  private allow() {
    const level = this.agents.ledger.level(this.agents.settings.ceiling), w = this.world;
    for (const x of this.wishes.splice(0)) {
      if (x.do === "cause") { const j = w.recause(x.comp, x.mode); if (j) this.out.push({ do: "cause", job: j.id, cause: MODES[x.mode].name }); }
      else if (x.do === "hold") { const j = w.jobs.find((k) => k.comp === x.comp && k.state === "planned"); if (j) { w.cancel(j); this.out.push({ do: "hold", job: j.id, station: this.plant.stations[x.station].id, part: this.plant.comps[x.comp].id }); } }
      else if (x.do === "buy" && level >= 2 && w.partFor(x.comp) === Infinity) { this.order(this.plant.comps[x.comp].spare, x.express); this.agents.log.push({ t: w.t, agent: "Planner", station: x.station, text: `Ordered the ${this.plant.comps[x.comp].spare} without asking: the record allows it.` }); }
      else if (x.do === "slow" && level >= 3 && w.speed[x.station] > x.speed) { this.setSpeed(x.station, x.speed); this.agents.log.push({ t: w.t, agent: "Planner", station: x.station, text: `Asked the controller for ${Math.round(x.speed * 100)} % at the ${low(this.plant.stations[x.station].name)}: it can be undone.` }); }
    }
  }
  private setSpeed(station: number, speed: number) { this.feed.asked[station] = speed; this.out.push({ do: "speed", station: this.plant.stations[station].id, speed }); }
  private order(part: string, express: boolean) { const s = this.plant.spares[part]; this.world.buy(part, express); this.out.push({ do: "order", part, express, hours: express ? s.expressHours : s.leadHours }); }

  // ------------------------------------------------------------ people decide and report
  private perform(a: LiveAct, who: string): string | null {
    const w = this.world, { plant } = this, find = (id: number | null) => this.agents.open().find((c) => c.id === id), money = plant.pack.money;
    switch (a.do) {
      case "approve": {
        const c = find(a.case), x = c?.options.find((k) => k.id === a.option);
        if (!c || !x || x.none) return "This plan is no longer on the table.";
        if (c.state === "approved") return "Somebody has approved this case already.";
        this.approve(c, x, who); return null;
      }
      case "decline": { const c = find(a.case); if (!c) return "This case is closed."; this.agents.declined(this.observe(), c, a.why, who); return null; }
      case "send":
        if (this.tasks.some((k) => k.who === a.who || (k.comp === a.comp && k.tool === a.tool))) return "Somebody is on the way already.";
        this.tasks.push({ id: this.seq++, who: a.who, comp: a.comp, tool: a.tool, left: TOOL[a.tool].minutes + 5, caseId: a.case }); return null;
      case "answer": case "explain": case "settle": {
        const k = this.tasks.find((x) => x.id === a.task); if (!k) return "This check is done already.";
        const c = find(k.caseId), positive = a.do === "explain" || (a.do === "answer" && a.positive), name = this.name(k.who);
        this.tasks = this.tasks.filter((x) => x !== k); this.checks++; w.money.labour += ((TOOL[k.tool].minutes + 5) / 60) * money.labourPerHour; this.result = { t: this.t, comp: a.do === "explain" ? a.comp : k.comp, tool: k.tool, positive };
        if (c && a.do === "settle") this.agents.settled(this.observe(), c, a.what.trim().slice(0, 100) || "something was changed, the machine is fine", name);
        else if (c && a.do === "explain") this.agents.explained(this.observe(), c, a.comp, a.name.trim().slice(0, 60), a.worn, name);
        else if (c) this.agents.answered(this.observe(), c, { comp: k.comp, tool: k.tool, positive, t: this.t }, name);
        return null;
      }
      case "start": {
        const j = w.jobs.find((x) => x.id === a.job), part = j && plant.comps[j.comp].spare, p = plant.pack.crew.find((x) => x.id === who || x.name === who);
        if (!j || !part || j.state !== "planned") return "This work order is not waiting.";
        if (!p?.authorised) return "Only an authorised person of the crew may lock out.";
        if ((w.stock[part] ?? 0) < 1) return `No ${part} on the shelf.`;
        w.stock[part]--; j.who = p.id; j.state = "working"; j.left = j.minutes; w.money.parts += plant.spares[part].price * (j.kind === "breakdown" ? 1.8 : 1); return null;
      }
      case "finish": {
        const j = w.jobs.find((x) => x.id === a.job); if (!j || j.state !== "working") return "This job has not begun.";
        const st = plant.comps[j.comp].station;
        j.finding = a.worn ? "confirmed" : "nothing"; j.state = "done"; if (!a.worn) w.wasted++; if (w.down[st] === j.comp) w.down[st] = -1; w.money.labour += (j.minutes / 60) * money.labourPerHour;
        if (j.kind === "planned") this.agents.found(this.observe(), j.comp, a.worn, this.name(j.who ?? who), a.other, a.far);
        this.rewritten++;
        plant.signals.forEach((s, q) => { if (s.station !== st) return; this.sensors.r[q].fill(NaN); if (this.learned[q] >= this.learn) { this.old.set(q, this.sensors.mean[q]); this.learned[q] = this.learn - AGAIN; } this.agents.relearned(q); });      // the old part must not teach the agents about the new one
        return null;
      }
      case "sensor": { const c = find(a.case); if (!c || c.suspects[0]?.kind !== "sensor") return "This case is closed."; w.money.labour += 0.25 * money.labourPerHour; this.agents.sensorFixed(this.observe(), c, c.suspects[0].signal, a.bad, this.name(who)); return null; }
      case "normal": { const m = this.odd.get(a.signal); if (m === undefined) return "This signal is at its usual value."; this.sensors.mean[a.signal] = m; this.odd.delete(a.signal); this.agents.relearned(a.signal); return null; }
      case "arrived": { const i = w.deliveries.findIndex((d) => d.part === a.part); if (i < 0) return "Nothing of this kind is on the way."; w.deliveries.splice(i, 1); w.stock[a.part] = (w.stock[a.part] ?? 0) + 1; return null; }
      case "broke": { const c = plant.comps[a.comp]; if (!c || c.station !== a.station) return "This part is not at this station."; this.broke(a.station, a.comp, this.agents.open(a.station).find((k) => k.forecast?.comp === a.comp)?.forecast!.mode ?? Object.values(MODES).find((m) => m.type === c.type)!.code); return null; }
      case "risk": this.agents.settings.risk = a.value; for (const x of this.agents.open()) x.plannedAt = -1e9; return null;
      case "ceiling": this.agents.settings.ceiling = a.value; return null;
      case "import": return this.bring(a, who);
    }
  }
  /** Lists of the company take the place of what the plant file assumed. Everything is planned again with them. */
  private bring(a: Extract<LiveAct, { do: "import" }>, who: string): string | null {
    const w = this.world, first = this.feed.clock.at(a.anchor) / 60, num = (...x: unknown[]) => x.every((v) => typeof v === "number" && Number.isFinite(v)), list = <T>(x: T[] | undefined) => (Array.isArray(x) && x.length && x.length <= 500 ? x : null), spares = list(a.spares), orders = list(a.orders), crew = list(a.crew);
    if (!num(first)) return "The plant has not said yet what time it is.";
    if ((a.spares && !spares) || (a.orders && !orders) || (a.crew && !crew) || !(spares || orders || crew)) return "There is nothing in this list, or too much.";
    if (spares?.some((s) => !num(s.stock, s.price, s.leadHours) || s.stock < 0 || !this.plant.comps.some((c) => c.type === s.part)) || orders?.some((o) => !o.id || !num(o.units, o.dueHour) || o.units <= 0) || crew?.some((p) => !p.id || !p.name || !Array.isArray(p.skills) || !p.duty?.every((d) => num(...d)))) return "This list cannot be read.";
    if (crew && !crew.some((p) => p.authorised)) return "Nobody in this list may lock a machine out. Say who may.";
    if (crew) this.company.crew = crew.map(({ id, name, skills, shift, authorised, duty }) => ({ id, name, skills, shift, authorised: !!authorised, duty: duty!.map(([p, q]): [number, number] => [p + first, q + first]) }));
    if (spares) this.company.spares = spares;
    this.company.from = who; this.settleIn();
    if (spares) { w.stock = Object.fromEntries(Object.entries(this.plant.spares).map(([k, s]) => [k, s.stock])); for (const d of w.deliveries) if (!(d.part in this.plant.spares)) d.part = this.plant.comps.find((c) => d.part.startsWith(c.type))?.spare ?? d.part; }
    if (orders) w.reorder(orders.map((o) => ({ ...o, dueHour: o.dueHour + first, latePerHour: o.latePerHour ?? 0 })));
    for (const c of this.agents.open()) if (c.state !== "approved") c.plannedAt = -1e9;
    this.agents.log.push({ t: w.t, agent: "Person", station: 0, text: `${who} brought ${[spares && "the stock", orders && `${orders.length} open orders`, crew && "the shift plan"].filter(Boolean).join(", ")} up to date.` });
    return null;
  }
  /** Puts people and spares of the company into the plant: here, after a restart, and in every browser. */
  settleIn() { const { crew, spares } = this.company; if (crew) this.plant.pack.crew = crew; if (spares) shelve(this.plant, spares); }
  private approve(c: Case, x: Option, who: string) {
    const w = this.world, f = c.forecast!, m = MODES[f.mode], comp = this.plant.comps[f.comp], st = this.plant.stations[comp.station], start = Math.max(this.t, x.start), iso = (t: number) => this.feed.clock.iso(t);
    if ((x.buy === "normal" || x.buy === "express") && w.partFor(f.comp) > x.eta + 30) this.order(comp.spare, x.buy === "express");
    const j = w.schedule(f.comp, f.mode, start, x.who?.id ?? null);
    if (x.speed < 1) { this.setSpeed(c.station, x.speed); this.slowed.set(c.station, c); }
    this.agents.approved(this.observe(), c, x, who);
    this.out.push({ do: "work", order: { key: `${this.plant.pack.id}/${c.id}/${j.id}/${Math.round(start)}`, approvedBy: who, title: `Swap the ${low(comp.name)}, ${low(st.name)}`, station: st.id, part: comp.id, start: iso(start), end: iso(start + m.minutes + 14), minutes: m.minutes + 14, person: x.who?.name ?? "", asset: comp.spec.asset ?? st.asset, priority: f.likely - this.t < 720 ? 1 : f.likely - this.t < 2880 ? 2 : 3, down: w.down[st.index] >= 0,
      text: `${m.name} (${Math.round(c.suspects[0].p * 100)} % sure). Likely to stop ${w.cal.label(f.likely)}, between ${w.cal.label(f.early)} and ${w.cal.label(f.late)}. Lock out first. ${m.steps.map((q, i) => `${i + 1}. ${q}`).join(" ")}` } });
  }
}
