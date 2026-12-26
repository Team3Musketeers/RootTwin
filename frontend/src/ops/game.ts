// The game: a session with a clock, things that call for a decision, hands-on work, and a score at the end. No React and
// no graphics here, so tests can play whole shifts. The player has three roles and may change at any time:
//   plant manager     how much risk, how much freedom for the agents, what is at stake
//   maintenance lead  which plan, when, with whom
//   technician        the check by hand, the lockout, the swap, the honest report
import { passes, type Case, type Option } from "./agents";
import { MODES, TOOL, type Tool, low } from "./library";
import type { Plant } from "./pack";
import { agents, rounds, type Policy } from "./policies";
import { Session, type Scenario } from "./session";
import { Rng, type Job } from "./world";

export type Role = "manager" | "lead" | "technician";
export const ROLE: Record<Role, string> = { manager: "Plant manager", lead: "Maintenance lead", technician: "Technician" };
export type AlertKind = "case" | "ask" | "plan" | "faster" | "job" | "found" | "stop" | "late" | "end";
export interface Alert { t: number; kind: AlertKind; text: string; role: Role; station: number; comp: number | null; caseId: number | null }
export interface Span { station: number; from: number; to: number; kind: "stop" | "repair" | "waiting" }

/** The six steps of a lockout, in the only right order (OSHA 1910.147, (d)). */
export const LOCKOUT = ["Tell the people at the line", "Stop the machine at its panel", "Switch off power, close the valves", "Put on your lock and your tag", "Let out what is left: pressure, springs, raised loads", "Try to start it: nothing may move"];
export interface Work { job: Job; stage: "lock" | "swap" | "report"; done: number; wrong: number; order: number[] }

export const PACE = { slow: 4, normal: 16, fast: 60 };      // plant minutes per second
export interface Score { money: number; uptime: number; service: number; safety: number; total: number; grade: string; cost: number }
export const GRADES: [string, number][] = [["S", 92], ["A", 80], ["B", 66], ["C", 50], ["D", 0]];

export class Game {
  readonly session: Session; readonly plant: Plant;
  pace = 0;                                                // plant minutes per second, 0 = paused
  skipping = false;                                        // running to the next alert
  autopilot = false; handsOn = true; stopOnAlert = true; show = false;                 // show: autopilot, but the work is done before the eyes of the audience
  alerts: Alert[] = []; spans: Span[] = []; work: Work | null = null;
  version = 0;
  private rest = 0; private seen = new Map<number, string>(); private fails = 0; private lates = 0; private jobs = new Map<number, string>(); private open = new Map<number, Span>(); private pilot: Policy = agents(12); private rng: Rng;

  constructor(plant: Plant, readonly scenario: Scenario, o: { autopilot?: boolean; handsOn?: boolean } = {}) {
    this.plant = plant; this.session = new Session(plant, scenario); this.session.agents!.patient = true;
    this.autopilot = o.autopilot ?? false; this.handsOn = o.handsOn ?? true; this.rng = new Rng(scenario.seed + 99);
  }
  get t() { return this.session.t; }
  get over() { return this.session.over; }
  get agents() { return this.session.agents!; }
  get running() { return (this.pace > 0 || this.skipping) && !this.work && !this.over; }

  /** Called every frame with the seconds since the last one; works for at most `budget` ms. True when the page should look again. */
  advance(seconds: number, budget = 7): boolean {
    if (!this.running) return false;
    const until = performance.now() + budget, before = this.alerts.length;
    this.rest = this.skipping ? 1e9 : Math.min(this.rest + seconds * this.pace, 30);
    while (this.rest >= 1 && !this.over && performance.now() < until) {
      if (this.agents.busy) { this.session.think(Math.max(1, until - performance.now())); continue; }
      this.minute(); this.rest--;
      if (this.alerts.length > before && (this.stopOnAlert || this.skipping)) { this.skipping = false; this.rest = 0; if (this.stopOnAlert) this.pace = 0; break; }
      if (!this.running) break;
    }
    if (this.skipping) this.rest = 0;
    if (this.over && !this.alerts.some((a) => a.kind === "end")) { this.alert("end", "The shift is over", "manager", -1, null); this.pace = 0; }
    this.version++;
    return true;
  }
  /** Plays on without a clock until something calls for a decision, or `minutes` have passed (tests, "next event"). */
  jump(minutes = 1e6) {
    const before = this.alerts.length, end = this.t + minutes;
    while (!this.over && this.t < end && this.alerts.length === before && !this.work) { while (this.agents.busy) this.session.think(1e4); this.minute(); }
    this.version++;
    return this.alerts.slice(before);
  }

