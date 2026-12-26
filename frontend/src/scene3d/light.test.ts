import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { addLamp, harmonics } from "./light";

const picture = (at: (x: number, y: number) => number, half = false) => {
  const w = 64, h = 32, n = w * h * 4, data = half ? new Uint16Array(n) : new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) data[(y * w + x) * 4 + k] = half ? THREE.DataUtils.toHalfFloat(at(x, y)) : at(x, y);
  return new THREE.DataTexture(data, w, h, THREE.RGBAFormat, half ? THREE.HalfFloatType : THREE.FloatType);
};
const light = (sh: THREE.SphericalHarmonics3, x: number, y: number, z: number) => sh.getIrradianceAt(new THREE.Vector3(x, y, z).normalize(), new THREE.Vector3()).x;

describe("light probe of the Low tier", () => {
  it("gives an even room the same light on every side", () => {
    for (const half of [false, true]) {
      const sh = harmonics(picture(() => 2, half));
      for (const d of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [0, 0, -1], [1, 1, 1]]) expect(light(sh, d[0], d[1], d[2])).toBeCloseTo(2 * Math.PI, 1);
    }
  });
  it("keeps up up, and turns the way three.js reads the picture", () => {
    const roof = harmonics(picture((_, y) => (y < 16 ? 1 : 0)));                 // first rows = top of the picture
    expect(light(roof, 0, 1, 0)).toBeGreaterThan(5 * light(roof, 0, -1, 0));
    const wall = harmonics(picture((x) => (x >= 28 && x < 36 ? 1 : 0)));         // u = 0.5 is +x (equirectUv)
    expect(light(wall, 1, 0, 0)).toBeGreaterThan(5 * Math.abs(light(wall, -1, 0, 0)));
    const side = harmonics(picture((x) => (x >= 44 && x < 52 ? 1 : 0)));         // u = 0.75 is +z
    expect(light(side, 0, 0, 1)).toBeGreaterThan(5 * Math.abs(light(side, 0, 0, -1)));
  });
  it("adds a far lamp: full in its direction, next to nothing behind", () => {
    const sh = addLamp(new THREE.SphericalHarmonics3(), [0, 5, 0], "#ffffff", 2);
    expect(light(sh, 0, 1, 0)).toBeCloseTo(2 * 1.0625, 1);
    expect(light(sh, 0, -1, 0)).toBeLessThan(0.2);
    expect(light(sh, 0, -1, 0)).toBeGreaterThanOrEqual(0);
  });
  it("is empty without a picture", () => { expect(light(harmonics(null), 0, 1, 0)).toBe(0); });
});
