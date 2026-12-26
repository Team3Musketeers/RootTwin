// One machine as plain three.js objects: the kinematic part tree (live motion, staggered exploded view, repair-bench
// poses) and how each part looks (fault, glow, selection, X-ray, ghost, thermal camera).
// Parts that are rigidly attached to each other and look normal are drawn together, one PartBatch per moving body; a part
// gets its own draw only while it differs. A quiet machine therefore costs its moving bodies and nothing else: no React
// component, no frame callback and no draw call per part.
import * as THREE from "three";
import { heatColor, partTemp } from "../twin/diagnostics";
import { explodeProgress } from "../twin/explode";
import type { Fault, MachineDef, MachineRuntime, Part } from "../twin/types";
import { geometryFor } from "./cad";
import { hovered, objects, type ViewState } from "./context";
import { fx, now } from "./fx";
import { beltTexture, isEmissivePreset, makeMaterial, sharedMaterial } from "./materials";
import { ball, painted, PartBatch, trs, type Finish, type Piece } from "./merge";
import { glbKey } from "./models";
import { finishOf, PaintMaterial, paintMaterial, seeThrough } from "./paint";
import { hostedBy } from "./robotMeshes";

/** Real meshes by part (glbKey); null = the part is hidden, a real casting contains it. */
export type Glb = Map<string, THREE.BufferGeometry | null> | null;

const CRIMSON = new THREE.Color("#ff0a1e"), AMBER = new THREE.Color("#ff6a00"), CYAN = new THREE.Color("#38bdf8"), XRAY = new THREE.Color("#7dd3fc"), GHOST = new THREE.Color("#94a3b8"), BLACK = new THREE.Color(0);
const tmpV = new THREE.Vector3(), tmpW = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), heat = new THREE.Color();
const none = () => undefined, NO_TURN = [0, 0, 0];
const CONTEXT = 0.16;                                                    // opacity of the machine around a selected part
const OWN: Finish = { color: "#ffffff", rough: 0.5, metal: 0 };        // stands for "the geometry brings its own finishes"
const REST: MachineRuntime = { status: "STOPPED", phase: {}, act: {}, set: {}, manual: false } as unknown as MachineRuntime;

export interface RigPart {
  part: Part;
  unit: string;                        // sub-assembly it belongs to
  group: THREE.Group;                  // the joint: moves, explodes, flies to the repair cart
  mesh: THREE.Mesh;                    // the part's own draw; invisible while the batch draws it, always the click target
  rest: THREE.Vector3;                 // mounted position in the parent frame (repair bench)
  labelAt: THREE.Vector3;              // where its callout sits, in the joint frame
  hidden: boolean;
  shown: boolean;
  fault?: Fault;                       // fault as drawn now
  finish: Finish | null;               // null: textured or see-through, never batched
  batch: PartBatch | null;
  plain: THREE.Material;               // normal state when drawn on its own
  own: THREE.MeshStandardMaterial | null;   // made the first time the part stands out
  casts: boolean;
  radius: number;
  ring: THREE.Mesh | null;
  temp: { value: number; at: number };
}
interface State { unit: string | null; mine: boolean; other: boolean; thermal: boolean; context: boolean; xray: boolean; apart: boolean; explode: number }
/** How a part that stands out differs from its normal finish. */
interface Look { over?: THREE.Color; amount?: number; emissive?: THREE.Color; glow?: number; opacity?: number; matte?: boolean }

function dress(m: THREE.MeshStandardMaterial, k: Look) {
  const base = m.userData.base as { color: THREE.Color; emissive: THREE.Color; emissiveIntensity: number; opacity: number; transparent: boolean; metalness: number; roughness: number } | undefined;
  if (m instanceof PaintMaterial) {
    const c = k.over;
    m.over.value.set(c?.r ?? 0, c?.g ?? 0, c?.b ?? 0, c ? k.amount ?? 1 : 0);
    m.matte.value = k.matte ? 1 : 0;
  } else if (base) {
    m.color.copy(base.color);
    if (k.over) m.color.lerp(k.over, k.amount ?? 1);
    m.metalness = k.matte ? 0 : base.metalness; m.roughness = k.matte ? 1 : base.roughness;
  }
  m.emissive.copy(k.emissive ?? base?.emissive ?? BLACK);
  m.emissiveIntensity = k.emissive ? k.glow ?? 1 : base?.emissiveIntensity ?? 1;
  const opacity = Math.min(k.opacity ?? 1, base?.opacity ?? 1), transparent = opacity < 1 || !!base?.transparent;
  if (m.transparent !== transparent) { m.transparent = transparent; m.needsUpdate = true; }
  m.opacity = opacity; m.depthWrite = opacity >= 0.5;
}

