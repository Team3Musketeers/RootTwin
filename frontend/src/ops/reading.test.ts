import { expect, it } from "vitest";
import { complete, PACKS } from "./pack";
import { read, visible } from "./reading";
import { World } from "./world";

const plant = complete(PACKS[0]), at = (k: string) => plant.comps.findIndex((c) => c.key === k), worn = (key: string, mode: string, d: number) => { const w = new World(plant, 1); if (d) w.damage(at(key), mode, 30, d); return w; };
it("a damaged race stands on its line in the spectrum, early damage does not show yet", () => {
  const peak = (d: number) => { const r = read(plant, worn("PRS.bearing", "BRG-SPALL", d), at("PRS.bearing"), "pen", 7), hz = r.marks.find((m) => m.text === "Damaged outer race")!.at; return Math.max(...r.values.slice(Math.round(hz) - 2, Math.round(hz) + 3)); };
  expect(peak(0)).toBeLessThan(0.3); expect(peak(0.03)).toBeLessThan(0.3); expect(peak(0.3)).toBeGreaterThan(1); expect(visible(0.03)).toBe(0); expect(visible(1)).toBe(1);
});
it("numbers beside their normal ones, the same on every device, and a tool that says nothing here says nothing", () => {
  const r = read(plant, worn("PRS.motor", "MOT-WIND", 0.6), at("PRS.motor"), "meter", 3);
  expect(r.kind).toBe("values"); expect(Math.min(...r.values)).toBeLessThan(120); expect(r.normal.length).toBe(r.values.length); expect(read(plant, worn("PRS.motor", "MOT-WIND", 0.6), at("PRS.motor"), "meter", 3).values).toEqual(r.values);
  expect(read(plant, worn("PRS.motor", "MOT-WIND", 0.6), at("PRS.motor"), "oil", 3).kind).toBe("none");
});
