// One run of the game: a plant, a scenario that disturbs it, the agents (or not), and the people who decide. Every way to
// intervene goes through here, so a player, the autopilot and the comparison runs have exactly the same powers.
import { Agents, type Case, type Option, type Wish } from "./agents";
import { LIBRARY, MODES, TOOL, type PartType, type Tool, low } from "./library";
import type { Order, Plant } from "./pack";
import { Sensors, type Observation } from "./sensors";
import { D0, World, type Job } from "./world";

export type Happening =
  | { at: number; do: "wear"; comp: string; mode?: string; hours?: number }              // a component starts to fail
  | { at: number; do: "creep"; tag: string; perHour: number }                             // a sensor starts to lie
  | { at: number; do: "supplier"; hours: number }                                         // every purchase takes longer
  | { at: number; do: "truck"; units: number; hours: number }                             // raw material for `units` left, the truck is late
  | { at: number; do: "rush"; order: Order }
  | { at: number; do: "away"; who: string; hours: number }
  | { at: number; do: "shelf"; part: PartType; stock: number };
export interface Scenario { id: string; title: string; story: string; lesson: string; plant: string; hours: number; seed: number; happenings: Happening[] }
export interface Task { id: number; who: string; comp: number; tool: Tool; left: number; caseId: number | null }

export class Session {
  readonly world: World; readonly sensors: Sensors; readonly agents: Agents | null;
  tasks: Task[] = [];                                    // checks people are doing right now
  safety: { t: number; text: string; points: number }[] = [];      // rules that were broken
  checks = 0;
  /** What a player wrote in the report of a job, when it is not left to the simulation. */
  readonly reports = new Map<number, boolean>();
  private slowed = new Map<number, Case>();              // stations that run slower because a plan asks for it
  readonly end: number;
  private queue: Happening[]; private known = new Set<number>(); private broken = 0; private seq = 1;

  constructor(readonly plant: Plant, readonly scenario: Scenario, withAgents = true) {
    this.world = new World(plant, scenario.seed); this.sensors = new Sensors(this.world, scenario.seed);
    this.agents = withAgents ? new Agents(this.observe()) : null;
    this.queue = [...scenario.happenings].sort((a, b) => a.at - b.at);
    this.end = scenario.hours * 60;
  }
  get t() { return this.world.t; }
  get over() { return this.world.t >= this.end; }
  observe(): Observation { return this.sensors.observe(); }
  comp(key: string) { return this.plant.comps.findIndex((c) => c.key === key); }

  /** Let the agents finish their plan, a few milliseconds at a time (pages only: see Agents.patient). */
  think(ms = 6) { this.agents?.think(ms); this.wishes.splice(0).forEach((x) => this.allow(x)); }
  private wishes: Wish[] = [];

  /** One minute. While the agents plan, the clock stands still. */
  step() {
    if (this.over || this.agents?.busy) return;
    const w = this.world;
    while (this.queue.length && this.queue[0].at <= w.t) this.happen(this.queue.shift()!);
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
      if (!w.wear[c]) w.damage(c, h.mode ?? modes[0].code, h.hours ?? (m.hours[0] + m.hours[1]) / 2, D0);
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
    if (x.do === "buy" && level >= 2) {
      const part = this.plant.comps[x.comp].type;
      if (w.partAt(part) === Infinity) { w.buy(part, x.express); this.agents!.log.push({ t: w.t, agent: "Planner", station: x.station, text: `Ordered the ${part} without asking: the record allows it.` }); }
    } else if (x.do === "slow" && level >= 3 && w.speed[x.station] > x.speed) {
      w.setSpeed(x.station, x.speed); this.agents!.log.push({ t: w.t, agent: "Planner", station: x.station, text: `Slowed the ${low(st.name)} to ${Math.round(x.speed * 100)} % without asking: it can be undone.` });
    }
  }

  // ------------------------------------------------------------ people decide
  jobOf(c: Case): Job | undefined { const comp = c.suspects[0]?.comp; return this.world.jobs.find((j) => j.comp === comp && j.state !== "done" && j.state !== "cancelled"); }
  /** Yes to a plan: buy, book the person and the time, set the speed. */
  approve(c: Case, x: Option, who = "The lead") {
    const w = this.world, f = c.forecast!, part = this.plant.comps[f.comp].type;
    if ((x.buy === "normal" || x.buy === "express") && w.partAt(part) > x.eta + 30) w.buy(part, x.buy === "express");
    w.schedule(f.comp, f.mode, Math.max(this.t, x.start), x.who?.id ?? null);
    w.setSpeed(c.station, x.speed); w.setBackup(c.station, x.backup);
    if (x.speed < 1) this.slowed.set(c.station, c); else this.slowed.delete(c.station);
    this.agents!.approved(this.observe(), c, x, who);
  }
  decline(c: Case, why: string, who = "The lead") { this.agents!.declined(this.observe(), c, why, who); }
  /** Sends somebody to a running machine with a tool. */
  send(who: string, comp: number, tool: Tool, caseId: number | null = null) {
    if (this.tasks.some((k) => k.who === who || (k.comp === comp && k.tool === tool))) return false;
    this.tasks.push({ id: this.seq++, who, comp, tool, left: TOOL[tool].minutes + 5, caseId });
    this.world.money.labour += ((TOOL[tool].minutes + 5) / 60) * this.plant.pack.money.labourPerHour;
    return true;
  }
  private finish(k: Task) {
    this.tasks = this.tasks.filter((x) => x !== k); this.checks++;
    const positive = this.sensors.probe(k.comp, k.tool), c = this.agents?.open().find((x) => x.id === k.caseId);
    if (c) this.agents!.answered(this.observe(), c, { comp: k.comp, tool: k.tool, positive, t: this.t }, this.name(k.who));
    this.result = { t: this.t, comp: k.comp, tool: k.tool, positive };
  }
  result: { t: number; comp: number; tool: Tool; positive: boolean } | null = null;
  /** A new sensor: fifteen minutes, the machine keeps running. */
  changeSensor(c: Case, signal: number, who: string) {
    const real = this.sensors.creep[signal] !== 0;
    this.sensors.replace(signal); this.world.money.labour += 0.25 * this.plant.pack.money.labourPerHour; this.world.money.parts += 60;
    this.agents!.sensorFixed(this.observe(), c, signal, real, this.name(who));
  }
  private finished(j: Job) {
    if (this.plant.stations[this.plant.comps[j.comp].station].backup) this.world.setBackup(this.plant.comps[j.comp].station, false);
    if (j.kind === "planned") this.agents?.found(this.observe(), j.comp, this.reports.get(j.id) ?? j.finding === "confirmed", this.name(j.who ?? ""));
  }
}