export class MachineRig {
  readonly root = new THREE.Group();
  readonly parts: RigPart[] = [];
  private byId = new Map<string, RigPart>();
  private moving: RigPart[] = [];
  private batches: PartBatch[] = [];
  private hostOf = new Map<string, string>();        // hidden part -> the casting that shows its fault
  private fade: PaintMaterial | null = null;         // batch material while ghosted / out of focus
  private lit = new Set<string>();                   // parts that stood out in the last frame
  private next = new Set<string>();
  private key = "";
  private clickable = true;
  private maxOrder: number;
  private guides: THREE.LineSegments | null = null;

  constructor(readonly def: MachineDef, glb: Glb) {
    this.maxOrder = Math.max(...def.subAssemblies.flatMap((s) => s.parts.map((p) => p.explodeOrder)));
    for (const s of def.subAssemblies) for (const p of s.parts) this.add(p, s.id, glb);
    for (const n of this.parts) {
      const up = n.part.parent ? this.byId.get(n.part.parent) : undefined;
      (up?.group ?? this.root).add(n.group);
      this.place(n, null, 0);
    }
    this.batch();
    this.root.matrixAutoUpdate = false;
  }

  private add(p: Part, unit: string, glb: Glb) {
    const real = glb?.get(glbKey(p.id)), geometry = real ?? geometryFor(p.geo), hidden = real === null, cad = !!real?.userData.assembled;
    ball(geometry);
    const radius = geometry.boundingSphere!.radius, vcol = !!geometry.attributes.color, finish = cad ? OWN : finishOf(p.mat, p.color);
    const group = new THREE.Group(), away = new THREE.Vector3(...p.explodeVector);
    group.matrixAutoUpdate = false;
    const plain = finish ? paintMaterial : sharedMaterial(p.mat, p.color, vcol), mesh = new THREE.Mesh(geometry, plain);
    if (cad) mesh.matrix.copy(this.mounted(p)).invert(); else mesh.matrix.copy(trs(p.meshPos, p.meshRot));      // a CAD assembly is modelled in place
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true; mesh.visible = !hidden; mesh.userData.part = p.id;
    const n: RigPart = {
      part: p, unit, group, mesh, hidden, shown: !hidden, finish, batch: null, plain, own: null, radius, ring: null,
      rest: new THREE.Vector3(...p.pos), labelAt: (away.lengthSq() > 0 ? away.normalize().multiplyScalar(0.25) : away).add(new THREE.Vector3(0, 0.3, 0)),
      casts: !isEmissivePreset(p.mat) && p.mat !== "glass" && p.mat !== "amberGlass" && radius > 0.1, temp: { value: 22, at: -1 },
    };
    mesh.castShadow = n.casts;
    mesh.raycast = (rc, hits) => { if (this.clickable && n.shown) THREE.Mesh.prototype.raycast.call(mesh, rc, hits); };
    group.add(mesh);
    this.parts.push(n); this.byId.set(p.id, n);
    if (p.motion) this.moving.push(n);
    if (glb) for (const guest of hostedBy.get(p.id) ?? []) this.hostOf.set(guest, p.id);
  }

  /** Joint frame of a part in the machine, everything at rest. */
  private mounted(p: Part): THREE.Matrix4 {
    const m = p.motion?.(REST, 0), at = trs(m?.pos ?? p.pos, m?.rot ?? p.rot), up = p.parent ? this.byId.get(p.parent) : undefined;
    return up ? at.premultiply(this.mounted(up.part)) : at;
  }

