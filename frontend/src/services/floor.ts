// Multiplayer factory floor client (/ws/floor): presence of the other workers, machine claims and the shared
// operator action stream. Every client runs the same TwinSim and applies the same actions, so a mistake on one
// screen (overload -> red part -> line stop) happens on all of them. Works offline: actions then apply locally only.
import { NEEDS_SERVER, WEB } from "../web";
import { MACHINE, partById } from "../twin/registry";
import type { TwinSim } from "../twin/sim";

export type Action =
  | { m: "start" | "stop" | "reset" | "mode"; id: string }
  | { m: "estop"; id?: string }
  | { m: "set"; id: string; key: string; v: number }
  | { m: "repair" | "clear"; id: string; code: string; by?: string }
  | { m: "fault"; id: string; code: string }
  | { m: "claim"; id: string; who: string | null }
  | { m: "line"; state: "RUNNING" | "PAUSED" }
  | { m: "speed"; v: number }
  | { m: "force"; id: string; tag: string; v: number | null; part?: string }    // v null = release
  // maintenance game (twin/game.ts): shift, work orders (by machine + fault code), AI early warnings, shop, intrusions
  | { m: "shift"; op: "start" | "end"; v?: number }
  | { m: "job"; op: "accept" | "diagnose" | "hint" | "repair" | "done" | "abort" | "escalate"; id: string; code: string; part?: string; v?: number }
  | { m: "warn"; id: string; code: string }
  | { m: "buy"; item: string }
  | { m: "cyber"; op: "attack" | "lock" | "restore"; id?: string; key?: string };

const partOf = (id: string) => partById(id)?.name ?? id;

export interface Player { id: string; name: string; role: string; x: number; z: number; yaw: number }

/** Apply one operator action to the local simulation (same code path for local and remote actions). */
export function applyAction(sim: TwinSim, a: Action, from = "you") {
  const byCode = (id: string, code: string) => sim.faults.find((f) => f.machineId === id && f.code === code);
  switch (a.m) {
    case "start":                                   // machine Start also restarts a stopped line (refused while interlocked)
      sim.setMachine(a.id, "RUN");
      if (sim.line.state === "STOPPED" || sim.line.state === "PAUSED") sim.setLine("RUNNING");
      break;
    case "stop": sim.setMachine(a.id, "HOLD"); break;
    case "estop": sim.setLine("ESTOP"); sim.log("fault", `E-stop pressed by ${from}${a.id ? ` at ${a.id}` : ""}`); break;
    case "reset": sim.resetEstop(); for (const f of sim.machineFaults(a.id)) sim.acknowledge(f.id); break;
    case "mode": sim.rt[a.id].manual = !sim.rt[a.id].manual; sim.log("info", `${from}: ${a.id} mode ${sim.rt[a.id].manual ? "MANUAL" : "AUTO"}`); break;
    case "set": sim.setValue(a.id, a.key, a.v); break;
    case "repair": { const f = byCode(a.id, a.code); if (f) sim.startRepair(f.id, a.by ?? from); break; }
    case "clear": { const f = byCode(a.id, a.code); if (f) sim.clearFault(f.id); break; }
    case "fault": sim.injectFault(a.id, a.code); break;             // fault simulator (operator mistakes come from the sim rules)
    case "claim": sim.claim(a.id, a.who); break;
    case "line": sim.setLine(a.state); break;
    case "force": {                                // Factory I/O forcing: a forced sensor of a part with a failure mode = that fault
      if (a.v === null) { delete sim.forced[a.tag]; sim.log("info", `${from}: released ${a.tag}`); break; }
      sim.forced[a.tag] = a.v;
      sim.log("warning", `${from}: forced ${a.tag} = ${a.v}`);
      const spec = a.part ? sim.rt[a.id] && MACHINE[a.id].faults.find((f) => f.partId === a.part) : undefined;
      if (spec) sim.injectFault(a.id, spec.code, "local", `${spec.label} (forced ${a.tag})`);
      break;
    }
    case "speed": sim.line.timeScale = Math.min(4, Math.max(0, a.v)); sim.log("info", `${from}: simulation speed ${sim.line.timeScale}×`); break;
    case "shift":
      if (a.op === "start") { sim.game.start(sim.t, a.v ?? 1, from); sim.log("info", `${from} started a shift (06:00)`); }
      else { sim.game.end(sim.t); sim.log("info", "Shift ended"); }
      break;
    case "warn": {                                 // AI early warning: the fault starts as a warning, escalates if ignored
      const spec = MACHINE[a.id]?.faults.find((f) => f.code === a.code);
      if (spec) sim.injectFault(a.id, a.code, "ai", `AI early warning: ${spec.label}`, "warning", true);
      break;
    }
    case "job": {
      const j = sim.game.jobOf(a.id, a.code);
      if (!j) break;
      const name = MACHINE[j.machineId].name;
      if (a.op === "accept") { sim.game.accept(j, from); sim.log("info", `${from} accepted ${j.id} (${name})`); }
      else if (a.op === "diagnose" && a.part) {
        const ok = sim.game.diagnose(j, a.part, sim.t);
        sim.log(ok ? "success" : "warning", `${j.id}: ${from} tagged ${partOf(a.part)} - ${ok ? "correct" : "wrong part"}`);
      } else if (a.op === "hint") sim.game.hint(j, sim.t);
      else if (a.op === "repair") {
        sim.game.startRepair(j, !!a.v, sim.t);
        sim.repairs[j.faultId] = { by: from, left: Infinity };          // repair bench: ends with "done", not a timer
        if (sim.rt[j.machineId].status === "RUN") sim.rt[j.machineId].status = "STOP";
        sim.log(a.v ? "info" : "warning", `${from}: ${a.v ? "lockout/tagout on" : "NO LOCKOUT on"} ${name}, repair started`);
      } else if (a.op === "abort") { sim.game.abort(j); delete sim.repairs[j.faultId]; sim.log("info", `${from} stopped the repair of ${j.id}`); }
      else if (a.op === "done") {
        const paid = sim.game.complete(j, sim.t, !!a.v);
        sim.clearFault(j.faultId);
        sim.setMachine(j.machineId, "RUN");                              // test run
        if (sim.line.state === "STOPPED" || sim.line.state === "PAUSED") sim.setLine("RUNNING");
        sim.log("success", `${j.id} repaired by ${from}${paid ? ` (+€${paid})` : ""}`);
      } else if (a.op === "escalate" && !j.escalated && j.state !== "repairing") { j.escalated = true; sim.escalate(j.faultId); }
      break;
    }
    case "buy": if (sim.game.buy(a.item, sim.t)) sim.log("info", `${from} bought ${a.item}`); break;
    case "cyber":
      if (a.op === "attack" && a.id && a.key) {
        const c = MACHINE[a.id]?.controls.find((x) => x.key === a.key);
        if (!c) break;
        if (sim.game.attack(a.id, a.key, sim.t)) {                      // unauthorized remote write: setpoint near its max
          sim.setValue(a.id, a.key, +(c.min + 0.97 * (c.max - c.min)).toFixed(2));
          sim.log("fault", `INTRUSION: unauthorized OPC UA write to ${MACHINE[a.id].name} ${c.label}`);
        } else sim.log("success", `Firewall blocked a write to ${MACHINE[a.id].name} ${c.label}`);
      } else if (a.op === "lock") { sim.game.lock(); sim.log("info", `${from} locked remote writes (OPC UA read-only)`); }
      else if (a.op === "restore") {
        const at = sim.game.cyber.attack;
        if (at) { sim.setValue(at.id, at.key, MACHINE[at.id].defaults[at.key]); sim.game.restore(sim.t); sim.log("success", `${from} restored the ${MACHINE[at.id].name} setpoint`); }
      }
      break;
  }
}