  private minute() {
    const s = this.session;
    s.step();
    if (this.autopilot) this.pilot(s);
    this.track(); this.notice();
  }
  /** What the timeline shows of the past: stops, repairs, stations that wait. */
  private track() {
    const w = this.session.world;
    this.plant.stations.forEach((_, i) => {
      const kind: Span["kind"] | null = w.cal.inStop(w.t) ? null : w.down[i] >= 0 ? "stop" : w.jobs.some((j) => /ing$/.test(j.state) && this.plant.comps[j.comp].station === i) ? "repair" : w.idle[i] > 3 ? "waiting" : null, cur = this.open.get(i);
      if (cur && cur.kind === kind) { cur.to = w.t; return; }
      this.open.delete(i);
      if (kind) { const x = { station: i, from: w.t - 1, to: w.t, kind }; this.spans.push(x); this.open.set(i, x); }
    });
  }
  private alert(kind: AlertKind, text: string, role: Role, station: number, comp: number | null, caseId: number | null = null) { this.alerts.push({ t: this.t, kind, text, role, station, comp, caseId }); }
  private notice() {
    const w = this.session.world, { comps, stations } = this.plant;
    for (const c of this.agents.cases) {
      const top = c.suspects[0], comp = top?.comp ?? null, key = c.state === "closed" ? "closed" : c.ask ? `?${c.ask.comp}${c.ask.tool}` : c.state === "proposed" && c.options.length ? (c.worse ? "faster" : "plan") : c.state, was = this.seen.get(c.id);
      if (key === was) continue;
      this.seen.set(c.id, key);
      if (was === undefined) this.alert("case", `The agents noticed something at the ${low(stations[c.station].name)}`, "lead", c.station, comp, c.id);
      else if (c.ask && key[0] === "?") this.alert("ask", c.ask.text, "technician", c.station, c.ask.comp, c.id);
      else if (key === "plan") this.alert("plan", `A plan for the ${low(comps[top.comp].name)} waits for your yes`, "lead", c.station, comp, c.id);
      else if (key === "faster") this.alert("faster", `The ${low(comps[top.comp].name)} wears faster than expected`, "lead", c.station, comp, c.id);
    }
    if (w.failures > this.fails) { this.fails = w.failures; w.down.forEach((c, i) => { if (c >= 0) this.alert("stop", `${stations[i].name} stopped: ${low(comps[c].name)} failed`, "lead", i, c); }); }
    const late = w.orders.filter((o) => o.late > 0).length;
    if (late > this.lates) { this.lates = late; const o = [...w.orders].reverse().find((x) => x.late > 0)!; this.alert("late", `${o.id} for ${o.customer} is late`, "manager", -1, null); }
    for (const j of w.jobs) {
      const was = this.jobs.get(j.id);
      if (j.state === was) continue;
      this.jobs.set(j.id, j.state);
      const c = comps[j.comp];
      if (j.state === "locking") { this.alert("job", `Lock out the ${low(stations[c.station].name)} and swap the ${low(c.name)}`, "technician", c.station, j.comp); if (this.handsOn && (this.show || !this.autopilot)) this.work = { job: j, stage: "lock", done: 0, wrong: 0, order: shuffle(LOCKOUT.length, this.rng) }; }
      if (j.state === "done" && was !== undefined) this.alert("found", j.finding === "confirmed" ? `The worn ${low(c.name)} is out, the line runs` : `The old ${low(c.name)} was fine`, "lead", c.station, j.comp);
    }
  }

  // ------------------------------------------------------------ decisions
  approve(c: Case, x: Option) { this.session.approve(c, x, "You"); if (!passes(c.checks) && c.options[0] === x) this.breach("Approved a plan that the Guard refused", 4); this.version++; }
  decline(c: Case, why: string) { this.session.decline(c, why, "You"); this.version++; }
  /** People who could walk to a machine now. */
  hands() { const w = this.session.world; return this.plant.pack.crew.filter((p) => w.cal.onDuty(p, this.t) && !w.isAway(p.id) && !this.session.tasks.some((k) => k.who === p.id) && !w.jobs.some((j) => j.who === p.id && /ing$/.test(j.state))); }
  check(who: string, comp: number, tool: Tool, caseId: number | null) { const ok = this.session.send(who, comp, tool, caseId); this.version++; return ok; }
  setSensor(c: Case, who: string) { this.session.changeSensor(c, c.suspects[0].signal, who); this.version++; }
  breach(text: string, points: number) { this.session.safety.push({ t: this.t, text, points }); }

