// The game: a session with a clock, things that call for a decision, hands-on work, and a score at the end. No React and
// no graphics here, so tests can play whole shifts. The player has three roles and may change at any time:
//   plant manager     how much risk, how much freedom for the agents, what is at stake
//   maintenance lead  which plan, when, with whom
//   technician        the check by hand, the lockout, the swap, the honest report
import { passes, type Case, type Option } from "./agents";
import type { Level } from "./agents/ledger";
import { MODES, TOOL, type PartType, type Tool, low } from "./library";
import type { Plant } from "./pack";
import { agents, rounds, type Policy } from "./policies";
import { Session, type Scenario } from "./session";
import { isStranger, type Stranger } from "./strangers";
import { Rng, type Job } from "./world";

export type Role = "manager" | "lead" | "technician";
export const ROLE: Record<Role, string> = { manager: "Plant manager", lead: "Maintenance lead", technician: "Technician" };
export type AlertKind = "case" | "ask" | "plan" | "faster" | "job" | "found" | "stop" | "late" | "end";
export interface Alert { t: number; kind: AlertKind; text: string; role: Role; station: number; comp: number | null; caseId: number | null }
export interface Span { station: number; from: number; to: number; kind: "stop" | "repair" | "waiting" }

/** The six steps of a lockout, in the only right order (OSHA 1910.147, (d)). */
export const LOCKOUT = ["Tell the people at the line", "Stop the machine at its panel", "Switch off power, close the valves", "Put on your lock and your tag", "Let out what is left: pressure, springs, raised loads", "Try to start it: nothing may move"];
export interface Work { job: Job; stage: "lock" | "swap" | "report"; done: number; wrong: number; order: number[]; hurt: boolean }

/** Everything a person can do in a shift, as plain data. Alone it happens at once. Several devices in one room get the same acts
 *  in the same order (shared.ts) and work out the same shift from them, because nothing else can change a game. */
export type Act =
  | { do: "run"; minutes: number }                                                   // the clock, given by one device for all
  | { do: "pace"; value: number } | { do: "next" }                                    // pause, slow, normal, fast; run until something happens
  | { do: "approve"; case: number; option: string } | { do: "decline"; case: number; why: string }
  | { do: "check"; who: string; comp: number; tool: Tool; case: number | null } | { do: "sensor"; case: number; who: string }
  | { do: "lock"; step: number } | { do: "skip" } | { do: "swapped" } | { do: "report"; worn: boolean; other?: string }
  | { do: "risk"; value: number } | { do: "ceiling"; value: Level }
  | { do: "speed"; station: number; value: number } | { do: "backup"; station: number; on: boolean } | { do: "buy"; part: PartType };

export const PACE = { slow: 4, normal: 16, fast: 60 };      // plant minutes per second
export interface Score { money: number; uptime: number; service: number; safety: number; total: number; grade: string; cost: number }
export const GRADES: [string, number][] = [["S", 92], ["A", 80], ["B", 66], ["C", 50], ["D", 0]];

export class Game {
  readonly session: Session; readonly plant: Plant;
  pace = 0;                                                // plant minutes per second, 0 = paused
  tempo: number = PACE.normal;                             // the pace to go on with after a pause
  skipping = false;                                        // running to the next alert
  autopilot = false; handsOn = true; stopOnAlert = true; show = false;                 // show: autopilot, but the work is done before the eyes of the audience
  alerts: Alert[] = []; spans: Span[] = []; work: Work | null = null;
  version = 0;
  /** In a room: where acts go instead of straight into the game, and whether this device gives the clock (shared.ts). */
  link: { send: (a: Act) => void; clock: boolean } | null = null;
  private inbox: { a: Act; who: string }[] = []; private left = 0; private asked = false;             // left: minutes to go of the stretch at the head of the inbox
  private rest = 0; private seen = new Map<number, string>(); private fails = 0; private lates = 0; private jobs = new Map<number, string>(); private open = new Map<number, Span>(); private pilot: Policy = agents(12); private rng: Rng;

  constructor(plant: Plant, readonly scenario: Scenario, o: { autopilot?: boolean; handsOn?: boolean } = {}) {
    this.plant = plant; this.session = new Session(plant, scenario); this.session.agents!.patient = true;
    this.autopilot = o.autopilot ?? false; this.handsOn = o.handsOn ?? true; this.rng = new Rng(scenario.seed + 99);
  }
  get t() { return this.session.t; }
  get over() { return this.session.over; }
  get agents() { return this.session.agents!; }
  get running() { return (this.pace > 0 || this.skipping) && !this.work && !this.over; }

