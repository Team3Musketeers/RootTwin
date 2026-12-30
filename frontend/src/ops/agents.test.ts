import { describe, expect, it } from "vitest";
import { Agents, nameOf, passes, type Case, type Option } from "./agents";
import { able, bestQuestion, diagnose, type Suspect } from "./agents/diagnostician";
import { forecast } from "./agents/forecaster";
import { review } from "./agents/guard";
import { Ledger } from "./agents/ledger";
import { blast, plan, waiting } from "./agents/planner";
import { MODES } from "./library";
import { complete, EXAMPLES } from "./pack";
import { agents, rounds } from "./policies";
import { anything, SCENARIOS } from "./scenarios";
import { Session, type Scenario } from "./session";

const plants = Object.fromEntries(EXAMPLES.map((p) => [p.id, complete(p)])), line = plants["roottwin-line"];
const calm = (hours: number, seed: number, happenings: Scenario["happenings"] = []): Scenario => ({ id: "t", title: "", story: "", lesson: "", plant: "", hours, seed, happenings });
const at = (key: string) => line.comps.findIndex((c) => c.key === key);
const worn = (comp: string, mode: string, hours: number, minutes: number, seed = 3, withAgents = false) => new Session(line, calm(96, seed, [{ at: 60, do: "wear", comp, mode, hours }]), withAgents).run(minutes);

describe("what agents may know", () => {
  it("the observation holds no trace of the hidden wear, and a trial copy holds only their belief", () => {
    const s = worn("PRS.bearing", "BRG-SPALL", 20, 600), o = s.observe();
    expect(s.world.wear[at("PRS.bearing")]).not.toBeNull();
    expect(Object.keys(o)).not.toContain("wear"); expect(Object.keys(o)).not.toContain("world");
    const w = o.fork([{ comp: 0, mode: "MOT-WIND", d: 0.2, k: 0.001 }], 1);
    expect(w.wear.map((x) => x?.mode ?? null).filter(Boolean)).toEqual(["MOT-WIND"]);
  });
});

describe("Watcher", () => {
  it("stays quiet on healthy plants for three days", () => {
    for (const p of Object.values(plants)) for (const seed of [1, 2, 3]) expect(new Session(p, calm(72, seed)).run(1e6).agents!.cases.length).toBe(0);
  });
  it("sees the bearing long before a person on a round could", () => {
    const s = worn("PRS.bearing", "BRG-SPALL", 30, 1, 3, true);
    while (!s.agents!.cases.length) s.step();
    expect(s.world.wear[at("PRS.bearing")]!.d).toBeLessThan(MODES["BRG-SPALL"].notice / 3);
  });
});

describe("Diagnostician", () => {
  it("names the right part among the first two for well measured stations", () => {
    const list: [string, string][] = [["PRS.bearing", "BRG-SPALL"], ["PRS.gearbox", "GBX-PIT"], ["PRS.motor", "MOT-WIND"], ["CNC.bearing", "BRG-LUBE"], ["CNC.filter", "FLT-CLOG"], ["PAL.pump", "PMP-CAV"], ["PRS.cylinder", "CYL-LEAK"]];
    for (const [key, mode] of list) {
      const s = worn(key, mode, 20, 900), o = s.observe(), top = diagnose(o, line.comps[at(key)].station, []).slice(0, 2);
      expect(top.some((x) => x.comp === at(key)), `${key}: ${top.map((x) => nameOf(o, x)).join(" / ")}`).toBe(true);
    }
  });
  it("asks what somebody on duty may answer, and for the electrician only when nothing else helps", () => {
    const base = worn("CNC.motor", "MOT-WIND", 27, 900).observe(), at3 = (t: number) => ({ ...base, t }), night = at3(17 * 60), noon = at3(4 * 60), empty = { ...night, plant: { ...base.plant, pack: { ...base.plant.pack, crew: base.plant.pack.crew.filter((p) => p.id !== "yanis") } } };
    const of = (key: string, mode: string, p: number): Suspect => ({ kind: "part", comp: at(key), mode, signal: -1, d: 0.2, p }), list = [of("CNC.motor", "MOT-WIND", 0.5), of("CNC.bearing", "BRG-LUBE", 0.45), of("CNC.filter", "FLT-CLOG", 0.05)];
    expect([able(noon, "meter"), able(night, "meter"), able(night, "camera"), able(empty, "meter")]).toEqual([true, false, true, true]);              // Noor by day, Yanis at night, nobody at all
    expect(bestQuestion(night, list, [])?.tool).toBe("camera");
    expect(bestQuestion(night, [of("CNC.motor", "MOT-WIND", 1)], [], true)?.tool).toBe("meter");                                                       // it waits for the morning
  });
  it("a check by hand moves the odds", () => {
    const o = worn("WLD.clamp", "CYL-LEAK", 20, 900).observe(), c = at("WLD.clamp"), p = (tests: Parameters<typeof diagnose>[2]) => diagnose(o, 2, tests).filter((x) => x.comp === c && x.kind === "part").reduce((a, x) => a + x.p, 0);
    const before = p([]);
    expect(p([{ comp: c, tool: "watch", positive: true, t: o.t }])).toBeGreaterThan(before);
    expect(p([{ comp: c, tool: "watch", positive: false, t: o.t }])).toBeLessThan(before);
  });
  it("a lying sensor does not cost a healthy part", () => {
    const sc = SCENARIOS.find((x) => x.id === "lying-sensor")!, s = new Session(line, sc), p = agents();
    s.run(1e6, () => p(s));
    expect(s.world.jobs.filter((j) => j.state === "done" && line.comps[j.comp].key === "PRS.bearing").length).toBe(0);
    expect(s.world.failures).toBe(0);
  });
});

