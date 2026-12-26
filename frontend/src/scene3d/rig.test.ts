// The machine renderer without a GPU: every machine of the line, drawn quiet, faulted, located, X-rayed and exploded.
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { MACHINE, MACHINES } from "../twin/registry";
import { TwinSim } from "../twin/sim";
import { hovered, type ViewState } from "./context";
import { fx } from "./fx";
import { PaintMaterial } from "./paint";
import { MachineRig } from "./rig";

// the textured presets draw their pictures on a canvas: plain stand-ins here
vi.mock("./materials", () => {
  const make = () => { const m = new THREE.MeshStandardMaterial(); m.userData.base = { color: m.color.clone(), emissive: m.emissive.clone(), emissiveIntensity: 1, opacity: 1, transparent: false }; return m; };
  const shared = make();
  return { makeMaterial: make, sharedMaterial: () => shared, beltTexture: () => ({ offset: { x: 0 } }), isEmissivePreset: (n: string) => n.startsWith("led") || n === "screen" || n === "laser" };
});

const camera = new THREE.PerspectiveCamera();
let v: ViewState, time = 0;
const show = (rig: MachineRig, explode = 0) => rig.update(v, explode, (time += 0.1), camera);
/** What the GPU would be asked to draw: visible meshes under visible groups. */
const draws = (rig: MachineRig) => {
  const out: THREE.Mesh[] = [];
  rig.root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
  return out;
};

describe("machine renderer", () => {
  beforeEach(() => {
    hovered.part = null; fx.glow.clear();
    v = { sim: new TwinSim(), mode: "factory", machine: null, part: null, hoverPart: null, explode: 0, guides: false, xray: false, labels: false, thermal: false } as unknown as ViewState;
  });

  it("draws a quiet machine as its moving bodies plus its textured parts, and loses no part", () => {
    for (const def of MACHINES) {
      const rig = new MachineRig(def, null);
      show(rig);
      const bodies = new Set(rig.parts.map((n) => n.batch).filter(Boolean)).size, single = rig.parts.filter((n) => !n.batch).length;
      expect(draws(rig).length, def.id).toBe(bodies + single);
      expect(bodies, def.id).toBeLessThanOrEqual(1 + rig.parts.filter((n) => n.part.motion).length);
      for (const n of rig.parts) expect(n.mesh.visible, n.part.id).toBe(!n.batch);
    }
  });

  it("draws a faulty part on its own, in red, and merges it again once repaired", () => {
    const rig = new MachineRig(MACHINE.PRS, null), bearing = rig.get("PRS.brgIn")!, quiet = (show(rig), draws(rig).length);
    const fault = v.sim.injectFault("PRS", "PRS-INBRG")!;
    show(rig);
    expect(bearing.mesh.visible).toBe(true);
    expect((bearing.mesh.material as PaintMaterial).over.value.w).toBeGreaterThan(0.5);
    expect((bearing.mesh.material as PaintMaterial).emissive.r).toBeGreaterThan(0.5);
    v.sim.clearFault(fault.id);
    show(rig);
    expect(bearing.mesh.visible).toBe(false);
    expect(draws(rig).length).toBe(quiet);
  });

  it("turns the machine to glass around a selected part, but not what that part runs with", () => {
    const rig = new MachineRig(MACHINE.PRS, null);
    Object.assign(v, { mode: "isolate", machine: "PRS", part: "PRS.brgIn" });
    show(rig);
    const kin = rig.parts.filter((n) => n.unit === rig.get("PRS.brgIn")!.unit && !n.part.housing && n.finish && n.part.id !== "PRS.brgIn");
    expect(kin.length).toBeGreaterThan(3);
    for (const n of kin) { expect(n.mesh.visible, n.part.id).toBe(true); expect((n.mesh.material as THREE.Material).opacity, n.part.id).toBe(1); }
    for (const n of rig.parts) if (n.batch) { const m = n.batch.mesh.material as THREE.Material; expect(m.transparent && m.opacity < 0.5).toBe(true); }
  });

  it("X-ray opens the covers only", () => {
    const rig = new MachineRig(MACHINE.PRS, null);
    v.xray = true;
    show(rig);
    for (const n of rig.parts) if (n.finish) expect(n.mesh.visible, n.part.id).toBe(!!n.part.housing);
    const cover = rig.parts.find((n) => n.part.housing && n.finish)!;
    expect((cover.mesh.material as THREE.Material).opacity).toBeLessThan(0.5);
  });

  it("explodes part by part and closes exactly where it was", () => {
    const rig = new MachineRig(MACHINE.CNC, null), at = () => rig.parts.filter((n) => !n.part.motion).map((n) => n.group.position.toArray());
    Object.assign(v, { mode: "exploded", machine: "CNC" });
    show(rig);
    const closed = at();
    show(rig, 1);
    expect(at()).not.toEqual(closed);
    for (const n of rig.parts) if (n.shown) expect(n.mesh.visible, n.part.id).toBe(true);
    for (const n of rig.parts) if (n.batch) expect(n.batch.mesh.visible).toBe(false);
    show(rig, 0);
    expect(at()).toEqual(closed);
    for (const n of rig.parts) if (n.batch) expect(n.batch.mesh.visible).toBe(true);
  });
});
