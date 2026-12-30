// One run of the game: a plant, a scenario that disturbs it, the agents (or not), and the people who decide. Every way to
// intervene goes through here, so a player, the autopilot and the comparison runs have exactly the same powers.
import { Agents, type Case, type Option, type Wish } from "./agents";
import { LIBRARY, MODES, TOOL, mayUse, type Tool, low } from "./library";
import type { Order, Plant } from "./pack";
import { Sensors, type Observation, type Readings } from "./sensors";
import { isStranger } from "./strangers";
import { RoughSensors, RoughWorld, type Rough } from "./truth";
import { D0, World, type Job } from "./world";

export type Happening =
  | { at: number; do: "wear"; comp: string; mode?: string; hours?: number }              // a component starts to fail
  | { at: number; do: "creep"; tag: string; perHour: number }                             // a sensor starts to lie
  | { at: number; do: "supplier"; hours: number }                                         // every purchase takes longer
  | { at: number; do: "truck"; units: number; hours: number }                             // raw material for `units` left, the truck is late
  | { at: number; do: "rush"; order: Order }
  | { at: number; do: "away"; who: string; hours: number }
  | { at: number; do: "shelf"; part: string; stock: number };
/** `rough`: the plant does not keep to the library of the agents, see truth.ts. */
export interface Scenario { id: string; title: string; story: string; lesson: string; plant: string; hours: number; seed: number; happenings: Happening[]; rough?: Rough }
export interface Task { id: number; who: string; comp: number; tool: Tool; left: number; caseId: number | null }

/** How far gone a part is, as a person says it: begun, half, nearly through. */
export const byEye = (d: number) => (d < 0.25 ? 0.15 : d < 0.6 ? 0.4 : 0.8);

export class Session {
  readonly world: World; readonly sensors: Readings; readonly agents: Agents | null;
  tasks: Task[] = [];                                    // checks people are doing right now
  safety: { t: number; text: string; points: number }[] = [];      // rules that were broken
  checks = 0;
  /** What a player wrote in the report of a job, when it is not left to the simulation. `other`: another cause than expected. */
  readonly reports = new Map<number, { worn: boolean; other: string }>();
  private bench = new Map<number, { mode: string; worn: number }>();              // what really was wrong with the parts that are out now
  private slowed = new Map<number, Case>();              // stations that run slower because a plan asks for it
  readonly end: number;
  private queue: Happening[]; private known = new Set<number>(); private broken = 0; private seq = 1;

  constructor(readonly plant: Plant, readonly scenario: Scenario, withAgents = true) {
    this.world = scenario.rough ? new RoughWorld(plant, scenario.seed, scenario.rough) : new World(plant, scenario.seed);
    this.sensors = scenario.rough ? new RoughSensors(this.world, scenario.seed, scenario.rough) : new Sensors(this.world, scenario.seed);
    this.agents = withAgents ? new Agents(this.observe()) : null;
    this.queue = [...scenario.happenings].sort((a, b) => a.at - b.at);
    this.end = scenario.hours * 60;
  }
  get t() { return this.world.t; }
  get over() { return this.world.t >= this.end; }
  observe(): Observation { return this.sensors.observe(); }
  comp(key: string) { return this.plant.comps.findIndex((c) => c.key === key); }

  /** Let the agents finish their plan, a few milliseconds at a time (pages only: see Agents.patient). */
  think(ms = 6) { this.agents?.think(ms); if (!this.agents?.busy) this.wishes.splice(0).forEach((x) => this.allow(x)); }        // all plans first: else a slow device orders a spare before the next plan is made, a fast one after it
  private wishes: Wish[] = [];

