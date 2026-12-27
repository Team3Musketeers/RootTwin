// The state of the live agents as text: for the file that survives a restart, and for the browsers that look at it.
// JSON knows no NaN, no Infinity and no Map, and all three mean something here (NaN: no reading, Infinity: no spare on the way),
// so they are written out in one place.
import type { Plant } from "../pack";
import type { Case } from "../agents";
import { keep, LiveSession } from "./live";

/** `short`: six digits, for browsers. The file keeps every digit: a restart changes nothing at all. */
export const write = (x: unknown, short = false) => JSON.stringify(x, (_, v: unknown) =>
  typeof v === "number" ? (Number.isFinite(v) ? (short && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v) : Number.isNaN(v) ? "~nan" : v > 0 ? "~inf" : "~-inf") : v instanceof Map ? { "~map": [...v] } : v instanceof Set ? [...v] : v);
export const read = (s: string): unknown => JSON.parse(s, (_, v: unknown) => (v === "~nan" ? NaN : v === "~inf" ? Infinity : v === "~-inf" ? -Infinity : v && typeof v === "object" && "~map" in v ? new Map(v["~map"] as [unknown, unknown][]) : v));

type Bag = Record<string, unknown>;
const without = (o: object, not: string[]): Bag => Object.fromEntries(Object.entries(o).filter(([k, v]) => !not.includes(k) && typeof v !== "function"));
const inside = (l: LiveSession) => l as unknown as { slowed: Map<number, { c: Case; from: number }> } & Bag;
const crew = (l: LiveSession) => l.agents as unknown as { seq: number; watcher: Bag & { drifts: Map<number, unknown> } };
const PARTS = ["plant", "feed", "world", "sensors", "agents", "queue", "wishes", "slowed", "out", "learn", "end", "over", "errors", "can"];

/** Everything that is needed to go on as if nothing had happened. Only between two readings: a plan in the making is not kept. */
export function dump(l: LiveSession) {
  const a = l.agents;
  return {
    v: 2, pack: l.plant.pack.id, epoch: l.feed.clock.epoch, feed: without(l.feed, ["plant", "clock", "names", "unknown"]), unknown: [...l.feed.unknown], sensors: without(l.sensors, []),
    live: without(l, PARTS), slowed: [...inside(l).slowed].map(([s, x]) => [s, x.c.id, x.from] as const), can: l.can, world: { ...without(l.world, ["plant", "cal", "rng", "log"]), seed: l.world.rng.s },
    agents: { cases: a.cases, log: a.log.slice(-400), rows: a.ledger.rows, own: a.ledger.own, life: a.ledger.life, settings: a.settings, seq: crew(l).seq, watcher: without(crew(l).watcher, []) },
  };
}
type Doc = ReturnType<typeof dump>;
function put(l: LiveSession, d: Omit<Doc, "v" | "pack" | "sensors">) {
  const { seed, ...world } = d.world, a = l.agents;
  l.feed.clock.epoch = d.epoch; Object.assign(l.feed, d.feed); l.feed.unknown.clear(); d.unknown.forEach((x) => l.feed.unknown.add(x));
  Object.assign(l, d.live); l.settleIn(); Object.assign(l.world, world); l.world.rng.s = seed;
  Object.assign(a, { cases: d.agents.cases, log: d.agents.log, settings: d.agents.settings }); Object.assign(a.ledger, { rows: d.agents.rows, own: d.agents.own, life: d.agents.life }); a.ledger.remember();
  inside(l).slowed = new Map(d.slowed.map(([s, id, from]) => [s, { c: a.cases.find((c) => c.id === id)!, from: from ?? 1 }])); if (d.can) l.can = d.can;
}
export function restore(plant: Plant, d: Doc, learn?: number): LiveSession {
  if (d.v !== 2 || d.pack !== plant.pack.id) throw new Error("made for another plant or by another version");
  const l = new LiveSession(plant, learn), c = crew(l);
  put(l, d); Object.assign(l.sensors, d.sensors); Object.assign(c.watcher, d.agents.watcher); c.seq = d.agents.seq;
  for (const k of l.agents.cases) k.drifts = k.drifts.map((x) => (c.watcher.drifts.get(x.signal) as typeof x | undefined) ?? x);      // the same object in the running program, not only an equal one
  return l;
}

// ------------------------------------------------------------ for browsers
const SERIES = ["r", "x", "ran"] as const;
/** What travels: the small blocks whole, of the long series only the rows after `after` (null: from the beginning). */
export function view(l: LiveSession, rev: number, after: number | null) {
  const d = dump(l), s = l.sensors, i = after === null ? 0 : s.times.findIndex((t) => t > after), from = i < 0 ? s.times.length : i, cut = <T>(a: T[]) => a.slice(from);
  return { k: "state" as const, rev, after, epoch: d.epoch, feed: { ...d.feed, open: new Map() }, unknown: d.unknown, live: d.live, slowed: d.slowed, can: d.can, world: d.world,
    normal: { mean: s.mean, sd: s.sd, phi: s.phi }, rows: { times: cut(s.times), hall: cut(s.hall), product: cut(s.product), r: s.r.map(cut), x: s.x.map(cut), ran: s.ran.map(cut) },
    agents: { ...d.agents, log: d.agents.log.slice(-200), watcher: {} } };
}
export type State = ReturnType<typeof view>;
/** The browser's side: the same LiveSession as on the server, filled from messages instead of from the plant. All that the pages
 *  read, and work out for a picture (price of waiting, blast radius, time machine), runs on it unchanged. It never decides
 *  anything: acts go to the server and come back as a new state. */
export class Mirror {
  readonly live: LiveSession; rev = -1;
  constructor(plant: Plant) { this.live = new LiveSession(plant); }
  /** False: something is missing in between, ask for the whole picture. */
  take(m: State): boolean {
    const s = this.live.sensors, last = s.times.length ? s.times[s.times.length - 1] : null, long = [s.times, s.hall, s.product, ...s.r, ...s.x, ...s.ran] as unknown[][];
    if (m.after === null) for (const a of long) a.length = 0; else if (m.after !== last) return false;
    s.times.push(...m.rows.times); s.hall.push(...m.rows.hall); s.product.push(...m.rows.product); for (const k of SERIES) m.rows[k].forEach((row, i) => s[k][i].push(...row));
    while (s.times.length > keep(this.live.plant)) for (const a of long) a.shift();
    Object.assign(s, m.normal); put(this.live, m); this.rev = m.rev;
    return true;
  }
}
