// What wear looks like, for each failure mode of the library, from the first mark (0) to the stop (1). Built from five
// effects: flakes and cracks that appear one after the other, heat colours, drops with a puddle, a belt that sags, a hub
// that wobbles. Everything hangs on a piece of the rig and moves with it. Schematic on purpose: bigger than in reality.
import * as THREE from "three";
import { beltPath, BLOWER, chainWay, pitchOf, pitchRadius, vBelt, BELT, type Rings } from "../../scene3d/parts";
import { BEARINGS } from "../library";
import { Rng } from "../world";
import { AXIS, chainTeeth } from "./models";
import type { PartRig, RigPiece } from "./rig";
import { SPOTS, WornMaterial } from "./worn";

export interface Damage { update(d: number, time: number, speed: number): void; dispose(): void }
type Pit = { p: [number, number, number]; size: number; at: number };        // at: damage from which it shows
type Bit = Pit & { n: [number, number, number]; long?: number };
/** Where to look to see it best: point on the component (m), how much of it fills the picture, and how open it has to be. */
export interface View { at: [number, number, number]; span: number; dir?: [number, number, number] }
/** `close`: nearer, for the moment when the damage itself is the subject. */
export interface Spot extends View { look: Look; close?: View }
export type Look = "whole" | "xray" | "apart";
export const SPOT: Record<string, Spot> = {
  "BRG-SPALL": { at: [0.04, 0.17, 0], span: 0.54, look: "apart", dir: [0.3, 0.62, 1], close: { at: [-0.02, 0.205, 0], span: 0.25, dir: [-0.62, 0.62, 0.8] } }, "BRG-LUBE": { at: [0.09, 0, 0], span: 0.36, look: "xray" },
  "MOT-WIND": { at: [0.33, 0.02, 0], span: 0.78, look: "xray" }, "MOT-ROTOR": { at: [0.5, 0.05, 0], span: 0.95, look: "apart", close: { at: [0.68, 0, 0], span: 0.42 } },
  "CPL-SPIDER": { at: [0.088, -0.02, 0], span: 0.42, look: "apart", dir: [0.8, 0.42, 1], close: { at: [0.095, 0, 0], span: 0.24, dir: [1, 0.3, 0.62] } }, "CPL-ALIGN": { at: [0.088, 0, 0], span: 0.42, look: "xray" },
  "GBX-PIT": { at: [0.16, 0.01, -0.03], span: 0.42, look: "xray", close: { at: [0.16, 0.01, 0], span: 0.17, dir: [0.2, 0.75, 1] } }, "GBX-OIL": { at: [0.17, -0.08, -0.05], span: 0.64, look: "xray" },
  "BLT-SLIP": { at: [0.085, 0, 0.16], span: 0.6, look: "whole", dir: [1, 0.35, 0.55] }, "SHF-CRACK": { at: [0.17, 0, 0], span: 0.4, look: "whole", close: { at: [0.125, 0.008, 0], span: 0.13, dir: [0.05, 0.55, 1] } },
  "PMP-CAV": { at: [0.25, 0, 0], span: 0.44, look: "xray", dir: [0.9, 0.35, 0.8], close: { at: [0.26, 0, 0], span: 0.24, dir: [1, 0.3, 0.6] } }, "SEA-LEAK": { at: [0.09, -0.06, 0], span: 0.44, look: "whole" },
  "CYL-LEAK": { at: [0.32, -0.12, 0], span: 0.7, look: "whole" }, "VLV-STICK": { at: [0.18, -0.1, 0], span: 0.38, look: "xray" },
  "FLT-CLOG": { at: [0.13, 0.02, 0], span: 0.5, look: "xray" }, "SCR-WEAR": { at: [0.32, 0, 0], span: 0.42, look: "xray", close: { at: [0.3, 0, 0], span: 0.17 } },
  "FAN-DUST": { at: [0.2, 0.01, 0], span: 0.56, look: "xray", dir: [1, 0.4, 0.95], close: { at: [0.2, 0.02, 0.02], span: 0.38, dir: [0.22, 0.42, 1] } }, "FAN-BLADE": { at: [0.42, 0.02, 0], span: 0.5, look: "apart", dir: [0.62, 0.55, 1], close: { at: [0.4, 0.09, 0.05], span: 0.2, dir: [0.3, 0.75, 0.9] } },
  "CHN-WEAR": { at: [0.085, 0.01, 0.17], span: 0.56, look: "whole", dir: [1, 0.3, 0.4] }, "CHN-DRY": { at: [0.085, -0.045, 0.17], span: 0.66, look: "whole", dir: [1, 0.42, 0.5] },
  "HSE-CHAFE": { at: [0.4, -0.07, 0], span: 0.5, look: "whole", dir: [0.55, 0.4, 1], close: { at: [0.44, -0.06, 0.01], span: 0.24, dir: [0.75, 0.32, 1] } },
  "GRP-PAD": { at: [0.2, 0.1, 0], span: 0.42, look: "apart", dir: [0.7, 0.42, 1], close: { at: [0.13, 0.18, 0], span: 0.2, dir: [1, 0.32, 0.85] } }, "GRP-DUST": { at: [0.22, 0.0, 0], span: 0.42, look: "whole", dir: [0.25, 0.42, 1], close: { at: [0.22, 0.01, 0], span: 0.34, dir: [0.2, 0.5, 1] } },
  "HTR-OPEN": { at: [0.35, -0.03, 0], span: 0.5, look: "whole", dir: [0.25, 0.55, 1], close: { at: [0.36, -0.02, 0.03], span: 0.27, dir: [0.15, 0.6, 1] } }, "HTR-LOOSE": { at: [0.1, -0.04, 0], span: 0.42, look: "xray", dir: [-1, 0.4, 0.8], close: { at: [0.075, -0.03, 0.02], span: 0.24, dir: [-1, 0.35, 0.6] } },
  "GDE-DRY": { at: [0.33, -0.09, 0], span: 0.56, look: "whole", dir: [0.25, 0.5, 1], close: { at: [0.36, -0.09, 0.02], span: 0.34, dir: [0.3, 0.55, 1] } }, "CLR-FOUL": { at: [0.25, -0.05, 0], span: 0.5, look: "whole", dir: [0.22, 0.25, 1] },
  "BRK-WEAR": { at: [0.12, 0.16, 0], span: 0.5, look: "apart", dir: [0.7, 0.4, 1], close: { at: [0.13, 0.215, 0.01], span: 0.46, dir: [0.75, 0.42, 1] } }, "BRK-DRAG": { at: [0.14, 0.01, 0], span: 0.5, look: "whole", dir: [1, 0.4, 0.95] },
};
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), v = new THREE.Vector3(), s3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 0, 1);
const clamp = (x: number) => Math.max(0, Math.min(1, x));

