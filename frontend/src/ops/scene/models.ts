// The components of the library as 3D assemblies, made from the generators of scene3d/parts.ts and the values of the plant pack
// (bearing designation, teeth, vanes, bore...). One convention for all, so a drive builds itself from a list:
//   - the shaft comes in at x = 0 on the axis and leaves at x = `len`, moved sideways by `out` (gears and belts do that)
//   - every piece has an id, a name, a finish, where it goes in the exploded view, and what moves it
//   - `housing` pieces turn to glass in the X-ray view; `inside` pieces are skipped in the overview (nobody sees them)
// See docs/COMPONENT_CHECKLIST.md before adding one.
import * as THREE from "three";
import type { MatName, V3 } from "../../twin/types";
import { geometryFor, involuteGear } from "../../scene3d/cad";
import * as P from "../../scene3d/parts";
import { BEARINGS, type PartType } from "../library";
import type { DriveSpec } from "../pack";

export interface ModelPiece {
  id: string; name: string; mat: MatName; g: THREE.BufferGeometry; pos?: V3; rot?: V3;
  away: V3;                                              // where it goes when the assembly is pulled apart (m)
  spin?: number;                                         // turns with the input shaft x this ratio
  slide?: number;                                        // moves along x by this much with every stroke
  run?: (turn: number, longer: number) => void;          // moves its own points along a way (a chain): turn of the input shaft in radians, how much longer than new it is
  housing?: boolean; inside?: boolean; liquid?: boolean;
}
export interface Model { len: number; pieces: ModelPiece[]; out: [number, number]; ratio: number; focus: V3; span: number; dir?: V3 }     // out: [y, z] of the leaving shaft; focus, span: what the camera frames; dir: from where, for a part whose face looks along the shaft

export const AXIS = 0.27;                                // height of the shaft above the base plate
const S = 0.03;                                          // radius of the main shaft
const TAU = Math.PI * 2, H = Math.PI / 2;
const box = (w: number, h: number, d: number, r = 0.006) => geometryFor({ kind: "rbox", size: [w, h, d], r }).clone();
const at = P.move, ring = P.ring;
const shaft = (x0: number, x1: number, r = S) => ring(x0, x1, 0, r, 0.002, { seg: 40 });
/** Block that carries a round housing: from the plate up to the shaft axis, with feet and screws. */
const pedestal = (x: number, w: number, half: number, top: number) => P.join(
  P.push([[-half, -AXIS], [half, -AXIS], [half, -AXIS + 0.018], [half * 0.72, -AXIS + 0.024], [top, -top * 0.55], [-top, -top * 0.55], [-half * 0.72, -AXIS + 0.024], [-half, -AXIS + 0.018]], x - w / 2, x + w / 2, 0.003),
  ...[-1, 1].map((s) => at(P.screws(0, 1, 0.0075), x, -AXIS + 0.018, s * half * 0.86, 0, 0, H)));

function bearing(spec: DriveSpec): Model {
  const b = BEARINGS[spec.bearing ?? "6310"] ?? BEARINGS["6310"], k = (2 * S) / b.d, r: P.Rings = { d: b.d * k, D: b.D * k, B: b.B * k, balls: b.balls, ball: b.ball * k };
  const len = 0.18, x = len / 2, R = r.D / 2, Rh = R + 0.02, w = r.B + 0.03, up = Rh + 0.13;
  const half = (a: number, b2: number) => P.turn([[x - w / 2, R], [x - w / 2, Rh - 0.003], [x - w / 2 + 0.003, Rh], [x + w / 2 - 0.003, Rh], [x + w / 2, Rh - 0.003], [x + w / 2, R]], { from: a, sweep: b2, seg: 64 });
  const lug = (s: number, y: number) => at(box(w * 0.8, 0.022, 0.036), x, y, s * (Rh + 0.01));
  return { len, out: [0, 0], ratio: 1, focus: [x, 0, 0], span: 0.42, pieces: [
    { id: "shaft", name: "Shaft", mat: "steel", g: shaft(0, len), away: [0, 0, 0], spin: 1 },
    { id: "base", name: "Housing, lower half", mat: "paintBlue", g: P.join(half(90, 180), pedestal(x, w * 1.05, Rh + 0.05, Rh * 0.92), lug(-1, -0.011), lug(1, -0.011)), away: [0, 0, 0], housing: true },
    { id: "cap", name: "Housing, upper half", mat: "paintBlue", g: P.join(half(-90, 180), lug(-1, 0.011), lug(1, 0.011), ...[-1, 1].map((s) => at(P.screws(0, 1, 0.007), x, 0.022, s * (Rh + 0.012), 0, 0, H)), at(ring(0, 0.022, 0, 0.007, 0.001, { seg: 16 }), x, Rh, 0, 0, 0, H)), away: [0, up + 0.2, 0], housing: true },
    { id: "outer", name: `Outer ring (${spec.bearing ?? "6310"})`, mat: "chrome", g: at(P.outerRing(r, { from: 112, sweep: 290 }), x), away: [-0.13, up, 0] },
    { id: "inner", name: "Inner ring", mat: "chrome", g: at(P.innerRing(r), x), away: [-0.04, up, 0], spin: 1 },
    { id: "balls", name: `${b.balls} balls`, mat: "chrome", g: at(P.ballSet(r), x), away: [0.05, up, 0], spin: 0.4 },
    { id: "cage", name: "Cage", mat: "brass", g: at(P.cage(r), x), away: [0.13, up, 0], spin: 0.4 },
    { id: "shield", name: "Dust shield", mat: "graphite", g: at(ring(-0.0012, 0.0012, S * 1.22, R * 0.93, 0.0005, { seg: 56 }), x + r.B / 2 + 0.002), away: [0.2, up, 0], inside: true },
  ] };
}

function motor(spec: DriveSpec): Model {
  const R = 0.15, len = 0.7, a = 0.12, b = 0.52, power = spec.kW ?? 11;
  const cup = P.turn([[0.004, R * 0.95], [0.012, R * 1.01], [a - 0.004, R * 1.03], [a - 0.004, R * 1.01], [0.014, R * 0.99], [0.007, R * 0.94]], { seg: 56 });
  const grille = [0.3, 0.5, 0.7, 0.88].map((f) => at(new THREE.TorusGeometry(R * f, 0.0022, 6, 40), 0.008, 0, 0, 0, H)), bars = [0, 1, 2].map((i) => at(new THREE.CylinderGeometry(0.0022, 0.0022, R * 1.9, 6), 0.008, 0, 0, (i * Math.PI) / 3));
  const shield = (x: number, s: number) => P.join(P.turn(s > 0 ? [[x, S * 1.25], [x, R * 0.97], [x + 0.012, R * 0.97], [x + 0.016, R * 0.9], [x + 0.022, R * 0.45], [x + 0.036, R * 0.38], [x + 0.036, S * 1.25]] : [[x - 0.036, S * 1.25], [x - 0.036, R * 0.38], [x - 0.022, R * 0.45], [x - 0.016, R * 0.9], [x - 0.012, R * 0.97], [x, R * 0.97], [x, S * 1.25]], { seg: 56 }), ...s > 0 ? [at(P.screws(R * 0.86, 6, 0.006), x + 0.012)] : []);
  return { len, out: [0, 0], ratio: 1, focus: [0.32, 0, 0], span: 0.95, pieces: [
    { id: "cowl", name: "Fan cowl", mat: "graphite", g: P.join(cup, ...grille.map((g) => P.crease(g, 60)), ...bars.map((g) => P.crease(g, 60))), away: [-0.42, 0, 0], housing: true },
    { id: "fan", name: "Cooling fan", mat: "plasticBlack", g: P.fan(R * 0.9, 0.055), away: [-0.24, 0, 0], spin: 1, inside: true },
    { id: "back", name: "Rear end shield", mat: "paintBlue", g: shield(a, -1), away: [-0.1, 0, 0], housing: true },
    { id: "frame", name: "Finned frame", mat: "paintBlue", g: P.join(P.finFrame(R, a, b), ...[-1, 1].map((s) => at(box(0.26, 0.03, 0.055), (a + b) / 2, -AXIS + 0.015, s * R * 0.72)), ...[-1, 1].map((s) => at(box(0.24, AXIS - R * 0.72, 0.02), (a + b) / 2, -(AXIS + R * 0.72) / 2, s * R * 0.62))), away: [0, 0.42, 0], housing: true },
    { id: "box", name: "Terminal box", mat: "graphite", g: P.join(at(box(0.13, 0.07, 0.12), a + 0.13, R + 0.045, 0), at(ring(0, 0.03, 0.006, 0.013, 0.001, { seg: 18 }), a + 0.13, R + 0.04, 0.06, 0, -H)), away: [0, 0.62, 0] },
    { id: "stator", name: "Stator core", mat: "steel", g: P.statorCore(R * 0.85, R * 0.56, a + 0.075, b - 0.075), away: [0, 0, 0], inside: true },
    { id: "coilA", name: "Winding, rear end", mat: "copper", g: P.windings(R * 0.7, R * 0.115, a + 0.075, -1), away: [0, 0, 0], inside: true },
    { id: "coilB", name: "Winding, drive end", mat: "copper", g: P.windings(R * 0.7, R * 0.115, b - 0.075, 1), away: [0, 0, 0], inside: true },
    { id: "rotor", name: "Rotor cage", mat: "brushedAlu", g: P.rotor(R * 0.54, a + 0.07, b - 0.07), away: [0.36, 0, 0], spin: 1, inside: true },
    { id: "front", name: "Front end shield", mat: "paintBlue", g: shield(b, 1), away: [0.62, 0, 0], housing: true },
    { id: "shaft", name: `Shaft, ${power} kW`, mat: "steel", g: P.join(shaft(0.03, len), at(box(0.07, 0.008, 0.012, 0.001), len - 0.05, S + 0.002, 0)), away: [0.36, 0, 0], spin: 1 },
  ] };
}

function coupling(): Model {
  const R = 0.076, L = 0.075, c = 0.026, len = 2 * L + c, m = len / 2;
  return { len, out: [0, 0], ratio: 1, focus: [m, 0, 0], span: 0.42, pieces: [
    { id: "hubA", name: "Hub, motor side", mat: "graphite", g: P.jawHub(R, S, L, c), away: [-0.13, 0, 0], spin: 1 },
    { id: "spider", name: "Elastic spider", mat: "robotOrange", g: at(P.spider(R * 0.97, c * 0.86), m), away: [0, 0, 0], spin: 1 },
    { id: "hubB", name: "Hub, machine side", mat: "graphite", g: at(P.jawHub(R, S, L, c).rotateX(Math.PI / 3).rotateY(Math.PI), len), away: [0.13, 0, 0], spin: 1 },
    { id: "guard", name: "Coupling guard", mat: "safetyYellow", away: [0, 0.2, -0.42], housing: true, g: P.join(P.turn([[0.004, R + 0.03], [0.004, R + 0.033], [len - 0.004, R + 0.033], [len - 0.004, R + 0.03]], { from: -92, sweep: 184, seg: 48 }), ...[-1, 1].map((s) => at(box(len - 0.03, AXIS - 0.004, 0.003, 0.001), m, -AXIS / 2, s * (R + 0.0315))), ...[-1, 1].map((s) => at(box(len - 0.03, 0.004, 0.03, 0.001), m, -AXIS + 0.002, s * (R + 0.045)))) },
  ] };
}

