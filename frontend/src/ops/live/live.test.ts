// Live data: messages instead of a simulation. Late, twice, or not at all; a restart in the middle; a browser that looks on.
import { describe, expect, it } from "vitest";
import { complete, PACKS } from "../pack";
import type { Happening } from "../session";
import { Feed, PlantClock, type Slot } from "./feed";
import { LiveSession } from "./live";
import { people, Pretend, type How } from "./pretend";
import { dump, Mirror, read, restore, view, write } from "./state";

const [line, bottling, water] = PACKS.map((p) => complete(p)), at = (k: string) => line.comps.findIndex((c) => c.key === k);
/** Runs a plant and its agents until minute `t`; `each` after every message period. */
function run(p: Pretend, live: () => LiveSession, t: number, each: () => void = () => undefined) { while (p.t < t) { for (const { station, m } of p.step()) live().tell(station, m); while (live().pump(50)); each(); } }
const wear = (comp: string, mode: string, hours: number, min = 700): Happening => ({ at: min, do: "wear", comp, mode, hours });

describe("telemetry becomes readings", () => {
  const msg = (min: number, v: number, more = {}) => ({ ts: new Date(Date.parse("2026-12-28T05:00:00Z") + min * 60_000).toISOString(), sensors: { "bearing.vibration": v }, run: { on: true, speed: 1 }, ...more });
  const talk = (f: Feed, min: number, v: number, more = {}) => line.stations.flatMap((s): Slot[] => f.push(s.id, msg(min, v, more)));
  it("one row every five minutes, on the clock of the plant, whatever the order", () => {
    const f = new Feed(line), rows: Slot[] = [];
    for (let i = 0; i < 21; i++) { rows.push(...talk(f, i + 0.5, 2.2)); rows.push(...talk(f, i + 0.5, 99)); }                          // everything twice: the second time does not count
    expect(rows.map((x) => x.t)).toEqual([5, 10, 15, 20]); expect(f.counts.repeated).toBe(21 * 5);
    const j = line.signals.findIndex((s) => s.tag === "PRS_BEARING_VIBRATION");
    expect(rows[3].x[j]).toBeCloseTo(2.2); expect(rows[3].r[j]).toBeCloseTo(Math.log(2.2 / line.signals[j].normal)); expect(rows[3].ran).toEqual([1, 1, 1, 1, 1]);
    expect(f.push("PRS", msg(3, 5))).toEqual([]); expect(f.counts.late + f.counts.repeated).toBeGreaterThan(105);
    f.push("XYZ", msg(22, 1)); f.push("PRS", { ...msg(23, 1), sensors: { nonsense: 1 } }); expect([...f.unknown]).toEqual(expect.arrayContaining(["XYZ", "PRS.nonsense"]));
  });
  it("a machine that stands still, a value the controller does not trust, and silence give no reading", () => {
    const f = new Feed(line), j = line.signals.findIndex((s) => s.tag === "PRS_BEARING_VIBRATION"); let rows: Slot[] = [];
    for (let i = 0; i < 12; i++) rows.push(...talk(f, i + 0.5, 2.2, i < 6 ? { bad: ["bearing.vibration"] } : { run: { on: false } }));
    expect(rows.every((x) => Number.isNaN(x.r[j]))).toBe(true); expect(rows[1].ran[1]).toBe(0);
    rows = []; for (let i = 12; i < 60; i++) for (const s of line.stations) if (s.id !== "PRS") rows.push(...f.push(s.id, msg(i + 0.5, 1)));      // one station stops talking: the others do not wait for ever
    expect(rows.length).toBeGreaterThan(7); expect(f.lost(1)).toBe(true); expect(f.lost(0)).toBe(false);
  });
});

describe("the clock of the plant", () => {
  it("shifts and breaks stay on the right hour through summer and winter time", () => {
    const c = new PlantClock(line), cal = new LiveSession(line).world.cal, at = (s: string) => c.t(s);                                  // Paris
    const night = at("2026-03-28T23:00:00Z"); expect(night).toBe(18 * 60);                                                             // midnight, counted from 06:00
    expect(at("2026-03-29T00:59:00Z") - night).toBe(119); expect(at("2026-03-29T01:00:00Z") - night).toBe(180);                        // 01:59, then 03:00
    expect(cal.label(at("2026-03-30T08:00:00Z")).slice(-5)).toBe("10:00"); expect(cal.inStop(at("2026-03-30T08:05:00Z"))).toBe(true);   // the break at ten
    for (const s of ["2026-03-29T00:59:00.000Z", "2026-03-29T01:00:00.000Z", "2026-07-01T12:34:00.000Z", "2026-10-25T03:00:00.000Z"]) expect(c.iso(c.t(s))).toBe(s);
    expect(c.at(Date.UTC(2026, 2, 29, 6))).toBe(1440);
  });
});

