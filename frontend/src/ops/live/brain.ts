// The night watch: the agents as a program without a screen. Telemetry and answers come in as lines of JSON, states and requests
// go out as lines of JSON. It runs under Node next to the server (roottwin/live.py), day and night, whether a browser is open or not.
//   npm run build:brain, then   node dist-brain/brain.mjs --pack ../config/plants/roottwin-line.json [--file ../data/live/roottwin-line.json] [--autopilot]
// in    {"k":"tel","station":"PRS","m":{...}} · {"k":"act","id":"c1:7","who":"Lea","a":{"do":"approve",...}} · {"k":"sync","id":"c1"}
// `--can store,speed`: what the outside does by itself (live.ts). Everything else becomes an errand for a person.
// out   {"k":"state",...} · {"k":"trouble","text":"..."} (null: over) · {"k":"ack","id":"c1:7","why":null} · {"k":"out","do":"work",...} · {"k":"said","lines":[...]} · {"k":"ready"} (the normal is known) · {"k":"log","text":"..."}
// @ts-expect-error -- the project has no Node types
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
// @ts-expect-error -- same
import { dirname } from "node:path";
// @ts-expect-error -- same
import { createInterface } from "node:readline";
import { passes } from "../agents";
import { mayUse } from "../library";
import { complete, validate, type PlantPack } from "../pack";
import { LiveSession, type LiveAct } from "./live";
import type { Telemetry } from "./feed";
import { dump, read, restore, view, write } from "./state";

declare const process: { argv: string[]; stdin: unknown; stdout: { write(s: string): void }; exit(code: number): never }; declare const setImmediate: (f: () => void) => void;
const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`), v = process.argv[i + 1]; return i < 0 ? null : v && !v.startsWith("--") ? v : ""; };
const out = (x: object) => process.stdout.write(write(x, true) + "\n");
const pack = JSON.parse(readFileSync(arg("pack")!, "utf8") as string) as PlantPack, wrong = validate(pack);
if (wrong.length) { out({ k: "log", text: wrong.map((x) => `${x.at}: ${x.text}`).join("; ") }); process.exit(2); }

const plant = complete(pack), file = arg("file"), learn = Number(arg("learn") || 72);
let live = new LiveSession(plant, learn), rev = 0, sent: number | null = null, past = live.rewritten, saved = -1e9, said = 0;
if (file && existsSync(file)) try {
  live = restore(plant, read(readFileSync(file, "utf8") as string) as ReturnType<typeof dump>, learn); said = live.agents.log.length;
  past = live.rewritten; out({ k: "log", text: `goes on where it stopped: ${live.world.cal.label(live.t)}, ${live.agents.open().length} open cases` });
} catch (e) { renameSync(file, `${file}.bad`); out({ k: "log", text: `the saved state cannot be read (${(e as Error).message}): kept as .bad, starting new` }); }
const can = (arg("can") ?? "").split(","); live.can = { store: can.includes("store"), speed: can.includes("speed") };
const rest = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
let trouble: string | null = null;
const worry = (text: string | null) => { if (text !== trouble) out({ k: "trouble", text: (trouble = text) }); };
/** Somebody may be reading the file at this moment (a backup, a virus scanner), or the disk is full: try again, go on, and say so. */
function save() {
  if (!file) return;
  let why = "";
  for (let i = 0; i < 6; i++) {
    if (i) rest(20 * i);
    try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.new`, write(dump(live))); if (i < 4) renameSync(`${file}.new`, file); else copyFileSync(`${file}.new`, file); saved = live.t; worry(null); return; } catch (e) { why = (e as Error).message; }
  }
  worry(`What the agents know cannot be saved: ${why}`);
}

