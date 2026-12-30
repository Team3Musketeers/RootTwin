// What people do and what goes wrong around a live plant: found by an independent review, one test for each course.
import { describe, expect, it } from "vitest";
import { LOCKOUT } from "../game";
import { MODES } from "../library";
import { complete, PACKS } from "../pack";
import type { Happening } from "../session";
import { Feed, type Telemetry } from "./feed";
import { LiveSession, type LiveAct } from "./live";
import { LivePlay } from "./play";
import { people, Pretend, type How } from "./pretend";
import { restore, dump, read, write } from "./state";
import type { Source } from "./source";

const line = complete(PACKS[0]), at = (k: string) => line.comps.findIndex((c) => c.key === k), PRS = 1, bearing = at("PRS.bearing");
const wear = (comp: string, mode: string, hours: number, min = 700): Happening => ({ at: min, do: "wear", comp, mode, hours });
const hear = (p: Pretend, live: LiveSession, change: (station: string, m: Telemetry) => Telemetry | null = (_, m) => m) => { for (const { station, m } of p.step()) { const x = change(station, m); if (x) live.tell(station, x); } while (live.pump(50)); };
async function does(live: LiveSession, a: LiveAct, who: string) { const p = live.act(a, who); while (live.pump(50)); return p; }
/** A plant with a worn press bearing whose plan has just been approved. */
async function approved(can = { store: false, speed: false }, how: How = {}, seed = 3) {
  const truth = new Pretend(line, seed, [wear("PRS.bearing", "BRG-SPALL", 34)], { every: 5, ...how }), live = new LiveSession(line), crew = people(() => live, truth); live.can = can;
  while (truth.t < 60 * 60) { hear(truth, live); const c = live.agents.open(PRS)[0]; if (c?.state === "proposed") { expect(await does(live, { do: "approve", case: c.id, option: c.options[0].id }, "Lea")).toBeNull(); return { truth, live, crew, c }; } if (!live.agents.open(PRS).some((x) => x.state === "approved")) crew(); }
  throw new Error("no plan");
}
const errand = (live: LiveSession, kind: "buy" | "speed") => live.errands.find((e) => e.do === kind);

describe("who may do what, also for a login that is a name or in no list", () => {
  const send = (who: string, tool: "meter" | "pen", comp = 0): LiveAct => ({ do: "send", case: null, who, comp, tool });
  it("only an electrician measures in the cabinet, and nobody is in two places", async () => {
    const live = new LiveSession(line);
    for (const who of ["amal", "Amal", "bob"]) expect(await does(live, send(who, "meter"), who), who).toMatch(/electrician/);
    expect(await does(live, send("Noor", "meter"), "Noor")).toBeNull(); expect(live.tasks[0].who).toBe("noor"); expect(await does(live, send("noor", "pen", 3), "noor")).toMatch(/on the way/);
    expect(await does(live, send("bob", "pen", 5), "bob")).toBeNull();                           // somebody from another firm may listen to a housing
  });
  it("a mechanic does not open a motor", async () => {
    const live = new LiveSession(line), motor = at("CNC.motor"); live.world.stock.motor = 1; const j = live.world.schedule(motor, "MOT-WIND", 0, null)!;
    expect(await does(live, { do: "start", job: j.id }, "Amal")).toBe("This work needs electrical skills."); expect(j.state).toBe("planned"); expect(await does(live, { do: "start", job: j.id }, "Noor")).toBeNull();
  });
});

