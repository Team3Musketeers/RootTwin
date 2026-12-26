import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ChangesOnly, TILE, tilesOf } from "./still";

const W = 640, H = 360, COLS = Math.ceil(W / TILE), ROWS = Math.ceil(H / TILE);
const camera = () => { const c = new THREE.PerspectiveCamera(40, W / H, 0.1, 200); c.position.set(0, 0, 10); c.updateMatrixWorld(); return c; };
const cube = (x: number, y: number, z: number, s = 0.5) => { const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), new THREE.MeshStandardMaterial()); m.position.set(x, y, z); return m; };

describe("tiles that a box can touch", () => {
  const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5)), at = (x: number, y: number, z: number) => new THREE.Matrix4().setPosition(x, y, z);
  it("a small box in the middle", () => { const r = tilesOf(unit, at(0, 0, 0), camera(), W, H)!; expect(r.x0).toBeGreaterThan(COLS / 2 - 4); expect(r.x1).toBeLessThan(COLS / 2 + 4); expect(r.y1 - r.y0).toBeLessThan(5); });
  it("nothing for a box behind the camera or beside the picture", () => { expect(tilesOf(unit, at(0, 0, 20), camera(), W, H)).toBeNull(); expect(tilesOf(unit, at(60, 0, 0), camera(), W, H)).toBeNull(); });
  it("everything for a box around the camera, a strip for a long one that passes below it", () => {
    expect(tilesOf(unit, at(0, 0, 10), camera(), W, H)).toEqual({ x0: 0, y0: 0, x1: COLS - 1, y1: ROWS - 1 });
    const long = new THREE.Box3(new THREE.Vector3(-0.2, -2.2, -30), new THREE.Vector3(0.2, -2, 30)), r = tilesOf(long, new THREE.Matrix4(), camera(), W, H)!;
    expect(r.y0).toBe(0); expect(r.y1).toBeLessThan(ROWS / 2 + 1);
  });
});

/** A renderer that only writes down what it was asked to draw. */
function studio() {
  const log: { full: boolean; objects: string[] }[] = [], scene = new THREE.Scene(), cam = camera();
  scene.background = new THREE.Color("#123456");
  const gl = { autoClear: true, toneMappingExposure: 1, outputColorSpace: THREE.SRGBColorSpace, getDrawingBufferSize: (v: THREE.Vector2) => v.set(W, H),
    render: (s: THREE.Scene) => { if (s !== scene) return; const objects: string[] = []; s.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh && o.layers.mask === 1) objects.push(o.name); }); log.push({ full: gl.autoClear, objects }); } };
  const film = new ChangesOnly(), frame = () => { const n = log.length; film.draw(gl as unknown as THREE.WebGLRenderer, scene, cam); return log.slice(n)[0] ?? null; };
  const add = (name: string, m: THREE.Mesh) => { m.name = name; scene.add(m); return m; };
  return { scene, cam, film, frame, add, settle: () => { for (let i = 0; i < 5; i++) frame(); } };
}
describe("draws only what changed", () => {
  it("nothing at all while nothing changes", () => {
    const s = studio(); s.add("a", cube(-2, 0, 0)); s.add("b", cube(2, 0, 0));
    expect(s.frame()!.full).toBe(true); s.settle();
    expect(s.frame()).toBeNull(); expect(s.film.skipped).toBeGreaterThan(0);
  });
  it("only the objects around a movement", () => {
    const s = studio(), a = s.add("a", cube(-2.6, 0, 0)); s.add("b", cube(2.6, 0, 0)); s.settle();
    a.position.x += 0.05; const f = s.frame()!;
    expect(f).toEqual({ full: false, objects: ["a"] }); expect(s.film.share).toBeLessThan(0.1);
    expect(s.frame()).toBeNull();                                            // it stopped: its tiles are closed again
    s.scene.traverse((o) => expect(o.layers.mask).toBe(1));                  // nothing stays hidden
  });
  it("a new colour, a hidden object, a removed one and a lamp are changes too", () => {
    const s = studio(), a = s.add("a", cube(-2.6, 0, 0)), b = s.add("b", cube(2.6, 0, 0)), lamp = new THREE.PointLight(); s.scene.add(lamp); s.settle();
    (a.material as THREE.MeshStandardMaterial).color.set("red"); expect(s.frame()!.objects).toEqual(["a"]);
    b.visible = false; expect(s.frame()!.full).toBe(false); expect(s.frame()).toBeNull();
    s.scene.remove(a); expect(s.film.share).toBe(0); s.frame(); expect(s.film.share).toBeGreaterThan(0);
    s.settle(); lamp.intensity = 3; expect(s.frame()!.full).toBe(true);
  });
  it("a moving camera gets full pictures, a drift that nobody can see does not", () => {
    const s = studio(); s.add("a", cube(0, 0, 0)); s.settle();
    s.cam.position.x += 0.5; expect(s.frame()!.full).toBe(true); s.settle();
    s.cam.position.x += 1e-5; expect(s.frame()).toBeNull();
    expect(s.frame()!.full).toBe(true); s.settle(); expect(s.frame()).toBeNull();      // it stands: one last picture from exactly there
  });
});
