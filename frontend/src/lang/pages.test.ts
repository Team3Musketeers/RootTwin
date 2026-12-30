import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FACTS, open, propose, toPack } from "../ops/adapters";
import Lab from "../ops/Lab";
import Listen from "../ops/Listen";
import why from "../ops/adapters.ts?raw";
import { Connect, Stations, Tags } from "../ops/Connect";
import { Game, type Shift } from "../ops/game";
import { LiveSession } from "../ops/live/live";
import { LivePlay } from "../ops/live/play";
import { people, Pretend } from "../ops/live/pretend";
import auth from "../../../roottwin/auth.py?raw";
import server from "../../../roottwin/live.py?raw";
import acts from "../ops/live/live.ts?raw";
import type { Sent, Source } from "../ops/live/source";
import { Meanwhile } from "../ops/meanwhile";
import { complete, EXAMPLES } from "../ops/pack";
import { careful } from "../ops/play";
import { milling } from "../ops/recorded";
import { SAMPLES } from "../ops/samples";
import pieces from "../ops/scene/models.ts?raw";
import { SCENARIOS } from "../ops/scenarios";
import type { Shared } from "../ops/shared";
import { Lead } from "../ops/ui/Lead";
import { LiveGate, LiveTools } from "../ops/ui/Live";
import { Manager } from "../ops/ui/Manager";
import { Recorded } from "../ops/ui/Recorded";
import { Report } from "../ops/ui/Report";
import { Start } from "../ops/ui/Start";
import { Talk } from "../ops/ui/Talk";
import { Technician } from "../ops/ui/Technician";
import { Timeline } from "../ops/ui/Timeline";
import { Invite, Join, Link } from "../ops/ui/Together";
import fr from "./fr";
import { Translator } from "./translate";

const no = () => undefined, plants = EXAMPLES.map(complete), crew = new Set(EXAMPLES.flatMap((p) => p.crew.map((x) => x.name)));
/** Names, addresses and units are the same in both languages. */
const same = (s: string) => s === "UC Berkeley" || /^[\w./:?&=-]*(:\/\/|\.cmd)[\w./:?&= -]*$/.test(s) || /^[A-Z0-9_./: -]+$/.test(s) || /^[\d.,+−-]* ?(ppm|rpm)$/.test(s) || s.split(/, | and /).every((x) => crew.has(x));
const plain = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

/** What stays English on a page, worked out without a browser: the HTML that React writes, its runs of text as page.ts sees them. */
class Reader {
  readonly left = new Map<string, string>(); private t = new Translator(fr);
  private say(run: string[], where: string) {
    this.t.missing.clear();
    if (run.length < 2 || this.t.text(run.join("")) === null) { this.t.missing.clear(); run.forEach((x) => this.t.text(x)); }          // the whole sentence, or its pieces one by one
    for (const x of this.t.missing) if (/[a-z]{2}/.test(x) && !same(x) && !this.left.has(x)) this.left.set(x, `${where}: ${run.join("|")}`);
  }
  text(s: string | undefined, where: string) { if (s) this.say([s], where); }
  page(what: ReactElement, where: string) {
    const open: { tag: string; skip: boolean }[] = []; let run: string[] = [];
    const flush = () => { if (run.length && !open.some((x) => x.skip)) this.say(run, where); run = []; };
    for (const [all, end, tag, attrs, closed, text] of renderToString(what).matchAll(/<!--.*?-->|<\/([\w-]+)>|<([\w-]+)((?:\s[^<>]*?)?)(\/?)>|([^<]+)/g)) {
      if (text !== undefined) run.push(plain(text));                     // React puts a comment between two pieces that stand side by side
      else if (!all.startsWith("<!--")) {
        flush();
        if (end) { while (open.length && open.pop()!.tag !== end); continue; }
        const skip = /^(script|style|code|textarea)$/.test(tag) || /data-as-is/.test(attrs);
        if (!skip && !open.some((x) => x.skip)) for (const a of attrs.matchAll(/(?:title|aria-label|placeholder)="([^"]*)"/g)) this.say([plain(a[1])], `${where}, description`);
        if (!closed && !/^(input|br|img|hr)$/.test(tag)) open.push({ tag, skip });
      }
    }
    flush();
  }
  desks(g: Shift) {
    const cases = g.agents.open();
    for (const chosen of [undefined, ...cases]) this.page(h(Lead, { g, chosen, choose: no, focus: no }), "Lead");
    this.page(h(Manager, { g, chosen: cases[0] }), "Manager"); this.page(h(Technician, { g, focus: no, comp: null, onSwap: no, auto: false }), "Technician");
    this.page(h(Timeline, { g, onPick: no }), "Timeline"); this.page(h(Talk, { g, few: false }), "Talk");
  }
}

