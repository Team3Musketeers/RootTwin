import { describe, expect, it } from "vitest";
import { applyAction } from "../services/floor";
import { TwinSim } from "../twin/sim";
import { tileState, unacked } from "./Annunciator";

describe("station annunciator", () => {
  it("is dark while the station runs, red for a critical fault, amber for a warning", () => {
    const s = new TwinSim();
    expect(tileState(s, ["CNC"]).level).toBe("ok");
    s.injectFault("CNC", "CNC-SPBRG");                     // critical
    s.injectFault("PRS", "PRS-GEAR");                      // warning
    expect(tileState(s, ["CNC"]).level).toBe("critical");
    expect(tileState(s, ["PRS"]).level).toBe("warning");
  });

  it("an AI early warning is advisory (blue), not an alarm, until it escalates", () => {
    const s = new TwinSim();
    applyAction(s, { m: "shift", op: "start", v: 3 }, "Ana");
    applyAction(s, { m: "warn", id: "PRS", code: "PRS-INBRG" });
    expect(tileState(s, ["PRS"]).level).toBe("advice");
  });

  it("new faults stay unacknowledged until acknowledged; the AGV fleet shares one tile", () => {
    const s = new TwinSim();
    s.injectFault("CNC", "CNC-SPBRG");
    expect(unacked(s)).toHaveLength(1);
    s.acknowledge(s.faults[0].id);
    expect(unacked(s)).toHaveLength(0);
    expect(tileState(s, ["CNC"]).level).toBe("critical");  // acknowledged alarms stay lit until they clear
    s.setMachine("AGV1", "HOLD"); s.setMachine("AGV2", "HOLD"); s.setMachine("AGV3", "HOLD");
    expect(tileState(s, ["AGV1", "AGV2", "AGV3"]).level).toBe("off");
  });
});