  /** One step of the lockout. Wrong order: nothing happens but a lost point, as a colleague would stop you. */
  lock(step: number) {
    const w = this.work;
    if (!w || w.stage !== "lock") return false;
    if (step !== w.done) { w.wrong++; this.breach(`Lockout: "${LOCKOUT[step]}" too early`, 2); this.version++; return false; }
    if (++w.done === LOCKOUT.length) w.stage = "swap";
    this.version++;
    return true;
  }
  /** Straight to the machine. Eight minutes faster, and sometimes the last thing somebody does. */
  skipLock(): "lucky" | "hurt" {
    const w = this.work!;
    w.job.locked = false; w.job.left = Math.min(w.job.left, 1); w.stage = "swap";
    const hurt = this.rng.next() < 0.35;
    this.breach("Worked on a machine that was not locked out", 25);
    if (hurt) { w.job.minutes += 60; this.breach("The machine moved: a crushed hand, the line waits for the investigation", 30); }
    this.version++;
    return hurt ? "hurt" : "lucky";
  }
  swapped() { if (this.work?.stage === "swap") { this.work.stage = "report"; this.version++; } }
  /** What really was on the bench: the worn part or a good one. */
  bench(): boolean { return !!this.work && this.session.world.wear[this.work.job.comp] !== null; }
  report(confirmed: boolean) {
    const w = this.work;
    if (!w) return;
    if (confirmed !== this.bench()) this.breach("The report does not match the part on the bench: the agents learn something wrong", 5);
    this.session.reports.set(w.job.id, confirmed);
    this.work = null; this.version++;
  }

  // ------------------------------------------------------------ score
  score(roundsCost: number): Score {
    const w = this.session.world, cost = w.spent(), due = w.orders.filter((o) => o.due <= this.t);
    const money = 40 * Math.max(0, Math.min(1, 1 - cost / Math.max(1000, roundsCost))), uptime = 25 * Math.max(0, Math.min(1, (w.good / Math.max(1, w.plan) - 0.75) / 0.25));
    const service = 20 * (due.length ? due.filter((o) => o.late === 0).length / due.length : 1), safety = Math.max(-40, 15 - this.session.safety.reduce((a, s) => a + s.points, 0));
    const total = Math.max(0, Math.round(money + uptime + service + safety));
    return { money, uptime, service, safety, total, cost, grade: GRADES.find(([, min]) => total >= min)![0] };
  }
}
const shuffle = (n: number, r: Rng) => { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(r.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export interface Rival { name: string; cost: number; gone: number; failures: number; late: number }
/** Output that is missing at the end, in minutes of normal work. */
export const gone = (s: Session) => Math.max(0, s.world.plan - s.world.good) / s.world.rate;
const rival = (name: string, s: Session): Rival => ({ name, cost: s.world.spent(), gone: gone(s), failures: s.world.failures, late: s.world.orders.filter((o) => o.late > 0).length });
/** The same trouble without a player: a good crew without agents, and the agents with a person who just says yes. Works in
 *  small bites, so the page can go on. */
export function* rivals(plant: Plant, sc: Scenario): Generator<void, { rounds: Rival; agents: Rival }, void> {
  const a = new Session(plant, sc, false), pa = rounds(sc.seed);
  while (!a.over) { for (let i = 0; i < 400 && !a.over; i++) { a.step(); pa(a); } yield; }
  const b = new Session(plant, sc), pb = agents();
  b.agents!.patient = true;
  while (!b.over) { if (b.agents!.busy) b.think(8); else for (let i = 0; i < 60 && !b.over && !b.agents!.busy; i++) { b.step(); pb(b); } yield; }
  return { rounds: rival("Good crew, no agents", a), agents: rival("Agents, every plan approved", b) };
}
export const toolFor = (mode: string) => TOOL[MODES[mode].tool].name;