function gearbox(spec: DriveSpec): Model {
  const [z1, z2] = spec.teeth ?? [14, 36], a = 0.155, m = (2 * a) / (z1 + z2), r1 = (m * z1) / 2, r2 = (m * z2) / 2, w = 0.052, len = 0.32, x = len / 2, W = 0.125, c = m + 0.012, deep = 0.16;
  const wheel = (z: number, helix: number, bore: number) => P.crease(involuteGear(m, z, w, helix, bore / ((m * z) / 2)), 34).rotateY(H), mesh = z2 % 2 ? 0 : Math.PI / z2;
  const cover = (r: number, z: number, y = 0) => [-1, 1].map((s) => at(ring(0, 0.012, S * 1.15, r, 0.002, { seg: 36 }), x + s * (W / 2 + 0.009) - (s < 0 ? 0.012 : 0), y, z));
  return { len, out: [0, -a], ratio: -z1 / z2, focus: [x, 0.02, -a / 2], span: 0.62, pieces: [
    { id: "sump", name: "Housing, lower half", mat: "castIron", g: P.join(at(P.gearSump(r1 + c, r2 + c, a, W, deep), x), ...[-r1 - c + 0.035, a + r2 + c - 0.045].map((z) => at(box(W + 0.03, AXIS - deep - 0.01, 0.05), x, -(AXIS + deep + 0.012) / 2, -z))), away: [0, 0, 0], housing: true },
    { id: "cover", name: "Housing, upper half", mat: "castIron", g: P.join(at(P.gearCover(r1 + c, r2 + c, a, W), x), at(ring(0, 0.03, 0, 0.013, 0.002, { seg: 20 }), x, r2 + c + 0.004, -a, 0, 0, H), at(P.screws(0, 1, 0.006), x + W * 0.34, 0.011, r1 + c + 0.019, 0, 0, H), at(P.screws(0, 1, 0.006), x - W * 0.34, 0.011, r1 + c + 0.019, 0, 0, H), at(P.screws(0, 1, 0.006), x + W * 0.34, 0.011, -a - r2 - c - 0.019, 0, 0, H), at(P.screws(0, 1, 0.006), x - W * 0.34, 0.011, -a - r2 - c - 0.019, 0, 0, H)), away: [0, 0.36, 0], housing: true },
    { id: "pinion", name: `Pinion, ${z1} teeth`, mat: "steel", g: P.join(at(wheel(z1, 16, Math.min(S * 0.99, r1 * 0.6)), x), shaft(0, x + W / 2 + 0.03)), away: [0, 0.2, 0.05], spin: 1 },
    { id: "wheel", name: `Wheel, ${z2} teeth`, mat: "steel", g: P.join(wheel(z2, -16, S).rotateX(mesh), at(shaft(-W / 2 - 0.03, len - x), 0)), pos: [x, 0, -a], away: [0, 0.2, -0.07], spin: -z1 / z2 },
    { id: "bearings", name: "Four shaft bearings", mat: "chrome", g: P.join(...[-1, 1].flatMap((s) => [at(ring(-0.009, 0.009, S, S + 0.013, 0.001, { seg: 32 }), x + s * (W / 2 + 0.001)), at(ring(-0.009, 0.009, S, S + 0.016, 0.001, { seg: 32 }), x + s * (W / 2 + 0.001), 0, -a)])), away: [0.2, 0.2, 0], inside: true },
    { id: "caps", name: "Bearing covers", mat: "graphite", g: P.join(...cover(0.044, 0), ...cover(0.056, -a)), away: [0.28, 0.02, 0] },
    { id: "oil", name: "Oil", mat: "robotYellow", g: at(box(W - 0.006, 0.05, a + r1 + r2 + 2 * c - 0.03, 0.002), x, -deep + 0.036, -(a + r2 - r1) / 2), away: [0, 0, 0], inside: true, liquid: true },
  ] };
}

function belt(spec: DriveSpec): Model {
  const ratio = spec.ratio ?? 1.55, R1 = 0.07, R2 = Math.min(0.13, R1 * ratio), dist = 0.33, len = 0.17, x = len / 2, n = 3;
  const post = (z: number, up: number, dn: number) => at(new THREE.CylinderGeometry(0.006, 0.006, up + dn, 10), x + 0.052, (up - dn) / 2, z);
  return { len, out: [0, dist], ratio: R1 / R2, focus: [x, 0, dist / 2], span: 0.62, pieces: [
    { id: "small", name: "Drive pulley", mat: "graphite", g: P.join(at(P.pulley(R1, n, S), x), shaft(0, x + 0.055)), away: [-0.16, 0, 0], spin: 1 },
    { id: "big", name: "Driven pulley", mat: "graphite", g: P.join(P.pulley(R2, n, S), shaft(-0.055, len - x)), pos: [x, 0, dist], away: [-0.16, 0, 0], spin: R1 / R2 },
    { id: "belts", name: "Set of three V-belts", mat: "rubber", g: P.join(...[-1, 0, 1].map((i) => P.vBelt(R1, R2, dist, x + i * P.BELT.pitch))), away: [0.13, 0, 0] },
    { id: "slide", name: "Tension slide", mat: "castIron", g: P.join(at(pedestal(x - 0.068, 0.03, 0.07, 0.045), 0, 0, dist), at(ring(-0.016, 0.016, S, 0.05, 0.002, { seg: 32 }), x - 0.068, 0, dist), at(box(0.09, 0.02, 0.22), x - 0.05, -AXIS + 0.01, dist)), away: [0, 0, 0] },
    { id: "guard", name: "Belt guard", mat: "safetyYellow", g: P.join(...[-0.052, 0.052].map((dx) => P.crease(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P.beltPath(R1 + 0.035, R2 + 0.035, dist, 0, 10).map((p) => new THREE.Vector3(x + dx, p.y, p.z)), true), 60, 0.0045, 6, true), 70)), ...P.beltPath(R1 + 0.035, R2 + 0.035, dist, 0, 4).filter((_, i) => i % 3 === 0).map((p) => P.crease(at(new THREE.CylinderGeometry(0.003, 0.003, 0.104, 6), x, p.y, p.z, 0, 0, H), 70)), P.crease(post(-0.03, 0, AXIS), 70), P.crease(post(dist + 0.03, 0, AXIS), 70)), away: [0.32, 0, 0], housing: true },
  ] };
}

function plainShaft(): Model {
  const len = 0.46;
  return { len, out: [0, 0], ratio: 1, focus: [len / 2, 0, 0], span: 0.6, pieces: [
    { id: "shaft", name: "Stepped shaft", mat: "steel", spin: 1, away: [0, 0, 0], g: P.turn([[0, 0], [0, S - 0.003], [0.003, S], [0.12, S], [0.124, S + 0.004], [0.126, S + 0.012], [0.2, S + 0.012], [0.203, S + 0.009], [0.3, S + 0.009], [0.303, S + 0.003], [0.306, S], [0.375, S], [0.375, S - 0.003], [0.379, S - 0.003], [0.379, S], [len - 0.003, S], [len, S - 0.003], [len, 0]], { seg: 56 }) },
    { id: "key", name: "Parallel key", mat: "brass", spin: 1, away: [0, 0.1, 0], g: at(box(0.075, 0.016, 0.018, 0.002), 0.06, S + 0.002, 0) },
    { id: "clip", name: "Retaining ring", mat: "graphite", spin: 1, away: [0.12, 0, 0], g: P.turn([[0.3755, S - 0.002], [0.3755, S + 0.008], [0.3785, S + 0.008], [0.3785, S - 0.002]], { from: 20, sweep: 320, seg: 40 }) },
    { id: "seat", name: "Bearing seat", mat: "chrome", spin: 1, away: [-0.14, 0, 0], g: at(ring(-0.016, 0.016, S, S + 0.02, 0.002, { seg: 44 }), 0.335) },
    { id: "stand", name: "Steady", mat: "paintBlue", away: [0, 0, 0], g: P.join(pedestal(0.335, 0.04, 0.09, 0.05), at(ring(-0.02, 0.02, S + 0.02, S + 0.036, 0.002, { seg: 40 }), 0.335)), housing: true },
  ] };
}

function pump(spec: DriveSpec): Model {
  const R = 0.115, W = 0.034, xi = 0.25, r0 = 0.024, r1 = 0.05, Rc = R + 0.012 + r1 * 0.92, len = 0.44;
  const flange = (r: number) => P.join(ring(0, 0.016, r * 0.72, r * 1.45, 0.002, { seg: 40 }), at(P.screws(r * 1.18, 8, 0.0055), 0.016));
  return { len, out: [0, 0], ratio: 1, focus: [0.24, 0.03, 0], span: 0.78, pieces: [
    { id: "bracket", name: "Bearing bracket", mat: "paintBlue", g: P.join(P.turn([[0.02, S * 1.2], [0.02, 0.062], [0.03, 0.066], [0.05, 0.06], [0.13, 0.058], [0.15, 0.066], [0.185, 0.115], [0.2, 0.125], [0.2, 0.1], [0.17, 0.05], [0.17, S * 1.2]], { seg: 52 }), pedestal(0.085, 0.05, 0.095, 0.05)), away: [-0.12, 0, 0] },
    { id: "shaft", name: "Pump shaft", mat: "steel", g: shaft(0, xi + 0.02, S * 0.9), away: [-0.02, 0, 0], spin: 1 },
    { id: "cover", name: "Rear cover", mat: "castIron", g: P.turn([[0.203, 0.034], [0.203, R + 0.03], [0.212, R + 0.03], [0.216, R + 0.016], [0.216, 0.034]], { seg: 56 }), away: [0, 0, 0] },
    { id: "seal", name: "Shaft seal", mat: "brass", g: at(ring(0, 0.018, S * 0.9, 0.044, 0.002, { seg: 36 }), 0.186), away: [0.03, 0, 0], inside: true },
    { id: "impeller", name: `Impeller, ${spec.vanes ?? 7} vanes`, mat: "brass", g: at(P.impeller(R, W, spec.vanes ?? 7, 0.02), xi - W / 2), away: [0.17, 0, 0], spin: 1 },
    { id: "volute", name: "Spiral casing", mat: "paintBlue", g: P.join(at(P.volute(R + 0.012, r0, r1, false), xi, 0, 0, -H), at(P.turn([[-0.022, r1 - 0.004], [-0.022, r1 + 0.006], [0.17, r1 + 0.006], [0.17, r1 - 0.004]], { seg: 36 }), xi, 0.0, -Rc, 0, 0, H), at(flange(r1 * 1.1), xi, 0.165, -Rc, 0, 0, H), at(pedestal(xi, 0.05, 0.1, 0.06), 0, 0, 0)), away: [0.36, 0, 0], housing: true },
    { id: "inlet", name: "Suction cover", mat: "paintBlue", g: P.join(P.turn([[0.284, 0.054], [0.284, R + 0.022], [0.294, R + 0.022], [0.3, R + 0.01], [0.306, 0.07], [0.33, 0.056], [len - 0.012, 0.052], [len - 0.012, 0.044], [0.32, 0.045]], { seg: 52 }), at(flange(0.056), len - 0.016), at(P.screws(R + 0.012, 8, 0.006), 0.294)), away: [0.56, 0, 0], housing: true },
  ] };
}