let clock = live.t, turning = false, ready = false;
const tell = (after: number | null, to?: string) => out({ ...view(live, rev, after), ...(to ? { to } : {}) });
/** To everybody: what is new since the last time, or all of it when the past has changed. */
const tellAll = () => { rev++; tell(past === live.rewritten ? sent : null); past = live.rewritten; sent = live.sensors.times.at(-1) ?? null; };
/** One bite of work, then room for new lines. */
function turn() {
  const more = live.pump(20);
  for (const e of live.errors.splice(0)) out({ k: "log", text: `something went wrong and was left out: ${e}` });
  for (const o of live.out.splice(0)) out({ k: "out", ...o });
  if (live.agents.log.length > said) { out({ k: "said", lines: live.agents.log.slice(said).map((l) => ({ at: live.feed.clock.iso(l.t), agent: l.agent, station: plant.stations[l.station]?.id ?? "", text: l.text })) }); said = live.agents.log.length; }
  if (live.t !== clock && !Number.isNaN(live.t) && !live.agents.busy) { clock = live.t; if (auto) people(); tellAll(); if (clock - saved >= 15) save(); if (!ready && plant.stations.every((s) => live.ready(s.index))) { ready = true; out({ k: "ready" }); } }
  if (more) setImmediate(turn); else turning = false;
}
const go = () => { if (!turning) { turning = true; setImmediate(turn); } };

(createInterface({ input: process.stdin }) as { on(e: string, f: (line: string) => void): { on(e: string, f: () => void): void } }).on("line", (line) => {
  let m: { k: string; station: string; m: Telemetry; id: string; who?: string; a: LiveAct };
  try { m = JSON.parse(line) as typeof m; } catch { return; }
  if (!m || typeof m !== "object") return;
  if (m.k === "tel") { live.tell(m.station, m.m); go(); }
  else if (m.k === "act" && m.a && typeof m.a === "object") { void live.act(m.a, String(m.who || "somebody")).then((why) => { if (!why) save(); out({ k: "ack", id: m.id, why }); tellAll(); }); go(); }
  else if (m.k === "sync") tell(null, m.id);
}).on("close", () => { while (live.pump(1000)); save(); process.exit(0); });

// ------------------------------------------------------------ for a stand without people: somebody who says yes when the Guard is content
const auto = arg("autopilot") !== null, done = new Set<string>(), busy = new Map<number, number>();
function people() {
  const t = live.t, w = live.world, duty = pack.crew.filter((p) => w.cal.onDuty(p, t) && !live.tasks.some((k) => k.who === p.id)), once = (k: string) => (done.has(k) ? false : (done.add(k), true)), hands = (x: object) => out({ k: "hands", ...x });
  for (const k of live.tasks) if (once(`task${k.id}`)) hands({ do: "probe", task: k.id, comp: plant.comps[k.comp].key, station: plant.stations[plant.comps[k.comp].station].id, tool: k.tool, who: k.who, open: !!live.agents.open().find((c) => c.id === k.caseId)?.ask?.open });
  for (const c of live.agents.open()) {
    const able = c.ask && duty.find((p) => mayUse(p, c.ask!.tool));
    if (c.ask && able && once(`${c.id}ask${c.ask.comp}${c.ask.tool}`)) void live.act({ do: "send", case: c.id, who: able.id, comp: c.ask.comp, tool: c.ask.tool }, able.id);
    else if (c.state === "proposed" && c.options.length && passes(c.checks) && once(`${c.id}plan${c.options[0].id}`)) void live.act({ do: "approve", case: c.id, option: c.options[0].id }, "autopilot");
    else if (c.suspects[0]?.kind === "sensor" && c.suspects[0].p > 0.75 && !c.ask && t - c.opened > 60 && duty.length && once(`${c.id}sensor`)) hands({ do: "sensor", case: c.id, tag: plant.signals[c.suspects[0].signal].tag });
  }
  for (const e of live.errands) if (once(`errand${e.id}`)) void live.act({ do: "done", errand: e.id }, duty[0]?.id ?? "lead");
  for (const d of w.deliveries) if (d.at <= t + 30 && once(`arrived${d.part}${Math.round(d.at / 60)}`)) void live.act({ do: "arrived", part: d.part }, "store");
  for (const j of w.jobs) {
    const key = plant.comps[j.comp].key, who = w.people(plant.comps[j.comp].type === "motor" ? "electrical" : "mechanical", t)[0]?.p ?? duty.find((p) => p.authorised);
    if (j.state === "planned" && t >= j.at && (w.stock[plant.comps[j.comp].spare] ?? 0) > 0 && who && !busy.has(j.id)) { busy.set(j.id, t + j.minutes + 14); hands({ do: "lock", comp: key }); void live.act({ do: "start", job: j.id }, j.who ?? who.id); }
    else if (j.state === "working" && t >= (busy.get(j.id) ?? Infinity)) { busy.set(j.id, Infinity); hands({ do: "swap", job: j.id, comp: key, who: j.who }); }
  }
}
