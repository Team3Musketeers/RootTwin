// Where a live plant comes from. On the RootTwin server: the night watch sends its state, answers go back (roottwin/live.py).
// Without a server, for the online version: the same night watch runs in this page and listens to a plant that only talks
// (pretend.ts). Either way the page gets nothing but the state of a LiveSession, and hands in acts.
import { complete, PACKS, type PlantPack } from "../pack";
import { LIBRARY, MODES, type Tool } from "../library";
import { STRANGERS } from "../strangers";
import { byEye } from "../session";
import { WEB } from "../../web";
import { LiveSession, type LiveAct } from "./live";
import { Pretend } from "./pretend";
import { Mirror, read, type State } from "./state";

export interface Me { name: string | null; role: string | null; may: string[] }
export interface Wire { at: number; topic: string; body: string }
export type Bench = [worn: boolean, far: number, other: string];
/** An approved work order on its way to the maintenance system of the company (roottwin/enterprise/outbox.py). */
export interface Sent { key: string; ref: string; state: "ready" | "sending" | "waiting" | "unsure" | "sent" | "look" | "refused" | "withdrawn"; remote: string | null; why: string; system: string; tested: string; title: string; start: string; by: string; hold: string }
export interface Source {
  readonly live: LiveSession; readonly simulated: boolean; readonly from: string; readonly me: Me;
  /** Counts the states that came in: the page looks when it changes. */
  rev: number;
  /** open: messages come in · quiet: the plant has not spoken for a while · asleep: the agents do not run, the server starts them again ·
   *  lost: no way to the server, tries again by itself. */
  readonly state: "open" | "quiet" | "asleep" | "lost"; readonly wire: Wire[];
  /** Stations whose clock is wrong, and by how many minutes; what else the people who look after it should know. */
  readonly clocks: Record<string, number>; readonly trouble: string | null;
  act(a: LiveAct, who: string): Promise<string | null>;
  hand: ((what: string, ...args: (string | number)[]) => Promise<unknown>) | null;
  /** Work orders for the maintenance system; null: none is connected, they stay here. */
  readonly orders: Sent[] | null;
  /** Tries an order again that was refused or that nobody was sure of. */
  resend(key: string): Promise<string | null>;
  /** The agents are still learning the normal, faster than the plant will run later. */
  readonly warming: boolean;
  open(): void; close(): void;
}
const LINES = 60;

/** What a jury can break, in words: kinds of the simulated PLC (roottwin/enterprise/plc_sim.py) and the modes behind them here. */
export const TROUBLE: { kind: string; mode: string; type: string; name: string }[] = [
  ["spall", "BRG-SPALL"], ["dry", "BRG-LUBE"], ["winding", "MOT-WIND"], ["rotor", "MOT-ROTOR"], ["spider", "CPL-SPIDER"], ["alignment", "CPL-ALIGN"], ["pitting", "GBX-PIT"], ["oil", "GBX-OIL"], ["belt", "BLT-SLIP"], ["crack", "SHF-CRACK"], ["cavitation", "PMP-CAV"], ["leak", "SEA-LEAK"], ["piston", "CYL-LEAK"], ["spool", "VLV-STICK"], ["clogged", "FLT-CLOG"], ["nut", "SCR-WEAR"], ["brake", "X-BRAKE"], ["creep", "X-CREEP"], ["thick", "X-OIL"], ["hose", "X-HOSE"],
].map(([kind, mode]) => { const m = Object.values(LIBRARY).flatMap((c) => c.modes.map((x) => ({ ...x, type: c.type }))).find((x) => x.code === mode) ?? STRANGERS.find((x) => x.code === mode)!; return { kind, mode, type: m.type, name: m.name }; });

// ------------------------------------------------------------ the server
interface Pulse { watching: boolean; silent: number | null; clocks: Record<string, number>; trouble: string | null }
export interface About { on: boolean; pack: PlantPack | null; simulated: boolean; source: string; me: Me; login: boolean; watching: boolean }
export async function about(): Promise<About | null> {
  if (WEB) return null;
  try { const r = await fetch("/live"); return r.ok && r.headers.get("content-type")?.includes("json") ? ((await r.json()) as About) : null; } catch { return null; }
}
export async function login(name: string, password: string): Promise<string | null> {
  const r = await fetch("/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, password }) }).catch(() => null);
  return r?.ok ? null : (((await r?.json().catch(() => null)) as { detail?: string } | null)?.detail ?? "The server does not answer.");
}
const post = async (path: string, body: object) => { const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null), j = (await r?.json().catch(() => null)) as { detail?: string; result?: unknown } | null; return { ok: !!r?.ok, why: typeof j?.detail === "string" ? j.detail : "The server does not answer.", result: j?.result }; };