describe("what no program can do becomes an errand", () => {
  it("a spare that is not on the shelf: nobody counts on it before somebody has ordered it", async () => {
    const none = complete({ ...PACKS[0], spares: PACKS[0].spares.map((s) => ({ ...s, stock: 0 })) }), truth = new Pretend(none, 3, [wear("PRS.bearing", "BRG-SPALL", 34)], { every: 5 }), live = new LiveSession(none), crew = people(() => live, truth);
    let c = live.agents.open(PRS)[0]; while (truth.t < 60 * 60 && c?.state !== "proposed") { hear(truth, live); crew(); c = live.agents.open(PRS)[0]; }
    live.out.length = 0; await does(live, { do: "approve", case: c.id, option: c.options[0].id }, "Lea");
    const e = errand(live, "buy")!, work = live.out.find((o) => o.do === "work"); expect(e).toMatchObject({ part: "bearing", station: PRS }); expect(live.world.deliveries).toEqual([]); expect(live.out.some((o) => o.do === "order")).toBe(false);
    expect(work?.do === "work" && work.order.text).toMatch(/The spare is not on the shelf: order it/);
    expect(await does(live, { do: "done", errand: e.id }, "sacha")).toBeNull(); expect(live.world.deliveries.map((d) => d.part)).toEqual(["bearing"]); expect(live.errands).toEqual([]); expect(live.agents.log.at(-1)!.text).toMatch(/^Sacha: ordered: bearing/);
    expect(await does(live, { do: "done", errand: e.id }, "sacha")).toMatch(/already/);
  }, 30_000);
  it("a slower machine: a person turns it, and nothing turns it up again without a person", async () => {
    const { truth, live, crew, c } = await approved({ store: true, speed: true }), says: [string, number][] = []; live.world.stock[line.comps[bearing].spare] = 1; const job = () => live.world.jobs.find((j) => j.comp === bearing && j.state !== "cancelled")!;
    truth.world.setSpeed(PRS, 0.8); for (let i = 0; i < 60 && live.world.speed[PRS] === 1; i++) hear(truth, live); expect(live.world.speed[PRS]).toBeCloseTo(0.8);                             // an operator has set 80 %
    const inner = live as unknown as { errand(e: object): boolean }; inner.errand({ do: "speed", station: PRS, comp: bearing, case: c.id, speed: 0.7 }); live.out.length = 0;
    const note = () => { for (const o of live.out.splice(0)) if (o.do === "speed") { says.push([job().state, o.speed]); truth.world.setSpeed(PRS, o.speed); } };
    note(); expect(says).toEqual([]); await does(live, { do: "done", errand: errand(live, "speed")!.id }, "amal"); note(); expect(says).toEqual([["planned", 0.7]]);
    for (let i = 0; i < 700 && !live.errands.some((e) => e.back); i++) { hear(truth, live); note(); crew(); }
    expect(says).toEqual([["planned", 0.7]]); expect(job().state).toBe("done"); expect(errand(live, "speed")).toMatchObject({ back: true, speed: expect.closeTo(0.8, 2) });      // the work is done: back to what it was, when somebody says so
    await does(live, { do: "done", errand: errand(live, "speed")!.id }, "amal"); note(); expect(says[1][1]).toBeCloseTo(0.8);
  }, 30_000);
  it("the controller says no: a person sets it by hand, and the agents count on that", async () => {
    const { live, c } = await approved({ store: true, speed: true }); (live as unknown as { errand(e: object): boolean }).errand({ do: "speed", station: PRS, comp: bearing, case: c.id, speed: 0.7 });
    await does(live, { do: "done", errand: errand(live, "speed")!.id }, "amal"); live.out.length = 0; expect(live.feed.asked[PRS]).toBe(0.7);
    await does(live, { do: "refused", station: "PRS", why: "BadTypeMismatch" }, "server"); expect(live.feed.asked[PRS]).toBe(1); expect(errand(live, "speed")).toMatchObject({ speed: 0.7, why: "BadTypeMismatch" });
    await does(live, { do: "done", errand: errand(live, "speed")!.id }, "amal"); expect(live.feed.asked[PRS]).toBe(0.7); expect(live.out.filter((o) => o.do === "speed")).toEqual([]);
  }, 30_000);
});

