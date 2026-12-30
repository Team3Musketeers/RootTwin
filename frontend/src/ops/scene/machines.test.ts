// Every kind of machine that a plant pack may name has a model, light enough for a laptop, standing on the floor.
import { describe, expect, it } from "vitest";
import schema from "../../../../config/schema/plant.schema.json";
import { KINDS } from "../adapters";
import type { MachineKind, Plant } from "../pack";
import { piped } from "./line";
import { hall, machine, moved } from "./machines";

const box = (g: ReturnType<typeof hall>) => { g.computeBoundingBox(); return g.boundingBox!; };
it("knows every kind in the schema of the plant pack", () => {
  const s = schema.properties.stations.items.properties.machine as { enum: string[] };
  expect([...s.enum].sort()).toEqual([...KINDS].sort());
});
it("water travels in a pipe, bottles and boxes do not", () => {
  const of = (machines: MachineKind[]) => piped({ stations: machines.map((machine) => ({ machine })) } as unknown as Plant);
  expect([of(["conveyor", "pumpset", "tank", "pumpset"]), of(["tank", "pumpset", "carousel", "packer"]), of(["mill", "press"])]).toEqual([true, false, false]);           // a waterworks, a dairy, car parts
});
describe.each(KINDS)("%s", (kind) => {
  const m = machine(kind), all = [m.still, ...m.movers.map((x) => x.geometry)];
  it("is finite and light", () => {
    for (const g of all) expect([...(g.attributes.position.array as Float32Array)].every(Number.isFinite)).toBe(true);
    expect(all.reduce((a, g) => a + g.index!.count / 3, 0)).toBeLessThan(40_000);
  });
  it("stands on the floor, in its own bay, with the lamp above it", () => {
    const b = box(m.still); expect(b.min.y).toBeGreaterThan(-0.02); expect(b.min.y).toBeLessThan(0.05);
    expect(b.min.x).toBeGreaterThan(-2.45); expect(b.max.x).toBeLessThan(2.45); expect(b.max.z).toBeLessThan(1.35);
    expect(m.lamp[1]).toBeGreaterThan(1.5); expect(m.lamp[1]).toBeLessThan(3.5);
  });
  it("moves within its bounds and never under the floor", () => {
    for (const x of m.movers) for (let p = 0; p < 12; p += 0.25) { const v = moved(x, p); if (x.how === "ram") { expect(Math.abs(v)).toBeLessThanOrEqual(Math.abs(x.by) + 1e-9); expect(x.at[1] + box(x.geometry).min.y + v).toBeGreaterThan(0.5); } if (x.how === "swing") expect(Math.abs(v)).toBeLessThanOrEqual(x.by); }
  });
});
it("the hall is one light mesh behind the line", () => { const g = hall(22, -5.1, 2.1), b = box(g); expect(g.index!.count / 3).toBeLessThan(20_000); expect(b.min.y).toBeGreaterThan(-0.02); expect(b.max.y).toBeLessThan(7); });
