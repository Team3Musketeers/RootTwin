// Repair bench without a renderer: the machine's part tree as plain three.js groups, a fake clock, and the bench
// state machine driven frame by frame (lockout -> teardown onto the cart -> refit in order -> test run).
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { MACHINE, allParts } from "../twin/registry";
import { autoNext, bench, benchClick, closeBench, expected, openBench, startTeardown, updateBench } from "./bench";
import { objects } from "./context";
import { fx } from "./fx";

let T = 1000;
vi.spyOn(performance, "now").mockImplementation(() => T * 1000);
const run = (seconds: number) => { for (let i = 0; i < seconds / 0.05; i++) { T += 0.05; updateBench(); } };

function mount(machineId: string) {
  const def = MACHINE[machineId], root = new THREE.Group(), groups = new Map<string, THREE.Group>();
  root.position.set(...def.position); root.rotation.y = def.rotation ?? 0;
  objects.set(def.id, root);
  for (const p of allParts(def)) {
    const g = new THREE.Group();
    g.position.set(...p.pos);
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2)));
    groups.set(p.id, g);
  }
  for (const p of allParts(def)) {
    (p.parent && groups.get(p.parent) ? groups.get(p.parent)! : root).add(groups.get(p.id)!);
    objects.set(p.id, groups.get(p.id)!);
    fx.rest.set(p.id, new THREE.Vector3(...p.pos));
  }
  root.updateMatrixWorld(true);
}

describe("repair bench", () => {
  afterEach(() => closeBench());

  it("takes the machine apart onto the cart, refits in order, then waits for the test run", () => {
    mount("PRS");
    const spec = MACHINE.PRS.faults.find((f) => f.severity === "critical")!;
    const b = openBench("PRS", spec.code, spec.partId)!;
    expect(b.phase).toBe("loto");
    expect(b.order[0]).toBe(spec.partId);                               // the new part goes in first, covers last
    expect(Object.keys(b.cart.slots).sort()).toEqual([...b.plan.remove].sort());
    startTeardown();
    run(4 + b.plan.remove.length);
    expect(b.phase).toBe("assemble");
    expect(b.where[spec.partId]).toBe("crate");
    for (const id of b.plan.remove) expect(b.where[id]).toBe("tray");
    if (b.plan.remove.length) {
      expect(benchClick(b.plan.remove[0])).toBe("wrong");               // a cover before the new part: no
      expect(b.mistakes).toBe(1);
    }
    while (b.phase === "assemble") {
      const next = expected(b)!;
      expect(benchClick(next)).toBe("ok");
      expect(benchClick(next)).toBe("busy");                            // one flight at a time
      run(1.2);
      expect(b.where[next]).toBe("machine");
      expect(fx.pose.has(next)).toBe(false);                            // back on its own transform
    }
    expect(b.phase).toBe("test");
    expect(b.step).toBe(b.order.length);
  });

  it("auto-place fits the next part, a click on a part riding on a cover counts as the cover, close puts all back", () => {
    mount("PRS");
    const spec = MACHINE.PRS.faults.find((f) => f.code === "PRS-INBRG")!;
    const b = openBench("PRS", spec.code, spec.partId)!;
    expect(b.order.at(-1)).toBe("PRS.hUp");                             // upper housing off first, back on last
    startTeardown();
    run(4 + b.plan.remove.length);
    autoNext();
    run(1.2);
    expect(b.step).toBe(1);
    expect(b.autos).toBe(1);
    while (expected(b) !== "PRS.hUp") { benchClick(expected(b)!); run(1.2); }
    expect(benchClick("PRS.inspect")).toBe("ok");                       // the inspection cover rides on the housing
    run(1.2);
    expect(b.phase).toBe("test");
    closeBench();
    expect(bench.s).toBeNull();
    for (const id of b.order) expect(fx.pose.has(id) || fx.show.has(id) || fx.fresh.has(id)).toBe(false);
  });
});
