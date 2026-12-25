import { describe, expect, it } from "vitest";
import { BACKEND_TO_MACHINE, MACHINE, partById } from "../twin/registry";
import { cases, compare, stations, usable } from "./model";
import replay from "./replay.json";

describe("One Fault, Two Futures", () => {
  for (const key of cases) it("maps every first stop and the real CAD part in " + key, () => {
    const d = replay[key], root = d.diagnosis.root;
    expect(usable(d, key)).toBe(true);
    expect(usable({...d, routes: {}}, key)).toBe(false);
    expect(usable({...d, diagnosis: {...d.diagnosis, path: [["M3","M9"]]}}, key)).toBe(false);
    expect(partById(d.component)).toBeDefined();
    expect(MACHINE[BACKEND_TO_MACHINE[root]].faults.some(f => f.partId === d.component)).toBe(true);
    for (const id of stations) {
      const c = compare(d, id);
      expect(c.matched).toBe(id === root);
      expect(c.alternate.route).toEqual([c.matched ? "M1" : id, root]);
      expect(c.direct.route).toEqual([root]);
      expect(c.extra).toBeGreaterThan(0);
      expect(c.saved).toBeGreaterThan(0);
    }
  });
});
