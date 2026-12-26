import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { weld } from "./weld";

const same = (g: THREE.BufferGeometry, tolerance = 1e-5) => {
  const a = weld(g, tolerance), b = mergeVertices(g, tolerance);
  expect([...a.index!.array]).toEqual([...b.index!.array]);
  expect(Object.keys(a.attributes)).toEqual(Object.keys(b.attributes));
  for (const n of Object.keys(b.attributes)) expect([...a.attributes[n].array]).toEqual([...b.attributes[n].array]);
  return a;
};

describe("weld", () => {
  it("gives exactly what three's mergeVertices gives", () => {
    same(new RoundedBoxGeometry(0.4, 0.3, 0.2, 2, 0.04));                     // no index
    same(new THREE.TorusKnotGeometry(0.3, 0.1, 64, 12));                      // with an index
    same(new THREE.SphereGeometry(0.5, 20, 12).toNonIndexed(), 1e-3);
  });

  it("joins the corners of a flat-shaded box per face only", () => {
    const g = same(new THREE.BoxGeometry(1, 1, 1).toNonIndexed());
    expect(g.attributes.position.count).toBe(24);
    expect(g.index!.count).toBe(36);
  });
});
