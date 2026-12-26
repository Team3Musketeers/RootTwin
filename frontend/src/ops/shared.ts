// One shift on several devices. The server (roottwin/rooms.py) only puts the acts of all players in order. Every device plays
// the whole shift itself from the same start and the same acts: the engine has no other source of chance than its seed, so all
// arrive at the same plant, the same readings and the same plans. One device gives the clock.
//   Laptop: opens the room and shows code and QR code · phone: joins as technician, gets the question of the agents in the hand
import { complete, type PlantPack } from "./pack";
import { Game, type Act, type Role } from "./game";
import type { Scenario } from "./session";
import { WEB } from "../web";

export interface Setup { pack: PlantPack; scenario: Scenario }
export interface Player { id: number; name: string; desk: Role }
type FromServer =
  | { t: "hello"; you: number; seat: string; setup: Setup | null; acts: { n: number; who: string; a: Act }[] }
  | { t: "act"; n: number; who: string; a: Act } | { t: "people"; people: Player[]; clock: number };

export class Shared {
  /** open: in step · lost: tries again by itself · over: the room is gone, this device plays on alone. */
  state: "joining" | "open" | "lost" | "over" = "joining";
  why = ""; people: Player[] = []; you = 0; game: Game | null = null; version = 0;
  private n = 0; private ear: EventSource | null = null; private left = false; private desk: Role | null = null;
  private seat = ""; private out: object[] = []; private sending = false;
  private readonly listeners = new Set<() => void>();
  constructor(readonly code: string, readonly name: string, private readonly key = "") { this.open(); }

  readonly subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  readonly snapshot = () => this.version;
  private changed() { this.version++; this.listeners.forEach((l) => l()); }

  private open() {
    const ear = this.ear = new EventSource(`/rooms/${encodeURIComponent(this.code)}/stream?name=${encodeURIComponent(this.name)}&from=${this.n}${this.key ? `&key=${this.key}` : ""}`);
    ear.onmessage = (e) => { if (this.ear === ear) this.hear(JSON.parse(e.data as string) as FromServer); };
    ear.onerror = () => {
      if (this.ear !== ear || this.left) return;
      this.state = "lost"; this.changed();
      if (ear.readyState === EventSource.CLOSED) void this.look();                    // refused: is the room gone, or only the way to it?
    };
  }
  private async look() {
    const r = await fetch(`/rooms/${encodeURIComponent(this.code)}`, { method: "POST", body: "{}" }).catch(() => null);
    if (this.left) return;
    if (r?.status === 404 || r?.status === 409) { this.why = "There is no room with this code."; this.state = "over"; if (this.game) this.game.link = null; this.changed(); return; }      // the server was started again: play on alone
    setTimeout(() => { if (!this.left && this.state === "lost") this.open(); }, 1500);
  }
  private hear(m: FromServer) {
    if (m.t === "act") { this.act(m.n, m.a, m.who, true); return; }
    if (m.t === "people") { this.people = m.people; if (this.game?.link) this.game.link.clock = m.clock === this.you; this.changed(); return; }
    this.you = m.you; this.seat = m.seat; this.state = "open";
    if (m.setup && !this.game) { this.game = new Game(complete(m.setup.pack), m.setup.scenario); this.game.link = { send: (a) => this.say({ a }), clock: false }; }
    for (const x of m.acts) this.act(x.n, x.a, x.who, false);
    this.out = []; this.game?.again();
    if (this.desk) this.sit(this.desk);
    this.changed();
  }
  private act(n: number, a: Act, who: string, now: boolean) { if (n !== this.n + 1) return; this.n = n; this.game?.take(a, who, now); }
  /** One after the other, so that two quick taps arrive in their order. */
  private say(m: object) { this.out.push(m); if (!this.sending) void this.post(); }
  private async post() {
    this.sending = true;
    while (this.out.length && !this.left) {
      const r = await fetch(`/rooms/${this.code}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...this.out.shift(), seat: this.seat }) }).catch(() => null);
      if (!r?.ok) this.game?.again();                                                  // refused or lost: the stream tells how things stand
    }
    this.sending = false;
  }
  /** Which desk this device shows: the others see it. */
  sit(desk: Role) { this.desk = desk; if (this.seat) this.say({ desk }); }
  leave() { this.left = true; this.ear?.close(); if (this.game) this.game.link = null; }
}

/** Opens a room for this shift. The one who opens it gives the clock. */
export async function openShared(setup: Setup, name: string): Promise<Shared> {
  const r = await fetch("/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ setup }) });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { detail?: string } | null)?.detail ?? "The server does not answer.");
  const { code, key } = (await r.json()) as { code: string; key: string };
  return new Shared(code, name, key);
}
/** Can phones reach the server, and where? null: this page has no RootTwin server behind it. */
export async function network(): Promise<{ phones: boolean; address: string | null } | null> {
  if (WEB) return null;
  try { const r = await fetch("/rooms"); return r.ok && r.headers.get("content-type")?.includes("json") ? ((await r.json()) as { phones: boolean; address: string | null }) : null; } catch { return null; }
}
/** The address a phone opens to join. On this computer itself that is its place in the network, not "localhost". */
export const joinUrl = (code: string, address: string | null) => `${location.protocol}//${/^(localhost|127\.)/.test(location.hostname) && address ? address + (location.port ? `:${location.port}` : "") : location.host}${location.pathname}?ops&room=${code}`;