  /** One merged mesh per rigid body: a part belongs to its nearest moving ancestor (or itself), else to the machine. */
  private batch() {
    const bodies = new Map<RigPart | null, { n: RigPart; piece: Piece }[]>();
    for (const n of this.parts) {
      if (!n.finish || n.hidden) continue;
      const m = n.mesh.matrix.clone();
      let b: RigPart | null = n;
      while (b && !b.part.motion) { m.premultiply(b.group.matrix); b = b.part.parent ? this.byId.get(b.part.parent) ?? null : null; }
      if (!bodies.has(b)) bodies.set(b, []);
      bodies.get(b)!.push({ n, piece: { id: n.part.id, geometry: n.mesh.geometry, matrix: m, finish: n.finish, cast: n.casts } });
    }
    for (const [b, items] of bodies) {
      const batch = new PartBatch(items.map((x) => x.piece), paintMaterial);
      for (const x of items) { x.n.batch = batch; x.n.mesh.visible = false; }
      (b?.group ?? this.root).add(batch.mesh);
      this.batches.push(batch);
    }
  }

  get(id: string | null | undefined) { return id ? this.byId.get(id) : undefined; }

  /** Publish the parts to the camera rig, the repair bench and the quiz; returns the undo. */
  attach() {
    for (const n of this.parts) {
      objects.set(n.part.id, n.group); fx.rest.set(n.part.id, n.rest);
      if (n.hidden) fx.inside.add(n.part.id); else fx.inside.delete(n.part.id);
    }
    return () => {
      for (const n of this.parts) {
        const id = n.part.id;
        if (objects.get(id) === n.group) objects.delete(id);
        if (fx.rest.get(id) === n.rest) fx.rest.delete(id);
        n.own?.dispose(); n.own = null;
      }
      for (const b of this.batches) b.dispose();
      this.fade?.dispose(); this.fade = null; this.key = "";
    };
  }

  /** Every frame, before rendering. */
  update(v: ViewState, explode: number, time: number, camera: THREE.Camera) {
    const id = this.def.id, mine = v.machine === id, factory = v.mode === "factory", thermal = v.thermal && mine;
    const posed = fx.pose.size > 0 && this.parts.some((n) => fx.pose.has(n.part.id));
    const s: State = {
      mine, thermal, explode, other: !factory && v.machine !== null && !mine,
      context: !factory && mine && !!v.part,                    // everything but the selected part and what it runs with turns to glass
      unit: !factory && mine ? this.get(v.part)?.unit ?? null : null,
      xray: v.xray && (mine || factory),
      apart: explode > 0 || thermal || posed,                  // parts have left their body: drawn one by one
    };
    const key = [s.mine, s.other, s.thermal, s.context, s.xray, s.apart].map(Number).join("") + (s.unit ?? "");
    const changed = key !== this.key, all = changed || s.apart;
    if (changed) {
      this.key = key; this.clickable = !s.other;
      const faded = s.other || s.context;
      if (faded) this.fade ??= seeThrough();
      for (const b of this.batches) { b.mesh.visible = !s.apart; b.mesh.material = faded ? this.fade! : paintMaterial; b.shadow(!faded); }
    }
    if (this.fade && (s.other || s.context)) dress(this.fade, s.other ? { opacity: v.sim.line.ghost } : { over: GHOST, amount: 0.7, opacity: CONTEXT });
    if (id === "CNV") beltTexture().offset.x = -(v.sim.rt.CNV.phase.belt ?? 0) * 0.5;

    // --- which parts stand out: only those are looked at while the machine is quiet
    const lit = this.next, focus = hovered.part ?? v.hoverPart;
    lit.clear();
    if (mine && v.part) lit.add(v.part);
    if (focus) lit.add(focus);
    for (const f of v.sim.faults) if (f.machineId === id) { lit.add(f.partId); const h = this.hostOf.get(f.partId); if (h) lit.add(h); }
    for (const k of fx.glow.keys()) lit.add(k);
    for (const k of fx.show) lit.add(k);
    for (const n of all ? this.parts : this.moving) this.place(n, v, explode);
    if (all) for (const n of this.parts) this.look(n, v, s, focus, time);
    const one = (k: string) => {                               // also what stood out until now: it goes back to normal
      const n = this.byId.get(k);
      if (!n) return;
      if (!all) this.look(n, v, s, focus, time);
      this.target(n, s, time, camera);
    };
    lit.forEach(one);
    for (const k of this.lit) if (!lit.has(k)) one(k);
    this.next = this.lit; this.lit = lit;
    this.axes(v.guides && mine && explode > 0.02);
  }

