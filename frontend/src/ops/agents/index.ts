// The agents at work. One case per station that behaves oddly: Watcher opens it, Diagnostician names suspects (and may ask
// a person for one check), Forecaster gives the time left, Planner prices the options, Guard reviews, a human decides,
// Learner closes it with what the technician found. The agents never touch the plant: they return wishes, and the session
// carries out only what their level of trust allows.
import { MODES, low } from "../library";
import { ahead, damageAt, forecast, type Forecast } from "./forecaster";
import { bestQuestion, diagnose, nameOf, type Question, type Suspect, type Test } from "./diagnostician";
import { passes, review, spotless, type Check } from "./guard";
import { Ledger, type Level } from "./ledger";
import { finish, planning, rank, type Bites, type Option } from "./planner";
import { Watcher, type Drift } from "./watcher";
import type { Belief, Observation } from "../sensors";

export type Agent = "Watcher" | "Diagnostician" | "Forecaster" | "Planner" | "Guard" | "Learner" | "Person";
export interface Line { t: number; agent: Agent; text: string; station: number }
export type CaseState = "watching" | "asking" | "proposed" | "approved" | "closed";
export interface Case {
  id: number; station: number; opened: number; state: CaseState; drifts: Drift[]; suspects: Suspect[]; tests: Test[]; cleared: number[];
  ask: Question | null; forecast: Forecast | null; options: Option[]; plannedAt: number; checks: Check[]; chosen: Option | null; quietUntil: number; end: string; worse: boolean;
  expected: number;                                      // the likely stop when the plan was made
}
export interface Settings { risk: number; ceiling: Level }
export type Wish = { do: "buy"; station: number; comp: number; express: boolean } | { do: "slow"; station: number; speed: number };

