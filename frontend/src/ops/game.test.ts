import { describe, expect, it } from "vitest";
import { Board, Game, rivals } from "./game";
import { Meanwhile } from "./meanwhile";
import { complete, EXAMPLES, PACKS } from "./pack";
import { SCENARIOS } from "./scenarios";
import { World } from "./world";

const plants = Object.fromEntries(EXAMPLES.map((p) => [p.id, complete(p)])), scenario = (id: string) => SCENARIOS.find((s) => s.id === id)!;
const start = (id: string, o = {}) => new Game(plants[scenario(id).plant], scenario(id), o);
describe("a shift can be played", () => {
  it("the quiet bearing, step by step", () => {
    const g = start("quiet-bearing");
    expect(g.jump().map((a) => a.kind)).toEqual(["case"]);
    expect(g.jump()[0]).toMatchObject({ kind: "ask", role: "technician" });
    const c = g.agents.cases[0];
    expect(g.hands().map((p) => p.name)).toContain("Amal");
    g.check("amal", c.ask!.comp, c.ask!.tool, c.id);
    expect(g.jump()[0]).toMatchObject({ kind: "plan", role: "lead" });
    g.approve(c, c.options[0]);
    const a = g.jump(); expect(a[a.length - 1].kind).toBe("job"); expect(g.work?.stage).toBe("lock");
    expect(g.lock(3)).toBe(false);                          // the lock before the switch: refused
    for (let i = 0; i < 6; i++) { g.lock(i); g.lock(i); }                          // every step tapped twice, as on a phone: no mistake
    expect(g.work?.stage).toBe("swap"); g.swapped(); expect(g.bench()).toBe(true); g.report(true);
    g.jump(); expect(g.agents.ledger.right).toBe(1);
    while (!g.over) g.jump();
    expect(g.session.world.failures).toBe(0);
    expect(g.score(48_900).safety).toBe(13);
  });
  it("time stands still during hands-on work and stops when a decision is due", () => {
    const g = start("quiet-bearing");
    g.pace = 60; let n = 0;
    while (g.running && n++ < 5000) g.advance(1 / 30, 1e3);
    expect(g.alerts[0].kind).toBe("case"); expect(g.pace).toBe(0);
    const t = g.t; while (g.agents.busy) g.advance(1);       // a plan in the making is finished, the clock stands
    expect(g.advance(1)).toBe(false); expect(g.t).toBe(t);
  });
  it("a pause of a person is a pause, an alert only waits for an answer", () => {
    const g = start("quiet-bearing"); g.act({ do: "pace", value: 16 }); g.advance(1, 50); const t = g.t; expect(t).toBeGreaterThan(5);
    g.act({ do: "pace", value: 0 }); expect(g.paused).toBe(true); g.advance(1, 50); expect(g.t).toBe(t);
    g.act({ do: "pace", value: g.tempo }); expect(g.paused).toBe(false); expect(g.pace).toBe(16);
    while (!g.alerts.length) g.advance(1, 50);
    expect(g.pace).toBe(0); expect(g.paused).toBe(false);
  });
  it("an act that names what does not exist stops nobody's clock", () => {
    const g = start("quiet-bearing"); for (const a of [{ do: "buy", part: "x" }, { do: "check", who: "amal", comp: 0, tool: "x", case: null }, { do: "check", who: "amal", comp: 999, tool: "pen", case: null }, { do: "backup", station: 99, on: true }, { do: "speed", station: 99, value: 0.5 }]) g.take(a as never, "somebody");
    g.take({ do: "pace", value: 1 }, "somebody"); g.take({ do: "run", minutes: 120 }, "somebody"); for (let i = 0; i < 400 && g.behind; i++) g.advance(0, 20);
    expect([g.behind, g.t]).toEqual([0, 120]);
  });
  // the prices of these two stories are in the speech, on the slides and in the film: whoever watches the show has to see the same
  it.each([["quiet-bearing", "10:02", 2300, 0.12, 39700], ["lights-out", "09:47", 1100, 0.02, 12800]] as const)("the show tells the story of the speech: %s", (id, at, cost, risk, nothing) => {
    const g = start(id, { autopilot: true }); g.show = true; let seen: unknown = null;
    while (!g.over && !seen && !g.work) for (const a of g.jump()) if (a.kind === "plan") { const x = g.agents.cases.find((c) => c.id === a.caseId)!.options; seen = [g.session.world.cal.label(a.t), Math.round(x[0].cost / 100) * 100, Math.round(x[0].risk * 100) / 100, Math.round(x.find((o) => o.none)!.cost / 100) * 100]; }
    expect(seen).toEqual([at, cost, risk, nothing]);
  }, 30_000);
  it("the autopilot needs no player", () => { const g = start("lying-sensor", { autopilot: true }); while (!g.over) g.jump(); expect(g.work).toBeNull(); expect(g.session.world.failures).toBe(0); });
  it("a question that comes at night is asked again when somebody comes in", () => {
    const sc = scenario("lights-out"), g = new Game(plants[sc.plant], { ...sc, happenings: sc.happenings.slice(1) }), asked = () => g.alerts.filter((a) => a.kind === "ask");
    while (!g.over && asked().length < 2) g.jump();
    expect(asked()[0].t).toBeGreaterThan(16 * 60); expect(asked()[0].t).toBeLessThan(24 * 60);              // between ten in the evening and six in the morning nobody is there
    expect(asked()[1]).toMatchObject({ t: 1440, caseId: asked()[0].caseId }); expect(asked()[1].text).toMatch(/^Noa is here now\. [A-Z]/); expect(g.hands().map((p) => p.name)).toContain("Noa");
  });
  it("only an electrician measures in the cabinet, and is called when one comes in", () => {
    const plant = plants["roottwin-line"], motor = plant.comps.findIndex((c) => c.key === "CNC.motor"), g = new Game(plant, { ...scenario("late-truck"), happenings: [] });
    while (g.t < 17 * 60) g.jump(10);                                                                      // eleven in the evening: only Yanis is there, a mechanic
    expect(g.hands().map((p) => p.id)).toEqual(["yanis"]); expect(g.check("yanis", motor, "meter", null)).toBe(false); expect(g.check("yanis", motor, "camera", null)).toBe(true);
    const w = new World(plant, 1), ask = { comp: motor, tool: "meter", text: "In the cabinet, put the clamp meter on the supply lead of the spindle motor" }, s = { world: w, agents: { cases: [{ id: 1, station: 0, state: "asking", suspects: [{ comp: motor }], options: [], ask }] }, get t() { return w.t; } }, b = new Board(plant, s as never);
    w.t = 1300; b.look(); expect(b.alerts.map((a) => a.kind)).toEqual(["case", "ask"]);
    w.t = 1439; b.look(); expect(b.alerts.length).toBe(2);
    w.t = 1440; b.look(); expect(b.alerts[2]).toMatchObject({ kind: "ask", role: "technician" }); expect(b.alerts[2].text).toBe(`Noor is here now. ${ask.text}`);
    w.t = 1441; b.look(); expect(b.alerts.length).toBe(3);
  });
  it("a false report costs points and teaches the agents something wrong", () => {
    const g = start("quiet-bearing"); const c = () => g.agents.cases[0];
    g.jump(); g.jump(); g.check("amal", c().ask!.comp, c().ask!.tool, c().id); g.jump(); g.approve(c(), c().options[0]);
    while (!g.work) g.jump();
    for (let i = 0; i < 6; i++) g.lock(i);
    g.swapped(); g.report(false); g.jump(200);
    expect(g.session.safety.length).toBe(1); expect(g.agents.ledger.rows[0].right).toBe(false);
  });
});

describe("the same shift without agents", () => {
  it("runs along on the same clock and ends where the comparison in the report ends", () => {
    const sc = SCENARIOS.find((s) => s.id === "quiet-bearing")!, plant = complete(PACKS[0]), m = new Meanwhile(plant, sc), seen = new Set<string>();
    for (let t = 10; t <= sc.hours * 60; t += 10) { while (m.s.t < t && !m.s.over) m.follow(t, 50); expect(m.s.t).toBe(Math.min(t, sc.hours * 60)); seen.add(m.status); }
    const work = rivals(plant, sc); let r = work.next(); while (!r.done) r = work.next();
    const early = rivals(plant, sc, 60); let e = early.next(); while (!e.done) e = early.next(); expect(e.value.rounds.cost).toBe(0); expect(r.value.rounds.cost).toBeGreaterThan(10_000);          // ended after an hour: the others are asked about that hour only
    expect(m.cost).toBeCloseTo(r.value.rounds.cost, 6); expect([...seen].join("; ")).toMatch(/stands still/);
  }, 30_000);
});
