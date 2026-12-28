import { describe, expect, it } from "vitest";
import * as THREE from "three";
import * as P from "./parts";

/** Volume (> 0 when the faces look outward), share of faces that agree with their normals, triangles. */
function look(g: THREE.BufferGeometry) {
  const p = g.attributes.position, n = g.attributes.normal, i = g.index!, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3(), f = new THREE.Vector3();
  let volume = 0, agree = 0, faces = 0;
  for (let k = 0; k < i.count; k += 3) {
    const [x, y, z] = [i.getX(k), i.getX(k + 1), i.getX(k + 2)];
    a.fromBufferAttribute(p, x); b.fromBufferAttribute(p, y); c.fromBufferAttribute(p, z);
    volume += a.dot(f.crossVectors(b, c)) / 6;
    f.crossVectors(b.clone().sub(a), c.clone().sub(a));
    if (f.length() < 1e-12) continue;
    m.set(0, 0, 0); for (const v of [x, y, z]) m.add(a.fromBufferAttribute(n, v));
    faces++; if (m.dot(f) > 0) agree++;
  }
  return { volume, agree: agree / faces, tris: i.count / 3, finite: [...(p.array as Float32Array), ...(n.array as Float32Array)].every(Number.isFinite) };
}
const b6310: P.Rings = { d: 0.05, D: 0.11, B: 0.027, balls: 8, ball: 0.01905 };
const all: Record<string, () => THREE.BufferGeometry> = {
  ring: () => P.ring(0, 0.02, 0.01, 0.03), disc: () => P.ring(0, 0.02, 0, 0.03), "ring with a window": () => P.ring(0, 0.02, 0.01, 0.03, 0.001, { from: 40, sweep: 250 }),
  push: () => P.push(P.circle(0.05), 0, 0.02, 0.001, [P.circle(0.02)]), screws: () => P.screws(0.05, 6, 0.005),
  outerRing: () => P.outerRing(b6310), "outerRing open": () => P.outerRing(b6310, { from: 50, sweep: 260 }), innerRing: () => P.innerRing(b6310), balls: () => P.ballSet(b6310), cage: () => P.cage(b6310),
  jawHub: () => P.jawHub(0.08, 0.035, 0.05, 0.022), spider: () => P.spider(0.08, 0.02), pulley: () => P.pulley(0.12, 3, 0.03), belt: () => P.vBelt(0.07, 0.12, 0.4, 0), "belt slack": () => P.vBelt(0.07, 0.12, 0.4, 0, 0.03),
  blower: () => P.blower(0.138, 0.09, 11, 0.03), scroll: () => P.scrollSheet(0.149, 0.092, 0.262, 0.14, 0.26), "scroll wall": () => P.push(P.scroll(0.149, 0.092, 0.262, 0.013), 0, 0.004, 0.001, [P.circle(0.09, 48)]),
  sprocket: () => P.sprocket(17, 0.03), "big sprocket": () => P.sprocket(25, 0.03, Math.PI), "roller chain": () => P.rollerChain(17, 25).g,
  pipe: () => P.pipe(P.bent([[0, 0, 0], [0, 0.2, 0], [0.3, 0.2, 0], [0.3, 0.2, 0.2]], 0.06), 0.012, 0.02), rod: () => P.pipe(P.bent([[0, 0, 0], [0, 0.2, 0], [0.3, 0.2, 0]], 0.06), 0, 0.02), "pipe with a window": () => P.pipe([[0, 0, 0], [0.1, 0.02, 0], [0.2, 0, 0]], 0.012, 0.02, { from: 80, sweep: 190 }),
  impeller: () => P.impeller(0.12, 0.03, 7, 0.02), volute: () => P.volute(0.13, 0.03, 0.055, false), "volute open": () => P.volute(0.13, 0.03, 0.055, true),
  frame: () => P.finFrame(0.17, -0.2, 0.2), stator: () => P.statorCore(0.14, 0.09, -0.12, 0.12), windings: () => P.windings(0.115, 0.018, 0.12, 1), "windings back": () => P.windings(0.115, 0.018, -0.12, -1), rotor: () => P.rotor(0.088, -0.12, 0.12), fan: () => P.fan(0.13, 0),
  pleats: () => P.pleats(0.06, 0.04, 0, 0.2), thread: () => P.thread(0.025, 0.012, 0, 0.4, 0.004), cover: () => P.gearCover(0.055, 0.125, 0.16, 0.12), sump: () => P.gearSump(0.055, 0.125, 0.16, 0.12, 0.16),
};
describe("standard parts", () => {
  for (const [name, make] of Object.entries(all)) it(`${name}: closed, faces outward, clean normals`, () => {
    const x = look(make());
    expect(x.finite).toBe(true); expect(x.volume).toBeGreaterThan(0); expect(x.agree).toBeGreaterThan(0.985); expect(x.tris).toBeLessThan(16_000);
  });
  it("a bearing has the volume of steel that its size suggests", () => {
    const rings = look(P.outerRing(b6310)).volume + look(P.innerRing(b6310)).volume + look(P.ballSet(b6310)).volume, box = Math.PI * (0.055 ** 2 - 0.025 ** 2) * 0.027;
    expect(rings / box).toBeGreaterThan(0.6); expect(rings / box).toBeLessThan(0.95);
  });
  it("a chain is as long as its links, new and worn, and a worn one rides higher and hangs through", () => {
    for (const longer of [0, 0.02, 0.05]) {
      const { way, links, dist, lag } = P.chainWay(17, 25, longer), n = way.length / 2, at = (i: number) => [way[(i % n) * 2], way[(i % n) * 2 + 1]], gap = Array.from({ length: links }, (_, i) => { const a = at(i * 8), b = at(i * 8 + 8); return Math.hypot(a[0] - b[0], a[1] - b[1]); });
      expect(Math.min(...gap)).toBeGreaterThan(P.CHAIN.pitch * (1 + longer) * 0.99); expect(Math.max(...gap)).toBeLessThan(P.CHAIN.pitch * (1 + longer) * 1.01);
      expect(at(0)[1]).toBeCloseTo(-P.pitchRadius(17) * (1 + longer), 4); expect(lag).toBeCloseTo((longer * dist) / P.CHAIN.pitch, 1);
      const middle = Math.min(...Array.from({ length: n / 2 }, (_, i) => at(i)).filter(([, z]) => Math.abs(z - dist / 2) < 0.03).map(([y]) => y)); if (longer) expect(middle).toBeLessThan(P.pitchRadius(17)); else expect(middle).toBeGreaterThan(P.pitchRadius(17));
    }
  });
  it("the rollers lie in the seats of both wheels, however far they have turned, new and worn", () => {
    let seen = 0; const [z1, z2] = [17, 25], TAU = Math.PI * 2;
    for (const longer of [0, 0.03]) for (const turn of [0, 0.7, 3.1]) {
      const { way, links, dist, lag } = P.chainWay(z1, z2, longer), n = links * 8, at = (u: number) => { const k = Math.floor(u), f = u - k; return [0, 1].map((c) => way[(k % n) * 2 + c] * (1 - f) + way[((k + 1) % n) * 2 + c] * f); };
      for (let i = 0; i < links; i++) for (const [cz, teeth, first, angle] of [[0, z1, -Math.PI / 2, turn], [dist, z2, Math.PI / 2, (turn * z1 - lag * TAU) / z2]]) {
        const [y, z] = at((i + (turn * z1) / TAU) * 8), r = Math.hypot(y, z - cz); if (r > P.pitchRadius(teeth) * (1 + longer) * 1.0005) continue;                      // between the wheels
        const seat = (Math.atan2(z - cz, y) - first - angle) / (TAU / teeth); seen++; expect(Math.abs(seat - Math.round(seat)) * (TAU / teeth) * r).toBeLessThan(0.001);
      }
    }
    expect(seen).toBeGreaterThan(100);
  });
  it("the belt has the length of the textbook formula", () => {
    const p = P.beltPath(0.07, 0.12, 0.4), l = p.reduce((a, x, i) => a + Math.hypot(x.y - p[(i + 1) % p.length].y, x.z - p[(i + 1) % p.length].z), 0);
    expect(l).toBeCloseTo(2 * 0.4 + Math.PI * (0.07 + 0.12) + (0.05 ** 2) / 0.4, 2);
  });
});