export class ServerSource implements Source {
  rev = 0; readonly wire: Wire[] = []; readonly simulated: boolean; readonly from: string; readonly me: Me; hand: Source["hand"];
  private mirror: Mirror; private ear: EventSource | null = null; private down = false; private pulse: Pulse = { watching: true, silent: 0, clocks: {}, trouble: null };
  /** The session has ended: somebody has to log in again. */
  onOut: (() => void) | null = null;
  constructor(a: About) {
    this.mirror = new Mirror(complete(a.pack!)); this.simulated = a.simulated; this.from = a.source; this.me = a.me;
    this.hand = a.simulated ? async (what, ...args) => (await post("/live/hand", { do: what, args })).result : null;
  }
  get live() { return this.mirror.live; }
  readonly warming = false; orders: Sent[] | null = null;
  async resend(key: string) { const r = await post("/live/orders", { key }); return r.ok ? null : r.why; }
  get clocks() { return this.pulse.clocks ?? {}; } get trouble() { return this.pulse.trouble; }
  get state() { return this.down ? "lost" : !this.pulse.watching ? "asleep" : (this.pulse.silent ?? 0) > (this.simulated ? 15 : 60) ? "quiet" : "open"; }
  open() {
    this.ear?.close();
    const ear = this.ear = new EventSource("/live/stream");
    ear.onmessage = (e) => {
      if (this.ear !== ear) return;
      const m = read(e.data as string) as State | { k: "hello" } | { k: "orders"; rows: Sent[]; connected: boolean } | ({ k: "pulse" } & Pulse);
      this.down = false;
      if (m.k === "pulse") { const was = this.state; this.pulse = m; if (this.state !== was) this.rev++; return; }
      if (m.k === "orders") { this.orders = m.connected ? m.rows : null; this.rev++; return; }
      if (m.k !== "state") return;
      if (!this.mirror.take(m)) { this.open(); return; }                       // a gap: the server sends the whole picture to who comes new
      this.rev++; this.log(m);
    };
    ear.onerror = () => { if (this.ear !== ear) return; this.down = true; this.rev++; if (ear.readyState === EventSource.CLOSED) setTimeout(() => void this.again(ear), 3000); };
  }
  /** The server is there but does not let this page in: the login has run out, or somebody was removed. */
  private async again(ear: EventSource) { const a = await about(); if (this.ear !== ear) return; if (a?.on && !a.pack && this.onOut) this.onOut(); else this.open(); }
  /** The newest row, as it came over the wire: for those who want to see that it is not a film. */
  private log(m: State) { const { plant, sensors: s } = this.live, i = s.times.length - 1; if (i < 0 || m.after === null) return; for (const st of plant.stations) this.wire.push({ at: s.times[i], topic: `factory/${plant.pack.id}/${st.id}/telemetry`, body: plant.signals.map((g, j) => ({ g, j })).filter(({ g, j }) => g.station === st.index && !Number.isNaN(s.x[j][i])).map(({ g, j }) => `${g.tag} ${s.x[j][i].toPrecision(4)} ${g.unit}`).join("  ") }); this.wire.splice(0, this.wire.length - LINES); }
  async act(a: LiveAct, who: string) { const r = await post("/live/act", { a, who }); return r.ok ? null : r.why; }
  close() { this.ear?.close(); this.ear = null; }
}

