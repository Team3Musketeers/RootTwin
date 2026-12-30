// A plant that only talks: for the tests of live data, and for the live page when there is no server (source.ts). The hidden truth is a World with wear, outside it is
// nothing but the messages the connector sends. And its people, who answer, say yes and do the work with their hands.
import { passes } from "../agents";
import { mayUse, MEASURE, MODES, TOOL, type Tool } from "../library";
import { HALL, type Plant } from "../pack";
import { expected, reach } from "../sensors";
import { byEye, type Happening } from "../session";
import { isStranger } from "../strangers";
import { Rng, World } from "../world";
import { PlantClock, sensorName, type Telemetry } from "./feed";
import type { LiveSession } from "./live";

export interface How { every?: number; memory?: number; tells?: boolean; day?: number; start?: string; base?: number[] }     // minutes between messages; noise that remembers; what the controller tells of itself; °C the hall swings; normal of each signal against the pack
class Truth extends World { protected work() { /* only hands repair */ } }
export class Pretend {
  readonly world: Truth; private readonly epoch: number; private rng: Rng; private noise: number[]; private vary: number[]; private wrong: number[]; private creep: number[]; private iron: number[]; private made: number[]; private queue: Happening[]; private every: number;
  constructor(readonly plant: Plant, seed: number, happenings: Happening[] = [], readonly how: How = {}) {
    const all = (v: number) => plant.signals.map(() => v);
    this.world = new Truth(plant, seed); this.rng = new Rng(seed ^ 0x2f6e2b1); this.every = how.every ?? 1;
    this.noise = all(0); this.wrong = all(0); this.creep = all(0); this.vary = all(0).map(() => this.rng.between(0.8, 1.2)); this.iron = plant.signals.map((s) => s.normal); this.made = plant.stations.map(() => 0);
    this.queue = [...happenings].sort((a, b) => a.at - b.at);
    const day = new PlantClock(plant); day.t("2026-12-28T12:00:00Z"); this.epoch = Date.parse(how.start ?? day.iso(0));           // the first shift of a Monday begins, on the clock of that plant
  }
  get t() { return this.world.t; }
  /** Goes on for one message period, and what every station says at the end of it. */
  step(): { station: string; m: Telemetry }[] {
    const w = this.world, { plant, how } = this;
    while (this.queue.length && this.queue[0].at <= w.t) this.happen(this.queue.shift()!);
    w.step(this.every);
    const ts = new Date(this.epoch + w.t * 60_000).toISOString(), stop = w.cal.inStop(w.t - 1e-6), f = how.memory ?? 0.3, air = 22 + (how.day ?? 0) * Math.sin((2 * Math.PI * (w.cal.minute(w.t) - 540)) / 1440), out: { station: string; m: Telemetry }[] = [];
    if (plant.pack.ambient) out.push({ station: HALL, m: { ts, sensors: { hall: air + 0.2 * this.rng.normal() } } });
    for (const s of plant.stations) {
      const on = !stop && w.running(s.index) > 0 && w.idle[s.index] <= 3, speed = on ? w.speed[s.index] : 0, sensors: Record<string, number> = {};
      this.made[s.index] += on ? (60 / s.cycleSec) * this.every * speed : 0;
      plant.signals.forEach((g, j) => {
        if (g.station !== s.index || g.virtual) return;
        const m = MEASURE[g.measure]; this.wrong[j] += (this.creep[j] * this.every) / 60;
        this.noise[j] = f * this.noise[j] + Math.sqrt(1 - f * f) * this.rng.normal();
        let k = how.base?.[j] ?? 1;
        for (const c of s.comps) { const x = w.wear[c]; if (x) k += (MODES[x.mode].gain[g.measure] ?? 0) * reach(plant, j, c) * x.d * this.vary[j]; }
        let v = on ? expected(g.measure, g.normal, speed) * Math.max(0.05, k) : g.measure === "temperature" ? 22 : g.measure === "cycle" || g.measure === "particles" ? NaN : 0.03 * g.normal;
        if (g.measure === "temperature") v = this.iron[j] += (v + air - 22 - this.iron[j]) * (1 - Math.exp(-this.every / 25));
        if (!Number.isNaN(v)) sensors[sensorName(plant, j)] = v * (1 + m.noise * this.noise[j]) * (1 + this.wrong[j]);
      });
      out.push({ station: s.id, m: { ts, sensors, source: "plc", ...(how.tells === false ? {} : { run: { on, speed: w.speed[s.index], count: Math.floor(s.index === plant.stations.length - 1 ? w.good : this.made[s.index]) } }) } });
    }
    return out;
  }
  private happen(h: Happening) {
    if (h.do === "wear") { const c = this.plant.comps.findIndex((x) => x.key === h.comp); if (!this.world.wear[c]) this.world.damage(c, h.mode!, h.hours ?? 30); }
    else if (h.do === "creep") this.creep[this.plant.signals.findIndex((s) => s.tag === h.tag)] = h.perHour;
  }
  // ---- hands
  lock(comp: number) { this.world.jobs.push({ id: -1, comp, mode: "", kind: "planned", state: "working", at: 0, who: null, left: 1e9, minutes: 0, from: 0, locked: true }); this.again(this.plant.comps[comp].station); }
  /** The flow of the line has to be worked out anew. */
  private again(st: number) { this.world.setSpeed(st, this.world.speed[st]); }
  swap(comp: number) { const w = this.world, x = w.wear[comp], st = this.plant.comps[comp].station; w.wear[comp] = null; w.jobs = w.jobs.filter((j) => j.comp !== comp); if (w.down[st] === comp) w.down[st] = -1; this.again(st); return x; }
  probe(comp: number, tool: Tool) { const x = this.world.wear[comp], right = !!x && MODES[x.mode].tool === tool; return this.rng.next() < (right ? (x.d > 0.06 ? 0.95 : 0.5) : x && x.d > 0.1 ? 0.3 : 0.04); }
  sensor(j: number) { const bad = this.creep[j] !== 0; this.creep[j] = this.wrong[j] = 0; return bad; }
}