  /** One minute. While the agents plan, the clock stands still. */
  step() {
    if (this.over || this.agents?.busy) return;
    const w = this.world;
    while (this.queue.length && this.queue[0].at <= w.t) this.happen(this.queue.shift()!);
    for (const j of w.jobs) if (j.state === "working" && w.wear[j.comp]) this.bench.set(j.id, { mode: w.wear[j.comp]!.mode, worn: byEye(w.wear[j.comp]!.d) });
    w.step(1);
    for (const k of [...this.tasks]) if (--k.left <= 0) this.finish(k);
    for (const j of w.jobs) if (j.state === "done" && !this.known.has(j.id)) { this.known.add(j.id); this.finished(j); }
    for (const [station, c] of this.slowed) {               // full speed again once the work has begun or the reason is gone
      const j = this.jobOf(c);
      if (c.state === "closed" || !j || j.state !== "planned") { w.setSpeed(station, 1); this.slowed.delete(station); }
    }
    if (w.failures > this.broken) { this.broken = w.failures; w.down.forEach((c) => { if (c >= 0) this.agents?.failed(this.observe(), c); }); }
    if (this.sensors.update() && this.agents) { this.wishes = this.agents.tick(this.observe()); if (!this.agents.busy) this.think(0); }
  }
  run(minutes: number, each?: () => void) { for (let i = 0; i < minutes && !this.over; i++) { this.step(); each?.(); } return this; }

  happen(h: Happening) {
    const w = this.world;
    if (h.do === "wear") {
      const c = this.comp(h.comp), modes = LIBRARY[this.plant.comps[c].type].modes, m = MODES[h.mode ?? modes[0].code];
      if (!w.wear[c]) w.damage(c, h.mode ?? modes[0].code, h.hours ?? ((m.hours[0] + m.hours[1]) / 2) * this.plant.life, D0);
    } else if (h.do === "creep") this.sensors.creep[this.plant.signals.findIndex((s) => s.tag === h.tag)] = h.perHour;
    else if (h.do === "supplier") { w.supplierDelay += h.hours; for (const d of w.deliveries) d.at += h.hours * 60; w.note("part", `The supplier is ${h.hours} hours behind: every delivery moves`); }
    else if (h.do === "truck") { w.raw = h.units; w.rawAt = w.t + h.hours * 60; w.note("warn", `The material truck is ${h.hours} hours late`); }
    else if (h.do === "rush") { w.accept({ ...h.order, dueHour: w.t / 60 + h.order.dueHour }); w.note("order", `Rush order ${h.order.id}: ${h.order.units} for ${h.order.customer}`); }
    else if (h.do === "away") { w.away.set(h.who, [w.t, w.t + h.hours * 60]); w.note("warn", `${this.name(h.who)} is away for ${h.hours} hours`); }
    else { w.stock[h.part] = h.stock; w.note("part", `Stock count: ${h.stock} × ${h.part} on the shelf`); }
  }
  name(id: string) { return this.plant.pack.crew.find((p) => p.id === id)?.name ?? id; }

  /** Agents may only do what their record has earned. */
  private allow(x: Wish) {
    const level = this.agents!.ledger.level(this.agents!.settings.ceiling), w = this.world, st = this.plant.stations[x.station];
    if (x.do === "cause") w.recause(x.comp, x.mode);
    else if (x.do === "hold") { const j = w.jobs.find((k) => k.comp === x.comp && k.state === "planned"); if (j) w.cancel(j); }
    else if (x.do === "buy" && level >= 2) {
      const part = this.plant.comps[x.comp].spare;
      if (w.partFor(x.comp) === Infinity) { w.buy(part, x.express); this.agents!.log.push({ t: w.t, agent: "Planner", station: x.station, text: `Ordered the ${part} without asking: the record allows it.` }); }
    } else if (x.do === "slow" && level >= 3 && w.speed[x.station] > x.speed) {
      w.setSpeed(x.station, x.speed); this.agents!.log.push({ t: w.t, agent: "Planner", station: x.station, text: `Slowed the ${low(st.name)} to ${Math.round(x.speed * 100)} % without asking: it can be undone.` });
    }
  }