function seal(): Model {
  const len = 0.2, spring = P.crease(geometryFor({ kind: "helix", r: 0.0042, pitch: 0.0035, turns: 6, wire: 0.0009 }).clone(), 70), R = 0.062;
  return { len, out: [0, 0], ratio: 1, focus: [0.11, 0, 0], span: 0.42, pieces: [
    { id: "shaft", name: "Shaft", mat: "steel", g: shaft(0, len), away: [0, 0, 0], spin: 1 },
    { id: "gland", name: "Gland plate", mat: "castIron", g: P.join(ring(0.03, 0.05, S * 1.3, 0.095, 0.002, { seg: 52 }), at(P.screws(0.082, 4, 0.0065, 0, 45).rotateY(Math.PI), 0.03), pedestal(0.04, 0.03, 0.09, 0.07)), away: [-0.1, 0, 0] },
    { id: "still", name: "Stationary ring (carbon)", mat: "plasticBlack", g: P.turn([[0.052, S * 1.18], [0.052, R * 0.92], [0.062, R * 0.92], [0.064, R * 0.8], [0.072, R * 0.8], [0.072, S * 1.18]], { seg: 52 }), away: [-0.045, 0, 0] },
    { id: "turning", name: "Rotating ring (carbide)", mat: "chrome", g: P.turn([[0.0725, S * 1.06], [0.0725, R * 0.84], [0.082, R * 0.88], [0.094, R * 0.88], [0.094, S * 1.06]], { seg: 52 }), away: [0.02, 0, 0], spin: 1 },
    { id: "oring", name: "O-ring", mat: "rubber", g: P.crease(at(new THREE.TorusGeometry(S + 0.004, 0.0038, 10, 44), 0.1, 0, 0, 0, H), 70), away: [0.055, 0, 0], spin: 1 },
    { id: "springs", name: "Eight springs", mat: "steel", g: P.join(...Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU; return at(spring.clone(), 0.107, R * 0.74 * Math.cos(a), R * 0.74 * Math.sin(a), 0, 0, H); })), away: [0.085, 0, 0], spin: 1 },
    { id: "holder", name: "Spring holder", mat: "brushedAlu", g: P.join(P.turn([[0.118, S], [0.118, R * 0.92], [0.121, R * 0.95], [0.142, R * 0.95], [0.145, R * 0.92], [0.145, S]], { seg: 52 }), ...[0, 1, 2].map((i) => at(P.screws(0, 1, 0.004), 0.131, R * 0.95 * Math.cos((i * TAU) / 3), R * 0.95 * Math.sin((i * TAU) / 3), (i * TAU) / 3, 0, H))), away: [0.13, 0, 0], spin: 1 },
  ] };
}

function cylinder(spec: DriveSpec): Model {
  const r = Math.max(0.034, Math.min(0.062, (spec.bore ?? 80) / 2000)), stroke = 0.2, len = 0.62, b = r * 1.3, x0 = 0.07, x1 = 0.4, y = -0.06;
  const head = (x: number, w: number) => at(box(w, b * 2, b * 2, 0.005), x, 0, 0), tie = (sy: number, sz: number) => P.join(at(ring(x0 - 0.02, x1 + 0.02, 0, 0.0055, 0.001, { seg: 12 }), 0, sy * b * 0.78, sz * b * 0.78), at(P.screws(0, 1, 0.007), x1 + 0.018, sy * b * 0.78, sz * b * 0.78));
  const pieces: ModelPiece[] = [
    { id: "tube", name: `Cylinder tube, ${spec.bore ?? 80} mm bore`, mat: "brushedAlu", g: P.turn([[x0, r], [x0, r + 0.005], [x1, r + 0.005], [x1, r]], { from: 112, sweep: 282, seg: 56 }), away: [0, 0, 0] },
    { id: "rear", name: "Rear head", mat: "graphite", g: P.join(head(x0 - 0.018, 0.036), at(ring(0, 0.02, 0.005, 0.011, 0.001, { seg: 18 }), x0 - 0.018, b, 0, 0, 0, H)), away: [-0.13, 0, 0] },
    { id: "front", name: "Front head with wiper", mat: "graphite", g: P.join(P.turn([[x1, r * 0.46], [x1, b * 0.98], [x1 + 0.036, b * 0.98], [x1 + 0.036, r * 0.46]], { seg: 40 }), head(x1 + 0.018, 0.03), at(ring(0, 0.02, 0.005, 0.011, 0.001, { seg: 18 }), x1 + 0.018, b, 0, 0, 0, H)), away: [0.17, 0, 0] },
    { id: "rods", name: "Tie rods", mat: "steel", g: P.join(...[-1, 1].flatMap((a) => [-1, 1].map((c) => tie(a, c)))), away: [0, 0.16, 0] },
    { id: "piston", name: "Piston", mat: "brushedAlu", g: at(P.turn([[-0.02, 0], [-0.02, r - 0.003], [-0.012, r - 0.001], [-0.011, r - 0.006], [-0.002, r - 0.006], [-0.001, r - 0.001], [0.001, r - 0.001], [0.002, r - 0.006], [0.011, r - 0.006], [0.012, r - 0.001], [0.02, r - 0.003], [0.02, 0]], { seg: 44 }), x0 + 0.035), away: [0.02, 0.2, 0], slide: stroke },
    { id: "seals", name: "Piston seals", mat: "robotOrange", g: P.join(at(ring(-0.0108, -0.0022, r - 0.0062, r - 0.0002, 0.001, { seg: 44 }), x0 + 0.035), at(ring(0.0022, 0.0108, r - 0.0062, r - 0.0002, 0.001, { seg: 44 }), x0 + 0.035)), away: [0.02, 0.29, 0], slide: stroke },
    { id: "rod", name: "Piston rod", mat: "chrome", g: P.join(ring(x0 + 0.055, x1 + 0.075, 0, r * 0.45, 0.002, { seg: 32 }), at(box(0.04, r * 1.2, r * 0.9, 0.004), x1 + 0.09, 0, 0), at(ring(-r * 0.62, r * 0.62, 0, 0.012, 0.002, { seg: 20 }), x1 + 0.092, 0, 0, 0, H)), away: [0.2, 0.2, 0], slide: stroke },
    { id: "feet", name: "Mounting feet", mat: "castIron", g: P.join(...[x0 - 0.018, x1 + 0.018].map((x) => at(box(0.03, AXIS + y - b + 0.002, b * 2.1, 0.003), x, -(AXIS + y + b) / 2, 0))), away: [0, 0, 0] },
  ];
  for (const p of pieces) if (p.id !== "feet") p.pos = [0, y, 0];
  pieces[pieces.length - 1].pos = [0, 0, 0];
  return { len, out: [0, 0], ratio: 1, focus: [0.28, y + 0.03, 0], span: 0.8, pieces };
}

function valve(): Model {
  const len = 0.36, x = len / 2, y = -0.1;
  const coil = (s: number) => P.join(at(box(0.07, 0.056, 0.05, 0.006), x + s * 0.105, 0, 0), at(ring(0, 0.012, 0, 0.016, 0.002, { seg: 24 }), x + s * 0.14 - (s < 0 ? 0.012 : 0), 0, 0)), plug = (s: number) => P.join(at(box(0.034, 0.03, 0.03, 0.004), x + s * 0.105, 0.043, 0), at(ring(0, 0.018, 0.004, 0.009, 0.001, { seg: 16 }), x + s * 0.105, 0.045, 0.014, 0, -H));
  const P5 = [-0.036, -0.018, 0, 0.018, 0.036], pieces: ModelPiece[] = [
    { id: "body", name: "Valve body", mat: "brushedAlu", g: P.push([[-0.028, -0.03], [0.028, -0.03], [0.028, 0.03], [-0.028, 0.03]], x - 0.068, x + 0.068, 0.002, [P.circle(0.0125, 28)]), away: [0, 0, 0], housing: true },
    { id: "spool", name: "Spool", mat: "chrome", g: P.turn([[x - 0.066, 0], [x - 0.066, 0.0118], [x - 0.046, 0.0118], [x - 0.044, 0.006], [x - 0.02, 0.006], [x - 0.018, 0.0118], [x + 0.018, 0.0118], [x + 0.02, 0.006], [x + 0.044, 0.006], [x + 0.046, 0.0118], [x + 0.066, 0.0118], [x + 0.066, 0]], { seg: 32 }), away: [0, 0.11, 0], slide: 0.012, inside: true },
    { id: "coilA", name: "Solenoid A", mat: "plasticBlack", g: coil(-1), away: [-0.1, 0, 0] }, { id: "coilB", name: "Solenoid B", mat: "plasticBlack", g: coil(1), away: [0.1, 0, 0] },
    { id: "plugA", name: "Connector A", mat: "ledGreen", g: at(box(0.012, 0.003, 0.012, 0.001), x - 0.105, 0.0595, 0), away: [0, 0.06, 0] },
    { id: "plugs", name: "Connectors", mat: "graphite", g: P.join(plug(-1), plug(1)), away: [0, 0.06, 0] },
    { id: "plate", name: "Base plate with ports", mat: "steel", g: P.join(at(box(0.2, 0.028, 0.08, 0.004), x, -0.045, 0), ...P5.map((dx, i) => at(ring(0, 0.022, 0.0045, 0.009, 0.001, { seg: 16 }), x + dx * 1.7, -0.045, i % 2 ? -0.04 : 0.04, 0, i % 2 ? H : -H))), away: [0, -0.07, 0] },
    { id: "stand", name: "Bracket", mat: "castIron", g: at(box(0.12, AXIS + y - 0.059, 0.05, 0.004), x, -(AXIS + 0.159) / 2, 0), away: [0, 0, 0] },
  ];
  for (const p of pieces) if (p.id !== "stand") p.pos = [0, y, 0];
  return { len, out: [0, 0], ratio: 1, focus: [x, y, 0], span: 0.46, pieces };
}

function filter(): Model {
  const len = 0.26, x = len / 2, R = 0.058, top = 0.11, up = (g: THREE.BufferGeometry, y: number) => at(g, x, y, 0, 0, 0, H);       // built along the shaft, then stood up
  return { len, out: [0, 0], ratio: 1, focus: [x, -0.02, 0], span: 0.6, pieces: [
    { id: "head", name: "Filter head", mat: "castIron", g: P.join(up(P.turn([[0, 0], [0, R + 0.012], [0.004, R + 0.016], [0.028, R + 0.016], [0.045, R * 0.8], [0.05, R * 0.7], [0.05, 0]], { seg: 44 }), top), ...[-1, 1].map((s) => at(P.join(ring(0, 0.055, 0.014, 0.026, 0.002, { seg: 28 }), at(ring(0.045, 0.058, 0.014, 0.034, 0.002, { seg: 6 }), 0)), x + s * 0.055, top + 0.018, 0, 0, s < 0 ? Math.PI : 0))), away: [0, 0.16, 0] },
    { id: "bowl", name: "Bowl", mat: "smokedGlass", g: up(P.turn([[-0.235, 0], [-0.235, R * 0.6], [-0.228, R * 0.86], [-0.205, R + 0.004], [0, R + 0.004], [0, R], [-0.2, R], [-0.222, R * 0.8], [-0.228, R * 0.55], [-0.229, 0]], { seg: 48 }), top), away: [0, -0.02, 0.2], housing: true },
    { id: "paper", name: "Pleated cartridge", mat: "sheetWhite", g: up(P.pleats(R * 0.86, R * 0.6, -0.19, -0.02), top), away: [0, 0, 0] },
    { id: "ends", name: "End caps", mat: "robotOrange", g: P.join(up(ring(-0.198, -0.189, 0, R * 0.9, 0.002, { seg: 40 }), top), up(ring(-0.021, -0.012, 0.012, R * 0.9, 0.002, { seg: 40 }), top)), away: [0, 0, 0] },
    { id: "gauge", name: "Clogging gauge", mat: "ledGreen", g: at(ring(0, 0.004, 0, 0.013, 0.001, { seg: 28 }), x, top + 0.024, R + 0.03, 0, -H), away: [0, 0.16, 0.05] },
    { id: "dial", name: "Gauge body", mat: "brass", g: at(ring(-0.016, -0.0005, 0, 0.018, 0.002, { seg: 28 }), x, top + 0.024, R + 0.03, 0, -H), away: [0, 0.16, 0.05] },
    { id: "stand", name: "Bracket", mat: "paintBlue", g: P.join(at(box(0.07, AXIS + top + 0.02, 0.012, 0.003), x, (top + 0.02 - AXIS) / 2, -R - 0.03), at(box(0.07, 0.014, 0.03, 0.003), x, top + 0.02, -R - 0.02), at(box(0.12, 0.014, 0.1, 0.003), x, -AXIS + 0.007, -R - 0.01)), away: [0, 0, 0] },
  ] };
}

