// A plant that does not keep to the library must not make the agents see ghosts, and they must say so when they do not know.
import { describe, expect, it } from "vitest";
import { MODES, LIBRARY } from "./library";
import { complete, PACKS } from "./pack";
import { Game } from "./game";
import { careful } from "./play";
import { agents } from "./policies";
import { SCENARIOS } from "./scenarios";
import { normalOf } from "./sensors";
import { Session, type Scenario } from "./session";
import { STRANGERS } from "./strangers";
import { ROUGH } from "./truth";
import { Rng } from "./world";

const plants = PACKS.map(complete), line = plants[0];
const calm = (hours: number, seed: number, rough: keyof typeof ROUGH, happenings: Scenario["happenings"] = []): Scenario => ({ id: "t", title: "", story: "", lesson: "", plant: "", hours, seed, happenings, rough: ROUGH[rough].how });

describe("a rough plant", () => {
  it("knows how much its noise remembers", () => {
    const rng = new Rng(4), white = Array.from({ length: 72 }, () => rng.normal()), slow: number[] = []; let x = 0;
    for (let i = 0; i < 400; i++) slow.push((x = 0.8 * x + 0.6 * rng.normal()));
    expect(normalOf(white).phi).toBe(0); expect(normalOf(slow).phi).toBeGreaterThan(0.7); expect(normalOf(slow).phi).toBeLessThan(0.95);
    expect(normalOf([1, NaN, 3, NaN, 2]).mean).toBe(2);
  });
  it.each(["real", "noise", "hall", "products", "gaps"] as const)("%s: healthy machines raise hardly any case, and no healthy part is swapped", (kind) => {
    let cases = 0, days = 0;
    for (const p of plants) { const s = new Session(p, calm(72, 31, kind)), a = agents(); s.run(1e6, () => a(s)); cases += s.agents!.cases.length; days += 3; expect(s.world.wasted).toBe(0); }
    expect(cases / days).toBeLessThan(0.5);
  }, 60_000);
  it("the agents still save the bearing", () => {
    const s = new Session(line, calm(72, 12, "real", [{ at: 200, do: "wear", comp: "PRS.bearing", mode: "BRG-SPALL", hours: 40 }])), a = agents();
    s.run(1e6, () => a(s));
    expect(s.world.failures).toBe(0); expect(s.world.jobs.some((j) => j.state === "done" && j.finding === "confirmed")).toBe(true); expect(s.world.wasted).toBe(0);
  }, 30_000);
});

describe("failures nobody told the agents about", () => {
  it("are in the engine and not in their library, and no agent reads the list", () => {
    for (const x of STRANGERS) { expect(MODES[x.code]).toBe(x); expect(LIBRARY[x.type].modes.some((m) => m.code === x.code)).toBe(false); }
    const files = Object.entries(import.meta.glob("./agents/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>);
    expect(files.length).toBeGreaterThan(6);
    for (const [name, text] of files) { expect(/from "\.\.\/(strangers|truth)"/.test(text), name).toBe(false); expect(/\.wear\b/.test(text), name).toBe(false); }
  });
  it("lead to an open question, a new entry, and the right name at the next machine", () => {
    const sc = SCENARIOS.find((x) => x.id === "stranger")!, s = new Session(plants.find((p) => p.pack.id === sc.plant)!, sc), a = agents(); let asked = false, named = 0;
    s.run(1e6, () => { a(s); asked ||= s.agents!.open().some((c) => c.ask?.open); const c = s.agents!.open(s.plant.comps[s.comp("FIL.motor")].station)[0]; if (c?.suspects[0].mode === "OWN-1") named = Math.max(named, c.suspects[0].p); });
    const own = s.agents!.ledger.own[0], real = MODES["X-BRAKE"];
    expect(asked).toBe(true); expect(own.name).toBe(real.name); expect(own.type).toBe("motor");
    expect(own.gain.current! / real.gain.current!).toBeGreaterThan(0.5); expect(own.gain.current! / real.gain.current!).toBeLessThan(1.6);
    expect(named).toBeGreaterThan(0.75); expect(s.world.failures).toBe(0); expect(s.world.wasted).toBe(0);
  }, 30_000);
  it.each([5, 20])("nobody is asked the same thing all day, when people look in every %i minutes", (every) => {
    const sc = SCENARIOS.find((x) => x.id === "stranger")!, g = careful(new Game(plants.find((p) => p.pack.id === sc.plant)!, sc), every);
    expect(g.session.checks).toBeLessThan(20); expect(g.session.world.failures).toBe(0); expect(g.agents.ledger.rows.length).toBe(2); expect(g.session.world.wasted).toBe(0); expect(g.agents.ledger.own.length).toBe(1);
    // the right part with another cause than expected is not counted as a call that was right
    for (const r of g.agents.ledger.rows) expect(r.right).toBe(!r.name.includes(", not "));
  }, 30_000);
});