const oil = new THREE.MeshStandardMaterial({ color: "#3b2a08", roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.86 });
const water = new THREE.MeshStandardMaterial({ color: "#5f8fae", roughness: 0.05, metalness: 0, transparent: true, opacity: 0.7 });
const grows = (d: number, x: { at: number; size: number }) => clamp((d - x.at) / 0.22) * x.size;

/** Pits and cracks in the surface of a piece, one after the other. A crack is a chain of small pits. */
class Pits {
  private paint = new WornMaterial(); private last = -1;
  constructor(private piece: RigPiece | undefined, private pits: Pit[], grain: number, ember = 0) {
    if (pits.length > SPOTS) throw new Error(`${pits.length} pits, the shader has room for ${SPOTS}`);
    this.paint.grain.value = grain; this.paint.ember.value = ember; if (ember) this.paint.edge.value.set("#ff5a1f");
    if (piece) { piece.own?.dispose(); piece.own = this.paint; piece.worn = true; }
    this.set(0);
  }
  set(d: number) {
    if (Math.abs(d - this.last) < 0.004) return;
    this.last = d; this.pits.forEach((x, i) => this.paint.spots.value[i].set(...x.p, grows(d, x))); this.paint.stamp++;
  }
  dispose() { this.paint.dispose(); if (this.piece?.own === this.paint) { this.piece.own = null; this.piece.worn = false; } }
}
/** Loose bits: crumbs under a coupling, cracks that ride on a belt. */
let bit: THREE.BufferGeometry | null = null;
function bitGeometry() {
  if (bit) return bit;
  const r = new Rng(5), pos = [0, 0, 0.22], idx: number[] = [], n = 9;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, k = 0.62 + r.next() * 0.38; pos.push(Math.cos(a) * k, Math.sin(a) * k, 0.02); }
  for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + ((i + 1) % n));
  bit = new THREE.BufferGeometry(); bit.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); bit.setIndex(idx); bit.computeVertexNormals();
  return bit;
}
class Bits {
  readonly mesh: THREE.InstancedMesh; private last = -1;
  constructor(rig: PartRig, piece: string, private places: Bit[], private material: THREE.Material) {
    this.mesh = new THREE.InstancedMesh(bitGeometry(), material, places.length);
    this.mesh.frustumCulled = false; this.mesh.raycast = () => undefined; this.mesh.userData.noCull = true;
    (rig.get(piece)?.mesh ?? rig.root).add(this.mesh);
    this.set(0);
  }
  set(d: number) {
    if (Math.abs(d - this.last) < 0.004) return;
    this.last = d;
    this.places.forEach((x, i) => {
      const k = grows(d, x);
      q.setFromUnitVectors(UP, v.set(...x.n).normalize()); q2.setFromAxisAngle(UP, i * 1.7); if (!x.long) q.multiply(q2);
      this.mesh.setMatrixAt(i, m4.compose(v.set(...x.p), q, s3.set(Math.max(1e-6, k), Math.max(1e-6, k * (x.long ?? 1)), Math.max(1e-6, k * 0.35))));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.material.dispose(); }
}
/** Drops that fall and the puddle below. */
class Leak {
  private group = new THREE.Group(); private drops: THREE.Mesh[] = []; private pool: THREE.Mesh;
  constructor(rig: PartRig, private from: [number, number, number], material: THREE.Material = oil) {
    const drop = new THREE.SphereGeometry(0.0055, 10, 8).scale(1, 1.35, 1);
    for (let i = 0; i < 4; i++) this.drops.push(new THREE.Mesh(drop, material));
    this.pool = new THREE.Mesh(new THREE.CircleGeometry(0.16, 40).rotateX(-Math.PI / 2), material); this.pool.position.set(from[0], -AXIS + 0.004, from[2] + 0.02);
    this.group.add(this.pool, ...this.drops); this.group.traverse((o) => { o.raycast = () => undefined; o.userData.noCull = true; });
    rig.root.add(this.group);
  }
  set(d: number, time: number) {
    this.pool.visible = d > 0.12; const r = 0.12 + 0.88 * Math.sqrt(clamp((d - 0.1) / 0.9)); this.pool.scale.set(r, 1, r * 0.72);
    const fall = this.from[1] + AXIS, period = 1.9 - 1.1 * d;
    this.drops.forEach((m, i) => { const f = ((time / period + i / 4) % 1), show = d > 0.08 + i * 0.2; m.visible = show; const y = f < 0.4 ? 0 : ((f - 0.4) / 0.6) ** 2; m.position.set(this.from[0], this.from[1] - y * fall, this.from[2]); m.scale.setScalar(f < 0.4 ? 0.4 + f * 1.5 : 1); });
  }
  dispose() { this.group.removeFromParent(); this.pool.geometry.dispose(); this.drops[0].geometry.dispose(); }
}
/** Colours that steel takes when it gets hot: straw, brown, purple, blue. */
const HEAT: [number, THREE.Color][] = [[0.1, new THREE.Color("#cfd3d8")], [0.35, new THREE.Color("#d2a24c")], [0.6, new THREE.Color("#8a4b2a")], [0.8, new THREE.Color("#5b3a78")], [1, new THREE.Color("#2f4f96")]];
const heat = new THREE.Color();
export function heatTint(d: number) {
  for (let i = 1; i < HEAT.length; i++) if (d <= HEAT[i][0]) return heat.copy(HEAT[i - 1][1]).lerp(HEAT[i][1], clamp((d - HEAT[i - 1][0]) / (HEAT[i][0] - HEAT[i - 1][0])));
  return heat.copy(HEAT[HEAT.length - 1][1]);
}
const rgb = (hex: string) => new THREE.Color(hex);
const SOOT = rgb("#120c08"), EMBER = rgb("#ff5a1f"), VARNISH = rgb("#5a3210"), DIRT = rgb("#3a2a17"), RED = rgb("#ef4444"), OILY = rgb("#3b2a08"), DARK = rgb("#4a2008"), DUST = rgb("#6b6250"), GLOW = rgb("#d8330a"), RUST = rgb("#7d3412"), LIME = rgb("#8d7f66"), HOT = rgb("#c2411c");
/** Puts a piece back where it was, in its full size, when the damage goes. */
const back = (p: RigPiece | undefined) => { const home = p?.home.clone(); return { dispose: () => { if (p && home) { p.home.copy(home); p.mesh.scale.set(1, 1, 1); } } }; };

export function damageFor(mode: string, rig: PartRig): Damage {
  const r = new Rng(11), parts: { dispose(): void }[] = [], keep = <T extends { dispose(): void }>(x: T) => { parts.push(x); return x; };
  const done = (update: Damage["update"]): Damage => ({ update, dispose: () => parts.forEach((p) => p.dispose()) });
  const S = 0.03, b0 = BEARINGS[rig.spec.bearing ?? "6310"] ?? BEARINGS["6310"], k = (2 * S) / b0.d, b: Rings = { d: b0.d * k, D: b0.D * k, B: b0.B * k, balls: b0.balls, ball: b0.ball * k };
  switch (mode) {
    case "BRG-SPALL": {
      const R = pitchOf(b) + b.ball / 2, zone = 236;                                           // the loaded side of the raceway, seen through the window
      const marks = keep(new Pits(rig.get("outer"), Array.from({ length: 30 }, (_, i) => { const a = ((zone + (r.next() - 0.5) * (8 + i * 2.6)) * Math.PI) / 180, side = (r.next() - 0.5) * b.ball * 0.62, deep = Math.sqrt(Math.max(0, (b.ball * 0.52) ** 2 - side ** 2)) - b.ball * 0.52; return { p: [0.09 + side, (R + deep) * Math.cos(a), (R + deep) * Math.sin(a)], size: b.ball * (0.13 + r.next() * 0.17), at: 0.02 + i * 0.026 }; }), 520));
      return done((d) => { marks.set(d); rig.tint("outer", heatTint(d * 0.45), d * 0.35); rig.tint("balls", heatTint(d * 0.4), d * 0.25); });
    }
    case "BRG-LUBE": return done((d) => { for (const id of ["outer", "inner", "balls"]) rig.tint(id, heatTint(d), clamp(d * 1.3) * 0.85, d > 0.85 ? (d - 0.85) * 2 : 0); rig.tint("cage", DARK, d * 0.8); });
    case "MOT-WIND": return done((d, t) => { for (const id of ["coilA", "coilB"]) rig.tint(id, d < 0.75 ? SOOT : EMBER, d < 0.75 ? d * 1.15 : 0.86, d < 0.75 ? 0 : (d - 0.7) * (1.6 + 0.5 * Math.sin(t * 9))); rig.tint("stator", heatTint(d * 0.8), d * 0.5); });
    case "MOT-ROTOR": {
      const R = 0.0815, marks = keep(new Pits(rig.get("rotor"), Array.from({ length: 30 }, (_, i) => ({ p: [0.3 + (i - 15) * 0.0062, R * Math.cos(0.75 + (r.next() - 0.5) * 0.07), R * Math.sin(0.75 + (r.next() - 0.5) * 0.07)], size: 0.0062 + r.next() * 0.003, at: 0.02 + Math.abs(i - 15) * 0.046 })), 420, 1));
      return done((d) => { marks.set(d); rig.tint("rotor", heatTint(d * 0.7), d * 0.4); });
    }
    case "CPL-SPIDER": {
      const x = 0.088, R = 0.074, marks = keep(new Pits(rig.get("spider"), Array.from({ length: 42 }, (_, i) => { const leg = i % 6, k = Math.floor(i / 6), a = (leg * 60 + 30 + (leg % 2 ? 1 : -1) * (7 - k * 1.6) + (r.next() - 0.5) * 3) * (Math.PI / 180), f = 0.98 - k * 0.075; return { p: [x + 0.009, R * f * Math.sin(a), -R * f * Math.cos(a)], size: 0.0052 - k * 0.00035 + r.next() * 0.0016, at: 0.02 + k * 0.1 + leg * 0.02 }; }), 460));
      const crumbs = keep(new Bits(rig, "", Array.from({ length: 26 }, (_, i) => ({ p: [x + (r.next() - 0.5) * 0.12, -AXIS + 0.004, (r.next() - 0.5) * 0.15] as [number, number, number], n: [0, 1, 0.2] as [number, number, number], size: 0.003 + r.next() * 0.0045, at: 0.12 + i * 0.03 })), new THREE.MeshStandardMaterial({ color: "#c2560c", roughness: 0.9 })));
      return done((d) => { marks.set(d); crumbs.set(d); rig.tint("spider", DARK, d * 0.55); });
    }
    case "CPL-ALIGN": { const e = new THREE.Euler(); rig.bend.set("hubB", e); const p = rig.get("hubB"), y = p?.home.y ?? 0; if (p) parts.push({ dispose: () => { p.home.y = y; } }); return done((d, t, speed) => { e.set(0, 0.1 * d * Math.cos(t * 5 * speed), 0.1 * d * Math.sin(t * 5 * speed)); if (p) p.home.y = y + 0.007 * d; rig.tint("spider", DARK, d * 0.4); }); }
    case "GBX-PIT": {
      const [z1, z2] = rig.spec.teeth ?? [14, 36], m = 0.31 / (z1 + z2), rp = (m * z1) / 2, half = Math.PI / (2 * z1);
      const marks = keep(new Pits(rig.get("pinion"), Array.from({ length: 48 }, (_, i) => { const tooth = [0, 1, 5, 6, 9][i % 5] % z1, f = 0.95 + r.next() * 0.13, dx = (r.next() - 0.5) * 0.042, x = 0.16 + dx, a = (tooth / z1) * Math.PI * 2 + half * (0.98 - (f - 1) * 3) + (Math.tan((16 * Math.PI) / 180) * dx) / rp, c = Math.cos(a), s = Math.sin(a); return { p: [x, rp * f * s, -rp * f * c], size: m * (0.24 + r.next() * 0.3), at: 0.02 + i * 0.016 }; }), 620));
      return done((d) => { marks.set(d); rig.tint("oil", SOOT, d * 0.6); });
    }
    case "GBX-OIL": { const leak = keep(new Leak(rig, [0.235, -0.15, 0.06])), p = rig.get("oil"), y = p?.home.y ?? 0; if (p) parts.push({ dispose: () => { p.home.y = y; } }); return done((d, t) => { leak.set(d, t); if (p) p.home.y = y - 0.045 * d; for (const id of ["pinion", "wheel"]) rig.tint(id, heatTint(d), d * 0.6); }); }
    case "BLT-SLIP": {
      const p = rig.get("belts"), ratio = rig.spec.ratio ?? 1.55, R1 = 0.07, R2 = Math.min(0.13, R1 * ratio), slack = [-1, 0, 1].map((i) => vBelt(R1, R2, 0.33, 0.085 + i * BELT.pitch, 0.034)), tight = [-1, 0, 1].map((i) => vBelt(R1, R2, 0.33, 0.085 + i * BELT.pitch, 0));
      const same = p && slack.reduce((a, g) => a + g.attributes.position.count, 0) === p.mesh.geometry.attributes.position.count && tight.every((g, i) => g.attributes.position.count === slack[i].attributes.position.count);
      const own = p?.mesh.geometry.clone(), from = own && Float32Array.from(own.attributes.position.array), to = new Float32Array(from?.length ?? 0);
      let at = 0; for (const g of slack) { to.set((g.attributes.position.array as Float32Array).subarray(0, Math.max(0, to.length - at)), at); at += g.attributes.position.array.length; }
      if (p && own) { const old = p.mesh.geometry; p.mesh.geometry = own; parts.push({ dispose: () => { p.mesh.geometry = old; own.dispose(); } }); }
      const path = beltPath(R1, R2, 0.33), cracks = keep(new Bits(rig, "belts", Array.from({ length: 48 }, (_, i) => { const w = path[(i * 13 + 5) % path.length], x = 0.085 + ((i % 3) - 1) * BELT.pitch; return { p: [x, w.y + w.ny * 0.0022, w.z + w.nz * 0.0022], n: [0, w.ny, w.nz], size: 0.007, at: 0.04 + i * 0.017, long: 0.22 }; }), new THREE.MeshStandardMaterial({ color: "#f0a020", emissive: "#f0a020", emissiveIntensity: 0.35, roughness: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
      let last = -1;
      return done((d) => {
        cracks.set(d);
        if (!same || !own || !from || Math.abs(d - last) < 0.01) return;
        last = d; const a = own.attributes.position.array as Float32Array;
        for (let i = 0; i < a.length; i++) a[i] = from[i] + (to[i] - from[i]) * d;
        own.attributes.position.needsUpdate = true;
      });
    }
    case "SHF-CRACK": { const x = 0.1235, marks = keep(new Pits(rig.get("shaft"), Array.from({ length: 48 }, (_, i) => { const a = 0.4 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.1; return { p: [x + Math.sin(i * 2.3) * 0.0016, (S + 0.001) * Math.cos(a), (S + 0.001) * Math.sin(a)], size: 0.0034 + r.next() * 0.0012, at: 0.02 + i * 0.0165 }; }), 640)); return done((d) => marks.set(d)); }
    case "PMP-CAV": {
      const R = 0.115, x = 0.25 - 0.017 + 0.034, n = rig.spec.vanes ?? 7, marks = keep(new Pits(rig.get("impeller"), Array.from({ length: 48 }, (_, i) => { const f = 0.08 + r.next() * 0.42, rr = R * 0.36 * (1 / 0.36) ** f, a = ((i % n) / n) * Math.PI * 2 - ((115 * Math.PI) / 180) * f + 0.03; return { p: [x - 0.034 * 0.42 * f, rr * Math.cos(a), rr * Math.sin(a)], size: 0.0035 + r.next() * 0.0045, at: 0.02 + i * 0.016 }; }), 420));
      return done((d) => { marks.set(d); rig.tint("impeller", DARK, d * 0.3); });
    }
    case "SEA-LEAK": { const leak = keep(new Leak(rig, [0.074, -0.05, 0.02], water)); return done((d, t) => { leak.set(d, t); rig.tint("still", heatTint(d * 0.4), d * 0.15); rig.tint("turning", heatTint(d), d * 0.55); }); }
    case "CYL-LEAK": { const leak = keep(new Leak(rig, [0.445, -0.13, 0.03])); return done((d, t) => { leak.set(d, t); rig.hesitate = d; rig.tint("seals", SOOT, d * 0.85); rig.tint("rod", OILY, d * 0.45); }); }
    case "VLV-STICK": return done((d, t) => { rig.hesitate = d * (0.5 + 0.5 * Math.sin(t * 3)); rig.tint("spool", VARNISH, d * 0.9); if (d > 0.5) rig.tint("plugA", RED, 0.9 * (Math.sin(t * 8) > 0 ? 1 : 0.2)); });
    case "FLT-CLOG": return done((d) => { rig.tint("paper", DIRT, clamp(d * 1.05) * 0.95); rig.tint("gauge", RED, d > 0.6 ? 1 : 0, d > 0.6 ? 1.6 : 0); });
    case "SCR-WEAR": { const marks = keep(new Pits(rig.get("thread"), Array.from({ length: 48 }, (_, i) => { const a = r.next() * Math.PI * 2, x = 0.3 + (r.next() - 0.5) * 0.36; return { p: [x, 0.019 * Math.cos(a), 0.019 * Math.sin(a)], size: 0.0026 + r.next() * 0.003, at: 0.02 + i * 0.016 }; }), 700)); return done((d) => { marks.set(d); rig.tint("thread", heatTint(d * 0.6), d * 0.35); }); }
    case "FAN-DUST": case "FAN-BLADE": {
      const x0 = 0.152, R = 0.138, r0 = R * BLOWER.root, n = rig.spec.vanes ?? 11, wrap = (BLOWER.wrap * Math.PI) / 180, lean = Math.atan2(Math.log((R * 0.99) / r0), -wrap);        // the same curve as blade() in parts.ts
      const on = (v: number, f: number, x: number, lift: number) => { const q = r0 * ((R * 0.99) / r0) ** f, a = (v / n) * Math.PI * 2 - wrap * f, ny = Math.sin(a + lean), nz = -Math.cos(a + lean); return { p: [x0 + x, q * Math.cos(a) + ny * lift, q * Math.sin(a) + nz * lift] as [number, number, number], n: [0, ny, nz] as [number, number, number] }; };
      if (mode === "FAN-BLADE") {
        const v = Math.round((n * 60) / 360), marks = keep(new Pits(rig.get("wheel"), Array.from({ length: 44 }, (_, i) => { const s = i / 43; return { p: on(v, 1 - s * 0.72, 0.003 + 0.022 * s * s + Math.sin(i * 1.9) * 0.0011, 0.0019).p, size: 0.0036 + r.next() * 0.0014, at: 0.02 + i * 0.0175 }; }), 620));
        return done((d) => marks.set(d));
      }
      const e = new THREE.Euler(); rig.bend.set("wheel", e);
      const lumps = keep(new Bits(rig, "wheel", Array.from({ length: 170 }, (_, i) => ({ ...on(i % n === 4 ? 5 : i % n, 0.25 + r.next() * 0.74, 0.007 + r.next() * 0.05, 0.0008), size: 0.006 + r.next() * 0.01, at: 0.02 + i * 0.0045 })), new THREE.MeshStandardMaterial({ color: "#857a64", roughness: 1 })));       // one blade stays clean: its lump broke off
      return done((d, t, speed) => { lumps.set(d); e.set(0, 0.045 * d * Math.cos(t * 6 * speed), 0.045 * d * Math.sin(t * 6 * speed)); rig.tint("wheel", DUST, d * 0.8); });
    }
    case "CHN-WEAR": {
      const [z1, z2] = chainTeeth(rig.spec), R = pitchRadius(z1), e = new THREE.Euler(); rig.bend.set("big", e);
      const marks = keep(new Pits(rig.get("small"), Array.from({ length: Math.min(SPOTS, z1 * 2) }, (_, i) => { const a = ((Math.floor(i / 2) + 0.5) / z1) * Math.PI * 2 + (i % 2 ? 0.0034 : 0.0046) / R, q = R + (i % 2 ? 0.0036 : 0.0004); return { p: [0.0928, q * Math.sin(a), -q * Math.cos(a)], size: 0.0036 + r.next() * 0.0014, at: 0.05 + r.next() * 0.55 }; }), 620));       // the side of each tooth that pulls
      let last = -1;
      return done((d) => { marks.set(d); if (Math.abs(d - last) > 0.002) { last = d; rig.longer = 0.05 * d; e.x = (-chainWay(z1, z2, rig.longer).lag * Math.PI * 2) / z2; } });       // 5 %, more than any chain may have: to be seen from the last row
    }
    case "CHN-DRY": {
      const oilLeft = rig.get("oil"); keep(back(oilLeft));
      const dust = keep(new Bits(rig, "", Array.from({ length: 170 }, (_, i) => { const under = i % 3 ? 0.34 : 0; return { p: [0.105 + (r.next() - 0.5) * 0.08, -AXIS + 0.003, under + (r.next() + r.next() - 1) * 0.13] as [number, number, number], n: [0, 1, 0.1] as [number, number, number], size: 0.0022 + r.next() * 0.005, at: 0.06 + i * 0.0045 }; }), new THREE.MeshStandardMaterial({ color: "#7a3416", roughness: 1 })));
      return done((d) => { dust.set(d); if (oilLeft) oilLeft.mesh.scale.y = Math.max(0.03, 1 - d * 1.1); rig.tint("chain", RUST, clamp(d * 1.1) * 0.8); for (const id of ["small", "big"]) rig.tint(id, RUST, d * 0.3); });
    }
    case "HSE-CHAFE": {
      const out = Math.max(0.008, Math.min(0.016, (rig.spec.bore ?? 25) / 2000)) + 0.0135, at = (along: number, a: number, lift = 0): [number, number, number] => { const w = Math.max(0, along) / 0.17, q = 0.17 + (out + lift) * Math.cos(a); return [0.25 + q * Math.cos(w), -0.03 + Math.min(0, along) + q * Math.sin(w), (out + lift) * Math.sin(a)]; };       // along: up the hose from where its arch begins; a: from the edge towards the viewer
      const marks = keep(new Pits(rig.get("cover"), Array.from({ length: 46 }, (_, i) => { const f = i / 45, s = Math.sqrt(f); return { p: at(-0.01 + (r.next() - 0.5) * 0.056 * s, 0.42 + (r.next() - 0.5) * 1.3 * s), size: 0.0052 + r.next() * 0.0036, at: 0.02 + f * 0.6 }; }), 420));
      const wire = keep(new Bits(rig, "cover", Array.from({ length: 16 }, (_, i) => { const a = 0.42 + (r.next() - 0.5) * 0.7; return { p: at(-0.01 + (r.next() - 0.5) * 0.034, a, 0.0014), n: [Math.cos(a), i % 2 ? 0.5 : -0.5, Math.sin(a)] as [number, number, number], size: 0.0085, at: 0.35 + i * 0.025, long: 0.13 }; }), new THREE.MeshStandardMaterial({ color: "#d7dde4", roughness: 0.25, metalness: 0.7, side: THREE.DoubleSide })));
      const leak = keep(new Leak(rig, [0.479, -0.086, 0.006]));
      return done((d, t) => { marks.set(d); wire.set(d); leak.set(d, t); });
    }
    case "GRP-PAD": {
      // the ribs tear away from the upper edge down; both pads wear, the camera sees the face of the left one
      const torn = (id: string, s: number) => keep(new Pits(rig.get(id), Array.from({ length: 44 }, (_, i) => { const f = i / 43; return { p: [s * 0.0375, 0.106 - f * 0.043 + (r.next() - 0.5) * 0.006, (r.next() - 0.5) * 0.04], size: 0.0034 + r.next() * 0.0036, at: 0.02 + f * 0.68 }; }), 520)), a = torn("padA", 1), b = torn("padB", -1);
      const crumbs = keep(new Bits(rig, "", Array.from({ length: 34 }, (_, i) => ({ p: [0.22 + (r.next() - 0.5) * 0.24, -AXIS + 0.004, 0.03 + r.next() * 0.12] as [number, number, number], n: [0, 1, 0.2] as [number, number, number], size: 0.003 + r.next() * 0.004, at: 0.12 + i * 0.024 })), new THREE.MeshStandardMaterial({ color: "#0f1114", roughness: 0.95 })));
      return done((d) => { a.set(d); b.set(d); crumbs.set(d); for (const id of ["padA", "padB"]) rig.tint(id, DUST, d * 0.35); });
    }
    case "GRP-DUST": {
      const left = new THREE.Euler(), right = new THREE.Euler(); for (const id of ["jawA", "padA"]) rig.bend.set(id, left); for (const id of ["jawB", "padB"]) rig.bend.set(id, right);
      const marks = keep(new Pits(rig.get("guide"), Array.from({ length: 48 }, (_, i) => { const k = i % 3; return { p: [0.22 + (Math.floor(i / 3) / 15 - 0.5) * [0.16, 0.24, 0.2][k] + (r.next() - 0.5) * 0.006, 0.026, [0.018, 0.006, -0.012][k]], size: 0.0042 + r.next() * 0.0022, at: 0.03 + r.next() * 0.55 }; }), 560));
      const chips = keep(new Bits(rig, "", Array.from({ length: 120 }, (_, i) => { const x = 0.22 + (r.next() - 0.5) * 0.27, low = i % 2; return { p: [x, low ? -0.0395 : -0.0195, low ? 0.026 + r.next() * 0.008 : (r.next() - 0.5) * 0.044] as [number, number, number], n: [0, 1, 0.1] as [number, number, number], size: 0.0024 + r.next() * 0.0042, at: 0.03 + i * 0.006 }; }), new THREE.MeshStandardMaterial({ color: "#8a7a5e", roughness: 1 })));
      return done((d, t) => { marks.set(d); chips.set(d); left.z = 0.085 * d; right.z = -0.085 * d; rig.hesitate = d * (0.6 + 0.4 * Math.sin(t * 5)); });
    }
    case "HTR-OPEN": {
      // in the upper legs of the two elements in front: first one place, then a second
      const burnt = keep(new Pits(rig.get("loopA"), Array.from({ length: 46 }, (_, i) => { const two = i % 5 > 2, z = two ? 0.0279 : 0.0465, h = Math.sqrt(0.0595 ** 2 - z * z), k = Math.floor(i / 5) + (i % 5) / 5, x = (two ? 0.442 : 0.335) + (i % 2 ? 1 : -1) * k * (two ? 0.0032 : 0.0046); return { p: [x, h + 0.004, z + 0.003], size: 0.0058 + r.next() * 0.002, at: (two ? 0.42 : 0.02) + k * 0.05 }; }), 480, 0.4));
      return done((d) => { burnt.set(d); for (const id of ["loopA", "loopB", "loopC"]) rig.tint(id, LIME, d * 0.62); });
    }
    case "HTR-LOOSE": { const hot = new THREE.Color(), lean = new THREE.Euler(); rig.bend.set("loose", lean); return done((d, t) => { const e = clamp((d - 0.35) / 0.55); hot.copy(heatTint(d)).lerp(EMBER, e); rig.tint("loose", hot, clamp(d * 1.2) * 0.9, e * (0.75 + 0.3 * Math.sin(t * 8))); lean.z = 0.05 * d; rig.tint("ceramic", SOOT, d * 0.45); rig.tint("bridges", heatTint(d * 0.6), d * 0.5); }); }
    case "GDE-DRY": {
      // two stripes where the balls run, along the upper groove of the rail and the lower one, as far as the carriage travels
      const marks = keep(new Pits(rig.get("rail"), Array.from({ length: 48 }, (_, i) => { const k = i % 2, f = Math.floor(i / 2) / 23; return { p: [0.12 + f * 0.43 + (r.next() - 0.5) * 0.01, k ? 0.0442 : 0.0285, k ? 0.0228 : 0.0225], size: 0.0092 + r.next() * 0.0032, at: 0.03 + Math.abs(f - (k ? 0.42 : 0.6)) * 0.75 + r.next() * 0.2 }; }), 420));
      const dust = keep(new Bits(rig, "", Array.from({ length: 130 }, (_, i) => ({ p: [0.1 + r.next() * 0.46, -0.1285, 0.032 + r.next() * r.next() * 0.045] as [number, number, number], n: [0, 1, 0.1] as [number, number, number], size: 0.002 + r.next() * 0.0045, at: 0.08 + i * 0.0055 })), new THREE.MeshStandardMaterial({ color: "#7a3416", roughness: 1 })));
      return done((d, t) => { marks.set(d); dust.set(d); rig.tint("rail", RUST, d * 0.42); rig.tint("balls", RUST, d * 0.75); rig.hesitate = d * (0.35 + 0.35 * Math.sin(t * 6)); });
    }
    case "CLR-FOUL": {
      // the dust settles first in the middle and low down, where most of the air goes through
      const clogged = keep(new Pits(rig.get("fins"), Array.from({ length: 48 }, (_, i) => { const f = i / 47, a = i * 2.4, q = Math.sqrt(f); return { p: [0.25 + 0.165 * q * Math.cos(a), -0.075 + 0.135 * q * Math.sin(a) + 0.02 * f, 0.026], size: 0.024 + r.next() * 0.016, at: 0.02 + f * 0.62 }; }), 150));
      return done((d) => { clogged.set(d); rig.tint("fins", DIRT, d * 0.72); rig.tint("tubes", DIRT, d * 0.5); for (const id of ["left", "inlet"]) rig.tint(id, HOT, clamp(d * 2.2) * 0.86); for (const id of ["right", "outlet"]) rig.tint(id, HOT, d * d * 0.82); });       // in the end the cool side is nearly as hot as the hot one
    }
    case "BRK-WEAR": {
      const sides = [["padA", 1], ["backA", 1], ["padB", -1], ["backB", -1]] as const, home = sides.map(([id]) => { const p = rig.get(id); keep(back(p)); return p?.home.x ?? 0; });
      // grooves that follow the turn, in the face of the disc that one sees, and cracks in the pad that ran on it
      const marks = keep(new Pits(rig.get("disc"), Array.from({ length: 48 }, (_, i) => { const k = i % 4, q = [0.108, 0.129, 0.146, 0.118][k], a = [0.55, 0.2, 0.75, 2.2][k] + Math.ceil(Math.floor(i / 4) / 2) * (i % 8 < 4 ? 1 : -1) * (0.0068 / q); return { p: [0.1385, q * Math.cos(a), q * Math.sin(a)], size: 0.0042 + r.next() * 0.001, at: 0.02 + Math.floor(i / 4) * 0.055 + k * 0.012 }; }), 560));
      const cracks = keep(new Pits(rig.get("padA"), Array.from({ length: 40 }, (_, i) => { const k = i % 4, f = Math.floor(i / 4) / 9, a = [-0.24, -0.07, 0.1, 0.25][k] + Math.sin(f * 5 + k * 2) * 0.03, q = 0.099 + (k % 2 ? f : 1 - f) * 0.058; return { p: [0.0122, q * Math.cos(a), q * Math.sin(a)], size: 0.0036 + r.next() * 0.0014, at: 0.05 + f * 0.6 + k * 0.03 }; }), 620));
      const lost = 0.0122 * 0.74;
      return done((d) => { marks.set(d); cracks.set(d); sides.forEach(([id, s], i) => { const p = rig.get(id); if (!p) return; p.home.x = home[i] + s * lost * d; if (id.startsWith("pad")) p.mesh.scale.x = 1 - 0.74 * d; }); rig.tint("padB", DARK, d * 0.35); });
    }
    case "BRK-DRAG": { const hot = new THREE.Color(); return done((d) => { const e = clamp((d - 0.5) / 0.45); hot.copy(heatTint(d)).lerp(GLOW, e); rig.tint("disc", hot, clamp(d * 1.1) * 0.8, e * 0.55); rig.tint("hub", heatTint(d * 0.55), d * 0.5); for (const id of ["padA", "padB"]) rig.tint(id, hot, d * 0.6, e * 0.35); }); }
  }
  return done(() => undefined);
}