  /** Joint transform: live motion, exploded offset, or a pose on the repair bench (world space). */
  private place(n: RigPart, v: ViewState | null, explode: number) {
    const p = n.part, g = n.group, m = v && p.motion ? p.motion(v.sim.rt[this.def.id], v.sim.t) : undefined;
    const pos = m?.pos ?? p.pos, rot = m?.rot ?? p.rot ?? NO_TURN, pose = v ? fx.pose.get(p.id) : undefined;
    n.rest.set(pos[0], pos[1], pos[2]);
    let k = 1;
    if (pose && g.parent) {
      g.parent.updateWorldMatrix(true, false);
      g.parent.worldToLocal(tmpV.copy(pose.pos)); k = pose.scale;
    } else {
      const e = explode > 0 ? explodeProgress(explode, p.explodeOrder, this.maxOrder) : 0, a = p.explodeVector;
      tmpV.set(pos[0] + a[0] * e, pos[1] + a[1] * e, pos[2] + a[2] * e);
    }
    const r = g.rotation;
    if (g.position.equals(tmpV) && g.scale.x === k && r.x === rot[0] && r.y === rot[1] && r.z === rot[2]) return;   // at rest: nothing below it moves
    g.position.copy(tmpV); g.scale.setScalar(k); r.set(rot[0], rot[1], rot[2]);
    g.updateMatrix();
  }

  /** Material state of one part: thermal > fault > glow > selection > X-ray > ghost > normal. */
  private look(n: RigPart, v: ViewState, s: State, focus: string | null, time: number) {
    const p = n.part, id = p.id, mesh = n.mesh, t = now();
    // during a shift a fault is only drawn once diagnosed; a freshly fitted part is healthy
    n.fault = fx.fresh.has(id) ? undefined : v.sim.shownFault(id);
    if (!n.fault && !fx.fresh.has(id)) for (const [guest, host] of this.hostOf) if (host === id) n.fault ??= v.sim.shownFault(guest);
    n.shown = !n.hidden || s.thermal || fx.show.has(id);       // parts inside a real casting appear on the bench / thermal view
    if (!n.shown) { mesh.visible = false; return; }
    const g = fx.glow.get(id);
    if (g && g.until <= t) fx.glow.delete(id);
    const glow = g && g.until > t && (!g.blink || Math.sin(t * 20) > -0.2) ? g.color : null;
    const sel = v.part === id, hov = focus === id, posed = fx.pose.has(id), lamp = isEmissivePreset(p.mat);
    let k: Look | null = null;
    if (s.thermal) {
      if (time - n.temp.at > 0.25) {                           // the camera refreshes a few times a second, values ease in
        const target = partTemp(v.sim, p);
        n.temp.value = n.temp.at < 0 ? target : n.temp.value + (target - n.temp.value) * 0.5; n.temp.at = time;
      }
      const [r, gg, b] = heatColor(n.temp.value);
      heat.setRGB(r, gg, b, THREE.SRGBColorSpace);
      k = { over: heat, emissive: heat, glow: 0.55 + Math.max(0, (n.temp.value - 70) / 30) * 1.4, opacity: p.housing ? 0.14 : 1, matte: true };   // hot spots bloom
    } else if (n.fault) {
      const c = n.fault.severity === "critical" ? CRIMSON : AMBER;
      k = { over: c, amount: 0.85, emissive: c, glow: (c === CRIMSON ? 1.5 : 1) * (0.55 + 0.45 * Math.sin(time * 7)) };   // deep red, its shape still readable
    } else {
      const kin = s.context && n.unit === s.unit && !p.housing;        // shafts, gears and bearings next to the selected part stay real
      const see = s.xray && !!p.housing && !glow && !posed, grey = s.context && !sel && !glow && !posed && !lamp && !kin;
      if (glow || sel || hov || see || posed || (kin && !s.apart) || ((s.other || grey) && (s.apart || !n.finish))) k = {};
      if (k && glow) { k.over = glow; k.amount = 0.35; k.emissive = glow; k.glow = 1.6; }
      else if (k && (sel || hov)) { k.emissive = CYAN; k.glow = sel ? 0.55 : 0.25; }
      if (k && see) { k.over = XRAY; k.opacity = 0.12; }
      if (k && s.other) k.opacity = Math.min(k.opacity ?? 1, v.sim.line.ghost);
      else if (k && grey) { k.over = GHOST; k.amount = 0.7; k.opacity = Math.min(k.opacity ?? 1, s.apart ? CONTEXT * 0.6 : CONTEXT); }
    }
    if (!s.apart) n.batch?.set(id, !k);
    mesh.visible = !!k || s.apart || !n.batch;
    if (s.other && !n.finish && !n.fault) mesh.visible = false;   // panes and labels of a ghosted machine: nothing left to see
    if (!mesh.visible) return;
    if (n.finish && !mesh.geometry.attributes.aTint) mesh.geometry = painted(mesh.geometry, n.finish);
    if (k) {
      if (!n.own) {
        n.own = n.finish ? new PaintMaterial() : makeMaterial(p.mat, p.color);
        if (!n.finish) Object.assign(n.own.userData.base, { metalness: n.own.metalness, roughness: n.own.roughness });
      }
      dress(n.own, k);
    }
    mesh.material = k ? n.own! : n.plain;
    mesh.castShadow = n.casts && (k?.opacity ?? 1) >= 0.5;
    mesh.userData.keep = !!k;                                  // never culled as small
  }