describe("people", () => {
  it("only who holds the lock can say that the machine is free, and everybody signs with the own name", async () => {
    const { live, c } = await approved({ store: true, speed: true }), j = live.jobOf(c)!; live.world.stock[line.comps[bearing].spare] = 1;
    expect(await does(live, { do: "start", job: j.id }, "sacha")).toBeNull();
    const done: LiveAct = { do: "finish", job: j.id, worn: true, other: "", far: 0.4 }; expect(await does(live, done, "noor")).toMatch(/^Sacha has locked this machine out/); expect(j.state).toBe("working");
    expect(await does(live, { do: "takeover", job: j.id }, "nobody")).toMatch(/authorised/); const other = line.pack.crew.find((p) => p.authorised && p.id !== "sacha")!;
    expect(await does(live, { do: "takeover", job: j.id }, other.id)).toBeNull(); expect(live.agents.log.at(-1)!.text).toBe(`${other.name} takes over the lockout from Sacha. Both have seen the lock.`);
    expect(await does(live, done, other.id)).toBeNull(); expect(live.agents.ledger.rows[0]).toMatchObject({ right: true, note: other.name });
    await does(live, { do: "send", case: null, who: "amal", comp: 0, tool: "pen" }, "Lea"); const k = live.tasks[0]; live.agents.cases.push({ ...c, id: 99, state: "watching", tests: [] }); live.tasks[0] = { ...k, caseId: 99 };
    await does(live, { do: "answer", task: k.id, positive: false }, "noor"); expect(live.agents.log.at(-1)!.text).toMatch(/^Noor: /);
  }, 30_000);
  it("a yes can be taken back, here and in the maintenance system", async () => {
    for (const how of ["withdraw", "decline"] as const) {
      const { live, c } = await approved(), j = live.jobOf(c)!; live.out.length = 0;
      expect(await does(live, how === "withdraw" ? { do: "withdraw", job: j.id, why: "" } : { do: "decline", case: c.id, why: "not now" }, "Lea")).toBeNull();
      expect(j.state).toBe("cancelled"); expect(live.out).toEqual([expect.objectContaining({ do: "hold", job: j.id, mark: live.mark, why: "Lea has taken it back" })]); expect(c.state).toBe("watching");
      expect(await does(live, { do: "withdraw", job: j.id, why: "" }, "Lea")).toMatch(/not waiting/);
    }
  }, 60_000);
  it("without a login a breakdown can be repaired, and the machine is locked only after the yes", async () => {
    const live = new LiveSession(line), truth = new Pretend(line, 4, [], { every: 5 }), calls: string[] = []; while (truth.t < 510) hear(truth, live);
    await does(live, { do: "broke", station: 0, comp: 0 }, "The lead"); const j = live.world.jobs[0]; expect(j.kind).toBe("breakdown");
    const source = { live, rev: 1, simulated: true, from: "", me: { name: "this computer", role: "everything", may: [] }, wire: [], state: "open", orders: null, warming: false, clocks: {}, trouble: null, act: (a: LiveAct, who: string) => does(live, a, who), hand: (x: string) => { calls.push(`${x} ${j.state}`); return Promise.resolve(true); } } as unknown as Source;
    const play = new LivePlay(source), go = async () => { play.act({ do: "begin", job: j.id }); for (let i = 0; i < LOCKOUT.length; i++) play.act({ do: "lock", step: i }); await new Promise((r) => setTimeout(r, 5)); };
    live.world.stock[line.comps[0].spare] = 0; await go(); expect(j.state).toBe("planned"); expect(play.trouble).toMatch(/on the shelf/); expect(calls).toEqual([]);                        // a no: the machine stays as it is
    live.world.stock[line.comps[0].spare] = 1; await go(); expect(play.trouble).toBe(""); expect(j.state).toBe("working"); expect(line.pack.crew.find((p) => p.id === j.who)?.skills).toContain(MODES[j.mode].skill); expect(calls).toEqual(["Lock working"]);
  }, 30_000);
});

