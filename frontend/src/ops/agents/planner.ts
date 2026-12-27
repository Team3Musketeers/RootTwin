// Planner: what to do, when, with whom, and what it costs. It lists every sensible way to deal with the failing part
// (now, in the break, tonight; normal or express spare; full speed or slower) and tries each one in many copies of the
// plant, every copy with another possible truth from the forecaster. "Do nothing" is always on the list, with its price.
import { MODES } from "../library";
import type { Belief, Observation } from "../sensors";
import type { World } from "../world";
import { stakes } from "./diagnostician";
import { riskUntil, type Forecast } from "./forecaster";

export interface Option {
  id: string; label: string; none: boolean;              // none: run to failure
  start: number; stop: string | null;                    // planned stop it falls in
  who: { id: string; name: string; duty: boolean } | null;
  buy: "stock" | "ordered" | "normal" | "express"; eta: number;
  speed: number; backup: boolean;
  cost: number; high: number;                            // average and bad case (9 of 10 are cheaper), against a healthy plant
  risk: number;                                          // chance that it breaks first
  late: number;                                          // average minutes of late orders
  runs: number;
}
export const RUNS = 24;
const HOUR = 60, SLOW = 0.7;

/** Copies of the plant until `until`, each with one possible truth. */
function play(o: Observation, f: Forecast, others: Belief[], act: (w: World) => void, start: number, until: number, i: number) {
  const st = o.plant.comps[f.comp].station, w = o.fork([...others, f.samples[(i * 37) % f.samples.length]], 1000 + i * 7919);
  for (const j of w.jobs) if (j.comp === f.comp && j.state === "planned") j.state = "cancelled";
  act(w);
  w.run(Math.min(start, until));
  const broke = w.failures > 0 && w.down[st] >= 0 || w.jobs.some((j) => j.comp === f.comp && j.kind === "breakdown");
  w.setSpeed(st, 1);
  w.run(until);
  return { w, broke };
}
/** What each copy would cost without this fault: worked out once per plan, all options are compared with the same runs. */
class Healthy {
  private known: number[] = [];
  constructor(private o: Observation, private others: Belief[], readonly until: number) {}
  cost(i: number) {
    const k = this.others.length ? i : 0;
    if (this.known[k] === undefined) { const w = this.o.fork(this.others, 1000 + k * 7919); this.o.plant.stations.forEach((_, s) => w.setSpeed(s, 1)); this.known[k] = w.run(this.until).spent(); }
    return this.known[k];
  }
}
/** Where parts last for weeks a plan may lie weeks ahead, and doing nothing ends in a breakdown next month. Nobody has to live through all the
 *  days until then: one day is taken to be like the other, and what happens later happens tomorrow or the day after, at its own hour.
 *  Wear is hurried in the same way, so what would break before the work begins still does. */
function squeeze(o: Observation, f: Forecast, none: boolean, start: number): { f: Forecast; start: number } {
  if (o.plant.life === 1) return { f, start };
  if (none) return { start, f: { ...f, samples: f.samples.map((s) => { const left = -Math.log(s.d) / s.k; return left < 1800 ? s : { ...s, d: Math.exp(-s.k * (360 + (left % 1440))) }; }) } };
  const days = Math.max(0, Math.floor((start - o.t) / 1440) - 1), at = start - days * 1440, q = (start - o.t) / Math.max(1, at - o.t);
  return days ? { start: at, f: { ...f, samples: f.samples.map((s) => ({ ...s, k: s.k * q })) } } : { f, start };
}
const horizon = (o: Observation, f: Forecast) => Math.min(o.t + 60 * HOUR, f.late + 14 * HOUR);

/** Long work in small bites: a page can give it a few milliseconds per frame and stay smooth. */
export type Bites<T> = Generator<void, T, void>;
export function finish<T>(g: Bites<T>): T { let r = g.next(); while (!r.done) r = g.next(); return r.value; }