function screw(): Model {
  const len = 0.78, r = 0.02, block = (x: number) => P.join(at(ring(-0.018, 0.018, S * 0.8, 0.05, 0.002, { seg: 40 }), x), pedestal(x, 0.036, 0.085, 0.05)), n = 0.3;
  return { len, out: [0, 0], ratio: 1, focus: [0.36, 0, 0], span: 0.86, pieces: [
    { id: "thread", name: "Ball screw, 10 mm pitch", mat: "chrome", g: P.join(P.thread(r, 0.012, 0.07, 0.71, 0.0036), shaft(0, 0.07, r * 0.86), shaft(0.71, len, r * 0.86)), away: [0, 0, 0], spin: 1 },
    { id: "nut", name: "Ball nut", mat: "graphite", g: P.join(P.turn([[n - 0.05, r + 0.0015], [n - 0.05, 0.037], [n - 0.047, 0.04], [n + 0.026, 0.04], [n + 0.026, 0.066], [n + 0.03, 0.068], [n + 0.042, 0.068], [n + 0.045, 0.066], [n + 0.045, r + 0.0015]], { seg: 52 }), at(P.screws(0.054, 6, 0.005), n + 0.045)), away: [0, 0.14, 0], slide: 0.26, housing: true },
    { id: "tube", name: "Return tube with balls", mat: "steel", g: P.crease(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[n - 0.035, 0.03, 0.012], [n - 0.035, 0.05, 0.004], [n - 0.012, 0.055, 0], [n + 0.01, 0.05, -0.004], [n + 0.01, 0.03, -0.012]].map((p) => new THREE.Vector3(...(p as V3)))), 28, 0.0055, 10), 70), away: [0, 0.22, 0], slide: 0.26 },
    { id: "table", name: "Slide", mat: "brushedAlu", g: P.join(at(box(0.15, 0.02, 0.2, 0.004), n, 0.088, 0), at(box(0.05, 0.03, 0.1, 0.004), n + 0.036, 0.066, 0)), away: [0, 0.32, 0], slide: 0.26, housing: true },
    { id: "blockA", name: "Fixed bearing", mat: "paintBlue", g: block(0.045), away: [-0.1, 0, 0] }, { id: "blockB", name: "Floating bearing", mat: "paintBlue", g: block(0.735), away: [0.1, 0, 0] },
  ] };
}

/** Radial fan: the shaft comes through its bearing housing into the casing, the air comes in on the other side and leaves upwards. */
function fan(spec: DriveSpec): Model {
  const n = spec.vanes ?? 11, R = 0.138, r = R * 1.08, grow = 0.092, top = 0.262, x0 = 0.142, x1 = 0.258, xm = (x0 + x1) / 2, re = R * P.BLOWER.eye, len = 0.33, left = -r - (grow * 306) / 360, right = r * Math.sin((-36 * Math.PI) / 180);
  const rect = (z0: number, z1: number, h: number): P.P2[] => [[-z1, -h], [-z0, -h], [-z0, h], [-z1, h]], wall = (x: number, hole: number) => P.push(P.scroll(r, grow, top - 0.004, 0.013), x, x + 0.004, 0.0008, [P.circle(hole, 48)]);
  const foot = (x: number, s: number) => P.join(P.push([[-0.11, -AXIS], [0.11, -AXIS], [0.11, -AXIS + 0.012], [0.07, -0.165], [-0.07, -0.165], [-0.11, -AXIS + 0.012]], x, x + 0.006, 0.0012), at(box(0.034, 0.008, 0.22, 0.002), x + 0.003 + s * 0.017, -AXIS + 0.004, 0), ...[-0.085, 0.085].map((z) => at(P.screws(0, 1, 0.0055), x + 0.003 + s * 0.019, -AXIS + 0.008, z, 0, 0, H)));
  const bell = Array.from({ length: 10 }, (_, i): P.P2 => { const f = i / 9; return [0.246 + (x1 + 0.038 - 0.246) * f, re - 0.004 + 0.03 * (1 - Math.sqrt(1 - (f * 0.985) ** 2))]; }), rim = bell[9][1];
  return { len, out: [0, 0], ratio: 1, focus: [0.19, 0, -0.02], span: 0.88, dir: [1, 0.42, 0.92], pieces: [
    { id: "shaft", name: "Fan shaft", mat: "steel", g: shaft(0, x0 + 0.05), away: [0, 0, 0], spin: 1 },
    { id: "bearing", name: "Bearing housing", mat: "castIron", g: P.join(P.turn([[0.014, S * 1.15], [0.014, 0.05], [0.017, 0.053], [0.034, 0.053], [0.038, 0.047], [0.092, 0.047], [0.096, 0.053], [0.113, 0.053], [0.116, 0.05], [0.116, S * 1.15]], { seg: 48 }), at(P.screws(0.042, 6, 0.0045).rotateY(Math.PI), 0.014), pedestal(0.065, 0.07, 0.095, 0.05)), away: [-0.13, 0, 0] },
    { id: "back", name: "Rear side wall", mat: "paintBlue", g: P.join(wall(x0 - 0.004, 0.04), foot(x0 - 0.01, -1)), away: [0, 0, 0], housing: true },
    { id: "casing", name: "Spiral casing", mat: "paintBlue", g: P.join(P.scrollSheet(r, grow, top, x0, x1), at(P.push(rect(left - 0.03, right + 0.034, (x1 - x0) / 2 + 0.03), 0, 0.008, 0.001, [rect(left, right, (x1 - x0) / 2)]), xm, top - 0.004, 0, 0, 0, H), ...[left - 0.017, (left + right) / 2, right + 0.019].flatMap((z) => [-1, 1].map((s) => at(P.screws(0, 1, 0.0048), xm + s * ((x1 - x0) / 2 + 0.017), top + 0.004, z, 0, 0, H)))), away: [0, 0, 0], housing: true },
    { id: "wheel", name: `Fan wheel, ${n} blades`, mat: "brushedAlu", g: at(P.blower(R, 0.09, n, S), x0 + 0.01), away: [0.22, 0, 0], spin: 1 },
    { id: "front", name: "Front side wall", mat: "paintBlue", g: P.join(wall(x1, re + 0.006), foot(x1 + 0.004, 1), ...Array.from({ length: 9 }, (_, i) => { const a = -20 + i * 34, q = r + (grow * (a + 36)) / 360 + 0.0068; return P.screws(q, 1, 0.0038, x1 + 0.004, a); })), away: [0.36, 0, 0], housing: true },
    { id: "cone", name: "Inlet cone", mat: "steel", g: P.join(P.turn([...bell.map(([x, q]): P.P2 => [x, q + 0.0025]), ...[...bell].reverse()], { seg: 64 }), ring(x1 + 0.004, x1 + 0.0075, re + 0.002, 0.108, 0.001, { seg: 56 }), at(P.screws(0.1, 8, 0.0042), x1 + 0.0075)), away: [0.46, 0, 0] },
    { id: "guard", name: "Inlet guard", mat: "safetyYellow", g: P.join(...[0.26, 0.52, 0.77, 1.01].map((f) => P.crease(at(new THREE.TorusGeometry(rim * f, 0.0021, 6, 44), x1 + 0.038, 0, 0, 0, H), 70)), ...[0, 1, 2].map((i) => P.crease(at(new THREE.CylinderGeometry(0.0021, 0.0021, rim * 2.02, 6), x1 + 0.041, 0, 0, (i * Math.PI) / 3), 70))), away: [0.56, 0, 0] },
  ] };
}