describe("the same agents on a plant that only talks", () => {
  it.each([["a controller that tells everything", {}], ["a controller that tells nothing of itself", { tells: false }], ["a hall that is 6 °C warmer in the afternoon", { day: 3 }]] as [string, How][])("healthy plants stay quiet: %s", (_, how) => {
    let cases = 0;
    for (const p of [line, bottling, water]) { const truth = new Pretend(p, 5, [], { every: 5, ...how }), live = new LiveSession(p); run(truth, () => live, 72 * 60); expect(live.learned.filter((n, j) => n >= live.learn || p.signals[j].virtual).length).toBe(p.signals.length); cases += live.agents.cases.length; }
    expect(cases).toBeLessThanOrEqual(1);
  }, 60_000);
  it("the bearing is found, checked, planned, swapped by people, and the new one has a normal of its own", () => {
    const base = line.signals.map(() => 1), truth = new Pretend(line, 3, [wear("PRS.bearing", "BRG-SPALL", 34)], { every: 5, base }), live = new LiveSession(line), crew = people(() => live, truth); let work = 0;
    run(truth, () => live, 72 * 60, () => { work += live.out.filter((o) => o.do === "work").length; crew(); if (live.agents.ledger.rows.length && base[line.signals.findIndex((s) => s.tag === "PRS_BEARING_VIBRATION")] === 1) base[line.signals.findIndex((s) => s.tag === "PRS_BEARING_VIBRATION")] = 1.12; });
    expect(truth.world.failures).toBe(0); expect(live.agents.ledger.rows.map((r) => [r.code, r.right])).toEqual([["BRG-SPALL", true]]); expect(work).toBe(1);
    expect(live.agents.cases.filter((c) => c.station === 1 && c.opened > live.agents.ledger.rows[0].t + 180).length).toBe(0);
  }, 60_000);
  it("a surprise: only the station that stopped first is asked about, the others wait for it", () => {
    const truth = new Pretend(line, 6, [], { every: 1 }), live = new LiveSession(line); let asked: number[] = [];
    run(truth, () => live, 760); truth.lock(at("PRS.motor"));                                                 // somebody switches it off and tells nobody
    run(truth, () => live, 830, () => { if (live.unexplained >= 0) asked.push(live.unexplained); });
    expect(live.world.halt.filter(Boolean).length).toBeGreaterThan(1); expect(new Set(asked)).toEqual(new Set([1]));
    void live.act({ do: "broke", station: 1, comp: at("PRS.motor") }, "Lea"); while (live.pump(50));
    expect(live.unexplained).toBe(-1); expect(live.world.failures).toBe(1); asked = []; run(truth, () => live, 900, () => { if (live.unexplained >= 0) asked.push(live.unexplained); });
    expect(asked).toEqual([]); expect(live.world.failures).toBe(1);
  }, 30_000);
  it("a machine that is worn already is not taken for normal", () => {
    const base = line.signals.map((s) => (s.tag === "PRS_BEARING_VIBRATION" ? 1.6 : 1)), live = new LiveSession(line), j = line.signals.findIndex((s) => s.tag === "PRS_BEARING_VIBRATION");
    run(new Pretend(line, 4, [], { every: 5, base }), () => live, 10 * 60);
    expect(live.odd.has(j)).toBe(true); expect(live.agents.open(1).length).toBe(1);
    void live.act({ do: "normal", signal: j }, "Lea"); while (live.pump(50)); expect(live.odd.has(j)).toBe(false); expect(live.sensors.mean[j]).toBeGreaterThan(0.4);
  }, 30_000);
  it("nobody locks out who may not, and nothing is decided twice", async () => {
    const truth = new Pretend(line, 3, [wear("PRS.bearing", "BRG-SPALL", 34)], { every: 5 }), live = new LiveSession(line), crew = people(() => live, truth, 0), say = (a: Parameters<LiveSession["act"]>[0], who = "Lea") => { const p = live.act(a, who); while (live.pump(50)); return p; };
    run(truth, () => live, 40 * 60, () => { if (!live.agents.open().some((c) => c.state === "proposed")) crew(); });
    const c = live.agents.open().find((x) => x.state === "proposed")!, option = c.options[0].id;
    expect(await say({ do: "approve", case: c.id, option: "nonsense" })).toMatch(/no longer/); expect(await say({ do: "approve", case: c.id, option })).toBeNull(); expect(await say({ do: "approve", case: c.id, option })).toMatch(/already|closed|longer/);
    const j = live.jobOf(c)!; live.world.stock.bearing = 1;
    expect(await say({ do: "start", job: j.id }, "a stranger")).toMatch(/authorised/); expect(await say({ do: "finish", job: j.id, worn: true, other: "", far: 0.4 })).toMatch(/not begun/); expect(await say({ do: "start", job: j.id }, "amal")).toBeNull(); expect(live.world.stock.bearing).toBe(0);
  }, 60_000);
});