function* price(o: Observation, f: Forecast, others: Belief[], base: Omit<Option, "cost" | "high" | "risk" | "late" | "runs">, healthy: Healthy, runs = RUNS): Bites<Option> {
  const c = o.plant.comps[f.comp], { until } = healthy, near = squeeze(o, f, base.none, base.start), costs: number[] = [], went: { cost: number; late: number }[][] = [[], []];          // went: runs that held, runs that broke
  for (let i = 0; i < runs; i++) {
    const { w, broke } = play(o, near.f, others, (x) => {
      if (base.buy === "normal" || base.buy === "express") x.buy(c.spare, base.buy === "express");
      if (near.start < base.start) for (const d of x.deliveries) if (d.part === c.spare) d.at = Math.min(d.at, near.start - 20);
      if (!base.none) x.schedule(f.comp, f.mode, near.start, base.who?.id ?? null);
      x.setSpeed(c.station, base.speed); x.setBackup(c.station, base.backup);
    }, base.none ? until : near.start, until, i);
    costs.push(w.spent() - healthy.cost(i)); went[broke ? 1 : 0].push({ cost: costs[i], late: w.orders.reduce((a, x) => a + x.late, 0) });
    if (i % 6 === 5) yield;
  }
  // the runs say what each end costs, all versions of the truth say how likely it is: finer than one run in 24
  const seen = went[1].length / runs, risk = base.none ? seen : riskUntil(o, f, base.start, base.speed), share = went[0].length && went[1].length ? risk : seen, mean = (k: "cost" | "late") => went.reduce((a, x, i) => (x.length ? a + ((i ? share : 1 - share) * x.reduce((s, y) => s + y[k], 0)) / x.length : a), 0);
  costs.sort((a, b) => a - b);
  return { ...base, cost: mean("cost"), high: costs[Math.floor(0.9 * (runs - 1))], risk, late: mean("late"), runs };
}

export const plan = (o: Observation, f: Forecast, others: Belief[], limit: number) => finish(planning(o, f, others, limit));
export function* planning(o: Observation, f: Forecast, others: Belief[], limit: number): Bites<Option[]> {      // limit: the risk of a breakdown the plant manager accepts
  const c = o.plant.comps[f.comp], st = o.plant.stations[c.station], m = MODES[f.mode], spare = o.plant.spares[c.spare], job = m.minutes + 14, now = o.t + 15;
  const have = o.partFor(f.comp), routes: { buy: Option["buy"]; eta: number }[] = have <= o.t ? [{ buy: "stock", eta: o.t }] : have < Infinity ? [{ buy: "ordered", eta: have }] : [];
  if (have > o.t + spare.expressHours * HOUR) {
    routes.push({ buy: "express", eta: o.t + spare.expressHours * HOUR + o.supplierDelay * 30 });
    if (have === Infinity) routes.push({ buy: "normal", eta: o.t + spare.leadHours * HOUR + o.supplierDelay * HOUR });
  }
  const list: Option[] = [], known = new Set<string>(), healthy = new Healthy(o, others, horizon(o, f));
  const add = function* (r: { buy: Option["buy"]; eta: number }, start: number, speed: number, stop: string | null): Bites<void> {
    const key = `${r.buy}|${Math.round(start / 10)}|${speed}`;
    if (known.has(key)) return;
    known.add(key);
    const free = o.people(m.skill, start), who = free.find((p) => p.duty) ?? free[0] ?? null;
    const when = stop ? `In the ${stop.toLowerCase()}` : start <= now + 1 ? "Stop now" : "As soon as the spare is here";
    list.push(yield* price(o, f, others, { id: key, none: false, start, stop, who, buy: r.buy, eta: r.eta, speed, backup: !!st.backup, label: `${when}, ${o.cal.label(start)}${speed < 1 ? ", slower until then" : ""}` }, healthy));
  };
  for (const r of routes) {
    const ready = Math.max(now, r.eta + (r.eta > o.t ? 20 : 0)), any = o.cal.nextStop(ready), long = o.cal.nextStop(ready, job * 0.8);
    yield* add(r, ready, 1, null);
    if (any) yield* add(r, any.at, 1, any.name);
    if (long) yield* add(r, long.at, 1, long.name);
  }
  // too risky to wait at full speed? then also try it slower
  for (const x of [...list].filter((x) => x.risk > limit * 0.5 && x.start > now + HOUR).sort((a, b) => a.cost - b.cost).slice(0, 3)) yield* add({ buy: x.buy, eta: x.eta }, x.start, SLOW, x.stop);
  list.push({ ...(yield* price(o, f, others, { id: "none", label: "Do nothing, repair when it breaks", none: true, start: f.likely, stop: null, who: null, buy: "ordered", eta: have, speed: 1, backup: !!st.backup }, healthy)), buy: have < Infinity ? "ordered" : "express" });
  return rank(list, limit);
}
/** Best first: average cost, plus a part of what the bad case would add. A careful manager weighs the bad case more, a
 *  plan above the risk limit has to be clearly cheaper. "Do nothing" is on the list for its price, never as advice. */