describe("Forecaster", () => {
  it("the real stop falls inside the range in most runs, and the range shrinks with time", () => {
    let hit = 0, n = 0, first = 0, second = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = worn("PRS.bearing", "BRG-SPALL", 24 + seed, 700, seed), c = at("PRS.bearing"), a = forecast(s.observe(), c, "BRG-SPALL");
      s.run(500); const b = forecast(s.observe(), c, "BRG-SPALL");
      first += a.late - a.early; second += b.late - b.early;
      while (!s.world.failures && !s.over) s.step();
      n++; if (s.t > a.early - 120 && s.t < a.late + 120) hit++;
    }
    expect(hit / n).toBeGreaterThan(0.7); expect(second).toBeLessThan(first * 0.8);
  });
  it("slower means later", () => {
    const o = worn("PRS.bearing", "BRG-SPALL", 24, 700).observe(), c = at("PRS.bearing");
    expect(forecast(o, c, "BRG-SPALL", 0.7).likely).toBeGreaterThan(forecast(o, c, "BRG-SPALL", 1).likely + 120);
  });
});

describe("Planner", () => {
  const o = worn("PRS.bearing", "BRG-SPALL", 30, 700).observe(), f = forecast(o, at("PRS.bearing"), "BRG-SPALL"), options = plan(o, f, [], 0.08);
  it("prices every option, and doing nothing is the dear one", () => {
    const none = options.find((x) => x.none)!;
    expect(options.length).toBeGreaterThan(3); expect(options[0].none).toBe(false); expect(options[options.length - 1].none).toBe(true);
    expect(none.cost).toBeGreaterThan(5 * options[0].cost); expect(none.risk).toBeGreaterThan(options[0].risk);
    expect(options[0].eta).toBeLessThanOrEqual(options[0].start);
  });
  it("waiting gets more expensive in the end, planned stops are the valleys", () => {
    const w = waiting(o, f, [], 40, 6);
    expect(w[w.length - 1].cost).toBeGreaterThan(Math.min(...w.map((x) => x.cost)) * 2);
    expect(w.reduce((a, b) => (b.cost < a.cost ? b : a)).stop).not.toBeNull();
  });
  it("a stop travels down the line one buffer at a time", () => {
    const b = blast(o, at("PRS.bearing"), "BRG-SPALL");
    expect(b.stations[1].after).toBeLessThan(3);
    expect(b.stations[2].after!).toBeGreaterThan(3); expect(b.stations[3].after!).toBeGreaterThan(b.stations[2].after!);
    expect(b.money).toBeGreaterThan(5000);
  });
});

describe("Guard", () => {
  const s = worn("PRS.bearing", "BRG-SPALL", 30, 700), o = s.observe(), top = diagnose(o, 1, [])[0], f = forecast(o, top.comp, top.mode), x = plan(o, f, [], 0.08)[0];
  const drift = (signal: number, min = 300) => ({ signal, since: o.t - min, up: true, size: 0.1 }), ask = (y: Partial<Option>, ds = [drift(5), drift(6)], sure = top, steady = 0.05) => review(o, { ...x, ...y }, sure, ds, [], o.t, 0.08, { ...f, steady });
  it("lets a sound plan pass", () => { expect(passes(ask({}))).toBe(true); });
  it("refuses one lonely signal, a guess, a missing person, a spare that comes too late, and a stale plan", () => {
    expect(passes(ask({}, [drift(5)]))).toBe(false);
    expect(passes(ask({}, [drift(5, 60), drift(6, 60)]))).toBe(false); expect(passes(ask({}, undefined, undefined, 0.9))).toBe(false);          // too early to see it grow; it does not grow
    expect(passes(review(o, x, top, [drift(5, 60)], [{ comp: top.comp, tool: "pen", positive: true, t: o.t }], o.t, 0.08, f))).toBe(true);          // measured by hand: that is enough
    expect(passes(ask({}, undefined, { ...top, p: 0.5 }))).toBe(false);
    expect(passes(ask({ who: null }))).toBe(false);
    expect(passes(ask({ buy: "express", eta: x.start + 60 }))).toBe(false);
    expect(passes(review(o, x, top, [drift(5), drift(6)], [], o.t - 600, 0.08, { ...f, steady: 0.05 }))).toBe(false);
  });
  it("leaves a high risk to a person", () => { const c = ask({ risk: 0.4 }); expect(c.find((k) => k.rule === "Risk")).toMatchObject({ ok: false, ask: true }); });
});

