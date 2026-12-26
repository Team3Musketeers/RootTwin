// Merged geometry without a renderer: pieces stay where they were, carry their finish, and can be taken out and put back.
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { mergePieces, mergeTextured, painted, PartBatch, trs, type Piece } from "./merge";

const finish = { color: "#ff8000", rough: 0.5, metal: 0, glow: 4, grime: true };
const box = (id: string, x: number, size = 1): Piece => ({ id, geometry: new THREE.BoxGeometry(size, size, size), matrix: trs([x, 0, 0]), finish });
/** Bounds of the triangles between two places of the index. */
const bounds = (g: THREE.BufferGeometry, start: number, count: number) => {
  const b = new THREE.Box3(), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = start; i < start + count; i++) b.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, g.index!.getX(i)));
  return b;
};
const triangles = (m: THREE.Mesh) => {
  const g = m.geometry, p = g.attributes.position as THREE.BufferAttribute, t = new THREE.Triangle();
  let n = 0;
  for (let i = 0; i < g.index!.count; i += 3) if (t.setFromAttributeAndIndices(p, g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2)).getArea() > 0) n++;
  return n;
};

describe("merged geometry", () => {
  it("keeps every piece in its place, with its finish in the vertices", () => {
    const { geometry, ranges } = mergePieces([box("a", 0), box("b", 5, 2)]);
    expect(bounds(geometry, ranges[1].start, ranges[1].count).min.toArray()).toEqual([4, -1, -1]);
    expect(bounds(geometry, ranges[1].start, ranges[1].count).max.toArray()).toEqual([6, 1, 1]);
    expect([...geometry.attributes.aTint.array.slice(0, 4)]).toEqual([255, 128, 0, 255]);      // sRGB bytes, full glow
    expect([...geometry.attributes.aSurf.array.slice(0, 4)]).toEqual([128, 0, 0, 255]);
  });

  it("reads quantised glTF attributes in metres and never writes a zero normal", () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true));
    g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(9), 3, true));
    const { geometry } = mergePieces([{ id: "q", geometry: g, matrix: trs([0, 0, 0], [0, 0, 0], [2, 2, 2]), finish }]);
    expect([...geometry.attributes.position.array]).toEqual([0, 0, 0, 2, 0, 0, 0, 2, 0]);
    expect([...geometry.attributes.normal.array]).toEqual([0, 1, 0, 0, 1, 0, 0, 1, 0]);
  });

  it("keeps the faces of a mirrored piece outward", () => {
    const g = mergeTextured([{ geometry: new THREE.BoxGeometry(1, 1, 1), matrix: new THREE.Matrix4().makeScale(-1, 1, 1) }]);
    const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute, t = new THREE.Triangle(), face = new THREE.Vector3();
    for (let i = 0; i < g.index!.count; i += 3) {
      t.setFromAttributeAndIndices(p, g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2)).getNormal(face);
      expect(face.dot(new THREE.Vector3().fromBufferAttribute(n, g.index!.getX(i)))).toBeCloseTo(1);
    }
  });

  it("a part leaves the merged mesh and comes back unchanged", () => {
    const b = new PartBatch([box("small", 0, 0.2), box("big", 5)], new THREE.MeshBasicMaterial()), before = [...b.mesh.geometry.index!.array];
    expect(triangles(b.mesh)).toBe(24);
    b.set("big", false);
    expect(triangles(b.mesh)).toBe(12);
    b.set("big", true);
    expect([...b.mesh.geometry.index!.array]).toEqual(before);
  });

  it("paints a part on its own without copying its shape", () => {
    const g = new THREE.BoxGeometry(1, 1, 1), p = painted(g, finish);
    expect(p.attributes.position).toBe(g.attributes.position);
    expect(p.attributes.aTint.count).toBe(g.attributes.position.count);
  });
});
