import { describe, expect, it } from "vitest";
import { applyAction } from "../services/floor";
import { aiSuggestion, partTemp, probe } from "./diagnostics";
import { CYBER_GRACE, ESCALATE_AFTER, PRICE, SHIFT_LEN, START_CASH, schedule, symptomOf } from "./game";
import { MACHINES, allParts, partById } from "./registry";
import { fitOrder, repairPlan } from "./repair";
import { TwinSim } from "./sim";

const run = (s: TwinSim, seconds: number) => { for (let t = 0; t < seconds; t += 0.1) s.tick(0.1); };
const specs = MACHINES.filter((m) => m.id !== "AGV2" && m.id !== "AGV3").flatMap((m) => m.faults.map((f) => ({ m, f, part: partById(f.partId)! })));

describe("maintenance game", () => {
  it("an AI early warning becomes a hidden work order that pays +50 % when fixed before the breakdown", () => {
    const s = new TwinSim();
    applyAction(s, { m: "shift", op: "start", v: 3 }, "Ana");
    expect(s.game.on && s.game.cash === START_CASH && s.game.host === "Ana").toBe(true);
    applyAction(s, { m: "warn", id: "PRS", code: "PRS-INBRG" });
    const f = s.faults[0], j = s.game.jobOf("PRS", "PRS-INBRG")!;
    expect(f.severity).toBe("warning");                                      // early warning: machine keeps running
    expect(j.early && j.state === "open").toBe(true);
    expect(s.shownFault("PRS.brgIn")).toBeUndefined();                       // the part is hidden until diagnosed
    expect(j.symptom).not.toMatch(/bearing/i);

    applyAction(s, { m: "job", op: "accept", id: "PRS", code: "PRS-INBRG" }, "Ana");
    applyAction(s, { m: "job", op: "diagnose", id: "PRS", code: "PRS-INBRG", part: "PRS.gMid" }, "Ana");
    expect(s.game.cash).toBe(START_CASH - PRICE.wrong);
    applyAction(s, { m: "job", op: "diagnose", id: "PRS", code: "PRS-INBRG", part: "PRS.brgIn" }, "Ana");
    expect(j.state).toBe("diagnosed");
    expect(s.shownFault("PRS.brgIn")).toBeDefined();

    applyAction(s, { m: "job", op: "repair", id: "PRS", code: "PRS-INBRG", v: 1 }, "Ana");
    expect(j.state === "repairing" && s.rt.PRS.status === "STOP").toBe(true);
    run(s, 5);
    expect(s.faults.length).toBe(1);                                         // the bench repair never times out by itself
    applyAction(s, { m: "job", op: "done", id: "PRS", code: "PRS-INBRG" }, "Ana");
    expect(j.state).toBe("done");
    expect(j.paid).toBe(1350);                                               // 900 × 1.5 predictive bonus
    expect(s.faults.length).toBe(0);
    expect(s.rt.PRS.status).toBe("RUN");
  });

  it("an ignored warning escalates to a breakdown; skipping lockout and downtime cost money", () => {
    const s = new TwinSim();
    applyAction(s, { m: "shift", op: "start", v: 1 });
    applyAction(s, { m: "warn", id: "CNC", code: "CNC-SPBRG" });
    run(s, ESCALATE_AFTER);
    applyAction(s, { m: "job", op: "escalate", id: "CNC", code: "CNC-SPBRG" });
    expect(s.faults[0].severity).toBe("critical");
    expect(s.rt.CNC.status).toBe("FAULT");
    const before = s.game.cash;
    run(s, 10);
    expect(s.game.cash).toBeLessThan(before - PRICE.downtime * 9);           // breakdown: downtime cost per second
    applyAction(s, { m: "job", op: "hint", id: "CNC", code: "CNC-SPBRG" });
    applyAction(s, { m: "job", op: "hint", id: "CNC", code: "CNC-SPBRG" });  // second hint reveals the part
    const j = s.game.jobOf("CNC", "CNC-SPBRG")!;
    expect(j.state).toBe("diagnosed");
    applyAction(s, { m: "job", op: "repair", id: "CNC", code: "CNC-SPBRG", v: 0 });
    expect(s.game.stats.lotoSkips).toBe(1);
    run(s, 70);                                                              // past the 150 s response deadline
    applyAction(s, { m: "job", op: "done", id: "CNC", code: "CNC-SPBRG" });
    expect(j.paid).toBe(630);                                                // escalated (no bonus) and late (× 0.7)
  });

  it("the shift ends with a grade; outside a shift faults are shown and money does not move", () => {
    const s = new TwinSim();
    s.injectFault("DSP", "DSP-PE-FAULT");
    expect(s.shownFault("DSP.pe")).toBeDefined();
    applyAction(s, { m: "shift", op: "start", v: 9 });
    run(s, SHIFT_LEN + 1);
    expect(s.game.on).toBe(false);
    expect(s.game.summary?.grade).toMatch(/^[SABCD]$/);
    expect(s.game.summary!.revenue).toBeGreaterThan(0);                      // good parts earned money
  });

  it("the shop sells tools once, only during a shift and only when affordable", () => {
    const s = new TwinSim();
    expect(s.game.has("thermal")).toBe(true);                                // free outside a shift
    applyAction(s, { m: "shift", op: "start", v: 1 });
    expect(s.game.has("thermal")).toBe(false);
    applyAction(s, { m: "buy", item: "thermal" });
    applyAction(s, { m: "buy", item: "thermal" });
    expect(s.game.cash).toBe(START_CASH - 600);
    applyAction(s, { m: "buy", item: "ai" });                                // 400 left -> affordable
    applyAction(s, { m: "buy", item: "nope" });
    expect(s.game.cash).toBe(0);
  });

  it("an intrusion overloads a machine unless the setpoint is restored; locked writes are blocked", () => {
    const s = new TwinSim();
    applyAction(s, { m: "shift", op: "start", v: 1 });
    applyAction(s, { m: "cyber", op: "attack", id: "CNC", key: "rpm" });
    expect(s.rt.CNC.set.rpm).toBeGreaterThan(11000);
    run(s, 2);
    applyAction(s, { m: "cyber", op: "restore" });
    run(s, 5);
    expect(s.faults.length).toBe(0);
    expect(s.rt.CNC.set.rpm).toBe(MACHINES.find((m) => m.id === "CNC")!.defaults.rpm);
    applyAction(s, { m: "cyber", op: "lock" });
    applyAction(s, { m: "cyber", op: "attack", id: "CNV", key: "speed" });
    expect(s.game.cyber.attack).toBeNull();
    expect(s.game.stats.blocked).toBe(2);
    const t = new TwinSim();
    applyAction(t, { m: "cyber", op: "attack", id: "CNC", key: "rpm" });
    run(t, 5);
    expect(t.faults.length).toBe(0);                                                              // time to react
    run(t, CYBER_GRACE);
    expect(t.faults.some((f) => f.machineId === "CNC" && f.source === "player")).toBe(true);   // not restored: damage
  });

  it("the shift schedule is deterministic and only uses real fault codes", () => {
    expect(schedule(42)).toEqual(schedule(42));
    const ev = schedule(42);
    expect(ev.filter((e) => e.kind === "warn").length).toBeGreaterThanOrEqual(4);
    expect(ev.filter((e) => e.kind === "cyber").length).toBe(1);
    for (const e of ev.filter((x) => x.kind === "warn")) expect(MACHINES.find((m) => m.id === e.id)!.faults.some((f) => f.code === e.code)).toBe(true);
    for (const e of ev) expect(e.at).toBeLessThan(SHIFT_LEN);
  });

  it("symptoms never name the faulty part", () => {
    for (const { f, part } of specs) {
      const words = part.name.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 4);
      for (const w of words) expect(symptomOf(f.code).toLowerCase(), `${f.code} names "${w}"`).not.toContain(w);
    }
  });
});