describe("lists of the company, brought into a running plant", () => {
  it("orders count from now, spares by size, people by their own plan, and a browser and a restart know them too", async () => {
    const plant = () => complete(structuredClone(PACKS[0])), live = new LiveSession(plant()), truth = new Pretend(plant(), 5, [], { every: 5 }), say = (a: Parameters<LiveSession["act"]>[0]) => { const p = live.act(a, "Lea"); while (live.pump(50)); return p; };
    const anchor = Date.UTC(2026, 11, 29, 6), crew = [{ id: "m1", name: "Mechanic 1", skills: ["mechanical" as const, "electrical" as const], shift: "Morning", authorised: true, duty: [[0, 8], [24, 32]] as [number, number][] }];
    expect(await say({ do: "import", anchor, orders: [{ id: "A", customer: "B", units: 5, dueHour: 3 }] })).toMatch(/what time/);
    run(truth, () => live, 10 * 60); const good = live.world.good;
    expect(await say({ do: "import", anchor, crew: [{ ...crew[0], authorised: false }] })).toMatch(/lock/); expect(await say({ do: "import", anchor, crew: [{ ...crew[0], skills: ["mechanical"] }] })).toMatch(/electrical work/); expect(await say({ do: "import", anchor, orders: [{ id: "A", customer: "B", units: NaN, dueHour: 3 }] })).toMatch(/cannot be read/); expect(await say({ do: "import", anchor })).toMatch(/nothing/);
    expect(await say({ do: "import", anchor, crew, orders: [{ id: "4711", customer: "Car maker", units: 300, dueHour: 11 }], spares: [{ part: "bearing", stock: 2, price: 90, leadHours: 24, size: "6310", fits: ["CNC.bearing", "PRS.bearing"] }, { part: "bearing", stock: 0, price: 20, leadHours: 24 }] })).toBeNull();
    const w = live.world, comp = (k: string) => live.plant.comps[live.comp(k)];
    expect(w.orders).toMatchObject([{ id: "4711", due: (24 + 11) * 60, until: good + 300, latePerHour: 0 }]); expect(w.stock).toMatchObject({ "bearing 6310": 2, bearing: 0 }); expect(comp("PRS.bearing").spare).toBe("bearing 6310"); expect(comp("CNV.bearing").spare).toBe("bearing");
    expect([10, 25, 33, 49].map((h) => w.cal.onDuty(live.plant.pack.crew[0], h * 60))).toEqual([false, true, false, true]);                                    // tomorrow and the day after, mornings
    const mirror = new Mirror(plant()); expect(mirror.take(read(write(view(live, 1, null), true)) as ReturnType<typeof view>)).toBe(true); expect(mirror.live.plant.pack.crew[0].name).toBe("Mechanic 1"); expect(mirror.live.plant.comps[live.comp("PRS.bearing")].spare).toBe("bearing 6310");
    const again = restore(plant(), read(write(dump(live))) as ReturnType<typeof dump>); expect(again.world.stock).toEqual(w.stock); expect(again.plant.pack.crew).toEqual(live.plant.pack.crew); expect(again.world.cal.onDuty(again.plant.pack.crew[0], 25 * 60)).toBe(true);
  }, 30_000);
});

describe("nothing is lost", () => {
  it("a restart in the middle changes nothing at all, and a browser sees the same", () => {
    const make = () => new Pretend(line, 7, [wear("PRS.coupling", "CPL-SPIDER", 26), wear("CNV.belt", "BLT-SLIP", 24, 900)], { every: 5 }), a = make(), b = make(); let one = new LiveSession(line), two = new LiveSession(line); const mirror = new Mirror(line); let last: number | null = null, rev = 0, past = 0;
    const pa = people(() => one, a), pb = people(() => two, b);
    run(a, () => one, 40 * 60, pa);
    run(b, () => two, 40 * 60, () => { pb(); while (two.pump(50)); if (b.t % 300 === 0) two = restore(line, read(write(dump(two))) as ReturnType<typeof dump>); if (past !== two.rewritten) { past = two.rewritten; last = null; } expect(mirror.take(read(write(view(two, ++rev, last))) as ReturnType<typeof view>)).toBe(true); last = two.sensors.times.at(-1) ?? null; });
    while (one.pump(50)); const print = (l: LiveSession) => write([l.t, l.sensors, l.world.jobs, l.world.stock, l.world.money, l.agents.log.slice(-300), l.agents.cases.map((c) => [c.id, c.state, c.options]), l.agents.ledger.rows, l.tasks]);
    expect(one.agents.cases.length).toBeGreaterThan(1); expect(print(two) === print(one)).toBe(true);
    expect(write([mirror.live.t, mirror.live.sensors.r, mirror.live.agents.log.slice(-50), mirror.live.world.jobs]) === write([two.t, two.sensors.r, two.agents.log.slice(-50), two.world.jobs])).toBe(true);
    expect(mirror.live.observe().people("mechanical", mirror.live.t).length).toBeGreaterThan(0); expect(at("PRS.coupling")).toBeGreaterThan(0);
    expect(mirror.take({ ...view(two, ++rev, 12345), after: 12345 })).toBe(false);                          // a gap: ask for the whole picture
  }, 60_000);
});
