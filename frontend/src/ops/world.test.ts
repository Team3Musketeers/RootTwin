import { describe, expect, it } from "vitest";
import { bearingTones, LIBRARY } from "./library";
import { complete, EXAMPLES, PACKS, validate, type PlantPack } from "./pack";
import { World } from "./world";

const plants = EXAMPLES.map(complete), H = 60;
const edit = (f: (p: PlantPack) => void) => { const p = structuredClone(PACKS[0]); f(p); return validate(p); };

describe("plant packs", () => {
  it("a plant in which nobody may repair a motor says so", () => {
    expect(edit((p) => { p.crew = p.crew.map((c) => ({ ...c, skills: ["mechanical"] })); }).map((x) => x.text)).toEqual(["nobody with electrical skills may lock out: a motor could not be repaired"]);
  });
  it("the example companies are valid", () => { for (const p of EXAMPLES) expect(validate(p)).toEqual([]); });
  it("tells where a mistake is, in words", () => {
    expect(edit((p) => { p.stations[1].drive[0].type = "engine" as never; })[0]).toMatchObject({ at: "stations[1].drive[0].type" });
    expect(edit((p) => { p.signals[0].on = "CNC.wing"; })[0].text).toContain("CNC.wing");
    expect(edit((p) => { p.crew.forEach((c) => (c.authorised = false)); })[0].text).toContain("lock");
    expect(edit((p) => { delete (p as Partial<PlantPack>).money; })[0].text).toContain("money");
    expect(edit((p) => { (p as unknown as { colour: string }).colour = "red"; })[0]).toMatchObject({ at: "colour" });
  });
  it("every component is watched somehow, without a new sensor", () => {
    for (const p of plants) for (const c of p.comps) expect(["direct", "virtual", "rounds"]).toContain(c.coverage);
    const bare = structuredClone(PACKS[0]); bare.signals = [];
    const p = complete(bare);
    expect(p.signals.every((s) => s.virtual && s.measure === "cycle")).toBe(true);
    expect(p.comps.filter((c) => c.coverage === "virtual").length).toBeGreaterThan(p.comps.length * 0.4);
  });
});

describe("component library", () => {
  it("is complete and consistent", () => {
    for (const c of Object.values(LIBRARY)) {
      expect(c.modes.reduce((a, m) => a + m.share, 0)).toBeCloseTo(1);
      for (const m of c.modes) { expect(m.steps.length).toBeGreaterThan(3); expect(Object.keys(m.gain).length).toBeGreaterThan(1); expect(m.hours[0]).toBeLessThan(m.hours[1]); }
    }
  });
  it("bearing tones match the published factors of the 6205 (CWRU data set)", () => {
    const f = bearingTones("6205", 60, 39.04);
    expect(f.outer).toBeCloseTo(3.585, 2); expect(f.inner).toBeCloseTo(5.415, 2); expect(f.cage).toBeCloseTo(0.398, 2); expect(f.ball).toBeCloseTo(4.714, 2);          // the ball hits both races in every turn of its own
  });
});

describe("plant engine", () => {
  it("a healthy line makes its plan and delivers every order on time", () => {
    for (const p of plants) {
      const w = new World(p).run(72 * H);
      expect(w.failures).toBe(0);
      expect(w.good / w.plan, p.pack.id).toBeGreaterThan(0.98);
      expect(w.orders.every((o) => o.done !== null && o.late === 0)).toBe(true);
    }
  });
  it("a small and a large time step agree", () => {
    const run = (dt: number) => { const w = new World(plants[0]); w.schedule(6, "CPL-SPIDER", 200, "amal"); return w.run(20 * H, dt); };
    const a = run(1), b = run(5);
    expect(Math.abs(a.good - b.good) / a.good).toBeLessThan(0.015);
  });
  it("a worn part stops the line, the neighbours starve, the crew repairs it", () => {
    const p = plants[0], w = new World(p, 3), c = p.comps.findIndex((x) => x.key === "PRS.bearing");
    w.damage(c, "BRG-SPALL", 10);
    w.run(72 * H, 1);
    expect(w.failures).toBe(1);
    expect(w.stopMin).toBeGreaterThan(60);
    expect(w.wear[c]).toBeNull();
    expect(w.down.every((x) => x < 0)).toBe(true);
    expect(w.money.lost).toBeGreaterThan(10_000);
    expect(w.log!.some((e) => e.kind === "stop")).toBe(true);
  });
  it("the same swap in a planned stop costs a fraction", () => {
    const p = plants[0], c = p.comps.findIndex((x) => x.key === "PRS.coupling"), late = new World(p, 3), early = new World(p, 3);
    late.damage(c, "CPL-SPIDER", 12); late.run(48 * H);
    early.damage(c, "CPL-SPIDER", 12);
    const stop = early.cal.nextStop(0, 45)!; early.schedule(c, "CPL-SPIDER", stop.at, null); early.run(48 * H);
    expect(early.failures).toBe(0);
    expect(early.jobs[0].finding).toBe("confirmed");
    expect(early.spent()).toBeLessThan(late.spent() / 5);
  });
  it("slowing down buys time", () => {
    const life = (v: number) => { const w = new World(plants[0], 5), c = 8; w.damage(c, "BRG-SPALL", 12); w.setSpeed(1, v); while (!w.failures) w.step(5); return w.t; };
    expect(life(0.7)).toBeGreaterThan(1.6 * life(1));
  });
  it("one of three pumps may stop without anybody downstream noticing", () => {
    const p = plants[2], w = new World(p, 2), c = p.comps.findIndex((x) => x.key === "PMP.bearing");
    w.schedule(c, "BRG-SPALL", 60, null); w.stock.bearing = 1; w.run(12 * H);
    expect(w.jobs[0].state).toBe("done"); expect(w.stopMin).toBe(0);
  });
  it("a copy lives its own life", () => {
    const w = new World(plants[0], 1).run(300), c = w.copy(9);
    c.run(900); expect(w.t).toBe(300); expect(c.t).toBe(900); expect(c.log).toBeNull();
  });
});
