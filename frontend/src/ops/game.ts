// The game: a session with a clock, things that call for a decision, hands-on work, and a score at the end. No React and
// no graphics here, so tests can play whole shifts. The player has three roles and may change at any time:
//   plant manager     how much risk, how much freedom for the agents, what is at stake
//   maintenance lead  which plan, when, with whom
//   technician        the check by hand, the lockout, the swap, the honest report
import { passes, type Agents, type Case, type Option } from "./agents";
import type { Level } from "./agents/ledger";
import { mayUse, MODES, TOOL, type Tool, low } from "./library";
import type { Order, Person, Plant, Spare } from "./pack";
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
export const LOCKOUT = ["Tell the people at the line, list every energy source", "Stop the machine at its panel, wait until it stands still", "Switch off power, close the valves", "Put on your lock and your tag", "Make safe what is left: drain pressure and capacitors, ease springs, lower or block raised loads", "Test for voltage and pressure, then try to start it: nothing may move. Back to off"];
export interface Work { job: Job; stage: "lock" | "swap" | "report"; done: number; wrong: number; order: number[]; hurt: boolean }

/** Everything a person can do in a shift, as plain data. Alone it happens at once. Several devices in one room get the same acts
 *  in the same order (shared.ts) and work out the same shift from them, because nothing else can change a game. */
export type Act =
  | { do: "run"; minutes: number }                                                   // the clock, given by one device for all
  | { do: "pace"; value: number } | { do: "next" }                                    // pause, slow, normal, fast; run until something happens
  | { do: "approve"; case: number; option: string } | { do: "decline"; case: number; why: string }
  | { do: "check"; who: string; comp: number; tool: Tool; case: number | null } | { do: "sensor"; case: number; who: string }
  | { do: "lock"; step: number } | { do: "skip" } | { do: "swapped" } | { do: "report"; worn: boolean; other?: string; far?: number }
  | { do: "risk"; value: number } | { do: "ceiling"; value: Level }
  | { do: "speed"; station: number; value: number } | { do: "backup"; station: number; on: boolean } | { do: "buy"; part: string }
  // only on a live plant (live/play.ts), where no simulation knows the answer
  | { do: "answer"; task: number; positive: boolean } | { do: "explain"; task: number; comp: number; name: string; worn: number } | { do: "settle"; task: number; what: string }
  | { do: "begin"; job: number } | { do: "arrived"; part: string } | { do: "normal"; signal: number } | { do: "broke"; station: number; comp: number }
  | { do: "withdraw"; job: number; why: string } | { do: "takeover"; job: number } | { do: "done"; errand: number }
  | { do: "import"; anchor: number; spares?: Spare[]; orders?: Order[]; crew?: Person[] };

export const PACE = { slow: 4, normal: 16, fast: 60 };      // plant minutes per second
export interface Score { money: number; uptime: number; service: number; safety: number; total: number; grade: string; cost: number }
export const GRADES: [string, number][] = [["S", 92], ["A", 80], ["B", 66], ["C", 50], ["D", 0]];