describe("diagnosis tools", () => {
  it("during a shift alarms, logs and escalations tell the symptom, never the faulty part", () => {
    const s = new TwinSim();
    applyAction(s, { m: "shift", op: "start", v: 1 });
    applyAction(s, { m: "warn", id: "PRS", code: "PRS-INBRG" });
    const f = s.faults[0], name = partById(f.partId)!.name.toLowerCase();
    applyAction(s, { m: "job", op: "escalate", id: "PRS", code: "PRS-INBRG" });
    expect(f.severity).toBe("critical");
    expect(f.label.toLowerCase()).not.toContain(name);
    expect(s.events.slice(0, 5).some((e) => e.text.toLowerCase().includes(name))).toBe(false);
    expect(s.shownFault(f.partId)).toBeUndefined();
  });

  it("every fault is found by the right tool: abnormal on the faulty part, normal when healthy", () => {
    for (const { m, f, part } of specs) {
      const tool = part.category === "electrical" || part.category === "sensor" ? "meter" : "pen";
      const healthy = new TwinSim();
      expect(probe(healthy, part.id, tool).level, `${f.code} healthy`).toBe("ok");
      const s = new TwinSim();
      s.injectFault(m.id, f.code);
      expect(probe(s, part.id, tool).level, `${f.code} faulty`).toBe("alarm");
      expect(probe(s, part.id, tool === "pen" ? "meter" : "pen").level, `${f.code} wrong tool`).toBe("na");
    }
  });

  it("the thermal camera shows heat faults as the hottest part of their machine (a dead fan as a cold one)", () => {
    for (const { m, f, part } of specs) {
      if (!/BRG|PSU|SPMOT|MOTOR|DRIVE|VFD|-OC|GEAR|BATT|J\d|FAN/.test(f.code)) continue;
      const s = new TwinSim();
      s.injectFault(m.id, f.code);
      const others = allParts(m).filter((p) => p.id !== part.id).map((p) => partTemp(s, p));
      if (/FAN/.test(f.code)) expect(partTemp(s, part)).toBeLessThan(Math.max(...others));
      else expect(partTemp(s, part), f.code).toBeGreaterThan(Math.max(...others));
    }
  });

  it("the AI assistant suggests a fault-prone part of the same machine", () => {
    for (const { m, f } of specs) {
      const g = aiSuggestion(`WO-${f.code}`, f.partId);
      expect(m.faults.some((x) => x.partId === g.partId)).toBe(true);
      expect(g.p).toBeGreaterThan(30);
    }
  });
});

describe("repair plans", () => {
  it("take off outer parts first, never the faulty part's parents or children, at most 5", () => {
    let withSteps = 0;
    for (const { m, f } of specs) {
      const plan = repairPlan(m.id, f.partId);
      const ids = new Set(plan.remove);
      expect(ids.has(f.partId)).toBe(false);
      expect(plan.remove.length).toBeLessThanOrEqual(5);
      for (const id of plan.remove) {
        let q = partById(id)!.parent;
        while (q) { expect(ids.has(q), `${f.code}: ${id} rides along with ${q}`).toBe(false); q = partById(q)!.parent; }
        let a = partById(f.partId)!.parent;
        while (a) { expect(a).not.toBe(id); a = partById(a)!.parent; }
      }
      const orders = plan.remove.map((id) => partById(id)!.explodeOrder);
      expect(orders).toEqual(orders.slice().sort((a, b) => a - b));
      expect(fitOrder(plan)[0]).toBe(f.partId);
      if (plan.remove.length) withSteps++;
    }
    expect(withSteps).toBeGreaterThan(specs.length / 3);                     // most repairs need a real teardown
  });
});
