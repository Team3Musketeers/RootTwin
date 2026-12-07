// A whole machine replaced by a real .glb model (manifest { "url", "replace": true }): fitted to the machine footprint,
// grounded, shadows on, and still part of the twin - every mesh explodes away from the model centre (staggered by
// distance), turns to glass in X-ray mode, ghosts when another machine is isolated, and pulses red when its name is
// the id of a faulted part (GLTFLoader names: "PRS.brgIn" -> "PRSbrgIn"). During a shift only diagnosed faults are red;
// the casting turns to a faint ghost under the thermal camera and while the machine is taken apart on the repair bench.
import { useEffect, useMemo } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { explodeProgress } from "../twin/explode";
import type { MachineDef } from "../twin/types";
import { bench } from "./bench";
import { useView } from "./context";
import { fx } from "./fx";
import { glbKey } from "./models";
import { detailCull } from "./perf";

const RED = new THREE.Color("#ff0a1e"), XRAY = new THREE.Color("#7dd3fc"), COLD = new THREE.Color("#1e1440");

export function GlbMachine({ url, def, explodeRef, rotY = 0 }: { url: string; def: MachineDef; explodeRef: { current: number }; rotY?: number }) {
  const v = useView();
  const { scene } = useGLTF(url, false, true);
  const { root, pieces } = useMemo(() => {
    const root = new THREE.Group().add(scene.clone(true));
    root.children[0].rotation.y = rotY;                          // face the model's front towards +z like the twin's machines
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
    const s = Math.min(def.size[0] / size.x, def.size[1] / size.y, def.size[2] / size.z);   // fit inside the footprint
    root.scale.setScalar(s);
    root.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
    root.updateMatrixWorld(true);
    const centre = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const maxD = Math.max(...def.size);
    const pieces = meshes.map((m) => {
      const orig = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshPhysicalMaterial;
      if (orig.transmission > 0) {                             // glTF transmission = an extra scene render per frame
        orig.transmission = 0; orig.transparent = true; orig.opacity = Math.min(orig.opacity, 0.25); orig.depthWrite = false;
      }
      m.material = orig.clone();                               // own copy for faults / X-ray; `orig` (shared) when plain
      const mat = m.material as THREE.MeshStandardMaterial;
      const bb = new THREE.Box3().setFromObject(m);
      m.receiveShadow = true;
      m.castShadow = !mat.transparent && bb.getSize(new THREE.Vector3()).length() > 0.15;   // bolts and badges: no shadow pass
      const c = bb.getCenter(new THREE.Vector3());
      const dir = c.clone().sub(centre);
      const dist = dir.length();
      dir.normalize().multiplyScalar(maxD * 0.45);
      if (m.parent) m.parent.worldToLocal(dir.add(m.getWorldPosition(new THREE.Vector3()))).sub(m.position);   // world offset -> parent space
      // part id this mesh stands for: its own name or the nearest named ancestor
      let id = "", o: THREE.Object3D | null = m;
      while (o && !id) { id = o.name; o = o.parent; }
      return { m, mat, orig: orig as THREE.Material, home: m.position.clone(), dir, order: dist, key: id, base: { color: mat.color.clone(), opacity: mat.opacity, transparent: mat.transparent, emissive: mat.emissive?.clone() } };
    });
    const maxOrder = Math.max(1, ...pieces.map((p) => p.order));
    for (const p of pieces) p.order = Math.round((1 - p.order / maxOrder) * 6);              // inner pieces leave last
    return { root, pieces };
  }, [scene, def, rotY]);

  useEffect(() => { const off = pieces.map((p) => detailCull(p.m)); return () => off.forEach((f) => f()); }, [pieces]);

  useFrame(({ clock }) => {
    const mine = v.machine === def.id, other = v.mode !== "factory" && v.machine !== null && !mine;
    const faulted = new Set(v.sim.machineFaults(def.id).filter((f) => v.sim.game.revealed(f) && !fx.fresh.has(f.partId)).map((f) => glbKey(f.partId)));
    const thermal = v.thermal && mine, open = bench.s?.machineId === def.id;
    for (const p of pieces) {
      const e = explodeProgress(explodeRef.current, p.order, 6);
      p.m.position.copy(p.home).addScaledVector(p.dir, e);
      const red = faulted.has(p.key) && !thermal;
      p.m.userData.keep = red;
      const plain = !red && !thermal && !open && !(v.xray && (mine || v.mode === "factory")) && !other;
      const want = plain ? p.orig : p.mat;
      if (p.m.material !== want) p.m.material = want;
      if (plain) continue;                                     // shared original material: nothing to update
      let opacity = p.base.opacity, transparent = p.base.transparent;
      p.mat.color.copy(red ? RED : p.base.color);
      if (p.mat.emissive) { p.mat.emissive.copy(red ? RED : p.base.emissive ?? new THREE.Color(0)); p.mat.emissiveIntensity = red ? 2 + 2 * Math.sin(clock.elapsedTime * 7) : 1; }
      if (thermal) { p.mat.color.copy(COLD); if (p.mat.emissive) { p.mat.emissive.copy(COLD); p.mat.emissiveIntensity = 0.4; } opacity = 0.1; transparent = true; }
      else if (open && !red) { p.mat.color.lerp(XRAY, 0.5); opacity = 0.16; transparent = true; }
      else if (!red && v.xray && (mine || v.mode === "factory")) { p.mat.color.lerp(XRAY, 0.6); opacity = 0.2; transparent = true; }
      if (other) { opacity = Math.min(opacity, v.sim.line.ghost); transparent = true; }
      if (p.mat.transparent !== transparent) { p.mat.transparent = transparent; p.mat.needsUpdate = true; }
      p.mat.opacity = opacity; p.mat.depthWrite = opacity >= 0.5;
    }
  });

  const onClick = (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); v.selectMachine(def.id); };
  return <primitive object={root} onClick={onClick} onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); v.isolate(def.id); }} />;
}