/** What a screen has to know besides the state itself: the past for the timeline, and news that call for a person. */
export class Board {
  readonly alerts: Alert[] = []; readonly spans: Span[] = [];
  private seen = new Map<number, string>(); private fails = 0; private lates = 0; private jobs = new Map<number, string>(); private open = new Map<number, Span>(); private unheard = new Set<number>();       // cases whose question came while nobody was there who may answer it
  constructor(private readonly plant: Plant, private readonly s: Pick<Session, "world" | "agents" | "t">) {}
  /** Call it after every step. `begins`: a job starts with its lockout. */
  look(begins?: (j: Job) => void) { this.track(); this.notice(begins); }
  /** What the timeline shows of the past: stops, repairs, stations that wait. */
  private track() {
    const w = this.s.world;
    this.plant.stations.forEach((_, i) => {
      const kind: Span["kind"] | null = w.cal.inStop(w.t) ? null : w.down[i] >= 0 ? "stop" : w.jobs.some((j) => /ing$/.test(j.state) && this.plant.comps[j.comp].station === i) ? "repair" : w.waits(i) ? "waiting" : null, cur = this.open.get(i);
      if (cur && cur.kind === kind) { cur.to = w.t; return; }
      this.open.delete(i);
      if (kind) { const x = { station: i, from: w.t - 1, to: w.t, kind }; this.spans.push(x); this.open.set(i, x); }
    });
  }
  alert(kind: AlertKind, text: string, role: Role, station: number, comp: number | null, caseId: number | null = null) { this.alerts.push({ t: this.s.t, kind, text, role, station, comp, caseId }); }
  private notice(begins?: (j: Job) => void) {
    const w = this.s.world, { comps, stations } = this.plant, crew = this.plant.pack.crew.filter((p) => w.cal.onDuty(p, w.t) && !w.isAway(p.id));
    for (const c of this.s.agents!.cases) {
      const here = c.ask ? crew.find((p) => mayUse(p, c.ask!.tool)) : undefined;                                   // somebody who may answer it
      const top = c.suspects[0], comp = top?.comp ?? null, key = c.state === "closed" ? "closed" : c.ask ? `?${c.ask.comp}${c.ask.tool}` : c.state === "proposed" && c.options.length ? (c.worse ? (c.late ? "spare" : "faster") : "plan") : c.state, was = this.seen.get(c.id);
      if (key === was) { if (key[0] === "?" && here && this.unheard.delete(c.id)) this.alert("ask", `${here.name} is here now. ${c.ask!.text}`, "technician", c.station, c.ask!.comp, c.id); continue; }
      this.seen.set(c.id, key);
      if (was === undefined) this.alert("case", `The agents noticed something at the ${low(stations[c.station].name)}`, "lead", c.station, comp, c.id);
      if (c.ask && key[0] === "?") { this.alert("ask", c.ask.text, "technician", c.station, c.ask.comp, c.id); if (here) this.unheard.delete(c.id); else this.unheard.add(c.id); }
      else if (was === undefined) continue;
      else if (key === "plan") this.alert("plan", `A plan for the ${low(comps[top.comp].name)} waits for your yes`, "lead", c.station, comp, c.id);
      else if (key === "spare") this.alert("faster", `The spare for the ${low(comps[top.comp].name)} comes late: a new plan waits`, "lead", c.station, comp, c.id);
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
      if (j.state === "locking") { this.alert("job", `Lock out the ${low(stations[c.station].name)} and swap the ${low(c.name)}`, "technician", c.station, j.comp); begins?.(j); }
      if (j.state === "done" && was !== undefined) this.alert("found", j.finding === "confirmed" ? `The worn ${low(c.name)} is out, the line runs` : `The old ${low(c.name)} was fine`, "lead", c.station, j.comp);
    }
  }
}

/** What the screens read of a session, whether it is played or real. */
export type Look = Pick<Session, "world" | "agents" | "sensors" | "plant" | "tasks" | "result" | "safety" | "checks" | "end" | "t" | "observe" | "name" | "comp" | "jobOf">;
/** What the screens need: a game (below), or a plant that really runs (live/play.ts). */
export interface Shift {
  /** null: a game. Else a real or simulated plant that is connected. */
  readonly live: Connected | null;
  readonly session: Look; readonly plant: Plant; readonly agents: Agents; readonly scenario: Pick<Scenario, "hours" | "title" | "lesson">;
  readonly t: number; readonly over: boolean; readonly running: boolean; readonly behind: number; version: number;
  readonly pace: number; readonly tempo: number; readonly paused: boolean; skipping: boolean; autopilot: boolean; show: boolean;
  readonly link: { clock: boolean } | null; readonly work: Work | null; readonly alerts: Alert[]; readonly spans: Span[];
  act(a: Act): void; advance(seconds: number, budget?: number): boolean; hands(): Person[]; bench(): boolean; strange(): { name: string; seen: string } | null;
  /** What somebody sees who opens this part: how it fails and how far gone it is. On a live plant what the agents believe, until it lies on the bench. */
  inside(comp: number): { mode: string; d: number } | null;
}
export interface Connected {
  /** Hands and eyes at a simulated machine; null on a real one, where people have their own. */
  readonly hand: ((what: string, ...args: (string | number)[]) => Promise<unknown>) | null;
  readonly me: { name: string | null; role: string | null; may: string[] }; readonly source: string; readonly simulated: boolean;
  /** open: readings come in · quiet: the plant has not spoken for a while · asleep: the agents do not run · lost: no way to the server. */
  readonly state: "open" | "quiet" | "asleep" | "lost";
}
/** People who could walk to a machine now. */
export const handsOf = (s: Look) => { const w = s.world; return s.plant.pack.crew.filter((p) => w.cal.onDuty(p, s.t) && !w.isAway(p.id) && !s.tasks.some((k) => k.who === p.id) && !w.jobs.some((j) => j.who === p.id && /ing$/.test(j.state))); };

export class Game implements Shift {
  readonly live = null;
  readonly session: Session; readonly plant: Plant;
  pace = 0;                                                // plant minutes per second, 0 = paused
  tempo: number = PACE.normal;                             // the pace to go on with after a pause
  skipping = false;                                        // running to the next alert
  paused = false;                                          // a person has stopped the clock: only a person starts it again
  autopilot = false; handsOn = true; stopOnAlert = true; show = false;                 // show: autopilot, but the work is done before the eyes of the audience
  work: Work | null = null;
  private readonly board: Board;
  get alerts() { return this.board.alerts; }
  get spans() { return this.board.spans; }
  version = 0;
  /** In a room: where acts go instead of straight into the game, and whether this device gives the clock (shared.ts). */
  link: { send: (a: Act) => void; clock: boolean } | null = null;
  private inbox: { a: Act; who: string }[] = []; private left = 0; private asked = false;             // left: minutes to go of the stretch at the head of the inbox
  private rest = 0; private pilot: Policy = agents(1); private rng: Rng;

