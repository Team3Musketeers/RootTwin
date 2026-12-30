// The agents at work. One case per station that behaves oddly: Watcher opens it, Diagnostician names suspects (and may ask
// a person for one check), Forecaster gives the time left, Planner prices the options, Guard reviews, a human decides,
// Learner closes it with what the technician found. The agents never touch the plant: they return wishes, and the session
// carries out only what their level of trust allows.
import { LIBRARY, MEASURE, MODES, low, type Measure } from "../library";
import { damageAt, forecast, riskUntil, type Forecast } from "./forecaster";
import { able, bestQuestion, changeQuestion, diagnose, nameOf, openQuestion, type Question, type Suspect, type Test } from "./diagnostician";
import { grows, passes, review, spotless, STILL, type Check } from "./guard";
import { Ledger, type Level } from "./ledger";
import { finish, planning, rank, type Bites, type Option } from "./planner";
import { level, Watcher, type Drift } from "./watcher";
import { reach, type Belief, type Observation } from "../sensors";
import { D0 } from "../world";

export type Agent = "Watcher" | "Diagnostician" | "Forecaster" | "Planner" | "Guard" | "Learner" | "Person";
export interface Line { t: number; agent: Agent; text: string; station: number }
export type CaseState = "watching" | "asking" | "proposed" | "approved" | "closed";
export interface Case {
  id: number; station: number; opened: number; state: CaseState; drifts: Drift[]; suspects: Suspect[]; tests: Test[]; cleared: number[];
  ask: Question | null; forecast: Forecast | null; options: Option[]; plannedAt: number; checks: Check[]; chosen: Option | null; quietUntil: number; end: string; worse: boolean;
  expected: number;                                      // the likely stop when the plan was made
  looked: number;                                        // when the forecast was made
  change: boolean;                                       // somebody has been asked whether the load or a setting was changed
  said?: { name: string; p: number; t: number };         // the cause that was named last in the log
  eyes?: { t: number; n: number };                       // when a person last looked at the station without a hint, and how often
  calm?: { name: string; t: number };                    // the part of which was said that there is time
  late?: boolean;                                        // the new plan is there because the spare comes too late for the approved one
  again?: number;                                        // how often another plan was brought after the first yes
  no?: Record<string, number>;                           // checks that found nothing, by part and tool: how often
}
export interface Settings { risk: number; ceiling: Level }
/** hold: a work order waits, because the reason for it is in doubt. cause: the work order gets another cause for the same part, with
 *  its tools and steps. Both are always allowed: nothing is touched. */
export type Wish = { do: "cause"; station: number; comp: number; mode: string } | { do: "buy"; station: number; comp: number; express: boolean } | { do: "slow"; station: number; speed: number } | { do: "hold"; station: number; comp: number };