/** Disc brake that holds without current: the springs press the pads on the disc, the magnet pulls them off. */
function brake(): Model {
  const len = 0.32, m = 0.125, t = 0.013, R = 0.165, q = 0.147, x0 = 0.19, x1 = 0.285, open = { from: 124, sweep: 246, seg: 52 };
  const sector = (half: number, r0: number, r1: number, mid = 90, n = 12): P.P2[] => { const a = ((mid - half) * Math.PI) / 180, b = ((mid + half) * Math.PI) / 180; return [...P.arc(0, 0, r1, a, b, n), ...P.arc(0, 0, r0, b, a, n)]; };
  const cheek = (x: number) => P.push(sector(29, 0.098, 0.204), x, x + 0.032, 0.004), cone = (x: number, h: number) => P.turn(h > 0 ? [[x, 0.0125], [x + h, 0.034], [x + h + 0.0024, 0.034], [x + 0.0024, 0.0125]] : [[x - h, 0.0125], [x, 0.034], [x + 0.0024, 0.034], [x - h + 0.0024, 0.0125]], { seg: 40 });
  return { len, out: [0, 0], ratio: 1, focus: [0.15, -0.02, 0], span: 0.76, dir: [1, 0.5, 0.95], pieces: [
    { id: "shaft", name: "Shaft", mat: "steel", g: shaft(0, len), away: [0, 0, 0], spin: 1 },
    { id: "disc", name: "Brake disc, ventilated", mat: "sheetGrey", g: P.join(...[m - t, m + t - 0.008].map((x) => ring(x, x + 0.008, 0.088, R, 0.0012, { seg: 72 })), ring(m - 0.005, m + 0.005, 0.05, 0.091, 0.001, { seg: 56 }), ...Array.from({ length: 36 }, (_, i) => at(new THREE.BoxGeometry(2 * t - 0.015, 0.066, 0.005).translate(m, 0.126, 0), 0, 0, 0, (i / 36) * TAU))), away: [0, 0, 0], spin: 1 },
    { id: "hub", name: "Hub", mat: "graphite", g: P.join(P.turn([[m + 0.005, S], [m + 0.005, 0.078], [m + 0.007, 0.08], [m + 0.015, 0.08], [m + 0.017, 0.078], [m + 0.017, 0.054], [m + 0.022, 0.049], [m + 0.062, 0.049], [m + 0.066, 0.045], [m + 0.066, S]], { seg: 56 }), P.screws(0.066, 8, 0.0058, m + 0.017), ring(m - 0.026, m - 0.005, S, 0.046, 0.002, { seg: 48 })), away: [0.11, 0, 0], spin: 1 },
    { id: "stand", name: "Stand", mat: "castIron", g: P.join(P.push([[-0.125, -AXIS], [0.125, -AXIS], [0.125, -AXIS + 0.016], [0.098, -0.2], ...P.arc(0, 0, 0.204, 1.07, Math.PI - 1.07, 12), [-0.098, -0.2], [-0.125, -AXIS + 0.016]], 0.042, 0.06, 0.0025, [P.circle(0.056, 40)]), at(box(0.1, 0.016, 0.25, 0.004), 0.05, -AXIS + 0.008, 0), ...[-0.08, 0.08].flatMap((z) => [at(P.push([[0, 0], [0.038, 0], [0.006, 0.12], [0, 0.12]], -0.004, 0.004, 0.0012), 0.0595, -AXIS + 0.015, z, 0, H), at(P.screws(0, 1, 0.007), 0.022, -AXIS + 0.016, z * 1.25, 0, 0, H), at(P.screws(0, 1, 0.007), 0.084, -AXIS + 0.016, z * 1.32, 0, 0, H)])), away: [-0.13, 0, 0] },
    { id: "fixed", name: "Calliper, fixed half", mat: "paintBlue", g: P.join(cheek(0.06), ...[66, 114].map((a) => P.push(sector(6, R + 0.007, 0.204, a, 5), 0.088, 0.158, 0.003))), away: [-0.09, 0, 0], housing: true },
    { id: "loose", name: "Calliper, moving half", mat: "paintBlue", g: P.join(cheek(0.158), ...[-24, 24, -16, 16].map((a) => P.screws(Math.abs(a) > 20 ? 0.188 : 0.111, 1, 0.0066, 0.19, a))), away: [0.16, 0, 0], housing: true },
    { id: "padA", name: "Pad, fixed side", mat: "rubber", g: P.push(sector(20, 0.096, 0.16), 0, 0.0122, 0.001), pos: [m - t - 0.0127, 0, 0], away: [-0.05, 0.18, 0] },          // from their plate towards the disc: worn pads get thinner there
    { id: "padB", name: "Pad, spring side", mat: "rubber", g: P.push(sector(20, 0.096, 0.16), -0.0122, 0, 0.001), pos: [m + t + 0.0127, 0, 0], away: [0.05, 0.18, 0] },
    { id: "backA", name: "Backing plate, fixed side", mat: "sheetWhite", g: P.push(sector(22.5, 0.093, 0.169), -0.006, 0, 0.001), pos: [m - t - 0.0127, 0, 0], away: [-0.06, 0.18, 0] },
    { id: "backB", name: "Backing plate, spring side", mat: "sheetWhite", g: P.push(sector(22.5, 0.093, 0.169), 0, 0.006, 0.001), pos: [m + t + 0.0127, 0, 0], away: [0.06, 0.18, 0] },
    { id: "rod", name: "Pull rod with armature", mat: "steel", g: at(P.join(ring(m + t + 0.0187, x1 + 0.012, 0, 0.0095, 0.001, { seg: 24 }), ring(x1 - 0.054, x1 - 0.047, 0.0095, 0.038, 0.001, { seg: 40 }), P.screws(0, 1, 0.013, x1)), 0, q), away: [0.19, 0, 0] },
    { id: "springs", name: "Six disc springs", mat: "robotOrange", g: at(P.join(...[0, 1, 2, 3, 4, 5].map((i) => cone(x0 + 0.002 + i * 0.0062, i % 2 ? -0.0036 : 0.0036))), 0, q), away: [0.34, 0, 0] },
    { id: "coil", name: "Magnet coil", mat: "copper", g: at(ring(x1 - 0.044, x1 - 0.011, 0.012, 0.037, 0.004, { seg: 48 }), 0, q), away: [0.36, 0, 0] },
    { id: "pot", name: "Magnet housing", mat: "graphite", g: at(P.join(P.turn([[x0, 0.041], [x0, 0.045], [x0 + 0.003, 0.048], [x1 - 0.003, 0.048], [x1, 0.045], [x1, 0.0125], [x1 - 0.008, 0.0125], [x1 - 0.008, 0.041]], open), ...[0.02, 0.034, 0.048, 0.062, 0.076].map((d) => ring(x0 + d, x0 + d + 0.004, 0.047, 0.0535, 0.001, open))), 0, q), away: [0.47, 0, 0], housing: true },
  ] };
}

/** Teeth of a chain drive as they are drawn: a wheel with fewer than 15 has no room for the shaft, one with more than 33 none on the table. */
export const chainTeeth = (s: DriveSpec) => (s.teeth ?? [17, 25]).slice(0, 2).map((z, i) => Math.max(15, Math.min(i ? 33 : 23, z)));
/** Chain drive after ISO 606, chain 16B. The small wheel pulls the lower strand, the upper one hangs loose and gets the oil. */
function chain(spec: DriveSpec): Model {
  const [z1, z2] = chainTeeth(spec), [real1, real2] = spec.teeth ?? [z1, z2], c = P.rollerChain(z1, z2), { dist } = P.chainDrive(z1, z2), R1 = P.pitchRadius(z1), R2 = P.pitchRadius(z2), len = 0.17, x = len / 2, deg = Math.PI / 180;
  const hull = (o: number): P.P2[] => P.beltPath(R1 + o, R2 + o, dist, 0, 20).map((p) => [-p.z, p.y]), zo = dist * 0.36, yo = R1 + (R2 - R1) * 0.36 + 0.052, leg = (z: number, y: number) => at(P.push([[-0.016, 0], [0.016, 0], [0.016, AXIS + y], [-0.016, AXIS + y]], -0.002, 0.002, 0.0006), x - 0.034, -AXIS, z);
  return { len, out: [0, dist], ratio: z1 / z2, focus: [x, 0.01, dist / 2], span: 0.7, dir: [1, 0.36, 0.42], pieces: [
    { id: "small", name: `Drive sprocket, ${real1} teeth`, mat: "castIron", g: P.join(at(P.sprocket(z1, S), x), shaft(0, x + 0.045)), away: [0.05, 0, 0], spin: 1 },
    { id: "big", name: `Driven sprocket, ${real2} teeth`, mat: "castIron", g: P.join(P.sprocket(z2, S, Math.PI), shaft(-0.075, len - x)), pos: [x, 0, dist], away: [0.05, 0, 0], spin: z1 / z2 },
    { id: "chain", name: "Roller chain 16B", mat: "brushedAlu", g: c.g, pos: [x, 0, 0], away: [0.2, 0, 0], run: c.lay },
    { id: "stand", name: "Tension slide", mat: "paintBlue", g: P.join(at(pedestal(x - 0.068, 0.03, 0.07, 0.045), 0, 0, dist), at(ring(-0.016, 0.016, S, 0.05, 0.002, { seg: 32 }), x - 0.068, 0, dist), at(box(0.09, 0.02, 0.22), x - 0.05, -AXIS + 0.01, dist)), away: [-0.22, 0, 0] },
    { id: "guard", name: "Chain guard", mat: "safetyYellow", g: P.join(P.push(hull(0.0385), x - 0.036, x + 0.014, 0, [hull(0.036).reverse()]), ...[-0.036, 0.0125].map((d) => P.push(hull(0.0405), x + d, x + d + 0.0015, 0, [hull(0.0355).reverse()])), leg(-0.02, -R1 - 0.036), leg(dist + 0.03, -R2 - 0.034), ...[-0.02, dist + 0.03].map((z) => at(box(0.05, 0.008, 0.05, 0.002), x - 0.03, -AXIS + 0.004, z))), away: [-0.1, 0, 0], housing: true },
    { id: "oiler", name: "Drip oiler", mat: "steel", g: at(P.join(...[0, 0.053].map((y) => at(ring(0, 0.007, 0, 0.0235, 0.0012, { seg: 32 }), 0, y, 0, 0, 0, H)), at(P.screws(0, 1, 0.007), 0, 0.06, 0, 0, 0, H), at(P.push(P.circle(0.0105, 6), -0.0135, 0, 0.001), 0, 0, 0, 0, 0, H), ...[40, 160, 280].map((a) => at(new THREE.CylinderGeometry(0.0016, 0.0016, 0.05, 8), 0.0205 * Math.cos(a * deg), 0.03, 0.0205 * Math.sin(a * deg))), P.pipe(P.bent([[0, -0.01, 0], [0, -0.026, 0], [0, -0.042, -0.009]], 0.012), 0.0022, 0.0038, { around: 12 })), x - 0.01, yo, zo), away: [-0.1, 0.12, 0] },
    { id: "oil", name: "Oil in the drip oiler", mat: "robotYellow", g: at(ring(0, 0.043, 0, 0.0188, 0.001, { seg: 32 }), 0, 0, 0, 0, 0, H), pos: [x - 0.01, yo + 0.0075, zo], away: [-0.1, 0.12, 0], liquid: true },
  ] };
}