describe("Learner", () => {
  it("trust is earned slowly and lost quickly, the manager sets the ceiling", () => {
    const l = new Ledger(), add = (right: boolean) => l.add({ t: 0, code: "BRG-SPALL", name: "", right, note: "" });
    expect(l.level(3)).toBe(1); add(true); add(true); expect(l.level(3)).toBe(2); add(true); add(true); add(true); expect(l.level(3)).toBe(3); expect(l.level(1)).toBe(1); expect(l.level(0)).toBe(0);
    add(false); add(false); expect(l.level(3)).toBeLessThan(3);
    expect(l.weight("BRG-SPALL")).toBeLessThan(3);
  });
  it("agents order nothing on their own before they earned it", () => {
    const s = new Session(line, SCENARIOS[0]); s.agents!.settings.ceiling = 3;
    s.run(900); expect(s.world.deliveries.length).toBe(0);
    s.agents!.ledger.add({ t: 0, code: "X", name: "", right: true, note: "" }); s.agents!.ledger.add({ t: 0, code: "X", name: "", right: true, note: "" });
    s.run(120); expect(s.world.deliveries.length).toBe(1);
  });
});

describe("a plan that was approved", () => {
  it("holds its own spare: planning again does not see it as taken", () => {
    const s = new Session(line, { id: "x", title: "", story: "", lesson: "", plant: "", hours: 48, seed: 4, happenings: [] }), w = s.world, c = s.comp("PRS.bearing");
    w.buy("bearing", true); const eta = w.deliveries[0].at; expect(w.partFor(c)).toBe(eta);
    w.schedule(c, "BRG-SPALL", eta + 60, "amal"); expect(w.partFor(c)).toBe(eta); expect(w.partAt("bearing")).toBe(Infinity);                     // for its own job it is there, for anybody else it is taken
    expect(s.observe().partFor(c)).toBe(eta);
  });
  const own = (happenings: Scenario["happenings"], hours = 60, seed = 3) => new Session(line, { id: "x", title: "", story: "", lesson: "", plant: "", hours, seed, happenings }), crew = (s: Session, yes: (c: Case) => boolean) => { const p = agents(5); return () => { const held = s.agents!.open().filter((c) => c.state === "proposed" && !yes(c)); for (const c of held) c.state = "asking"; p(s); for (const c of held) if (c.state === "asking") c.state = "proposed"; }; };
  it("two worn couplings and one spare: only one of them gets it, for the other one the agents think again", () => {
    const s = own([{ at: 300, do: "wear", comp: "PRS.coupling", mode: "CPL-SPIDER", hours: 30 }, { at: 300, do: "wear", comp: "PAL.coupling", mode: "CPL-SPIDER", hours: 30 }]), both = () => s.agents!.open().filter((c) => c.state === "proposed" && c.options.length && c.options[0].buy === "stock"), p = crew(s, () => false);
    expect(s.world.stock.coupling).toBe(1); while (both().length < 2 && !s.over && !s.world.failures) { s.step(); p(); }
    const [a, b] = both(); expect(a && b).toBeTruthy(); expect(s.approve(a, a.options[0], "Lea")).toBe(true); expect(s.approve(b, b.options[0], "Lea")).toBe(false); expect(b.state).toBe("asking"); expect(s.agents!.log.at(-1)!.text).toMatch(/The last coupling has just gone/);
    const all = agents(5); s.run(1e6, () => all(s)); expect(s.world.failures).toBe(0);
  }, 40_000);
  it("the supplier slips: another plan comes, and a no to it leaves the approved one alone", () => {
    const s = own([{ at: 120, do: "wear", comp: "PRS.bearing", mode: "BRG-SPALL", hours: 34 }]), p = crew(s, () => false); s.world.stock.bearing = 0;
    let c = s.agents!.open()[0]; while (!s.over && !(c?.state === "proposed" && c.options[0]?.buy !== "stock")) { s.step(); p(); c = s.agents!.open()[0]; }
    expect(s.approve(c, c.options[0], "Lea")).toBe(true); const j = s.jobOf(c)!, x = c.chosen!; for (const d of s.world.deliveries) d.at = j.at + 200;
    const until = s.t + 300; while (s.t < until && c.state === "approved") { s.step(); p(); } expect(c.state).toBe("proposed"); expect(c.late).toBe(true); expect(s.agents!.log.some((l) => /^The spare comes .* too late for/.test(l.text))).toBe(true);
    s.decline(c, "not now", "Lea"); expect(c.state).toBe("approved"); expect(c.chosen).toBe(x); expect(j.state).toBe("planned"); expect(s.agents!.log.at(-1)!.text).toMatch(/^Lea said no: not now\. The plan stays: /);
    const quiet = s.t + 110; while (s.t < quiet) { s.step(); p(); expect(c.state).toBe("approved"); }
  }, 40_000);
});
describe("questions", () => {
  it("two parts that fail at one station at the same time: the one a person has found stays the cause", () => {
    const s = new Session(line, { id: "x", title: "", story: "", lesson: "", plant: "", hours: 60, seed: 53, happenings: [{ at: 330, do: "wear", comp: "PRS.gearbox", mode: "GBX-OIL", hours: 22 }, { at: 520, do: "wear", comp: "PRS.cylinder", mode: "CYL-LEAK", hours: 25 }] });
    const gear = s.comp("PRS.gearbox"); let pair = diagnose(s.observe(), 1, []);
    while (s.t < 1700 && pair[0].kind !== "unknown") { s.run(s.t + 10); pair = diagnose(s.observe(), 1, []); }                              // from some moment on no single cause explains it
    const known = diagnose(s.observe(), 1, [{ comp: gear, tool: MODES["GBX-OIL"].tool, positive: true, t: s.t }]);
    expect(pair[0].kind).toBe("unknown"); expect(known[0]).toMatchObject({ kind: "part", comp: gear, mode: "GBX-OIL" }); expect(known[0].p).toBeGreaterThan(0.9);
  });
  it.each(EXAMPLES.map((p) => p.id))("nobody is asked the same thing for ever: ten random stretches in %s", (id) => {
    for (let seed = 7001; seed <= 7010; seed++) {
      const plant = plants[id], s = new Session(plant, anything(plant, seed)), p = agents(), count = new Map<string, number>(); let last = s.tasks;
      s.run(1e6, () => { p(s); if (s.tasks !== last) { for (const k of s.tasks) if (!last.includes(k)) count.set(`${k.caseId} ${k.comp} ${k.tool}`, (count.get(`${k.caseId} ${k.comp} ${k.tool}`) ?? 0) + 1); last = [...s.tasks]; } });
      expect(Math.max(0, ...count.values()), `seed ${seed}: ${[...count].filter(([, n]) => n > 5).map(([k, n]) => `${k} x${n}`).join(", ")}`).toBeLessThanOrEqual(5);
    }
  }, 90_000);
});
describe("the same trouble, two crews", () => {
  it("every scenario ends better with agents than with rounds alone", () => {
    for (const sc of SCENARIOS) {
      const p = plants[sc.plant], a = new Session(p, sc), b = new Session(p, sc, false), pa = agents(), pb = rounds(sc.seed);
      a.run(1e6, () => pa(a)); b.run(1e6, () => pb(b));
      expect(a.world.spent(), sc.id).toBeLessThan(b.world.spent());
      expect(a.world.failures, sc.id).toBeLessThanOrEqual(b.world.failures);
    }
  }, 60_000);
  it("random trouble repeats exactly for the same seed", () => {
    expect(anything(line, 7)).toEqual(anything(line, 7)); expect(anything(line, 7)).not.toEqual(anything(line, 8));
  });
  it("planning in small bites gives the same plan", () => {
    const a = new Session(line, SCENARIOS[0]), b = new Session(line, SCENARIOS[0]);
    b.agents!.patient = true;
    while (a.t < 500) a.step();
    let waits = 0;
    while (b.t < 500) { if (b.agents!.busy) { b.think(1); waits++; } else b.step(); }
    expect(waits).toBeGreaterThan(3);
    expect(b.agents!.cases[0].options.map((x) => [x.id, Math.round(x.cost)])).toEqual(a.agents!.cases[0].options.map((x) => [x.id, Math.round(x.cost)]));
  });
  it("a no is respected", () => {
    const s = new Session(line, SCENARIOS[0]), a: Agents = s.agents!;
    while (!a.cases.some((c) => c.state === "proposed") && !s.over) s.step();
    const c = a.cases[0]; s.decline(c, "customer visit");
    s.run(60); expect(c.state).not.toBe("proposed"); expect(s.world.jobs.length).toBe(0);
    s.run(240); expect(c.state).toBe("proposed");
  });
});