// Times that depend on how fast parts wear hold for a demonstration, where weeks are squeezed into hours. In a plant they are as
// many times longer as its parts last longer (Plant.life).
const REPLAN = 180;                                      // minutes after which a plan is made again even if nothing changed
const STALE = 360;                                       // a check that found nothing is worth six hours: wear goes on. The second time twelve, then a day: nobody likes to look four times
const SOON = 3 * 1440, FELT = 0.12;                      // days that are left, or damage that a hand finds: no reason to wait with a check any longer
const LOOK = 30;                                         // minutes between two forecasts of the same part
const AGAIN = 60;                                        // minutes between two looks for a better plan than the approved one
const days = (minutes: number) => Math.max(1, Math.round(minutes / 1440));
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

  /** After every new reading. The watcher cleans it first: the others see it without hall, product and speed. */
  tick(raw: Observation): Wish[] {
    const wishes: Wish[] = [], news = this.watcher.look(raw), o = this.watcher.view(raw);
    for (const d of news) {
      const s = o.plant.signals[d.signal];
      let c = this.open(s.station)[0];
      if (!c) this.cases.push(c = { id: this.seq++, station: s.station, opened: o.t, state: "watching", drifts: [], suspects: [], tests: [], cleared: [], ask: null, forecast: null, options: [], plannedAt: -1e9, checks: [], chosen: null, quietUntil: 0, end: "", worse: false, expected: 0, looked: -1e9, change: false });
      c.drifts.push(d);
      this.say(o, "Watcher", s.station, `${s.tag} left its normal at ${o.cal.label(d.since)}: ${pct(d.size)}. No limit is reached yet.`);
    }
    for (const c of this.open()) if (!o.silent?.[c.station]) this.follow(o, c, wishes);              // no word from there: what was known stays as it is
    return wishes;
  }

  private follow(o: Observation, c: Case, wishes: Wish[]) {
    const { life } = o.plant;
    c.drifts = c.drifts.filter((d) => this.watcher.drifts.has(d.signal));
    if (c.state !== "approved" && c.chosen && o.jobs.some((j) => j.comp === c.suspects[0]?.comp && /ing$/.test(j.state))) { c.state = "approved"; c.options = []; c.ask = null; }      // somebody is at the machine: no time for other plans
    if (c.state === "approved") { this.monitor(o, c, wishes); return; }
    if (!c.drifts.length && !c.tests.some((t) => t.positive)) { this.close(o, c, "The signals are back to normal", "Watcher"); return; }
    c.tests = c.tests.filter((t) => t.positive || o.t - t.t < STALE * life * 2 ** ((c.no?.[`${t.comp} ${t.tool}`] ?? 1) - 1));
    const before = c.suspects[0], list = diagnose(o, c.station, c.tests, this.ledger).filter((s) => !(s.kind === "part" && c.cleared.includes(s.comp)));
    const sum = list.reduce((a, s) => a + s.p, 0) || 1;
    c.suspects = list.map((s) => ({ ...s, p: s.p / sum }));
    const top = c.suspects[0];
    // two causes that change places from reading to reading are no news
    const name = nameOf(o, top), clear = top.p - (c.suspects[1]?.p ?? 0) > 0.15, said = c.said;
    if (!said || (said.name !== name && (clear || o.t - said.t >= 60 * life)) || (said.name === name && said.p < 0.75 && top.p >= 0.75 && clear)) {
      c.said = { name, p: top.p, t: o.t };
      this.say(o, "Diagnostician", c.station, `${top.p >= 0.75 ? "" : "Maybe "}${nameOf(o, top)} (${Math.round(top.p * 100)} %).${c.suspects[1]?.p > 0.08 ? ` Or ${nameOf(o, c.suspects[1])} (${Math.round(c.suspects[1].p * 100)} %).` : ""}`);
    }
    const age = c.drifts.length ? o.t - Math.min(...c.drifts.map((d) => d.since)) : 0, alone = (c.drifts.length < 2 || !grows(age, c.forecast, life)) && !c.tests.some((t) => t.comp === top.comp && t.positive);      // alone: nothing but a check by hand would be evidence
    const unsure = top.p < 0.92 || alone, time = this.time(o, c, top);
    if (c.ask && !c.ask.open && !able(o, c.ask.tool)) { const other = bestQuestion(o, c.suspects, c.tests, alone && top.kind === "part"); if (other && able(o, other.tool)) c.ask = null; }      // the electrician has gone home: is there another way?
    if (!c.ask && unsure && time !== "wait" && o.t - c.opened >= 10) {
      c.ask = bestQuestion(o, c.suspects, c.tests, alone && top.kind === "part");
      if (c.ask) { this.say(o, "Diagnostician", c.station, `One question: ${c.ask.text}. It decides between ${c.ask.between[0]} and ${c.ask.between[1]}.`); if (c.state === "watching") c.state = "asking"; }
    } else if (c.ask && !c.ask.open && top.p >= 0.96 && !alone) c.ask = null;
    if (top.kind !== "part") {
      c.forecast = null; c.options = []; if (c.state === "proposed") c.state = "asking";
      // nothing known fits, and it has gone on for a while: a person has to look. Again after six hours, then twelve, then a day
      if (top.kind === "unknown" && top.p > 0.5 && !c.ask && time !== "wait" && o.t - c.opened >= LOOK && (!c.eyes || o.t - c.eyes.t >= STALE * life * 2 ** (c.eyes.n - 1))) { c.ask = openQuestion(o, c.station); c.state = "asking"; this.say(o, "Diagnostician", c.station, `I do not know this pattern: ${this.pattern(o, c.station)}. No failure in my library does that. ${c.ask.text}.`); }
      return;
    }
    if (!c.forecast || c.forecast.comp !== top.comp || c.forecast.mode !== top.mode || o.t - c.looked >= LOOK) this.foresee(o, c, top);
    if (this.jumped(o, c, top) || o.t < c.quietUntil || top.p < 0.35) return;
    if (time !== "now" && unsure && !c.tests.some((t) => t.comp === top.comp && t.positive)) {          // no plan before somebody has seen it: it could not be approved
      c.options = []; if (c.state === "proposed") c.state = "asking";
      if (!c.calm || (c.calm.name !== name && o.t - c.calm.t >= 60 * life)) { c.calm = { name, t: o.t }; this.say(o, "Forecaster", c.station, `${name}: ${Math.round(c.forecast!.d * 100)} % worn, ${days(c.forecast!.early - o.t)} to ${days(c.forecast!.late - o.t)} days left. There is time: I ask for a check when a hand would find something.`); }
      return;
    }
    // a new plan is work for the computer: only when the cause, the time left or the clock has moved
    const same = before?.comp === top.comp && before.mode === top.mode, moved = Math.abs(c.forecast!.likely - c.expected) > 0.15 * Math.max(120, c.expected - o.t);
    const old = o.t - c.plannedAt, x = c.options[0], valid = !!x && (x.start - c.plannedAt <= 16 ? old < 120 : x.start > o.t + 10);       // "stop now" stays good advice for two hours
    if (same && valid && old < (moved ? 60 : REPLAN)) this.recheck(o, c, wishes);
    else if (this.work.some((w) => w.c === c)) return;
    else this.propose(o, c, wishes);
  }

  /** now: it may stop within days (and always in a demonstration). check: a hand would find something by now. wait: where parts last for
   *  weeks one visit when there is something to find says more than five on the first day. */
  private time(o: Observation, c: Case, top: Suspect): "now" | "check" | "wait" {
    if (o.plant.life === 1) return "now";
    if (top.kind !== "part") return o.t - c.opened >= 10 * o.plant.life ? "check" : "wait";
    if (!c.forecast || c.forecast.comp !== top.comp || c.forecast.mode !== top.mode || o.t - c.looked >= LOOK) this.foresee(o, c, top);
    if (c.forecast!.early - o.t < SOON && o.t - Math.min(o.t, ...c.drifts.map((d) => d.since)) >= SOON) return "now";      // how fast it grows cannot be said in the first days
    return c.forecast!.d >= FELT ? "check" : "wait";
  }
  /** Wear grows. What jumped once and stays is a change somebody made: ask, once per case, before a healthy part is swapped. */
  private jumped(o: Observation, c: Case, top: Suspect) {
    const proven = c.tests.some((t) => t.comp === top.comp && t.positive), long = c.drifts.length > 0 && o.t - Math.min(...c.drifts.map((d) => d.since)) > 600 * o.plant.life;
    if (c.change || (c.forecast?.steady ?? 0) <= (proven ? 0.95 : STILL) || (proven && !long)) return false;           // hands can be wrong too: what was found once and has not grown in ten hours is asked again
    c.change = true; c.ask = changeQuestion(o, c.station); c.state = "asking"; c.options = []; c.chosen = null; c.plannedAt = -1e9;
    this.say(o, "Forecaster", c.station, `The signals jumped and have not grown since (${this.pattern(o, c.station)}). Wear grows. ${c.ask.text}`);
    return true;
  }
  private foresee(o: Observation, c: Case, top: Suspect) { c.forecast = forecast(o, top.comp, top.mode, undefined, undefined, this.ledger); c.looked = o.t; }
  /** What the signals of a station do, in words: the largest changes first. */
  private pattern(o: Observation, station: number) {
    return o.plant.signals.map((s, j) => ({ s, y: level(o, j).y, sd: o.sd[j] })).filter((x) => x.s.station === station && Math.abs(x.y) > x.sd).sort((a, b) => Math.abs(b.y) / b.sd - Math.abs(a.y) / a.sd).slice(0, 3).map((x) => `${low(MEASURE[x.s.measure].name)} ${pct(Math.exp(x.y) - 1)}`).join(", ");
  }

  /** The plan stands, the evidence may have grown: only the Guard looks again. */
  private recheck(o: Observation, c: Case, wishes: Wish[]) {
    c.checks = review(o, c.options[0], c.suspects[0], c.drifts, c.tests, c.plannedAt, this.settings.risk, c.forecast);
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
    c.checks = review(o, x, c.suspects[0], c.drifts, c.tests, c.plannedAt, this.settings.risk, f);
    const good = passes(c.checks);
    if (first) this.say(o, "Forecaster", c.station, `${o.plant.comps[f.comp].name}: ${Math.round(f.d * 100)} % worn. Likely to stop ${o.cal.label(f.likely)}, between ${o.cal.label(f.early)} and ${o.cal.label(f.late)}.${f.fits ? "" : " It does not follow any law I know, so the range is wide."}`);
    if (first || was !== x.id) this.say(o, "Planner", c.station, `${x.label}: about ${this.money(o, Math.max(0, x.cost))}. Doing nothing: about ${this.money(o, none.cost)}. ${x.runs * c.options.length} futures tried.`);
    if (first || was !== x.id || (good && c.state !== "proposed")) this.say(o, "Guard", c.station, spotless(c.checks) ? "All seven rules are met." : good ? `Six rules are met. ${c.checks.find((k) => !k.ok)!.why}.` : `Not yet: ${c.checks.filter((k) => !k.ok).map((k) => `${k.rule.toLowerCase()} (${k.why})`).join(", ")}.`);
    c.state = good ? "proposed" : "asking";
    if (good) this.wish(c, wishes);
  }
  /** An approved plan is watched until the work starts: wear does not read plans. */
  private monitor(o: Observation, c: Case, wishes: Wish[]) {
    let top = c.suspects[0]; const x = c.chosen!, job = o.jobs.find((j) => j.comp === top.comp && j.state !== "done" && j.state !== "cancelled");
    if (!job || job.state !== "planned" || job.kind === "breakdown") return;
    if (o.t - c.looked < LOOK) return;
    // more signals speak while the plan waits: the cause may become clearer, and the technician needs the right one
    const list = diagnose(o, c.station, c.tests, this.ledger), lead = list[0];
    if (lead.kind === "part" && lead.comp === top.comp && lead.mode !== top.mode && lead.p > 0.85) {
      c.suspects = list; top = lead; c.said = { name: nameOf(o, lead), p: lead.p, t: o.t }; wishes.push({ do: "cause", station: c.station, comp: lead.comp, mode: lead.mode });
      this.say(o, "Diagnostician", c.station, `The cause is clearer now: ${nameOf(o, lead)} (${Math.round(lead.p * 100)} %). It is the same part, the plan stands.`);
    }
    this.foresee(o, c, top);
    if (this.jumped(o, c, top)) { wishes.push({ do: "hold", station: c.station, comp: top.comp }); return; }
    const risk = riskUntil(o, c.forecast!, job.at, o.speed[c.station]), late = o.partFor(top.comp) > job.at + 15;                       // late: the supplier has slipped, there will be nothing to put in
    if ((risk <= Math.max(0.25, 3 * this.settings.risk) && !late) || c.worse || o.t - c.plannedAt < AGAIN || this.work.some((w) => w.c === c)) return;
    // quietly look for a better plan. What somebody has approved with open eyes is no news as long as it still is the best one
    const f = c.forecast!, bites = planning(o, f, this.others(c), this.settings.risk), done = (list: Option[]) => { if (c.state === "approved" && c.chosen === x) this.better(o, c, f, list, risk, late, wishes); };
    c.plannedAt = o.t;
    if (this.patient) this.work.push({ c, bites, done }); else done(finish(bites));
  }
  /** Asks again only when another plan is clearly better now than the approved one, and each time it has to be better by more: forecasts
   *  move from hour to hour, and nobody wants to say yes seven times. */
  private better(o: Observation, c: Case, f: Forecast, list: Option[], risk: number, late: boolean, wishes: Wish[]) {
    const x = c.chosen!, best = list[0], is = (k: Option) => !k.none && Math.abs(k.start - x.start) <= 20 && k.speed === x.speed && !(late && (k.buy === "express" || k.buy === "normal")), now = list.find(is), n = c.again ?? 0;
    if (best.none || is(best) || (now && best.cost > Math.max(0.2, 0.9 - 0.2 * n) * now.cost && best.risk > now.risk - 0.15 - 0.15 * n)) return;
    c.worse = true; c.late = late; c.again = n + 1; c.expected = f.likely; c.options = [];
    this.say(o, late ? "Planner" : "Forecaster", c.station, late ? `The spare comes ${o.cal.label(o.partFor(f.comp))}, too late for ${o.cal.label(x.start)}. Here is another plan.` : `It wears faster than expected: ${Math.round(risk * 100)} % chance to break before ${o.cal.label(x.start)}. There is a better plan now.`);
    this.present(o, c, f, list, wishes);
  }

  /** A plan that cannot be made is given up. */
  drop() { this.work.shift(); }
  /** The clock went back to `t`: nothing can have happened later than now. */
  rewound(t: number) { for (const c of this.cases) { c.opened = Math.min(c.opened, t); c.looked = Math.min(c.looked, t); c.plannedAt = Math.min(c.plannedAt, t); c.quietUntil = Math.min(c.quietUntil, t + 120); for (const d of c.drifts) d.since = Math.min(d.since, t); } for (const l of this.log) l.t = Math.min(l.t, t); }
  /** The normal of a signal has been learned (again): see live/live.ts. */
  relearned(signal: number) { this.watcher.relearn(signal); this.watcher.forget([signal]); }
  /** Nothing moves: what is normal, from more readings than before. */
  normal(signal: number, readings: number) { return this.watcher.normal(signal, readings); }
  refined(signal: number, by: number) { this.watcher.refine(signal, by); }

  // ------------------------------------------------------------ what people answer
  answered(o: Observation, c: Case, t: Test, who: string) {
    if (c.ask?.open) c.eyes = { t: o.t, n: (c.eyes?.n ?? 0) + 1 };
    if (!t.positive) { const k = `${t.comp} ${t.tool}`; c.no = { ...c.no, [k]: (c.no?.[k] ?? 0) + 1 }; }
    c.tests.push(t); c.ask = null; c.plannedAt = -1e9;
    this.say(o, "Person", c.station, `${who}: ${o.plant.comps[t.comp].name}, ${t.positive ? "found it" : "nothing unusual"}.`);
  }
  /** A person says that nothing is broken: the load, a setting or the material has changed. From now on this is normal. */
  settled(o: Observation, c: Case, what: string, who: string) {
    for (const [j, s] of o.plant.signals.entries()) if (s.station === c.station) this.watcher.accept(j);
    this.say(o, "Person", c.station, `${who}: ${what}.`); this.close(o, c, "A new normal, no wear", "Learner");
  }
  /** A person has looked at something the library does not know, and says what it is. `worn`: how far it has gone, 0 to 1, by eye.
   *  The agents turn the readings and this name into a failure of their own, and plan with it at once. */
  explained(raw: Observation, c: Case, comp: number, name: string, worn: number, who: string) {
    const o = this.watcher.view(raw), type = o.plant.comps[comp].type, like = LIBRARY[type].modes[0], gain: Partial<Record<Measure, number>> = {}, d = Math.max(0.08, Math.min(0.95, worn)), seen = new Set<Measure>();
    for (const [j, s] of o.plant.signals.entries()) {
      const near = reach(o.plant, j, comp), { y } = level(o, j);
      if (near) seen.add(s.measure);
      if (near && Math.abs(y) > 1.5 * o.sd[j] && (gain[s.measure] === undefined || s.component === comp)) gain[s.measure] = Math.max(-0.9 / d, (Math.exp(y) - 1) / near / d);
    }
    const known = this.ledger.own.find((x) => x.type === type && low(x.name) === low(name));
    c.tests = [{ comp, tool: "look", positive: true, t: o.t }]; c.ask = null; c.plannedAt = -1e9;
    this.say(o, "Person", c.station, `${who}: ${name}, at the ${low(o.plant.comps[comp].name)}.`);
    if (known) {                                         // met before: only what could not be measured then is new, on the scale of what was
      const both = (Object.keys(gain) as Measure[]).filter((m) => known.gain[m]), g = both.reduce((a, m) => a + known.gain[m]! ** 2, 0), scale = g ? Math.max(0.2, both.reduce((a, m) => a + gain[m]! * known.gain[m]!, 0) / g) : 1;
      for (const m of known.unseen.filter((x) => seen.has(x))) known.gain[m] = (gain[m] ?? 0) / scale;
      known.unseen = known.unseen.filter((x) => !seen.has(x)); this.say(o, "Learner", c.station, `${known.name}: I have met it before, and now I know it better.`); return;
    }
    // how fast: from the first sign until now it has come from the first damage to what the person sees
    const since = Math.min(o.t - 60, ...c.drifts.map((x) => x.since)), hours = Math.max(4, ((o.t - since) / 60 / o.plant.life) * (Math.log(1 / D0) / Math.max(0.3, Math.log(d / D0))));
    this.ledger.learn({ type, from: who, name, unseen: (Object.keys(MEASURE) as Measure[]).filter((x) => !seen.has(x)), cause: `Not in the library. ${who} found it and named it.`, share: 0.3, hours: [hours * 0.8, hours * 1.25], stress: 2, gain, notice: d, sense: "something out of the ordinary", minutes: like.minutes, skill: like.skill, tool: "look", finding: low(name), steps: ["Open the guard", `Remove the cause: ${low(name)}`, `Swap the ${low(LIBRARY[type].name)}`, "Turn it by hand", "Refit the guard"] });
    this.say(o, "Learner", c.station, `Learned: ${low(name)} (${this.pattern(o, c.station)}). From now on I look for it at every ${low(LIBRARY[type].name)} of this plant.`);
  }
  approved(o: Observation, c: Case, x: Option, who: string) {
    c.chosen = x; c.state = "approved"; c.worse = c.late = false; c.ask = null;
    this.say(o, "Person", c.station, `${who} approved: ${x.label}.`);
    const { comps } = o.plant, spare = comps[c.suspects[0].comp]?.spare;
    for (const k of this.open()) if (k !== c && k.state !== "approved" && k.options.length && comps[k.suspects[0].comp]?.spare === spare) k.plannedAt = -1e9;          // it counted on the same spare
  }
  /** The spare that this plan counted on has gone to another job. */
  taken(o: Observation, c: Case) { c.options = []; c.checks = []; c.state = "asking"; c.plannedAt = -1e9; this.say(o, "Planner", c.station, `The last ${o.plant.comps[c.suspects[0].comp].spare} has just gone to another job. I plan again.`); }
  declined(o: Observation, c: Case, why: string, who: string) {
    if (c.chosen && o.jobs.some((j) => j.comp === c.suspects[0]?.comp && j.state === "planned")) {                                    // no to the new plan: the one in the book stays, and is not asked about again
      c.state = "approved"; c.options = []; c.ask = null; c.worse = c.late = false; c.plannedAt = o.t + Math.min(720, 120 * 2 ** Math.max(0, (c.again ?? 1) - 1)) - AGAIN;      // two hours of peace, then four, then eight
      this.say(o, "Person", c.station, `${who} said no: ${why}. The plan stays: ${c.chosen.label}.`); return;
    }
    c.quietUntil = o.t + 120 * o.plant.life; c.state = "watching"; c.options = []; c.chosen = null;
    this.say(o, "Person", c.station, `${who} said no: ${why}. The agents look again in ${o.plant.life === 1 ? "two hours" : o.plant.life < 24 ? `${Math.round(2 * o.plant.life)} hours` : `${days(120 * o.plant.life)} days`}.`);
  }
  /** What the technician found when the part was on the bench. `other`: the right part, but another reason than expected; `worn`: how far gone. */
  found(o: Observation, comp: number, right: boolean, who: string, other = "", worn = 0.4) {
    const c = this.open(o.plant.comps[comp].station)[0];
    if (!c) return;
    if (low(other) === low(MODES[c.chosen ? c.forecast?.mode ?? "" : ""]?.name ?? "")) other = "";                 // what was expected, in other words
    if (right && other) this.explained(o, c, comp, other, worn, who);
    const top = c.suspects.find((s) => s.comp === comp && s.kind === "part") ?? c.suspects[0];
    // the right part with another cause is no confirmation: the odds of what was expected go down, and the record says what it was
    const sure = right && !other, part = low(o.plant.comps[comp].name);
    this.ledger.add({ t: o.t, code: top?.mode || "SENSOR", name: other && right ? `${o.plant.comps[comp].name}: ${low(other)}, not ${low(MODES[top.mode]?.name ?? "what was expected")}` : nameOf(o, top), right: sure, note: who });
    const f = c.forecast;
    if (right && !other && f && f.comp === comp && f.points >= 36 * o.plant.life && !f.mode.startsWith("OWN")) this.ledger.wore((Math.log(1 / D0) / f.k) / (((MODES[f.mode].hours[0] + MODES[f.mode].hours[1]) / 2) * 60 * o.plant.life));       // how fast it really went, for the next part
    this.say(o, "Learner", c.station, sure ? `${who} confirms: ${nameOf(o, top)}. Record: ${this.ledger.right} of ${this.ledger.rows.length}.` : right ? `The ${part} was worn, but the cause was another one: ${low(other)}. Record: ${this.ledger.right} of ${this.ledger.rows.length}.` : `${who} found nothing wrong with the ${part}. The odds are corrected.`);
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