export class FloorClient {
  me: Player | null = null;
  players = new Map<string, Player>();             // the others
  connected = false;
  denied = "";
  private ws: WebSocket | null = null;
  private lastPose = 0;

  constructor(private sim: () => TwinSim, private onChange: () => void) {}

  join(name: string, role: string) {
    if (WEB) { this.denied = NEEDS_SERVER; this.onChange(); return; }
    this.ws?.close();
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/floor`);
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "hello", name, role }));
    ws.onclose = () => { this.connected = false; this.players.clear(); this.onChange(); };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === "welcome") {
        this.connected = true;
        this.me = msg.players.find((p: Player) => p.id === msg.id);
        for (const p of msg.players) if (p.id !== msg.id) this.players.set(p.id, p);
        for (const a of msg.log as Action[]) applyAction(this.sim(), a, "replay");   // late joiner catches up
      } else if (msg.type === "join") this.players.set(msg.player.id, msg.player);
      else if (msg.type === "leave") this.players.delete(msg.id);
      else if (msg.type === "pose") { const p = this.players.get(msg.id); if (p) Object.assign(p, msg); }
      else if (msg.type === "action") applyAction(this.sim(), msg.a, msg.from);
      else if (msg.type === "denied") this.denied = msg.reason;
      this.onChange();
    };
  }

  /** Perform an action: through the server when connected (it checks claims and echoes it to everyone), else locally. */
  act(a: Action) {
    this.denied = "";
    if (this.connected && this.ws) this.ws.send(JSON.stringify({ type: "action", a }));
    else applyAction(this.sim(), a.m === "claim" && a.who ? { ...a, who: "you" } : a);
  }

  pose(x: number, z: number, yaw: number) {
    const now = performance.now();
    if (!this.connected || !this.ws || now - this.lastPose < 100) return;   // 10 Hz is plenty for walking avatars
    this.lastPose = now;
    this.ws.send(JSON.stringify({ type: "pose", x, z, yaw }));
  }

  /** Name shown as owner of a machine claimed by this client. */
  get myName() { return this.connected ? this.me?.name ?? "you" : "you"; }
}
