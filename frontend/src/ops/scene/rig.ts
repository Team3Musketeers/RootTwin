// One component as plain three.js objects: turns with the shaft, comes apart, turns to glass, and shows its wear. Shared
// by the line, the close-up in the control room and the component lab, so a part looks the same everywhere.
import * as THREE from "three";
import { painted } from "../../scene3d/merge";
import { finishOf, PaintMaterial, paintMaterial, seeThrough } from "../../scene3d/paint";
import type { DriveSpec } from "../pack";
import { damageFor, type Damage } from "./damage";
import { drop, modelOf, type Model, type ModelPiece } from "./models";

export interface RigPiece { def: ModelPiece; mesh: THREE.Mesh; home: THREE.Vector3; own: PaintMaterial | null; worn: boolean; tint: THREE.Color; amount: number; glow: number; spinning: boolean }
export interface Pose { time: number; dt: number; speed: number; explode: number; xray: boolean; wear: number; select?: string | null }
const finished = new WeakMap<ModelPiece, THREE.BufferGeometry>(), SELECT = new THREE.Color("#4c8ff5"), BLACK = new THREE.Color(0);
const smooth = (x: number) => { const v = Math.max(0, Math.min(1, x)); return v * v * (3 - 2 * v); };
export const paintedPiece = (p: ModelPiece) => { let g = finished.get(p); if (!g) finished.set(p, (g = painted(p.g, close(p.mat)))); return g; };
/** Frees the graphics memory of a size that was only tried out. */
export function forget(spec: DriveSpec) { for (const p of drop(spec)?.pieces ?? []) { p.g.dispose(); finished.get(p)?.dispose(); } }
/** Seen from a hand's width, the cast and powder-coat relief of the factory would look like hammered metal: much less of it. */
const close = (mat: ModelPiece["mat"]) => { const f = finishOf(mat) ?? { color: "#9aa3ad", rough: 0.5, metal: 0.5 }; return { ...f, relief: (f.relief ?? 0) * 0.22, grime: false }; };
const LIQUID = new THREE.MeshStandardMaterial({ color: "#c98a12", roughness: 0.08, metalness: 0, transparent: true, opacity: 0.62, depthWrite: false });

/** The same angle between -180 and 180 degrees, so a part in the air comes to rest in its drawing position. */
const turn = (a: number) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

export class PartRig {
  readonly root = new THREE.Group();
  readonly model: Model;
  readonly pieces: RigPiece[];
  private byId = new Map<string, RigPiece>();
  private glass = seeThrough();
  private damage: Damage | null = null; private mode = "";
  private angle = 0; private phase = 0;
  /** Changes that a kind of damage asks for: an oblique hub, a slower stroke, a chain that got longer. */
  readonly bend = new Map<string, THREE.Euler>(); hesitate = 0; longer = 0;

  constructor(readonly spec: DriveSpec) {
    this.model = modelOf(spec);
    this.pieces = this.model.pieces.map((def) => {
      const mesh = new THREE.Mesh(paintedPiece(def), paintMaterial), home = new THREE.Vector3(...(def.pos ?? [0, 0, 0]));
      mesh.position.copy(home); if (def.rot) mesh.rotation.set(...def.rot);
      mesh.castShadow = mesh.receiveShadow = true; mesh.userData.piece = def.id; mesh.userData.noCull = true;
      this.root.add(mesh);
      const p: RigPiece = { def, mesh, home, own: null, worn: false, tint: new THREE.Color(0), amount: 0, glow: 0, spinning: !!def.spin };
      this.byId.set(def.id, p);
      return p;
    });
    this.glass.over.value.set(0.35, 0.62, 0.95, 0.55); this.glass.opacity = 0.2;
  }
  get(id: string) { return this.byId.get(id); }
  /** Colour laid over a piece (heat, soot, oil). Damage effects call this. */
  tint(id: string, color: THREE.Color, amount: number, glow = 0) { const p = this.byId.get(id); if (p) { p.tint.copy(color); p.amount = amount; p.glow = glow; } }

  setMode(mode: string | null) {
    if ((mode ?? "") === this.mode) return;
    this.damage?.dispose(); this.damage = null; this.mode = mode ?? ""; this.bend.clear(); this.hesitate = this.longer = 0;
    for (const p of this.pieces) p.amount = p.glow = 0;
    if (mode) this.damage = damageFor(mode, this);
  }
  update(s: Pose) {
    const running = s.speed * (1 - 0.35 * this.hesitate);
    this.angle += s.dt * running * 5; this.phase += s.dt * running * 1.5;
    this.damage?.update(s.wear, s.time, running);
    const e = smooth(s.explode), stroke = 0.5 - 0.5 * Math.cos(this.phase);
    for (const p of this.pieces) {
      const { def, mesh } = p, a = def.away, bend = this.bend.get(def.id), glass = !!def.housing && s.xray && e < 0.5, sel = s.select === def.id;
      mesh.position.set(p.home.x + a[0] * e + (def.slide ?? 0) * stroke * (1 - e), p.home.y + a[1] * e, p.home.z + a[2] * e);
      mesh.rotation.set((def.spin ? turn(this.angle * def.spin) * (1 - e) : 0) + (bend?.x ?? 0), bend?.y ?? 0, bend?.z ?? 0, "YZX");
      if (def.run) def.run((this.angle % (Math.PI * 4)) * (1 - e), this.longer);                  // after two turns the same kind of link is in the same place again
      if (glass) mesh.material = this.glass;
      else if (def.liquid) mesh.material = LIQUID;
      else if (p.amount > 0.004 || p.glow > 0.004 || p.worn || sel) {
        const m = (p.own ??= new PaintMaterial());
        m.over.value.set(p.tint.r, p.tint.g, p.tint.b, p.amount);
        m.emissive.copy(sel ? SELECT : p.glow > 0.004 ? p.tint : BLACK); m.emissiveIntensity = sel ? 0.35 : p.glow;
        mesh.material = m;
      } else mesh.material = paintMaterial;
      mesh.castShadow = !glass && !def.liquid;
    }
  }
  dispose() { this.damage?.dispose(); this.glass.dispose(); for (const p of this.pieces) p.own?.dispose(); }
}