describe("a plant that does not behave", () => {
  it("before the first word there is no clock: the desks open, and nobody is on duty", () => {
    const live = new LiveSession(line), play = new LivePlay({ live, rev: 1, state: "open" } as unknown as Source); expect(live.world.t).toBeNaN();
    expect(play.advance()).toBe(true); expect(play.hands()).toEqual([]); expect(play.alerts).toEqual([]);
  });
  it("a machine that stops talking: people are told, and an approved repair stays approved", async () => {
    const { truth, live, c } = await approved(), j = live.jobOf(c)!, start = truth.t; live.out.length = 0;
    while (truth.t < start + 180) hear(truth, live, (s, m) => (s === "PRS" ? null : m));
    expect(j.state).toBe("planned"); expect(c.state).toBe("approved"); expect(live.out).toEqual([]); expect(live.silent[PRS]).not.toBeNull(); expect(live.agents.log.filter((l) => /^No word from the/.test(l.text)).length).toBe(1);
    while (truth.t < start + 240) hear(truth, live); expect(live.silent[PRS]).toBeNull(); expect(live.agents.log.some((l) => /speaks again/.test(l.text))).toBe(true);
  }, 30_000);
  it("wrong clocks: one of them is not believed, all together are", () => {
    const msg = (min: number, v = 2) => ({ ts: new Date(Date.parse("2026-12-28T05:00:00Z") + min * 60_000).toISOString(), sensors: { "bearing.vibration": v }, run: { on: true, speed: 1 } });
    const f = new Feed(line); let rows = 0; const talk = (min: number, wrong: Record<string, number> = {}) => { for (const s of line.stations) rows += f.push(s.id, msg(min + (wrong[s.id] ?? 0))).length; };
    for (let i = 0; i < 30; i++) talk(i + 0.5); expect(rows).toBe(5);
    talk(30.5, { PRS: 1440 }); for (let i = 31; i < 60; i++) talk(i + 0.5); expect(rows).toBe(11); expect(f.counts.odd).toBe(1);                              // tomorrow's date, once
    for (let i = 60; i < 120; i++) talk(i + 0.5, { PRS: 60 * 24 * 365 * 70 }); expect(rows).toBe(23); expect((f as unknown as { open: Map<number, unknown> }).open.size).toBeLessThan(5);                       // the year 2096, for an hour
    for (let i = 120; i < 180; i++) talk(i + 0.5, { PRS: 60 }); expect(rows).toBeGreaterThanOrEqual(33);                                                     // summer time set wrongly: the others are heard all the same
    rows = 0; for (let i = 0; i < 60; i++) talk(4000 + i + 0.5); expect(rows).toBeGreaterThan(8);                                                            // a weekend without a word: all of them jump
    rows = 0; for (let i = 0; i < 60; i++) talk(3000 + i + 0.5); expect(rows).toBeGreaterThan(8);                                                            // and all of them back: that is the time now
  });
  it("messages and acts without sense are left out, and the watch goes on", async () => {
    const live = new LiveSession(line), truth = new Pretend(line, 4, [], { every: 5 }); while (truth.t < 60) hear(truth, live);
    for (const m of [null, 7, { ts: "2026-12-28T06:05:00Z", sensors: 5 }, { ts: {}, sensors: {} }, { ts: "2026-12-28T06:05:01Z", sensors: { "bearing.vibration": null }, bad: 1, run: "yes" }]) live.tell("PRS", m as never);
    while (live.pump(50)); expect(await does(live, { do: "send", case: null, who: "amal", comp: 3, tool: "hammer" as never }, "amal")).toMatch(/no such check/);
    expect(await does(live, { do: "import", anchor: Date.UTC(2026, 11, 28, 6), spares: [null as never] }, "Lea")).toMatch(/could not be carried out/); expect(live.errors.length).toBe(1);
    const n = live.sensors.times.length; while (truth.t < 120) hear(truth, live); expect(live.sensors.times.length).toBeGreaterThan(n + 8);
  });
  it("numbers of a new start never meet the old ones, and a restart keeps them", async () => {
    const { live } = await approved(), key = live.out.find((o) => o.do === "work"), again = restore(line, read(write(dump(live))) as never); expect(key?.do === "work" && key.order.key.split("/")[1]).toBe(live.mark);
    expect(again.mark).toBe(live.mark); expect(new LiveSession(line).mark).not.toBe(live.mark);
  }, 30_000);
});
