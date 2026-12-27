// Real time spans. In the game a bearing wears out in two days, in a plant in weeks (Plant.life). The same agents have to say so,
// ask when there is something to find, and keep quiet for months when nothing is wrong.
import { describe, expect, it } from "vitest";
import { ahead, forecast } from "./agents/forecaster";
import { plan } from "./agents/planner";
import { LiveSession } from "./live/live";
import { people, Pretend } from "./live/pretend";
import { complete, PACKS, type Plant, type PlantPack } from "./pack";
import { agents, rounds } from "./policies";
import { anything } from "./scenarios";
import { Session, type Happening } from "./session";

const slow = PACKS.map((p) => complete({ ...p, life: 24 })), [line, , water] = slow, DAY = 1440;
const session = (plant: Plant, hours: number, happenings: Happening[] = [], seed = 5) => new Session(plant, { id: "x", title: "", story: "", lesson: "", plant: "", hours, seed, happenings }, false);

describe("parts that last for weeks", () => {
  it("a real plant counts in weeks by itself, a demonstration in hours", () => {
    expect(complete(PACKS[0]).life).toBe(1); expect(complete({ ...PACKS[0], illustrative: false } as PlantPack).life).toBe(24); expect(line.life).toBe(24);
  });
  it("counting whole days gives the same clock time as counting every five minutes", () => {
    const o = session(complete(PACKS[0]), 1).observe();
    for (const minutes of [3000, 7777, 20_000, 35_123]) expect(ahead({ ...o, plant: line }, minutes)).toBe(ahead(o, minutes));
  });
  it("the bearing: no fuss on the first day, a range that holds the truth, few checks, swapped weeks before it stops", () => {
    const at = 2 * DAY, truth = new Pretend(line, 3, [{ at, do: "wear", comp: "PRS.bearing", mode: "BRG-SPALL", hours: 34 * 24 }], { every: 5 }), live = new LiveSession(line), crew = people(() => live, truth), stop = at + 34 * DAY; let first = 0, inside = 0, looks = 0, label = "";
    while (truth.t < stop && !live.agents.ledger.rows.length) {
      for (const { station, m } of truth.step()) live.tell(station, m); while (live.pump(50)); crew();
      if (live.checks && !first) first = truth.t;
      const f = live.agents.open()[0]?.forecast; if (f && truth.t > at + DAY && truth.t % 360 === 0) { looks++; if (f.early <= stop && f.late >= stop) inside++; label = live.world.cal.label(f.late); }
    }
    expect(truth.world.failures).toBe(0); expect(live.agents.ledger.rows[0]).toMatchObject({ code: "BRG-SPALL", right: true });
    if (first) expect(first).toBeGreaterThan(at + DAY); expect(live.checks).toBeLessThanOrEqual(5); expect(stop - truth.t).toBeGreaterThan(10 * DAY);
    expect(looks).toBeGreaterThan(3); expect(inside / looks).toBeGreaterThan(0.7); expect(label).toMatch(/^\d+ [A-Z][a-z]{2} \d\d:\d\d$/);                              // "14 Feb 08:35": a weekday would say nothing
  }, 60_000);
  it("a month without trouble is a month without questions", () => {
    for (const p of [line, water]) { const truth = new Pretend(p, 5, [], { every: 5 }), live = new LiveSession(p); while (truth.t < 30 * DAY) { for (const { station, m } of truth.step()) live.tell(station, m); while (live.pump(50)); } expect(live.agents.cases.length).toBe(0); expect(Math.min(...live.known.filter((_, j) => !p.signals[j].virtual))).toBe(2016); }
  }, 60_000);
  it("doing nothing has its price even if the end is three weeks away, and a plan costs what the work costs", () => {
    const wear: Happening[] = [{ at: 60, do: "wear", comp: "PRS.bearing", mode: "BRG-SPALL", hours: 34 * 24 }], s = session(line, 24 * 40, wear), c = s.comp("PRS.bearing"); s.run(9 * DAY);
    const o = s.observe(), f = forecast(o, c, "BRG-SPALL"), list = plan(o, f, [], 0.08), none = list.find((x) => x.none)!, best = list[0];
    expect(f.early - o.t).toBeGreaterThan(3 * DAY); expect(none.risk).toBeGreaterThan(0.95); expect(none.cost).toBeGreaterThan(8000); expect(best.cost).toBeGreaterThan(20); expect(best.cost).toBeLessThan(none.cost / 10); expect(best.risk).toBeLessThan(0.05);
    const far = { ...line, spares: Object.fromEntries(Object.entries(line.spares).map(([k, x]) => [k, { ...x, stock: 0, leadHours: 24 * 9, expressHours: 24 * 8 }])) }, late = session(far, 24 * 40, wear); late.run(9 * DAY);
    const x = plan(late.observe(), f, [], 0.08)[0]; expect(x.start - o.t).toBeGreaterThan(7 * DAY); expect(x.cost).toBeGreaterThan(20);                                      // a spare that takes nine days: the work is not free because it lies far ahead
  }, 60_000);
  it("the crew: who looks at every part every day misses little, who looks once a month misses a lot", () => {
    let day = 0, month = 0, mine = 0, worn = 0;
    for (let seed = 501; seed < 504; seed++) for (const p of [line, water]) {
      const sc = anything(p, seed), go = (x: ReturnType<typeof rounds>, a = false) => { const s = new Session(p, sc, a); s.run(1e7, () => x(s)); return s.world.failures; };
      worn += sc.happenings.filter((h) => h.do === "wear").length; day += go(rounds(seed, 1, false)); month += go(rounds(seed, 28, false)); if (p === line) mine += go(agents(), true);
    }
    expect(worn).toBeGreaterThan(7); expect(day).toBeLessThanOrEqual(1); expect(month).toBeGreaterThan(worn / 3); expect(mine).toBe(0);
  }, 90_000);
});