/** The people of the plant. They reach the agents only through act(), and the machines only with their hands. */
export function people(who: () => LiveSession, plant: Pretend, delay = 15) {
  const ready = new Map<string, number>(), end = new Map<number, number>(), coming: { part: string; at: number }[] = [];
  return () => {
    const live = who(), t = plant.t, w = live.world, wait = (k: string, min = delay) => { if (!ready.has(k)) ready.set(k, t + min); return t >= ready.get(k)!; }, act = (a: Parameters<LiveSession["act"]>[0], p: string) => void live.act(a, p);
    for (const o of live.out.splice(0)) { if (o.do === "speed") plant.world.setSpeed(live.plant.stations.findIndex((s) => s.id === o.station), o.speed); else if (o.do === "order") coming.push({ part: o.part, at: t + o.hours * 60 }); }
    for (const a of [...coming]) if (t >= a.at) { coming.splice(coming.indexOf(a), 1); act({ do: "arrived", part: a.part as never }, "store"); }
    for (const e of live.errands) if (wait(`errand${e.id}`)) { if (e.do === "buy") coming.push({ part: e.part, at: t + live.plant.spares[e.part][e.express ? "expressHours" : "leadHours"] * 60 }); else plant.world.setSpeed(e.station, e.speed); act({ do: "done", errand: e.id }, "store"); }      // somebody phones the supplier, somebody turns the knob
    for (const k of live.tasks) if (wait(`task${k.id}`, TOOL[k.tool].minutes + 5)) {
      const c = live.agents.open().find((x) => x.id === k.caseId), at = c?.ask?.open ? live.plant.stations[c.station].comps.find((x) => isStranger(plant.world.wear[x]?.mode)) : undefined;
      if (at !== undefined) act({ do: "explain", task: k.id, comp: at, name: MODES[plant.world.wear[at]!.mode].name, worn: byEye(plant.world.wear[at]!.d) }, k.who); else act({ do: "answer", task: k.id, positive: plant.probe(k.comp, k.tool) }, k.who);
    }
    const free = live.plant.pack.crew.filter((p) => w.cal.onDuty(p, t) && !live.tasks.some((k) => k.who === p.id) && !w.jobs.some((j) => j.who === p.id && /ing$/.test(j.state)));
    if (free.length) for (const c of live.agents.open()) {
      const top = c.suspects[0], able = c.ask ? free.findIndex((p) => mayUse(p, c.ask!.tool)) : -1;
      if (c.ask && !live.tasks.some((k) => k.caseId === c.id) && able >= 0 && wait(`${c.id}ask${c.ask.comp}${c.ask.tool}`)) act({ do: "send", case: c.id, who: free.splice(able, 1)[0].id, comp: c.ask.comp, tool: c.ask.tool }, "lead");
      else if (top?.kind === "sensor" && top.p > 0.75 && !c.ask && free.length && t - c.opened > 60 && wait(`${c.id}sensor`)) act({ do: "sensor", case: c.id, bad: plant.sensor(top.signal) }, free[0].id);
      else if (c.state === "proposed" && c.options.length && passes(c.checks) && wait(`${c.id}plan${c.options[0].id}`)) act({ do: "approve", case: c.id, option: c.options[0].id }, "Lea");
    }
    for (const j of w.jobs) {
      const part = live.plant.comps[j.comp].spare, p = w.people(MODES[j.mode].skill)[0];
      if (j.state === "planned" && t >= j.at && (w.stock[part] ?? 0) > 0 && p && !end.has(j.id)) { end.set(j.id, t + j.minutes + 14 + (p.duty ? 0 : 60)); act({ do: "start", job: j.id }, p.p.id); plant.lock(j.comp); }
      else if (j.state === "working" && t >= (end.get(j.id) ?? Infinity)) { end.set(j.id, Infinity); const x = plant.swap(j.comp); act({ do: "finish", job: j.id, worn: !!x, other: x && isStranger(x.mode) && !j.mode.startsWith("OWN") ? MODES[x.mode].name : "", far: byEye(x?.d ?? 0) }, j.who!); }
    }
  };
}