export function rank(list: Option[], limit: number) {
  const care = limit <= 0.05 ? 0.6 : limit <= 0.12 ? 0.3 : 0.1, score = (x: Option) => (x.cost + care * Math.max(0, x.high - x.cost)) * (x.risk > limit ? 1.15 : 1);
  return [...list].sort((a, b) => Number(a.none) - Number(b.none) || score(a) - score(b));
}

export interface Wait { t: number; cost: number; risk: number; stop: string | null }
/** The price of waiting: what the same swap costs if it is done at each later hour. */
export const waiting = (o: Observation, f: Forecast, others: Belief[], hours = 30, runs = 10) => finish(pricing(o, f, others, hours, runs));
export function* pricing(o: Observation, f: Forecast, others: Belief[], hours = 30, runs = 10): Bites<Wait[]> {
  const healthy = new Healthy(o, others, horizon(o, f)), c = o.plant.comps[f.comp], st = o.plant.stations[c.station], have = o.partFor(f.comp), spare = o.plant.spares[c.spare], out: Wait[] = [];
  const fast = o.t + spare.expressHours * HOUR + o.supplierDelay * 30, slow = o.t + spare.leadHours * HOUR + o.supplierDelay * HOUR;
  const first = Math.min(have, fast) + 20, step = 60;
  for (let t = Math.max(o.t + 15, first); t <= o.t + hours * HOUR; t += step) {
    const s = o.cal.nextStop(t), at = s && s.at < t + step ? s.at : t, buy = have <= at ? "ordered" as const : slow + 20 <= at ? "normal" as const : "express" as const;
    const x = yield* price(o, f, others, { id: "", label: "", none: false, start: at, stop: s && s.at < t + step ? s.name : null, who: o.people(MODES[f.mode].skill, at)[0] ?? null, buy, eta: at, speed: 1, backup: !!st.backup }, healthy, runs);
    out.push({ t: at, cost: x.cost, risk: x.risk, stop: x.stop });
  }
  return out;
}

export interface Blast { station: number; after: number | null }
/** If the part broke this minute: how long until each station stands still, and which orders would be late. */
export function blast(o: Observation, comp: number, mode: string, hours = 24) {
  const st = o.plant.comps[comp].station, w = o.fork([{ comp, mode, d: 0.9999, k: 1 }], 5), h = o.fork([], 5), after: (number | null)[] = o.plant.stations.map(() => null), end = o.t + hours * HOUR;
  while (w.t < end) {
    w.step(1); h.step(1);
    if (!w.cal.inStop(w.t)) o.plant.stations.forEach((_, i) => { if (after[i] === null && (i === st ? w.running(i) <= 0 : w.idle[i] > 3 && h.idle[i] < 1)) after[i] = w.t - o.t; });
  }
  w.run(end + 24 * HOUR); h.run(end + 24 * HOUR);
  return {
    stations: after.map((x, station): Blast => ({ station, after: x })), back: w.jobs.find((j) => j.comp === comp)?.at ?? end, money: w.spent() - h.spent(), stopMin: w.stopMin - h.stopMin,
    orders: w.orders.map((x, i) => ({ id: x.id, customer: x.customer, late: x.late - h.orders[i].late })).filter((x) => x.late > 1),
    crash: stakes(o, comp, mode).crash,
  };
}