/** Parallel gripper: two pistons in one bore push the jaws towards each other along a T-shaped guide. The bore is open in front. */
function gripper(spec: DriveSpec): Model {
  const rb = Math.max(0.016, Math.min(0.03, (spec.bore ?? 50) / 2000)), len = 0.44, c = len / 2, y0 = -0.092, half = 0.046, k = 0.004, top = y0 + half, reach = 0.108, stroke = 0.036, a = Math.PI - Math.asin(0.66);       // reach: from the middle to an open jaw, stroke: how far it closes
  const across = (pts: P.P2[], s: number, z: number, bevel = 0.0015) => at(P.push(pts.map(([p, y]): P.P2 => [s * p, y]), -z, z, bevel), 0, 0, 0, 0, H);       // outline in the plane of the jaws, p counted towards the middle: s = -1 for the left jaw, 1 for the right one
  const cover = (s: number) => P.join(P.push([[half, -half + k], [half, half - k], [half - k, half], [-half + k, half], [-half, half - k], [-half, -half + k], [-half + k, -half], [half - k, -half]], c + s * 0.148 - 0.0115, c + s * 0.148 + 0.0115, 0.002), ...[-1, 1].flatMap((sy) => [-1, 1].map((sz) => at(s > 0 ? P.screws(0, 1, 0.005) : P.screws(0, 1, 0.005).rotateY(Math.PI), c + s * 0.1595, sy * 0.034, sz * 0.034))));
  const jaw = (s: number) => P.join(P.push([[0.0155, 0.0085], [0.036, 0.0085], [0.036, 0.042], [0.032, 0.046], [-0.032, 0.046], [-0.036, 0.042], [-0.036, 0.0085], [-0.0155, 0.0085], [-0.0155, 0.0135], [-0.0252, 0.0135], [-0.0252, 0.0268], [0.0252, 0.0268], [0.0252, 0.0135], [0.0155, 0.0135]], -0.0375, 0.0375, 0.0015), across([[-0.034, 0.045], [0.034, 0.045], [0.034, 0.052], [0.028, 0.058], [0.028, 0.113], [0.011, 0.113], [0.003, 0.107], [-0.03, 0.058], [-0.034, 0.052]], s, 0.023), ...[-0.012, 0.012].map((z) => at(P.screws(0, 1, 0.0042), -s * 0.002, 0.096, z, 0, s > 0 ? 0 : Math.PI)));
  const pad = (s: number) => across([[0.028, 0.06], [0.0358, 0.06], ...Array.from({ length: 8 }, (_, i): P.P2[] => [[0.038, 0.0612 + i * 0.006], [0.038, 0.0644 + i * 0.006], [0.0358, 0.066 + i * 0.006]]).flat(), [0.028, 0.108]], s, 0.021, 0.0006);
  const piston = (s: number) => P.join(P.turn([[-0.02, 0], [-0.02, rb - 0.003], [-0.018, rb - 0.0008], [-0.006, rb - 0.0008], [-0.0055, rb - 0.005], [0.0055, rb - 0.005], [0.006, rb - 0.0008], [0.018, rb - 0.0008], [0.02, rb - 0.003], [0.02, 0]], { seg: 40 }), at(new THREE.CylinderGeometry(0.0085, 0.0085, half + 0.014, 18), -s * 0.004, half / 2 + 0.007, 0));
  const fit = (s: number) => at(P.join(P.push(P.circle(0.0095, 6), 0, 0.009, 0.001), ring(0.009, 0.02, 0.005, 0.0078, 0.001, { seg: 20 })), c + s * 0.148, y0, half, 0, -H), air = (s: number) => P.pipe(P.bent([[c + s * 0.148, y0, half + 0.012], [c + s * 0.148, y0, half + 0.052], [c + s * 0.148, -AXIS + 0.004, half + 0.052]], 0.03), 0, 0.0052, { around: 12, up: [1, 0, 0] });
  const pieces: ModelPiece[] = [
    { id: "body", name: `Cylinder body, ${spec.bore ?? 50} mm bore`, mat: "brushedAlu", g: P.push([[half, -half + k], [half, half - k], [half - k, half], [-half + k, half], [-half, half - k], [-half, rb * 0.66], ...P.arc(0, 0, rb, a, -a, 32), [-half, -rb * 0.66], [-half, -half + k], [-half + k, -half], [half - k, -half]], c - 0.136, c + 0.136, 0.0015), pos: [0, y0, 0], away: [0, 0, 0], housing: true },
    { id: "coverA", name: "Left cover", mat: "graphite", g: cover(-1), pos: [0, y0, 0], away: [-0.09, 0, 0] }, { id: "coverB", name: "Right cover", mat: "graphite", g: cover(1), pos: [0, y0, 0], away: [0.09, 0, 0] },
    { id: "pistonA", name: "Left piston", mat: "sheetGrey", g: piston(-1), pos: [c - reach, y0, 0], away: [0, 0, 0.15], slide: stroke }, { id: "pistonB", name: "Right piston", mat: "sheetGrey", g: piston(1), pos: [c + reach, y0, 0], away: [0, 0, 0.15], slide: -stroke },
    { id: "sealA", name: "Piston seal, left", mat: "robotOrange", g: ring(-0.0053, 0.0053, rb - 0.0052, rb - 0.0003, 0.001, { seg: 40 }), pos: [c - reach, y0, 0], away: [0.04, 0, 0.15], slide: stroke }, { id: "sealB", name: "Piston seal, right", mat: "robotOrange", g: ring(-0.0053, 0.0053, rb - 0.0052, rb - 0.0003, 0.001, { seg: 40 }), pos: [c + reach, y0, 0], away: [-0.04, 0, 0.15], slide: -stroke },
    { id: "guide", name: "Parallel guide", mat: "sheetGrey", g: P.push([[-0.034, 0], [0.034, 0], [0.034, 0.004], [0.032, 0.006], [0.014, 0.006], [0.014, 0.0145], [0.024, 0.0145], [0.024, 0.0245], [0.0225, 0.026], [-0.0225, 0.026], [-0.024, 0.0245], [-0.024, 0.0145], [-0.014, 0.0145], [-0.014, 0.006], [-0.032, 0.006], [-0.034, 0.004]], c - 0.152, c + 0.152, 0.001), pos: [0, top, 0], away: [0, 0.07, 0] },
    { id: "jawA", name: "Left jaw", mat: "paintBlue", g: jaw(-1), pos: [c - reach, top, 0], away: [-0.07, 0.15, 0], slide: stroke }, { id: "jawB", name: "Right jaw", mat: "paintBlue", g: jaw(1), pos: [c + reach, top, 0], away: [0.07, 0.15, 0], slide: -stroke },
    { id: "padA", name: "Left pad", mat: "rubber", g: pad(-1), pos: [c - reach, top, 0], away: [-0.025, 0.15, 0], slide: stroke }, { id: "padB", name: "Right pad", mat: "rubber", g: pad(1), pos: [c + reach, top, 0], away: [0.025, 0.15, 0], slide: -stroke },
    { id: "rest", name: "Rest for the part", mat: "castIron", g: across([[-0.03, 0.0262], [0.03, 0.0262], [0.03, 0.062], [0.026, 0.0609], [0, 0.0349], [-0.026, 0.0609], [-0.03, 0.062]], 1, 0.02), pos: [c, top, 0], away: [0, 0.12, 0] },
    { id: "part", name: "Part that is gripped", mat: "brushedAlu", g: at(ring(-0.03, 0.03, 0.019, 0.034, 0.002, { seg: 52 }), 0, 0, 0, 0, H), pos: [c, top + 0.083, 0], away: [0, 0.22, 0] },
    { id: "fittings", name: "Air fittings", mat: "brass", g: P.join(fit(-1), fit(1)), away: [0, 0, 0.07] },
    { id: "hoses", name: "Air hoses", mat: "plasticBlack", g: P.join(air(-1), air(1), ...[-1, 1].map((s) => at(ring(0, 0.012, 0.004, 0.012, 0.001, { seg: 20 }), c + s * 0.148, -AXIS, half + 0.052, 0, 0, H))), away: [0, 0, 0.11] },
    { id: "stand", name: "Robot flange", mat: "castIron", g: at(P.join(P.turn([[0, 0], [0, 0.079], [0.002, 0.081], [0.012, 0.081], [0.014, 0.079], [0.0145, 0.05], [0.022, 0.042], [0.1, 0.042], [0.106, 0.048], [0.108, 0.06], [0.11, 0.062], [0.13, 0.062], [0.132, 0.06], [0.132, 0]], { seg: 52 }), at(P.screws(0.066, 6, 0.0055), 0.014)), c, -AXIS, 0, 0, 0, H), away: [0, 0, 0] },
  ];
  return { len, out: [0, 0], ratio: 1, focus: [c, -0.095, 0], span: 0.58, pieces };
}

/** Flow heater: six bent elements on a flange in a pipe that is cut open. Two elements belong to each of the three phases. */
function heater(spec: DriveSpec): Model {
  const len = 0.64, y0 = -0.05, R = 0.078, r = 0.072, x0 = 0.122, zs = [0.0465, 0.0279, 0.0093, -0.0093, -0.0279, -0.0465], high = (z: number) => Math.sqrt(0.0595 ** 2 - z * z), power = spec.kW ?? 18, open = { from: 118, sweep: 272, seg: 64 };
  const loop = (z: number) => { const h = high(z), x1 = 0.548 - (0.0595 - h) * 0.6; return P.pipe(P.bent([[x0 - 0.024, h, z], [x1, h, z], [x1, -h, z], [x0 - 0.024, -h, z]], h * 0.999, 9), 0, 0.0056, { around: 14 }); }, phase = (i: number) => P.join(loop(zs[i * 2]), loop(zs[i * 2 + 1]));
  const stud = (y: number, z: number) => P.join(at(ring(0.056, 0.092, 0, 0.0028, 0.0005, { seg: 10 }), 0, y, z), at(P.screws(0, 1, 0.0056).rotateY(Math.PI), 0.074, y, z)), strap = (a: [number, number], b: [number, number]) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return at(P.push([[-0.0045, -0.0055], [0.0045, -0.0055], [0.0045, l + 0.0055], [-0.0045, l + 0.0055]], 0.0745, 0.0772, 0.0004), 0, a[0], a[1], Math.atan2(b[1] - a[1], b[0] - a[0])); };
  const nozzle = (x: number) => at(P.join(P.turn([[0.068, 0.02], [0.068, 0.0255], [0.118, 0.0255], [0.12, 0.028], [0.12, 0.046], [0.1215, 0.0475], [0.1305, 0.0475], [0.132, 0.046], [0.132, 0.02]], { seg: 36 }), at(P.screws(0.0375, 4, 0.0048, 0, 45), 0.132)), x, 0, 0, 0, 0, H), saddle = (x: number) => P.push([[-0.09, -AXIS], [0.09, -AXIS], [0.09, -AXIS + 0.014], ...P.arc(0, y0, R + 0.0005, -0.36, -Math.PI + 0.36, 16), [-0.09, -AXIS + 0.014]], x - 0.015, x + 0.015, 0.002);
  const pieces: ModelPiece[] = [
    { id: "vessel", name: "Pipe with two nozzles", mat: "paintBlue", g: P.join(ring(0.126, 0.146, r, 0.108, 0.002, { seg: 60 }), P.turn([[0.146, r], [0.146, R], [0.185, R], [0.185, r]], { seg: 60 }), P.turn([[0.185, r], [0.185, R], [0.505, R], [0.505, r]], open), P.turn([[0.505, r], [0.505, R], [0.56, R], [0.5735, R * 0.976], [0.586, R * 0.905], [0.5965, R * 0.79], [0.6045, R * 0.63], [0.61, R * 0.43], [0.613, R * 0.2], [0.6135, 0], [0.604, 0], [0.598, r * 0.5], [0.588, r * 0.8], [0.565, r]], { seg: 60 }), nozzle(0.225), nozzle(0.5)), away: [0.47, 0, 0], housing: true },
    { id: "loopA", name: `Elements of phase 1, ${Math.round(power / 3)} kW`, mat: "brushedAlu", g: phase(0), away: [0, 0, 0] }, { id: "loopB", name: "Elements of phase 2", mat: "brushedAlu", g: phase(1), away: [0, 0, 0] }, { id: "loopC", name: "Elements of phase 3", mat: "brushedAlu", g: phase(2), away: [0, 0, 0] },
    { id: "plates", name: "Support plates", mat: "sheetGrey", g: P.join(...[0.265, 0.405].map((x) => P.push(P.circle(0.0675, 48), x, x + 0.003, 0.0005))), away: [0, 0, 0] },
    { id: "probe", name: "Temperature probe", mat: "brass", g: P.join(ring(0.07, 0.35, 0, 0.0036, 0.001, { seg: 14 }), P.push(P.circle(0.009, 6), 0.084, 0.1, 0.001)), away: [0, 0, 0] },
    { id: "flange", name: "Element flange", mat: "sheetGrey", g: P.join(ring(0.1, 0.122, 0, 0.108, 0.002, { seg: 60 }), at(P.screws(0.095, 8, 0.0072, 0, 22.5).rotateY(Math.PI), 0.1), ring(0.122, 0.126, 0.066, 0.086, 0.0005, { seg: 48 })), away: [0, 0, 0] },
    { id: "ceramic", name: "Ceramic insulators", mat: "sheetWhite", g: P.join(...zs.flatMap((z) => [-1, 1].map((s) => at(ring(0.083, 0.1, 0, 0.0074, 0.0012, { seg: 18 }), 0, s * high(z), z)))), away: [0, 0, 0], inside: true },
    { id: "bridges", name: "Terminals with copper bridges", mat: "copper", g: P.join(...zs.flatMap((z, i) => [...i < 2 ? [] : [stud(high(z), z)], stud(-high(z), z)]), strap([high(zs[2]), zs[2]], [high(zs[3]), zs[3]]), strap([high(zs[4]), zs[4]], [high(zs[5]), zs[5]]), ...zs.slice(1).map((z, i) => strap([-high(zs[i]), zs[i]], [-high(z), z]))), away: [-0.05, 0, 0], inside: true },
    { id: "loose", name: "Terminal of phase 1", mat: "copper", g: P.join(stud(high(zs[0]), zs[0]), stud(high(zs[1]), zs[1]), strap([high(zs[0]), zs[0]], [high(zs[1]), zs[1]])), away: [-0.05, 0, 0], inside: true },
    { id: "box", name: "Terminal box", mat: "graphite", g: P.join(P.turn([[0.022, 0.0765], [0.022, 0.082], [0.094, 0.082], [0.094, 0.086], [0.1, 0.086], [0.1, 0.0765]], { seg: 52 }), at(P.join(P.push(P.circle(0.017, 6), 0.078, 0.092, 0.0015), ring(0.092, 0.106, 0.008, 0.0145, 0.002, { seg: 24 })), 0.058, 0, 0, 0, 0, -H)), away: [-0.13, 0, 0], housing: true },
    { id: "lid", name: "Lid", mat: "graphite", g: P.join(P.turn([[0.006, 0], [0.006, 0.074], [0.01, 0.082], [0.012, 0.0845], [0.022, 0.0845], [0.022, 0]], { seg: 52 }), at(P.screws(0.066, 4, 0.0045, 0, 45).rotateY(Math.PI), 0.0065)), away: [-0.2, 0, 0], housing: true },
    { id: "cable", name: "Supply cable", mat: "rubber", g: P.pipe(P.bent([[0.058, -0.096, 0], [0.058, -0.185, 0], [0.058, -0.2145, -0.12]], 0.022), 0, 0.0085, { around: 16 }), away: [-0.13, 0, 0] },
    { id: "saddles", name: "Two saddles", mat: "castIron", g: P.join(...[0.2, 0.52].map((x) => P.join(saddle(x), ...[-0.078, 0.078].map((z) => at(P.screws(0, 1, 0.0055), x, -AXIS + 0.014, z, 0, 0, H))))), away: [0.47, 0, 0] },
  ];
  for (const p of pieces) if (p.id !== "saddles") p.pos = [0, y0, 0];
  return { len, out: [0, 0], ratio: 1, focus: [0.32, -0.06, 0], span: 0.68, pieces };
}