  // ------------------------------------------------------------ people decide
  jobOf(c: Case): Job | undefined { const comp = c.suspects[0]?.comp; return this.world.jobs.find((j) => j.comp === comp && j.state !== "done" && j.state !== "cancelled"); }
  /** Yes to a plan: buy, book the person and the time, set the speed. False: it cannot be carried out any more, and the agents think again. */
  approve(c: Case, x: Option, who = "The lead"): boolean {
    const w = this.world, f = c.forecast!, part = this.plant.comps[f.comp].spare, j = this.jobOf(c);
    if (j && j.state !== "planned") return false;                                  // somebody is at the machine already
    if ((x.buy === "stock" || x.buy === "ordered") && w.partFor(f.comp) > Math.max(this.t, x.start)) { this.agents!.taken(this.observe(), c); return false; }      // two worn parts, one spare
    if ((x.buy === "normal" || x.buy === "express") && w.partFor(f.comp) > x.eta + 30) w.buy(part, x.buy === "express");
    w.schedule(f.comp, f.mode, Math.max(this.t, x.start), x.who?.id ?? null);
    w.setSpeed(c.station, x.speed); w.setBackup(c.station, x.backup);
    if (x.speed < 1) this.slowed.set(c.station, c); else this.slowed.delete(c.station);
    this.agents!.approved(this.observe(), c, x, who); return true;
  }
  decline(c: Case, why: string, who = "The lead") { this.agents!.declined(this.observe(), c, why, who); }
  /** Sends somebody to a running machine with a tool. False: on the way already, or it takes an electrician. */
  send(who: string, comp: number, tool: Tool, caseId: number | null = null) {
    const p = this.plant.pack.crew.find((x) => x.id === who); if (p && !mayUse(p, tool)) return false;
    if (this.tasks.some((k) => k.who === who || (k.comp === comp && k.tool === tool))) return false;
    this.tasks.push({ id: this.seq++, who, comp, tool, left: TOOL[tool].minutes + 5, caseId });
    this.world.money.labour += ((TOOL[tool].minutes + 5) / 60) * this.plant.pack.money.labourPerHour;
    return true;
  }
  private finish(k: Task) {
    this.tasks = this.tasks.filter((x) => x !== k); this.checks++;
    if (this.looks(k)) return;
    const positive = this.sensors.probe(k.comp, k.tool), c = this.agents?.open().find((x) => x.id === k.caseId);
    if (c) this.agents!.answered(this.observe(), c, { comp: k.comp, tool: k.tool, positive, t: this.t }, this.name(k.who));
    this.result = { t: this.t, comp: k.comp, tool: k.tool, positive };
  }
  /** An open question: a person looks at the whole station without a hint, and says what it is. */
  private looks(k: Task): boolean {
    const c = this.agents?.open().find((x) => x.id === k.caseId && x.ask?.open), w = this.world;
    if (!c) return false;
    const at = this.plant.stations[c.station].comps.filter((x) => w.wear[x]).sort((a, b) => w.wear[b]!.d - w.wear[a]!.d)[0], wear = at === undefined ? null : w.wear[at]!, who = this.name(k.who), found = !!wear && wear.d > 0.05;
    this.result = { t: this.t, comp: at ?? k.comp, tool: k.tool, positive: found };
    const changed = !found && this.sensors.changed?.(c.station);
    if (changed) this.agents!.settled(this.observe(), c, changed, who);
    else if (found && isStranger(wear.mode)) this.agents!.explained(this.observe(), c, at, MODES[wear.mode].name, byEye(wear.d), who);
    else this.agents!.answered(this.observe(), c, { comp: at ?? k.comp, tool: found ? MODES[wear.mode].tool : "look", positive: found, t: this.t }, who);
    return true;
  }
  result: { t: number; comp: number; tool: Tool; positive: boolean } | null = null;
  /** A new sensor: fifteen minutes, the machine keeps running. */
  changeSensor(c: Case, signal: number, who: string) {
    const real = this.sensors.creep[signal] !== 0;
    this.sensors.replace(signal); this.world.money.labour += 0.25 * this.plant.pack.money.labourPerHour; this.world.money.parts += 60;
    this.agents!.sensorFixed(this.observe(), c, signal, real, this.name(who));
  }
  private finished(j: Job) {
    if (this.result?.comp === j.comp) this.result = null;                          // what was measured there has gone with the old part
    if (this.plant.stations[this.plant.comps[j.comp].station].backup) this.world.setBackup(this.plant.comps[j.comp].station, false);
    if (j.kind !== "planned") return;
    const r = this.reports.get(j.id), real = this.bench.get(j.id), who = this.name(j.who ?? "");
    this.agents?.found(this.observe(), j.comp, r ? r.worn : j.finding === "confirmed", who, r ? r.other : isStranger(real?.mode) && !j.mode.startsWith("OWN") ? MODES[real!.mode].name : "", real?.worn);
  }
}