const REPLAN = 180;                                      // minutes after which a plan is made again even if nothing changed
const STALE = 360;                                       // a check that found nothing is worth six hours: wear goes on
const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0)} %`;

export class Agents {
  cases: Case[] = []; log: Line[] = [];
  ledger = new Ledger();
  settings: Settings = { risk: 0.08, ceiling: 1 };
  private watcher: Watcher; private seq = 1;
  /** true: plans are made in small bites by think(), and the plant waits for them. false: at once. */
  patient = false;
  private work: { c: Case; bites: Bites<Option[]>; done: (x: Option[]) => void }[] = [];
  constructor(o: Observation) { this.watcher = new Watcher(o.plant.signals.length); }

  private say(o: Observation, agent: Agent, station: number, text: string) { this.log.push({ t: o.t, agent, station, text }); }
  open(station?: number) { return this.cases.filter((c) => c.state !== "closed" && (station === undefined || c.station === station)); }
  /** The other faults the agents believe in, so that a plan for one part respects the others. */
  private others(me: Case): Belief[] {
    return this.open().filter((c) => c !== me && c.forecast).map((c) => ({ comp: c.forecast!.comp, mode: c.forecast!.mode, d: c.forecast!.d, k: c.forecast!.k }));
  }

  get busy() { return this.work.length > 0; }
  /** Goes on planning for about `ms` milliseconds. */
  think(ms: number) {
    const until = performance.now() + ms;
    while (this.work.length && performance.now() < until) {
      const w = this.work[0], r = w.bites.next();
      if (r.done) { this.work.shift(); if (w.c.state !== "closed") w.done(r.value); }
    }
  }

  /** After every new reading. */
  tick(o: Observation): Wish[] {
    const wishes: Wish[] = [];
    for (const d of this.watcher.look(o)) {
      const s = o.plant.signals[d.signal];
      let c = this.open(s.station)[0];
      if (!c) this.cases.push(c = { id: this.seq++, station: s.station, opened: o.t, state: "watching", drifts: [], suspects: [], tests: [], cleared: [], ask: null, forecast: null, options: [], plannedAt: -1e9, checks: [], chosen: null, quietUntil: 0, end: "", worse: false, expected: 0 });
      c.drifts.push(d);
      this.say(o, "Watcher", s.station, `${s.tag} left its normal at ${o.cal.label(d.since)}: ${pct(d.size)}. No limit is reached yet.`);
    }
    for (const c of this.open()) this.follow(o, c, wishes);
    return wishes;
  }

  private follow(o: Observation, c: Case, wishes: Wish[]) {
    c.drifts = c.drifts.filter((d) => this.watcher.drifts.has(d.signal));
    if (c.state === "approved") { this.monitor(o, c); return; }
    if (!c.drifts.length && !c.tests.some((t) => t.positive)) { this.close(o, c, "The signals are back to normal", "Watcher"); return; }
    c.tests = c.tests.filter((t) => t.positive || o.t - t.t < STALE);
    const before = c.suspects[0], list = diagnose(o, c.station, c.tests, this.ledger).filter((s) => !(s.kind === "part" && c.cleared.includes(s.comp)));
    const sum = list.reduce((a, s) => a + s.p, 0) || 1;
    c.suspects = list.map((s) => ({ ...s, p: s.p / sum }));
    const top = c.suspects[0];
    if (!before || nameOf(o, before) !== nameOf(o, top) || (before.p < 0.75 && top.p >= 0.75))
      this.say(o, "Diagnostician", c.station, `${top.p >= 0.75 ? "" : "Maybe "}${nameOf(o, top)} (${Math.round(top.p * 100)} %).${c.suspects[1]?.p > 0.08 ? ` Or ${nameOf(o, c.suspects[1])} (${Math.round(c.suspects[1].p * 100)} %).` : ""}`);
    const alone = c.drifts.length < 2 && !c.tests.some((t) => t.comp === top.comp && t.positive);
    if (!c.ask && (top.p < 0.92 || alone) && o.t - c.opened >= 10) {
      c.ask = bestQuestion(o, c.suspects, c.tests, alone && top.kind === "part");
      if (c.ask) { this.say(o, "Diagnostician", c.station, `One question: ${c.ask.text}. It decides between ${c.ask.between[0]} and ${c.ask.between[1]}.`); if (c.state === "watching") c.state = "asking"; }
    } else if (c.ask && top.p >= 0.96 && !alone) c.ask = null;
    if (top.kind !== "part") { c.forecast = null; c.options = []; if (c.state === "proposed") c.state = "asking"; return; }
    c.forecast = forecast(o, top.comp, top.mode);
    if (o.t < c.quietUntil || top.p < 0.35) return;
    // a new plan is work for the computer: only when the cause, the time left or the clock has moved
    const same = before?.comp === top.comp && before.mode === top.mode, moved = Math.abs(c.forecast.likely - c.expected) > 0.15 * Math.max(120, c.expected - o.t);
    const age = o.t - c.plannedAt, x = c.options[0], valid = !!x && (x.start - c.plannedAt <= 16 ? age < 120 : x.start > o.t + 10);       // "stop now" stays good advice for two hours
    if (same && valid && age < (moved ? 60 : REPLAN)) this.recheck(o, c, wishes);
    else if (this.work.some((w) => w.c === c)) return;
    else this.propose(o, c, wishes);
  }

  /** The plan stands, the evidence may have grown: only the Guard looks again. */
  private recheck(o: Observation, c: Case, wishes: Wish[]) {
    c.checks = review(o, c.options[0], c.suspects[0], c.drifts, c.tests, c.plannedAt, this.settings.risk);
    const good = passes(c.checks);
    if (good && c.state !== "proposed") this.say(o, "Guard", c.station, spotless(c.checks) ? "All seven rules are met." : `Six rules are met. ${c.checks.find((k) => !k.ok)!.why}.`);
    c.state = good ? "proposed" : "asking";
    if (good) this.wish(c, wishes);
  }
  /** What the agents would do by themselves, if their record allows it (session.ts decides). */
  private wish(c: Case, wishes: Wish[]) {
    const x = c.options[0], comp = c.forecast!.comp;
    if (x.buy === "normal" || x.buy === "express") wishes.push({ do: "buy", station: c.station, comp, express: x.buy === "express" });
    if (x.speed < 1) wishes.push({ do: "slow", station: c.station, speed: x.speed });
  }
  private propose(o: Observation, c: Case, wishes: Wish[]) {
    const f = c.forecast!, bites = planning(o, f, this.others(c), this.settings.risk), done = (x: Option[]) => this.present(o, c, f, x, wishes);
    c.plannedAt = o.t; c.expected = f.likely;
    if (this.patient) this.work.push({ c, bites, done }); else done(finish(bites));
  }
  private present(o: Observation, c: Case, f: Forecast, options: Option[], wishes: Wish[]) {
    const first = !c.options.length, was = c.options[0]?.id;
    c.options = options;
    const x = c.options[0], none = c.options.find((k) => k.none)!;
    c.checks = review(o, x, c.suspects[0], c.drifts, c.tests, c.plannedAt, this.settings.risk);
    const good = passes(c.checks);
    if (first) this.say(o, "Forecaster", c.station, `${o.plant.comps[f.comp].name}: ${Math.round(f.d * 100)} % worn. Likely to stop ${o.cal.label(f.likely)}, between ${o.cal.label(f.early)} and ${o.cal.label(f.late)}.`);
    if (first || was !== x.id) this.say(o, "Planner", c.station, `${x.label}: about ${this.money(o, Math.max(0, x.cost))}. Doing nothing: about ${this.money(o, none.cost)}. ${x.runs * c.options.length} futures tried.`);
    if (first || was !== x.id || (good && c.state !== "proposed")) this.say(o, "Guard", c.station, spotless(c.checks) ? "All seven rules are met." : good ? `Six rules are met. ${c.checks.find((k) => !k.ok)!.why}.` : `Not yet: ${c.checks.filter((k) => !k.ok).map((k) => `${k.rule.toLowerCase()} (${k.why})`).join(", ")}.`);
    c.state = good ? "proposed" : "asking";
    if (good) this.wish(c, wishes);
  }
  /** An approved plan is watched until the work starts: wear does not read plans. */
  private monitor(o: Observation, c: Case) {
    const x = c.chosen!, top = c.suspects[0], job = o.jobs.find((j) => j.comp === top.comp && j.state !== "done" && j.state !== "cancelled");
    if (!job || job.state !== "planned" || job.kind === "breakdown") return;
    c.forecast = forecast(o, top.comp, top.mode);
    const risk = c.forecast.samples.filter((s) => ahead(o, -Math.log(s.d) / s.k / o.speed[c.station] ** MODES[top.mode].stress) < job.at).length / c.forecast.samples.length;
    if (risk > Math.max(0.25, 3 * this.settings.risk) && !c.worse) {
      c.worse = true; c.state = "proposed"; c.options = []; c.plannedAt = -1e9;
      this.say(o, "Forecaster", c.station, `It wears faster than expected: ${Math.round(risk * 100)} % chance to break before ${o.cal.label(x.start)}. A new plan is needed.`);
    }
  }

  // ------------------------------------------------------------ what people answer
  answered(o: Observation, c: Case, t: Test, who: string) {
    c.tests.push(t); c.ask = null; c.plannedAt = -1e9;
    this.say(o, "Person", c.station, `${who}: ${o.plant.comps[t.comp].name}, ${t.positive ? "found it" : "nothing unusual"}.`);
  }
  approved(o: Observation, c: Case, x: Option, who: string) {
    c.chosen = x; c.state = "approved"; c.worse = false; c.ask = null;
    this.say(o, "Person", c.station, `${who} approved: ${x.label}.`);
  }
  declined(o: Observation, c: Case, why: string, who: string) {
    c.quietUntil = o.t + 120; c.state = "watching"; c.options = [];
    this.say(o, "Person", c.station, `${who} said no: ${why}. The agents look again in two hours.`);
  }
  /** What the technician found when the part was on the bench. */
  found(o: Observation, comp: number, right: boolean, who: string) {
    const c = this.open(o.plant.comps[comp].station)[0];
    if (!c) return;
    const top = c.suspects.find((s) => s.comp === comp && s.kind === "part") ?? c.suspects[0];
    this.ledger.add({ t: o.t, code: top?.mode || "SENSOR", name: nameOf(o, top), right, note: who });
    this.say(o, "Learner", c.station, right ? `${who} confirms: ${nameOf(o, top)}. Record: ${this.ledger.right} of ${this.ledger.rows.length}.` : `${who} found nothing wrong with the ${low(o.plant.comps[comp].name)}. The odds are corrected.`);
    if (right) this.close(o, c, "Replaced before it broke", "Learner", true);
    else { c.cleared.push(comp); c.state = "watching"; c.options = []; c.chosen = null; c.plannedAt = -1e9; }
  }
  sensorFixed(o: Observation, c: Case, signal: number, real: boolean, who: string) {
    this.ledger.add({ t: o.t, code: "SENSOR", name: `sensor ${o.plant.signals[signal].tag}`, right: real, note: who });
    this.close(o, c, real ? "It was only the sensor" : "The sensor was fine", "Learner", true);
  }
  failed(o: Observation, comp: number) {
    const c = this.open(o.plant.comps[comp].station)[0];
    if (c) this.close(o, c, "It broke before the work was done", "Forecaster");
  }
  private close(o: Observation, c: Case, why: string, by: Agent, quiet = false) {
    c.state = "closed"; c.end = why; c.ask = null;
    this.watcher.forget(o.plant.signals.map((_, j) => j).filter((j) => o.plant.signals[j].station === c.station));
    if (!quiet) this.say(o, by, c.station, `${why}. Case closed.`);
  }
  private money(o: Observation, v: number) { return money(v, o.plant.pack.money.currency); }
}
export function money(v: number, currency = "EUR") {
  const s = { EUR: "€", USD: "$", GBP: "£" }[currency] ?? `${currency} `, a = Math.abs(v), r = a >= 1000 ? Math.round(a / 100) * 100 : a >= 100 ? Math.round(a / 10) * 10 : Math.round(a);
  return `${v < 0 ? "−" : ""}${s}${r.toLocaleString("en-US")}`;
}
export { damageAt, diagnose, nameOf, passes, rank, spotless };
export type { Check, Drift, Forecast, Option, Question, Suspect, Test };