/** High-pressure hose in an arch from one block to the other. In the middle it is cut open step by step: rubber cover, two layers of
 *  wire, inner tube, oil. The walls are thicker than in reality, so that the layers can be told apart. */
function hose(spec: DriveSpec): Model {
  const ri = Math.max(0.008, Math.min(0.016, (spec.bore ?? 25) / 2000)), [rt, rw, ro] = [ri + 0.0045, ri + 0.0068, ri + 0.0135], R = 0.17, cx = 0.25, cy = -0.03, foot = -0.105, len = 0.56, deg = Math.PI / 180;
  const on = (a: number): V3 => [cx + R * Math.cos(a * deg), cy + R * Math.sin(a * deg), 0], part = (a: number, b: number): V3[] => { const n = Math.max(1, Math.round((a - b) / 5)); return Array.from({ length: n + 1 }, (_, i) => on(a - ((a - b) * i) / n)); }, left: V3 = [cx - R, foot, 0], right: V3 = [cx + R, foot, 0], open = { from: 72, sweep: 186 };       // open: the half that stays behind the window
  const layer = (r0: number, r1: number, a: number, around = 24) => P.join(P.pipe([left, ...part(180, 90 + a)], r0, r1, { around }), P.pipe(part(90 + a, 90 - a), r0, r1, { around, ...open }), P.pipe([...part(90 - a, 0), right], r0, r1, { around }));
  // the wire lies at 54.7 degrees to the hose, the angle at which pressure makes it neither longer nor thicker; it is only made where one sees it
  const wires = [[42, 24], [-24, -42]].flatMap(([a, b]) => [-1, 1].flatMap((s) => Array.from({ length: 18 }, (_, k) => {
    const r = rw + (s > 0 ? 0.0011 : -0.0006), turn = (s * Math.tan(54.7 * deg)) / r, long = R * (a - b) * deg, way: V3[] = [], n = 13;
    for (let i = 0; i <= n; i++) { const w = (k / 18) * TAU + (turn * long * i) / n, rel = ((w * 180) / Math.PI + 720) % 360; if (rel > 88 && rel < 246) { if (way.length > 1) break; way.length = 0; continue; } const f = (90 + a - ((a - b) * i) / n) * deg, q = R - r * Math.sin(w); way.push([cx + q * Math.cos(f), cy + q * Math.sin(f), r * Math.cos(w)]); }
    return way.length > 1 ? [P.pipe(way, 0, 0.00125, { around: 4, soft: 80 })] : [];
  }).flat()));
  const up = (x: number, ...g: THREE.BufferGeometry[]) => at(P.join(...g), x, 0, 0, 0, 0, H), hex = (r: number, x0: number, x1: number) => P.push(P.circle(r, 6), x0, x1, 0.0018), crimp = Array.from({ length: 48 }, (_, i): P.P2 => { const a = (i / 48) * TAU, q = ro + 0.0052 - 0.0021 * Math.abs(Math.cos(a * 4)) ** 6; return [q * Math.cos(a), q * Math.sin(a)]; });       // eight marks of the press
  const block = (x0: number, x1: number, half: number) => P.join(P.push([[-half, -AXIS + 0.006], [-half + 0.006, -AXIS], [half - 0.006, -AXIS], [half, -AXIS + 0.006], [half, -0.172], [half - 0.006, -0.166], [-half + 0.006, -0.166], [-half, -0.172]], x0, x1, 0.002, [P.circle(0.011, 24, 0.022, -0.236), P.circle(0.011, 24, -0.022, -0.236)]), ...[-1, 1].flatMap((s) => [x0 + 0.012, x1 - 0.012].map((x) => at(P.screws(0, 1, 0.0058), x, -0.166, s * (half - 0.012), 0, 0, H))), ...[0.35, 0.65].map((f) => at(P.screws(0, 1, 0.0085), x0 + (x1 - x0) * f, -0.206, half, 0, -H)));
  return { len, out: [0, 0], ratio: 1, focus: [cx + 0.02, -0.055, 0], span: 0.7, pieces: [
    { id: "cover", name: "Rubber cover", mat: "rubber", g: layer(rw + 0.0022, ro, 42, 28), away: [0, 0.21, 0] },
    { id: "wire", name: "Wire in two layers", mat: "chrome", g: P.join(layer(rt, rw - 0.0008, 24, 20), ...wires), away: [0, 0.135, 0] },
    { id: "tube", name: `Inner tube, ${spec.bore ?? 25} mm bore`, mat: "sheetGrey", g: layer(ri, rt, 11, 20), away: [0, 0.065, 0] },
    { id: "oil", name: "Oil", mat: "robotYellow", g: P.pipe(part(104, 76), 0, ri * 0.97, { around: 20 }), away: [0, 0.065, 0], liquid: true },
    { id: "ends", name: "Crimped ends", mat: "brushedAlu", g: P.join(...[left[0], right[0]].map((x) => up(x, ring(-0.121, -0.114, 0, ro + 0.0045, 0.0015, { seg: 40 }), P.push(crimp, -0.114, -0.066, 0.0012), ring(-0.066, -0.0595, ro - 0.001, ro + 0.0045, 0.0018, { seg: 40 })))), away: [0, 0.03, 0] },
    { id: "nuts", name: "Union nuts", mat: "steel", g: P.join(...[left[0], right[0]].map((x) => up(x, hex(ro + 0.0065, -0.149, -0.1235), ring(-0.1235, -0.121, 0, ro + 0.001, 0.001, { seg: 32 }), ring(-0.156, -0.149, 0, ro * 0.8, 0.001, { seg: 32 }), hex(ro + 0.002, -0.166, -0.156)))), away: [0, 0, 0] },
    { id: "valve", name: "Valve block", mat: "paintBlue", g: block(0.02, 0.14, 0.052), away: [0, 0, 0] },
    { id: "port", name: "Port of the cylinder", mat: "castIron", g: block(0.374, 0.466, 0.046), away: [0, 0, 0] },
    { id: "edge", name: "Edge of the machine", mat: "sheetGrey", g: P.join(at(P.push([[-0.496, -AXIS], [-0.546, -AXIS], [-0.546, -0.002], [-0.541, 0.003], [-0.421 - ro, 0.003], [-0.421 - ro, -0.052], [-0.496, -0.1]], -0.003, 0.003, 0.0008, [P.circle(0.014, 24, -0.518, -0.034), P.circle(0.0075, 20, -0.521, -0.23)]), 0, 0, 0, 0, H), at(box(0.006, AXIS, 0.036, 0.002), 0.546, -AXIS / 2, -0.015), at(box(0.07, 0.008, 0.076, 0.002), 0.522, -AXIS + 0.004, 0), ...[-0.026, 0.026].map((z) => at(P.screws(0, 1, 0.0055), 0.522, -AXIS + 0.008, z, 0, 0, H))), away: [0.1, 0, 0] },
  ] };
}

/** Profiled rail with a ball carriage, size 55 of ISO 12090-1 (rail 53 mm wide). One leg of the carriage is cut open in two steps:
 *  first the balls on their way back, then the balls that carry, in the grooves of the rail. */