  /** Target ring around a faulted part: faces the camera, drawn through the housings, pulses. */
  private target(n: RigPart, s: State, time: number, camera: THREE.Camera) {
    const on = !!n.fault && !s.other && n.shown && !s.thermal && !fx.pose.has(n.part.id);
    if (!on) { if (n.ring) n.ring.visible = false; return; }
    if (!n.ring) {
      const r = Math.max(0.12, n.radius * 1.25);
      n.ring = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.04, 8, 48), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }));
      n.ring.renderOrder = 20; n.ring.userData.helper = true; n.ring.raycast = none;
      n.group.add(n.ring);
    }
    n.ring.visible = true;
    n.group.getWorldQuaternion(tmpQ).invert();
    n.ring.quaternion.copy(tmpQ.multiply(camera.quaternion));
    n.ring.scale.setScalar(1 + 0.18 * Math.sin(time * 5));
    (n.ring.material as THREE.MeshBasicMaterial).color.copy(n.fault!.severity === "critical" ? CRIMSON : AMBER);
  }

  /** CAD axis guides of the exploded view, mounted to exploded position (slightly extended): one draw for the machine. */
  private axes(on: boolean) {
    if (!on) { if (this.guides) this.guides.visible = false; return; }
    const list = this.parts.filter((n) => n.shown && n.part.explodeVector.some(Boolean));
    if (!this.guides) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.parts.length * 6), 3));
      g.setAttribute("lineDistance", new THREE.BufferAttribute(new Float32Array(this.parts.length * 2), 1));
      this.guides = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: "#22d3ee", dashSize: 0.06, gapSize: 0.04 }));
      this.guides.frustumCulled = false; this.guides.raycast = none; this.guides.userData.helper = true;
      this.root.add(this.guides);
    }
    const { position, lineDistance } = this.guides.geometry.attributes as Record<string, THREE.BufferAttribute>;
    this.root.updateWorldMatrix(true, true);
    list.forEach((n, i) => {
      const a = n.part.explodeVector, up = n.group.parent!;
      tmpV.set(n.rest.x - a[0] * 0.15, n.rest.y - a[1] * 0.15, n.rest.z - a[2] * 0.15).applyMatrix4(up.matrixWorld);
      tmpW.copy(n.group.position).applyMatrix4(up.matrixWorld);
      this.root.worldToLocal(tmpV); this.root.worldToLocal(tmpW);
      position.setXYZ(i * 2, tmpV.x, tmpV.y, tmpV.z); position.setXYZ(i * 2 + 1, tmpW.x, tmpW.y, tmpW.z);
      lineDistance.setX(i * 2, 0); lineDistance.setX(i * 2 + 1, tmpV.distanceTo(tmpW));
    });
    position.needsUpdate = lineDistance.needsUpdate = true;
    this.guides.geometry.setDrawRange(0, list.length * 2);
    this.guides.visible = true;
  }
}