  /** What a screen calls when a person does something. */
  act(a: Act) { if (this.link) this.link.send(a); else this.take(a, "You"); }
  /** An act that counts, in its order. It waits while the agents plan: a plan has to see one state of the plant. */
  take(a: Act, who: string, now = true) { this.inbox.push({ a, who }); if (a.do === "run") this.asked = false; if (now) this.settle(performance.now() + 4); }
  /** Acts that are still to be worked through: many right after joining a shift that runs. */
  get behind() { return this.inbox.length; }
  /** Works through the inbox until `until` (ms). True when it is empty. */
  private settle(until: number) {
    while (this.inbox.length) {
      if (performance.now() >= until) return false;
      if (this.agents.busy) { this.session.think(Math.max(1, until - performance.now())); continue; }
      const { a, who } = this.inbox[0];
      if (a.do === "run") { this.left = this.go(this.left || a.minutes, until); if (this.left >= 1) return false; this.left = 0; } else this.apply(a, who);
      this.inbox.shift(); this.version++;
    }
    return true;
  }
  /** Lets `minutes` pass, or fewer when something happens. Returns the minutes that are left when the time of this call is used up. */
  private go(minutes: number, until: number): number {
    while (minutes >= 1 && this.running && performance.now() < until) {
      if (this.agents.busy) { this.session.think(Math.max(1, until - performance.now())); continue; }
      const before = this.alerts.length;
      this.minute(); minutes--;
      if (this.alerts.length > before && (this.stopOnAlert || this.skipping)) { this.skipping = false; minutes = 0; if (this.stopOnAlert) this.pace = 0; break; }
    }
    if (this.over && !this.alerts.some((a) => a.kind === "end")) { this.alert("end", "The shift is over", "manager", -1, null); this.pace = 0; }
    return this.running ? minutes : 0;
  }
  /** Called every frame with the seconds since the last one; works for at most `budget` ms. True when the page should look again. */
  advance(seconds: number, budget = 7): boolean {
    const until = performance.now() + budget, was = this.version;
    if (!this.settle(until)) return true;
    if (!this.running) return this.version !== was;
    if (this.link) {
      // the next stretch is asked for when the last one is worked through: nobody runs away from the others
      this.rest = Math.min(this.rest + seconds * this.pace, 30);
      const minutes = this.skipping ? 60 : Math.floor(this.rest);
      if (this.link.clock && !this.asked && minutes >= 1) { this.rest = 0; this.asked = true; this.link.send({ do: "run", minutes }); }
      return this.version !== was;
    }
    this.rest = this.go(this.skipping ? 1e9 : Math.min(this.rest + seconds * this.pace, 30), until);
    if (this.skipping) this.rest = 0;
    this.version++;
    return true;
  }
  /** After a lost connection: what this device had asked for may never have arrived. */
  again() { this.asked = false; }

  /** One act of a person. False: too late, somebody else was faster or the plan has changed. */
  private apply(a: Act, who: string): boolean {
    const w = this.session.world, c = "case" in a && a.case !== null ? this.agents.open().find((x) => x.id === a.case) : undefined;
    switch (a.do) {
      case "pace": this.pace = a.value; this.tempo = a.value || this.tempo; this.skipping = false; return true;
      case "next": if (this.work) return false; this.skipping = true; return true;
      case "approve": { const x = c?.options.find((o) => o.id === a.option); if (!c || !x || x.none || c.state === "approved") return false; this.approve(c, x, who); return true; }
      case "decline": if (!c) return false; this.decline(c, a.why, who); return true;
      case "check": return this.check(a.who, a.comp, a.tool, a.case);
      case "sensor": if (!c || c.suspects[0]?.kind !== "sensor") return false; this.setSensor(c, a.who); return true;
      case "lock": return this.lock(a.step);
      case "skip": if (this.work?.stage !== "lock") return false; this.skipLock(); return true;
      case "swapped": this.swapped(); return true;
      case "report": if (this.work?.stage !== "report") return false; this.report(a.worn, a.other); return true;
      case "risk": this.agents.settings.risk = a.value; for (const x of this.agents.open()) x.plannedAt = -1e9; return true;
      case "ceiling": this.agents.settings.ceiling = a.value; return true;
      case "speed": w.setSpeed(a.station, a.value); return true;
      case "backup": w.setBackup(a.station, a.on); return true;
      case "buy": w.buy(a.part); return true;
      case "run": return true;
    }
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
      if (j.state === "locking") { this.alert("job", `Lock out the ${low(stations[c.station].name)} and swap the ${low(c.name)}`, "technician", c.station, j.comp); if (this.handsOn && (this.show || !this.autopilot)) this.work = { job: j, stage: "lock", done: 0, wrong: 0, order: shuffle(LOCKOUT.length, this.rng), hurt: false }; }
      if (j.state === "done" && was !== undefined) this.alert("found", j.finding === "confirmed" ? `The worn ${low(c.name)} is out, the line runs` : `The old ${low(c.name)} was fine`, "lead", c.station, j.comp);
    }
  }

  // ------------------------------------------------------------ decisions
  approve(c: Case, x: Option, who = "You") { this.session.approve(c, x, who); if (!passes(c.checks) && c.options[0] === x) this.breach("Approved a plan that the Guard refused", 4); this.version++; }
  decline(c: Case, why: string, who = "You") { this.session.decline(c, why, who); this.version++; }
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
  skipLock() {
    const w = this.work!;
    w.job.locked = false; w.job.left = Math.min(w.job.left, 1); w.stage = "swap";
    w.hurt = this.rng.next() < 0.35;
    this.breach("Worked on a machine that was not locked out", 25);
    if (w.hurt) { w.job.minutes += 60; this.breach("The machine moved: a crushed hand, the line waits for the investigation", 30); }
    this.version++;
  }
  swapped() { if (this.work?.stage === "swap") { this.work.stage = "report"; this.version++; } }
  /** What really was on the bench: the worn part or a good one. */
  bench(): boolean { return !!this.work && this.session.world.wear[this.work.job.comp] !== null; }
  /** The real cause, when it is one that no library knows: what a person sees who holds the part in the hand. */
  strange() { const x = this.work && this.session.world.wear[this.work.job.comp]; return x && isStranger(x.mode) ? (MODES[x.mode] as Stranger) : null; }
  report(confirmed: boolean, other = "") {
    const w = this.work;
    if (!w) return;
    if (confirmed !== this.bench()) this.breach("The report does not match the part on the bench: the agents learn something wrong", 5);
    this.session.reports.set(w.job.id, { worn: confirmed, other: confirmed ? other.slice(0, 60) : "" });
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
