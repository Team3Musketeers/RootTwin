// docs/COMPONENT_CHECKLIST.md as a test: what a component model has to fulfil before it may join the library.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { LIBRARY, MODES, type PartType } from "../library";
import type { DriveSpec } from "../pack";
import schema from "../../../../config/schema/plant.schema.json";
import { SPOT } from "./damage";
import { AXIS, modelOf } from "./models";
import { PartRig } from "./rig";
import { WornMaterial } from "./worn";

const TYPES = Object.keys(LIBRARY) as PartType[], spec = (type: PartType): DriveSpec => ({ id: type, type });
const boxOf = (g: THREE.BufferGeometry, pos: readonly number[] = [0, 0, 0]) => { g.computeBoundingBox(); return g.boundingBox!.clone().translate(new THREE.Vector3(...pos)); };

describe.each(TYPES)("%s", (type) => {
  const m = modelOf(spec(type)), pieces = m.pieces;
  it("naming: unique ids, names a technician knows, in sentence case", () => {
    expect(pieces.length).toBeGreaterThanOrEqual(4); expect(new Set(pieces.map((p) => p.id)).size).toBe(pieces.length);
    for (const p of pieces) { expect(p.id).toMatch(/^[a-zA-Z]+$/); expect(p.name, p.id).toMatch(/^[A-Z0-9][^_]{2,40}$/); expect(p.name).not.toBe(p.name.toUpperCase()); }
  });
  it("geometry: indexed, finite, with normals of length one", () => {
    for (const { g, id } of pieces) {
      const n = g.attributes.normal, p = g.attributes.position; expect(g.index, id).not.toBeNull(); expect(n?.count, id).toBe(p.count);
      expect([...(p.array as Float32Array)].every(Number.isFinite), id).toBe(true);
      let bad = 0; for (let i = 0; i < n.count; i++) if (Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) > 0.02) bad++;
      expect(bad / n.count, id).toBeLessThan(0.01);
    }
  });
  it("budget: at most 30,000 triangles", () => { expect(pieces.reduce((a, p) => a + p.g.index!.count / 3, 0)).toBeLessThan(30_000); });
  it("pivot: stands on the plate, the shaft on the axis, turning pieces centred on what they turn around", () => {
    const all = new THREE.Box3(); for (const p of pieces) all.union(boxOf(p.g, p.pos));
    expect(all.min.y).toBeGreaterThan(-AXIS - 0.012); expect(all.min.x).toBeGreaterThan(-0.03); expect(all.max.x).toBeLessThan(m.len + 0.14);
    for (const p of pieces) if (p.spin) { const c = boxOf(p.g).getCenter(new THREE.Vector3()), s = boxOf(p.g).getSize(new THREE.Vector3()); if (Math.max(s.y, s.z) > 0.06) expect(Math.hypot(c.y, c.z) / Math.max(s.y, s.z), p.id).toBeLessThan(0.16); }        // a small part, like a key, rides on the shaft
  });
  it("taken apart: most pieces leave their place, none under the table", () => {
    const moved = pieces.filter((p) => Math.hypot(...p.away) > 0.01); expect(moved.length / pieces.length).toBeGreaterThan(0.4);
    for (const p of pieces) expect(boxOf(p.g, p.pos).min.y + p.away[1], p.id).toBeGreaterThan(-AXIS - 0.03);
  });
  it("failures: every way to fail has a camera spot and changes what one sees", () => {
    for (const mode of LIBRARY[type].modes) {
      const s = SPOT[mode.code]; expect(s, mode.code).toBeDefined(); expect(s.span).toBeGreaterThan(0.1);
      const rig = new PartRig(spec(type)), pose = { time: 1, dt: 0.03, speed: 1, explode: 0, xray: false }; rig.setMode(mode.code);
      const snap = () => JSON.stringify([rig.pieces.map((p) => [p.amount.toFixed(3), p.tint.getHex(), p.glow.toFixed(3), p.home.y.toFixed(4), (p.mesh.geometry.attributes.position as THREE.BufferAttribute).version, p.mesh.children.length, p.own instanceof WornMaterial ? p.own.spots.value.reduce((a, v) => a + v.w, 0).toFixed(5) : 0]), rig.hesitate.toFixed(3), [...rig.bend.values()].map((e) => e.y.toFixed(3)), rig.root.children.length]);
      rig.update({ ...pose, wear: 0 }); const healthy = snap(); rig.update({ ...pose, wear: 1 }); expect(snap(), mode.code).not.toBe(healthy);
      rig.setMode(null); rig.update({ ...pose, wear: 0 }); expect(rig.pieces.every((p) => p.amount === 0 && !p.worn), `${mode.code} leaves nothing behind`).toBe(true); rig.dispose();
    }
  });
});
// the numbers of a type plate at their ends, and beyond what is drawn: a plant pack may bring any of them
const PLATES: DriveSpec[] = [{ id: "a", type: "fan", vanes: 3 }, { id: "a", type: "fan", vanes: 12 }, ...[[15, 21], [23, 33], [8, 200], [25, 17]].map((teeth): DriveSpec => ({ id: "a", type: "chain", teeth })), ...[8, 200].flatMap((bore): DriveSpec[] => [{ id: "a", type: "gripper", bore }, { id: "a", type: "hose", bore }]), { id: "a", type: "heater", kW: 400 }];
it.each(PLATES.map((s) => [`${s.type} ${s.vanes ?? s.teeth ?? s.bore ?? s.kW}`, s] as const))("the model holds at %s", (_, s) => {
  const { pieces, len } = modelOf(s), all = new THREE.Box3(); for (const p of pieces) { all.union(boxOf(p.g, p.pos)); expect([...(p.g.attributes.position.array as Float32Array)].every(Number.isFinite), p.id).toBe(true); }
  expect(pieces.reduce((a, p) => a + p.g.index!.count / 3, 0)).toBeLessThan(30_000); expect(all.min.y).toBeGreaterThan(-AXIS - 0.012); expect(all.min.x).toBeGreaterThan(-0.03); expect(all.max.x).toBeLessThan(len + 0.14);
  for (const mode of LIBRARY[s.type].modes) { const rig = new PartRig(s); rig.setMode(mode.code); rig.update({ time: 1, dt: 0.03, speed: 1, explode: 0, xray: false, wear: 1 }); rig.dispose(); }
});
describe("library", () => {
  it("shares add up, steps and numbers make sense", () => {
    for (const c of Object.values(LIBRARY)) {
      expect(c.modes.reduce((a, m) => a + m.share, 0), c.type).toBeCloseTo(1, 5);
      for (const m of c.modes) { expect(m.code).toMatch(/^[A-Z]{3}-[A-Z]+$/); expect(m.steps.length).toBeGreaterThanOrEqual(4); expect(m.hours[0]).toBeLessThan(m.hours[1]); expect(m.notice).toBeGreaterThan(0.3); expect(Math.max(...Object.values(m.gain).map(Math.abs))).toBeGreaterThan(0.2); }
    }
    expect(Object.keys(MODES).length).toBe(29);
  });
  it("the schema of the plant pack knows the same component types", () => {
    const drive = schema.properties.stations.items.properties.drive.items.properties.type.enum, spare = schema.properties.spares.items.properties.part.enum;
    expect([...drive].sort()).toEqual([...TYPES].sort()); expect([...spare].sort()).toEqual([...TYPES].sort());
  });
});