function guide(): Model {
  const len = 0.66, yr = -0.13, xc = 0.2, stroke = 0.26, deg = Math.PI / 180, low: P.P2 = [0.0275, 0.0265], high: P.P2 = [0.0275, 0.0445], back = 0.0425, other = (pts: P.P2[]): P.P2[] => pts.map(([u, y]): P.P2 => [-u, y]), groove = (c: P.P2, r: number, a: number, b: number) => P.arc(c[0], c[1], r, a * deg, b * deg, 5);
  const side: P.P2[] = [[0.0245, 0], [0.0265, 0.002], [0.0265, 0.011], [0.0175, 0.0195], [0.0175, 0.0245], ...groove(low, 0.005, 165, 105), [0.0265, 0.0325], [0.0265, 0.0385], ...groove(high, 0.005, 255, 195), [0.0205, 0.0465]];       // from the foot of the rail up: waist, groove, head, groove
  const inner: P.P2[] = [[0.0305, 0.008], ...groove(low, 0.0052, -55, 35), [0.0298, 0.0325], [0.0298, 0.0385], ...groove(high, 0.0052, -35, 55), [0.026, 0.0515]], outer: P.P2[] = [[0.053, 0.008], [0.056, 0.011], [0.056, 0.0705], [0.0525, 0.074]], half = (y: number) => P.arc(-back, y, 0.0056, H, -H, 8);
  const front: P.P2[][] = [[...other(outer).reverse(), ...other(inner)], [[-0.0525, 0.074], [-0.056, 0.0705], [-0.056, 0.0585], [-back, 0.0585], ...half(high[1]), ...half(low[1]), [-back, 0.008], ...other(inner)], [[-0.0525, 0.074], [-0.056, 0.0705], [-0.056, 0.0585], [-0.026, 0.0585], [-0.026, 0.0515]]];       // whole, cut to the middle of the return bores, cut away
  const block = (x0: number, x1: number, cut: number, bevel = 0, bores = true) => P.push([...outer, ...front[cut], ...[...inner].reverse()], x0, x1, bevel, bores ? [low, high].flatMap(([, y]) => [P.circle(0.0056, 18, back, y), ...cut ? [] : [P.circle(0.0056, 18, -back, y)]]) : []);
  const balls = [1, -1].flatMap((z) => [low, high].flatMap(([u, y]) => { const one = z > 0 ? new THREE.SphereGeometry(0.0048, 12, 8) : new THREE.SphereGeometry(0.0048, 8, 6), L = 0.116, h = (back - u) / 2, round = Math.PI * h, all = 2 * (L + round), n = 27; return Array.from({ length: n }, (_, i) => {
    const s = (i / n) * all, turn = s < L ? 0 : s < L + round ? (s - L) / h : s < 2 * L + round ? Math.PI : Math.PI + (s - 2 * L - round) / h, x = s < L ? s - L / 2 : s < L + round ? L / 2 + h * Math.sin(turn) : s < 2 * L + round ? L / 2 - (s - L - round) : -L / 2 + h * Math.sin(turn), w = u + h * (1 - Math.cos(turn));
    return z > 0 && w > 0.036 && x > -0.024 && x < 0.032 ? [] : [one.clone().translate(x, y, z * w)];                    // where the leg is cut away nothing would hold them
  }).flat(); }));
  const pieces: ModelPiece[] = [
    { id: "bed", name: "Machine bed", mat: "paintBlue", g: P.join(P.push([[-0.105, -AXIS], [0.105, -AXIS], [0.105, -AXIS + 0.016], [0.066, -AXIS + 0.032], [0.066, yr - 0.032], [0.084, yr - 0.018], [0.084, yr], [0.046, yr], [0.046, yr + 0.009], [0.028, yr + 0.009], [0.028, yr], [-0.084, yr], [-0.084, yr - 0.018], [-0.066, yr - 0.032], [-0.066, -AXIS + 0.032], [-0.105, -AXIS + 0.016]], 0.03, 0.63, 0.003), ...[0.09, 0.33, 0.57].flatMap((x) => [-1, 1].map((s) => at(P.screws(0, 1, 0.0062), x, -AXIS + 0.02, s * 0.092, s * 0.4, 0, H)))), away: [0, 0, 0] },
    { id: "rail", name: "Profiled rail, 53 mm wide", mat: "brushedAlu", g: P.push([...side, ...other(side).reverse()], 0.02, 0.64, 0.0008), pos: [0, yr, 0], away: [0, 0, 0] },
    { id: "plugs", name: "Plugs over the rail screws", mat: "plasticBlack", g: P.join(...[0, 1, 2, 3, 4, 5, 6].map((i) => at(ring(0, 0.0014, 0, 0.0088, 0.0005, { seg: 24 }), 0.066 + i * 0.088, 0.0467, 0, 0, 0, H))), pos: [0, yr, 0], away: [0, 0.055, 0] },
    { id: "balls", name: "Four rows of balls", mat: "chrome", g: P.join(...balls), pos: [xc, yr, 0], away: [0, 0.1, 0], slide: stroke },
    { id: "carriage", name: "Carriage", mat: "sheetGrey", g: P.join(block(-0.066, -0.046, 0), block(-0.046, -0.022, 1), block(-0.022, 0.03, 2), block(0.03, 0.054, 1), block(0.054, 0.066, 0)), pos: [xc, yr, 0], away: [0, 0.19, 0], slide: stroke, housing: true },
    { id: "holes", name: "Threads for the slide", mat: "plasticBlack", g: P.join(...[-1, 1].flatMap((a) => [-1, 1].map((b) => at(ring(0, 0.0009, 0, 0.0065, 0.0002, { seg: 20 }), a * 0.045, 0.0742, b * 0.037, 0, 0, H)))), pos: [xc, yr, 0], away: [0, 0.19, 0], slide: stroke },
    { id: "capA", name: "End cap, left", mat: "robotOrange", g: block(-0.084, -0.066, 0, 0.002, false), pos: [xc, yr, 0], away: [-0.06, 0.19, 0], slide: stroke }, { id: "capB", name: "End cap, right", mat: "robotOrange", g: block(0.066, 0.084, 0, 0.002, false), pos: [xc, yr, 0], away: [0.06, 0.19, 0], slide: stroke },
    { id: "wipers", name: "Wipers", mat: "rubber", g: P.join(block(-0.0885, -0.084, 0, 0.0008, false), block(0.084, 0.0885, 0, 0.0008, false)), pos: [xc, yr, 0], away: [0, 0.12, 0.13], slide: stroke },
    { id: "nipple", name: "Grease nipple", mat: "brass", g: at(P.join(P.push(P.circle(0.0062, 6), 0, 0.006, 0.0006), ring(0.006, 0.0115, 0, 0.0034, 0.0005, { seg: 14 }), at(P.crease(new THREE.SphereGeometry(0.0044, 14, 10), 60), 0.0135)), 0.0885, 0.0615, 0), pos: [xc, yr, 0], away: [0.1, 0.19, 0], slide: stroke },
  ];
  return { len, out: [0, 0], ratio: 1, focus: [0.33, -0.12, 0], span: 0.7, pieces };
}

/** Oil cooler for air: flat tubes from one header to the other, folded fins between them. The right header is cut open. */
function cooler(): Model {
  const len = 0.5, xl = 0.05, xr = 0.45, y0 = -0.19, step = 0.0335, n = 10, foot = -0.215, L = 0.35, flat = (r: number, d: number): P.P2[] => [...P.arc(d - r, 0, r, -H, H, 5), ...P.arc(r - d, 0, r, H, 3 * H, 5)];
  const folds = 86, x0 = 0.083, dx = (0.417 - x0) / folds, tall = (step - 0.0064) / 2, zig = Array.from({ length: folds + 1 }, (_, i): P.P2 => [-x0 - i * dx, i % 2 ? tall : -tall]);
  const fin = at(P.push([...zig.map(([u, y]): P.P2 => [u, y - 0.002]), ...[...zig].reverse().map(([u, y]): P.P2 => [u, y + 0.002])], -0.026, 0.026, 0), 0, 0, 0, 0, H);       // one folded strip; its folds reach into the tubes, as if soldered
  const tank = (a: number, b: number, o = {}) => P.turn([[a, 0.0272], [a, 0.0315], [b, 0.0315], [b, 0.0272]], { seg: 48, ...o }), lidded = (bottom: boolean): THREE.BufferGeometry => (bottom ? P.turn([[0, 0], [0, 0.0265], [0.005, 0.0315], [0.09, 0.0315], [0.09, 0.0272], [0.006, 0.0272], [0.006, 0]], { seg: 48 }) : P.turn([[L - 0.09, 0.0272], [L - 0.09, 0.0315], [L - 0.005, 0.0315], [L, 0.0265], [L, 0], [L - 0.006, 0], [L - 0.006, 0.0272]], { seg: 48 }));
  const up = (g: THREE.BufferGeometry, x: number) => at(g, x, foot, 0, 0, 0, H), port = () => P.join(ring(0.024, 0.034, 0, 0.021, 0.002, { seg: 32 }), P.push(P.circle(0.0195, 6), 0.034, 0.046, 0.0015), ring(0.046, 0.058, 0.0105, 0.0142, 0.001, { seg: 28 })), rib: P.P2[] = [[-0.0335, 0], [0.0335, 0], [0.0335, 0.019], [0.0305, 0.019], [0.0305, 0.003], [-0.0305, 0.003], [-0.0305, 0.019], [-0.0335, 0.019]];
  return { len, out: [0, 0], ratio: 1, focus: [0.25, -0.06, 0], span: 0.62, pieces: [
    { id: "fins", name: "Folded fins", mat: "brushedAlu", g: P.join(...Array.from({ length: n - 1 }, (_, i) => fin.clone().translate(0, y0 + (i + 0.5) * step, 0))), away: [0, 0, 0.24] },
    { id: "tubes", name: "Ten flat tubes", mat: "sheetGrey", g: P.join(...Array.from({ length: n }, (_, i) => at(P.push(flat(0.0032, 0.028), xl + 0.015, xr - 0.022, 0), 0, y0 + i * step, 0))), away: [0, 0, 0] },
    { id: "left", name: "Header, hot side", mat: "paintBlue", g: P.join(up(lidded(true), xl), up(tank(0.09, L - 0.09), xl), up(lidded(false), xl)), away: [-0.09, 0, 0], housing: true },
    { id: "right", name: "Header, cool side", mat: "paintBlue", g: P.join(up(lidded(true), xr), up(tank(0.09, L - 0.09, { from: 158, sweep: 250 }), xr), up(lidded(false), xr)), away: [0.09, 0, 0], housing: true },
    { id: "oil", name: "Oil", mat: "robotYellow", g: up(ring(0.008, L - 0.008, 0, 0.0262, 0.002, { seg: 32 }), xr), away: [0.09, 0, 0], inside: true, liquid: true },
    { id: "inlet", name: "Oil inlet", mat: "steel", g: at(port(), xl, -0.15, 0, 0, Math.PI), away: [-0.16, 0, 0] },
    { id: "outlet", name: "Oil outlet", mat: "steel", g: at(port(), xr, 0.07, 0), away: [0.16, 0, 0] },
    { id: "frame", name: "Side channels", mat: "graphite", g: P.join(at(P.push(rib, x0, 0.417, 0.0005), 0, y0 + (n - 1) * step + 0.0035, 0), at(P.push(rib.map(([u, y]): P.P2 => [u, -y]), x0, 0.417, 0.0005), 0, y0 - 0.0035, 0)), away: [0, 0, -0.14] },
    { id: "vents", name: "Vent screws", mat: "brass", g: P.join(...[xl, xr].map((x) => up(at(P.screws(0, 1, 0.0085), L), x))), away: [0, 0.07, 0] },
    { id: "feet", name: "Feet", mat: "castIron", g: P.join(...[xl, xr].flatMap((x) => [at(P.turn([[0, 0], [0, 0.028], [0.009, 0.028], [0.016, 0.0215], [AXIS + foot + 0.004, 0.0205], [AXIS + foot + 0.004, 0]], { seg: 32 }), x, -AXIS, 0, 0, 0, H), at(box(0.062, 0.01, 0.17, 0.003), x, -AXIS + 0.005, 0), ...[-0.066, 0.066].map((z) => at(P.screws(0, 1, 0.0065), x, -AXIS + 0.01, z, 0, 0, H))])), away: [0, 0, 0] },
  ] };
}

const MAKE: Record<PartType, (s: DriveSpec) => Model> = { bearing, motor, coupling, gearbox, belt, shaft: plainShaft, pump, seal, cylinder, valve, filter, screw, fan, chain, brake, gripper, heater, hose, guide, cooler };
const known = new Map<string, Model>();
/** The model of a component; the same specification is built once. */
const keyOf = (s: DriveSpec) => JSON.stringify([s.type, s.kW, s.ratio, s.teeth, s.bearing, s.vanes, s.bore]);
export function modelOf(s: DriveSpec): Model {
  const key = keyOf(s);
  let m = known.get(key);
  if (!m) known.set(key, (m = MAKE[s.type](s)));
  return m;
}
/** From where to where a component reaches along its shaft when it is taken apart (m). */
export function reachOf(m: Model): [number, number] {
  let a = Infinity, b = -Infinity;
  for (const p of m.pieces) { if (!p.g.boundingBox) p.g.computeBoundingBox(); const x = (p.pos?.[0] ?? 0) + p.away[0]; a = Math.min(a, p.g.boundingBox!.min.x + x); b = Math.max(b, p.g.boundingBox!.max.x + x); }
  return [a, b];
}
/** Takes a size that nobody shows any more out of the memory. */
export function drop(s: DriveSpec) { for (const [k, m] of known) if (k === keyOf(s)) { known.delete(k); return m; } return null; }
/** Components that sit beside the drive line instead of on it. */
export const BESIDE: PartType[] = ["cylinder", "valve", "filter", "screw", "gripper", "heater", "hose", "guide", "cooler"];