// ------------------------------------------------------------ everything in this page
const BEAT = 200;                                        // ms between two messages of the plant
export class PageSource implements Source {
  rev = 0; readonly wire: Wire[] = []; readonly simulated = true; readonly from = "a simulated plant in this page"; readonly me: Me = { name: null, role: "everything", may: ["*"] }; readonly live: LiveSession;
  private truth: Pretend; private pace = 300; private timer = 0; private due = 0; private coming: { part: string; at: number }[] = [];
  constructor(pack: PlantPack = PACKS[0]) {
    const plant = complete(structuredClone(pack)); this.live = new LiveSession(plant); this.live.can = { store: true, speed: true }; this.truth = new Pretend(plant, 1 + Math.floor(Math.random() * 1e6), [], { every: 1, day: 2 });
  }
  /** The first morning, quickly: the agents learn the normal. */
  get warming() { return this.truth.t < 390; }
  open() { this.close(); const go = () => { if (this.warming) { this.warm(); this.timer = window.setTimeout(go, 10); } else this.timer = window.setInterval(() => this.beat(), BEAT); }; go(); }
  private warm() {
    const until = performance.now() + 14;
    while (this.warming && performance.now() < until) { if (!this.live.pump(6)) for (const { station, m } of this.truth.step()) this.live.tell(station, m); }
    this.rev++;
  }
  readonly state = "open" as const; readonly orders = null; readonly clocks = {}; readonly trouble = null; resend() { return Promise.resolve(null); }
  private beat() {
    if (document.hidden) return;
    const from = this.live.t, { plant } = this.live;
    if (!this.live.agents.busy) for (this.due += (this.pace / 60) * (BEAT / 1000); this.due >= 1; this.due--) for (const { station, m } of this.truth.step()) { this.live.tell(station, m); if (Object.keys(m.sensors).length) this.wire.push({ at: this.truth.t, topic: `factory/${plant.pack.id}/${station}/telemetry`, body: JSON.stringify({ ts: m.ts, sensors: Object.fromEntries(Object.entries(m.sensors).map(([k, v]) => [k, Number(v.toPrecision(4))])), ...(m.run ? { run: m.run } : {}) }) }); }
    this.wire.splice(0, Math.max(0, this.wire.length - LINES));
    this.live.pump(12);
    for (const o of this.live.out.splice(0)) { if (o.do === "speed") this.truth.world.setSpeed(plant.stations.findIndex((s) => s.id === o.station), o.speed); else if (o.do === "order") this.coming.push({ part: o.part, at: this.live.t + o.hours * 60 }); }
    for (const d of this.coming.filter((x) => x.at <= this.live.t)) { this.coming.splice(this.coming.indexOf(d), 1); void this.live.act({ do: "arrived", part: d.part as never }, "store"); }
    if (this.live.t !== from) this.rev++;
  }
  async act(a: LiveAct, who: string) { const p = this.live.act(a, who); while (this.live.pump(8)) await new Promise((r) => setTimeout(r, 0)); this.rev++; return p; }
  hand = (what: string, ...args: (string | number)[]): Promise<unknown> => {
    const { plant } = this.live, t = this.truth, w = t.world, key = String(args[0]), c = plant.comps.findIndex((x) => x.key === key), st = plant.stations.findIndex((s) => s.id === key), done = (x: unknown) => Promise.resolve(x);
    switch (what) {
      case "Lock": t.lock(c); return done(true);
      case "Swap": { const x = t.swap(c), s = x && STRANGERS.find((q) => q.code === x.mode); return done([!!x, x?.d ?? 0, s ? s.name : ""] satisfies Bench); }
      case "Probe": return done(t.probe(c, args[1] as Tool));
      case "Look": { const at = plant.stations[st].comps.filter((q) => w.wear[q]).sort((p, q) => w.wear[q]!.d - w.wear[p]!.d)[0], x = at === undefined ? null : w.wear[at]!; return done(x && x.d > 0.05 ? [plant.comps[at].key, MODES[x.mode].name, byEye(x.d)] : ["", "", 0]); }
      case "NewSensor": return done(t.sensor(plant.signals.findIndex((s) => s.tag === key)));
      case "Trouble": { const m = TROUBLE.find((x) => x.kind === args[1]); if (!m || c < 0 || w.wear[c] || plant.comps[c].type !== m.type) return done(false); w.damage(c, m.mode, Number(args[2])); return done(true); }
      case "Pace": this.pace = Math.max(1, Math.min(1500, Number(args[0]))); return done(true);
      default: return done(false);
    }
  };
  close() { clearTimeout(this.timer); clearInterval(this.timer); }
}