afterEach(() => { vi.unstubAllGlobals(); });
describe("no English is left on a French page", () => {
  it.each([...SCENARIOS.map((s) => [s.id, "somebody acts"]), ...["quiet-bearing", "late-truck", "lying-sensor", "stranger"].map((id) => [id, "nobody acts"])])("%s, %s", (id, who) => {
    const r = new Reader(), sc = SCENARIOS.find((s) => s.id === id)!, plant = plants.find((p) => p.pack.id === sc.plant)!, g = new Game(plant, sc), m = new Meanwhile(plant, sc); let k = 0;
    const look = () => { m.follow(g.t, 50); r.text(m.status, "The same shift without agents"); if (g.work || k++ % 6 === 0) r.desks(g); };
    if (who === "somebody acts") careful(g, 20, look); else while (!g.over) { g.jump(60); look(); if (g.work) { g.skipLock(); g.swapped(); g.report(true); } }
    g.alerts.forEach((a) => r.text(a.text, "Alert"));
    for (const demo of [true, false]) r.page(h(Report, { g, onAgain: no, onLeave: no, demo }), "Report");
    expect([...r.left]).toEqual([]);
  }, 60_000);

  it("the live plant, with work orders in every state", () => {
    const r = new Reader(), plant = complete(structuredClone(EXAMPLES[0])), truth = new Pretend(plant, 7, [{ at: 420, do: "wear", comp: "PRS.bearing", mode: "BRG-SPALL", hours: 24 }], { every: 1, day: 2 }), live = new LiveSession(plant), crew = people(() => live, truth, 5);
    const orders = ([["ready", ""], ["sending", ""], ["waiting", "HTTP 503"], ["unsure", "timeout"], ["sent", ""], ["look", "HTTP 503. Given up after 8 tries"], ["refused", "HTTP 422"], ["withdrawn", ""]] as const).map(([state, why], i) => (
      { key: `k${i}`, ref: `RT-${i}`, state, remote: state === "sent" ? "4711" : null, why, system: "stand-in for a maintenance system", tested: "", title: "Swap the input bearing, gearbox press", start: "", by: "The lead", hold: i === 7 ? "Lea has taken it back: stop it there too" : "" }) as unknown as Sent);
    const source = { live, rev: 0, simulated: true, from: "a simulated plant in this page", me: { name: null, role: "everything", may: ["*"] }, wire: [], state: "open", clocks: {}, trouble: null, orders, warming: false, act: async () => null, hand: () => Promise.resolve(true), resend: async () => null, open: no, close: no } as Source;
    live.can = { store: true, speed: true }; const g = new LivePlay(source); let n = 0;
    while (truth.t < 44 * 60) {
      for (const { station, m } of truth.step()) live.tell(station, m); while (live.pump(20)); source.rev++;
      if (truth.t > 400) crew(); while (live.pump(20));
      if (n++ % 60 === 0 || (live.tasks.length && n % 10 === 0)) { g.advance(); r.desks(g); }
    }
    expect(live.agents.cases.length).toBeGreaterThan(0); g.alerts.forEach((a) => r.text(a.text, "Alert"));
    for (const first of ["break", "wire"] as const) r.page(h(LiveTools, { g, first }), "Live tools"); for (const x of [`Done at ${live.world.cal.label(live.t)}. Now wait.`, "This part is broken already.", "First the agents have to learn what is normal here."]) r.text(x, "Live tools");
    const answers = [acts, auth, server].flatMap((code) => [...code.matchAll(/(?:return|\? |: |\d{3},) ?"([A-Z][^"{]+\.)"/g)].map((m) => m[1])); expect(answers.length).toBeGreaterThan(20);           // why something was not possible
    for (const x of answers) r.text(x, "Answer of the live plant");
    expect([...r.left]).toEqual([]);
  }, 60_000);

  it("the start page, a new plant and the way into the live plant", () => {
    vi.stubGlobal("window", {}); const r = new Reader();
    for (const own of [true, false]) r.page(h(Start, { plants, own, onStart: no, onTogether: no, trouble: "" }), "Start");
    r.page(h(Connect, { onRun: no }), "Connect"); r.page(h(Listen), "Listen"); r.page(h(Lab), "Component lab"); for (const needs of ["nothing", "login", "wait"] as const) r.page(h(LiveGate, { needs, onLogin: no, onPage: no }), "Live plant");
    for (const host of ["localhost", "192.168.1.20"]) for (const state of ["open", "lost", "over"]) {
      vi.stubGlobal("location", { hostname: host, origin: `http://${host}:8026`, protocol: "http:", port: "8026", href: `http://${host}:8026/?ops`, pathname: "/" });
      const s = { code: "KRZT", you: "a", state, why: "", people: [{ id: "a", name: "Lea", desk: "lead" }, { id: "b", name: "Noor", desk: "technician" }], subscribe: () => no, snapshot: () => 0 } as unknown as Shared;
      for (const started of [true, false]) r.page(h(Invite, { s, started, onClose: no }), "Invitation"); r.page(h(Join, { code: "KRZT", onIn: no }), "Join"); r.page(h(Link, { s }), "Connection");
    }
    expect([...r.left]).toEqual([]);
  });
});

describe("what a visitor brings", () => {
  it.each(SAMPLES.map((s) => [s.file, s] as const))("%s: why each tag belongs where it is", (_, s) => {
    const r = new Reader(), list = open(s.text); if (!("tags" in list)) throw new Error("no tags");
    const draft = propose(list.tags), g = new Game(complete(toPack(draft, { ...FACTS, name: s.own, sector: s.sector, product: s.product, people: 2 }, s.file)), { id: "x", title: "", story: "", lesson: "", plant: "", hours: 8, seed: 1, happenings: [] });
    for (const x of [...why.matchAll(/\], "([A-Z][^"]+)"\]/g)].map((m) => m[1])) r.text(x, "Connect");
    for (const x of [s.name, s.note, s.sector, ...draft.matches.map((m) => m.why)]) r.text(x, "Connect");
    for (const x of g.plant.stations) crew.add(x.name); g.jump(400); r.desks(g); r.page(h(Tags, { d: draft, change: no }), "Connect, tags"); r.page(h(Stations, { d: draft, change: no, plant: g.plant }), "Connect, stations");                          // machines and signals keep the names of the list
    expect([...r.left].filter(([k]) => !g.plant.stations.some((x) => k.includes(x.name)))).toEqual([]);
  });
  it("two real recordings", async () => {
    const r = new Reader(); for (const which of [1, 5] as const) { const rec = await milling(which); r.text(rec.name, "Recording"); r.page(h(Recorded, { rec, learn: 20 }), "Recording"); }
    expect([...r.left]).toEqual([]);
  });
  it("every piece in the component lab", () => {
    const r = new Reader(), names = [...pieces.matchAll(/name: "([^"]+)"/g)].map((m) => m[1]); expect(names.length).toBeGreaterThan(100);
    for (const x of names) r.text(x, "Piece"); expect([...r.left]).toEqual([]);
  });
});

describe("the switch between the languages", () => {
  const page = async () => {
    const at = { work: 0 }; vi.resetModules();
    vi.stubGlobal("MutationObserver", class { observe() { at.work++; } disconnect() { at.work--; } }); vi.stubGlobal("document", { body: { nodeType: 0 }, documentElement: {} }); vi.stubGlobal("window", {}); vi.stubGlobal("localStorage", { setItem: no });
    return { at, language: (await import("./page")).language };
  };
  it("asked twice before the texts are there, it begins once, and can go back", async () => {
    const { at, language } = await page(); await Promise.all([language.set("fr"), language.set("fr")]); expect([language.current, at.work]).toEqual(["fr", 1]);
    await language.set("en"); expect([language.current, at.work]).toEqual(["en", 0]);
  });
  it("the last wish counts", async () => {
    const { at, language } = await page(), first = language.set("fr"); await language.set("en"); await first; expect([language.current, at.work]).toEqual(["en", 0]);
  });
});
