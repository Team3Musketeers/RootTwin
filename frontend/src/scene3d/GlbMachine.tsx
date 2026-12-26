// A whole machine replaced by a real .glb model (manifest { "url", "replace": true }): fitted to the machine footprint,
// grounded, shadows on, and still part of the twin - every mesh explodes away from the model centre (staggered by
// distance), turns to glass in X-ray mode, ghosts when another machine is isolated, and pulses red when its name is
// the id of a faulted part (GLTFLoader names: "PRS.brgIn" -> "PRSbrgIn"). During a shift only diagnosed faults are red;
// the casting turns to a faint ghost under the thermal camera and while the machine is taken apart on the repair bench.
// Assembled, the model is drawn in a handful of calls (plain colours in one PartBatch, one mesh per textured material);
// its meshes are drawn one by one only while exploded.
import { useEffect, useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { explodeProgress } from "../twin/explode";
import type { MachineDef } from "../twin/types";
import { bench } from "./bench";
import { useView, type ViewState } from "./context";
import { fx } from "./fx";
import { mergeTextured, painted, PartBatch, type Finish } from "./merge";
import { glbKey } from "./models";
import { PaintMaterial, paintMaterial, seeThrough } from "./paint";

const RED = new THREE.Color("#ff0a1e"), XRAY = new THREE.Color("#7dd3fc"), COLD = new THREE.Color("#1e1440");
type Std = THREE.MeshPhysicalMaterial;
interface GlbPiece { m: THREE.Mesh; id: string; key: string; mat: Std; finish: Finish | null; home: THREE.Vector3; dir: THREE.Vector3; order: number; casts: boolean; red: PaintMaterial | null }
/** Meshes of one textured material merged; `mat` is swapped for its own clone while seen through. */
interface Group { mesh: THREE.Mesh; mat: Std; faded: Std | null }

/** Plain colour, no texture, not see-through: can live in the merged paint mesh. */
const paintable = (m: Std) => !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.alphaMap && !m.transparent && !(m.transmission > 0);

class GlbRig {
  readonly root = new THREE.Group();
  private pieces: GlbPiece[] = [];
  private groups: Group[] = [];
  private batch: PartBatch | null = null;
  private fade: PaintMaterial | null = null;
  private key = "";

  constructor(scene: THREE.Object3D, readonly def: MachineDef, rotY: number) {
    const model = new THREE.Group().add(scene.clone(true)), size = new THREE.Vector3();
    model.children[0].rotation.y = rotY;                         // face the model's front towards +z like the twin's machines
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    box.getSize(size);
    const s = Math.min(def.size[0] / size.x, def.size[1] / size.y, def.size[2] / size.z);   // fit inside the footprint
    model.scale.setScalar(s);
    model.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
    model.updateMatrixWorld(true);
    this.root.add(model);
    const centre = box.setFromObject(model).getCenter(new THREE.Vector3()), maxD = Math.max(...def.size);
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as Std;
      if (mat.transmission > 0) {                                 // glTF transmission = an extra scene render per frame
        mat.transmission = 0; mat.transparent = true; mat.opacity = Math.min(mat.opacity, 0.25); mat.depthWrite = false;
      }
      const bb = new THREE.Box3().setFromObject(m), at = m.getWorldPosition(new THREE.Vector3());
      const dir = bb.getCenter(new THREE.Vector3()).sub(centre), order = dir.length();
      dir.normalize().multiplyScalar(maxD * 0.45);
      if (m.parent) m.parent.worldToLocal(dir.add(at)).sub(m.position);           // world offset -> parent space
      let key = "", up: THREE.Object3D | null = m;                // part id this mesh stands for: its own name or the nearest named ancestor
      while (up && !key) { key = up.name; up = up.parent; }
      const lum = Math.max(mat.color.r, mat.color.g, mat.color.b);
      const finish = paintable(mat) ? { color: mat.color.clone().multiplyScalar(Math.min(1, 0.66 / Math.max(lum, 0.01))), rough: Math.max(0.12, mat.roughness), metal: Math.min(0.9, mat.metalness), relief: 0.15, grime: true } : null;
      m.receiveShadow = true;
      this.pieces.push({ m, id: String(this.pieces.length), key, mat, finish, home: m.position.clone(), dir, order, red: null,
        casts: !mat.transparent && bb.getSize(size).length() > 0.15 });           // bolts and badges: no shadow pass
    });
    const maxOrder = Math.max(1, ...this.pieces.map((p) => p.order));
    for (const p of this.pieces) p.order = Math.round((1 - p.order / maxOrder) * 6);      // inner pieces leave last
    const plain = this.pieces.filter((p) => p.finish);
    if (plain.length) {
      this.batch = new PartBatch(plain.map((p) => ({ id: p.id, geometry: p.m.geometry, matrix: p.m.matrixWorld, finish: p.finish!, cast: p.casts })), paintMaterial);
      this.root.add(this.batch.mesh);
    }
    const byMat = new Map<Std, GlbPiece[]>();
    for (const p of this.pieces) if (!p.finish) byMat.set(p.mat, [...(byMat.get(p.mat) ?? []), p]);
    for (const [mat, ps] of byMat) {
      const mesh = new THREE.Mesh(mergeTextured(ps.map((p) => ({ geometry: p.m.geometry, matrix: p.m.matrixWorld }))), mat);
      mesh.castShadow = ps.some((p) => p.casts); mesh.receiveShadow = true; mesh.raycast = () => undefined;
      mesh.matrixAutoUpdate = false; mesh.userData.helper = true;
      this.groups.push({ mesh, mat, faded: null });
      this.root.add(mesh);
    }
    this.root.traverse((o) => { o.matrixAutoUpdate = false; });
  }

  update(v: ViewState, explode: number, time: number) {
    const id = this.def.id, mine = v.machine === id, factory = v.mode === "factory", other = !factory && v.machine !== null && !mine;
    const thermal = v.thermal && mine, open = bench.s?.machineId === id, xray = v.xray && (mine || factory), apart = explode > 0;
    const red = v.sim.machineFaults(id).filter((f) => v.sim.game.revealed(f) && !fx.fresh.has(f.partId)).map((f) => glbKey(f.partId));
    const first = !this.key;                                        // one frame seen through: those shaders compile behind the loading screen, not at the first X-ray
    const key = first ? "first" : [other, thermal, open, xray, apart].map(Number).join("") + red.join();
    if (key !== this.key) this.dress(key, red, apart, thermal ? [COLD, 1, 0.1] : open ? [XRAY, 0.5, 0.16] : xray || first ? [XRAY, 0.6, 0.2] : other ? [XRAY, 0, 1] : null);
    if (other && this.fade) { this.fade.opacity = Math.min(1, v.sim.line.ghost); for (const g of this.groups) if (g.faded) g.faded.opacity = v.sim.line.ghost; }
    if (red.length) for (const p of this.pieces) if (p.red && p.m.visible) p.red.emissiveIntensity = 2 + 2 * Math.sin(time * 7);
    if (!apart) return;
    for (const p of this.pieces) { p.m.position.copy(p.home).addScaledVector(p.dir, explodeProgress(explode, p.order, 6)); p.m.updateMatrix(); }
  }

  /** Materials and visibility for a new state; `see` = [colour laid over, amount, opacity] when the casting is seen through. */
  private dress(key: string, red: string[], apart: boolean, see: [THREE.Color, number, number] | null) {
    this.key = key;
    if (see) {
      this.fade ??= seeThrough();
      this.fade.over.value.set(see[0].r, see[0].g, see[0].b, see[1]); this.fade.opacity = see[2];
    }
    for (const p of this.pieces) {
      const hit = red.includes(p.key);
      this.batch?.set(p.id, !hit);
      p.m.visible = apart || hit;
      if (!p.m.visible) continue;
      if ((p.finish || hit) && !p.m.geometry.attributes.aTint) p.m.geometry = painted(p.m.geometry, p.finish ?? { color: "#ffffff", rough: 0.5, metal: 0.1 });
      if (hit) { p.red ??= new PaintMaterial({ emissive: RED }); p.red.over.value.set(RED.r, RED.g, RED.b, 1); }
      p.m.material = hit ? p.red! : see ? this.fade! : p.finish ? paintMaterial : p.mat;
      p.m.castShadow = p.casts && !see;
    }
    if (this.batch) { this.batch.mesh.visible = !apart; this.batch.mesh.material = see ? this.fade! : paintMaterial; this.batch.shadow(!see); }
    for (const g of this.groups) {
      g.mesh.visible = !apart;
      if (see) {
        g.faded ??= Object.assign(g.mat.clone(), { transparent: true, depthWrite: false });
        g.faded.color.copy(g.mat.color).lerp(see[0], see[1]); g.faded.opacity = Math.min(g.mat.opacity, see[2]);
      }
      g.mesh.material = see ? g.faded! : g.mat;
    }
  }

  dispose() {
    this.batch?.dispose(); this.fade?.dispose(); this.fade = null; this.key = "";
    for (const g of this.groups) { g.mesh.geometry.dispose(); g.faded?.dispose(); g.faded = null; }
  }
}

export function GlbMachine({ url, def, explodeRef, rotY = 0 }: { url: string; def: MachineDef; explodeRef: { current: number }; rotY?: number }) {
  const v = useView(), view = useRef(v);
  view.current = v;
  const { scene } = useGLTF(url, false, true);
  const rig = useMemo(() => new GlbRig(scene, def, rotY), [scene, def, rotY]);
  useEffect(() => () => rig.dispose(), [rig]);
  useFrame(({ clock }) => rig.update(view.current, explodeRef.current, clock.elapsedTime));
  return <primitive object={rig.root} onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); v.selectMachine(def.id); }}
                    onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); v.isolate(def.id); }}
                    onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = "pointer"; }}
                    onPointerOut={() => { document.body.style.cursor = ""; }} />;
}