  constructor(plant: Plant, readonly scenario: Scenario, o: { autopilot?: boolean; handsOn?: boolean } = {}) {
    this.plant = plant; this.session = new Session(plant, scenario); this.session.agents!.patient = true; this.board = new Board(plant, this.session);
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
      if (a.do === "run") { this.left = this.go(this.left || a.minutes, until); if (this.left >= 1) return false; this.left = 0; }
      this.inbox.shift(); this.version++;                    // first: an act that names a part or a tool that does not exist would else be tried for ever
      if (a.do !== "run") try { this.apply(a, who); } catch (e) { console.warn("this act cannot be carried out", a, e); }                // on every device alike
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
    if (this.over && !this.alerts.some((a) => a.kind === "end")) { this.board.alert("end", "The shift is over", "manager", -1, null); this.pace = 0; }
    return this.running ? minutes : 0;
  }
  /** Called every frame with the seconds since the last one; works for at most `budget` ms. True when the page should look again. */
  advance(seconds: number, budget = 7): boolean {
    const until = performance.now() + budget, was = this.version;
    if (!this.settle(until)) return true;
    // a plan in the making is finished also while the clock stands still, and in a room before the next stretch is asked for
    if (this.agents.busy && (this.link || !this.running)) { this.session.think(Math.max(1, until - performance.now())); this.version++; return true; }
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
      case "pace": this.paused = a.value === 0; this.pace = a.value; this.tempo = a.value || this.tempo; this.skipping = false; return true;
      case "next": if (this.work) return false; this.paused = false; this.skipping = true; return true;
      case "approve": { const x = c?.options.find((o) => o.id === a.option); if (!c || !x || x.none || c.state === "approved") return false; return this.approve(c, x, who); }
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
      default: return false;                               // for live plants only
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
    this.board.look((j) => { if (this.handsOn && (this.show || !this.autopilot)) this.work = { job: j, stage: "lock", done: 0, wrong: 0, order: shuffle(LOCKOUT.length, this.rng), hurt: false }; });
  }
  // ------------------------------------------------------------ decisions
  approve(c: Case, x: Option, who = "You") { const bad = !passes(c.checks) && c.options[0] === x, done = this.session.approve(c, x, who); if (done && bad) this.breach("Approved a plan that the Guard refused", 4); this.version++; return done; }
  decline(c: Case, why: string, who = "You") { this.session.decline(c, why, who); this.version++; }
  /** People who could walk to a machine now. */
  hands() { return handsOf(this.session); }
  check(who: string, comp: number, tool: Tool, caseId: number | null) { const ok = this.session.send(who, comp, tool, caseId); this.version++; return ok; }
  setSensor(c: Case, who: string) { this.session.changeSensor(c, c.suspects[0].signal, who); this.version++; }
  breach(text: string, points: number) { this.session.safety.push({ t: this.t, text, points }); }

  /** One step of the lockout. Wrong order: nothing happens but a lost point, as a colleague would stop you. */
  lock(step: number) {
    const w = this.work;
    if (!w || w.stage !== "lock") return false;
    if (step < w.done) return false;                       // tapped twice: it is done already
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
  inside(comp: number) { const x = this.session.world.wear[comp]; return x && { mode: x.mode, d: x.d }; }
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
    // an order four hours late counts as not delivered, one that is an hour late as three quarters
    const money = 40 * Math.max(0, Math.min(1, 1 - cost / Math.max(1000, roundsCost))), uptime = 25 * Math.max(0, Math.min(1, (w.good / Math.max(1, w.plan) - 0.75) / 0.25));
    const service = 20 * (due.length ? due.reduce((a, o) => a + Math.max(0, 1 - o.late / 240), 0) / due.length : 1), safety = Math.max(-40, 15 - this.session.safety.reduce((a, s) => a + s.points, 0));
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
export function* rivals(plant: Plant, sc: Scenario, until = Infinity): Generator<void, { rounds: Rival; agents: Rival }, void> {        // until: when the shift was ended before its time
  const a = new Session(plant, sc, false), pa = rounds(sc.seed), over = (s: Session) => s.over || s.t >= until;
  while (!over(a)) { for (let i = 0; i < 400 && !over(a); i++) { a.step(); pa(a); } yield; }
  const b = new Session(plant, sc), pb = agents();
  b.agents!.patient = true;
  while (!over(b)) { if (b.agents!.busy) b.think(8); else for (let i = 0; i < 60 && !over(b) && !b.agents!.busy; i++) { b.step(); pb(b); } yield; }
  return { rounds: rival("Good crew, no agents", a), agents: rival("Agents, every plan approved", b) };
}
export const toolFor = (mode: string) => TOOL[MODES[mode].tool].name;
