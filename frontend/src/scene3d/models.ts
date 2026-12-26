// Optional real CAD meshes, listed in public/models/manifest.json:
//   "PRS": "/models/press.glb"                          part override: every mesh named after a part id (e.g. "PRS.brgIn")
//                                                       replaces that part's procedural geometry (keeps everything else)
//   "PRS": { "url": "/models/press.glb", "assembled": true }   same, exported straight from CAD: every part sits at its
//                                                       place in the machine (origin on the floor, metres, Y up) and
//                                                       brings its own finishes (scripts/cad_to_glb.mjs writes such a file)
//   "CNC": { "url": "/models/cnc.glb", "replace": true, "keep": ["CNC.spbrg"], "rotY": 1.57 } whole machine (keep = procedural
//                                                       parts / sub-assemblies still shown inside, e.g. the fault-carrying internals): the model replaces the procedural one, is fitted
//                                                       to the machine footprint, and each of its meshes still explodes,
//                                                       turns to glass in X-ray and goes red when named after a faulted part
// Export from Blender: Y up, metres; name meshes after part ids where you want part-level faults.
import { useEffect, useState } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { counted } from "./startup";
import { weld } from "./weld";
import { mergePieces, type Piece } from "./merge";
import { asset } from "../web";

type V3 = [number, number, number];
/** `place`: where a kept part stands on the downloaded model, when its own spot is off (part id -> pos in its parent). */
type Entry = string | { url: string; replace?: boolean; assembled?: boolean; keep?: string[]; rotY?: number; keepOffset?: V3; place?: Record<string, V3> };
export interface ModelSpec { url: string; replace: boolean; assembled: boolean; keep: string[]; rotY: number; keepOffset: V3; place: Record<string, V3> }
let manifest: Promise<Record<string, Entry>> | null = null;   // fetched once
const loadManifest = () => (manifest ??= counted(fetch(asset("models/manifest.json")).then((r) => (r.ok ? r.json() : {})).catch(() => ({})) as Promise<Record<string, Entry>>));

/** Model for a machine: { url, replace }, null (procedural CAD), or undefined until the manifest is read. */
export function useModelUrl(machineId: string) {
  const [m, setM] = useState<ModelSpec | null | undefined>(undefined);
  useEffect(() => { loadManifest().then((all) => {
    const e = all[machineId];
    setM(!e ? null : typeof e === "string" ? { url: asset(e), replace: false, assembled: false, keep: [], rotY: 0, keepOffset: [0, 0, 0], place: {} }
      : { url: asset(e.url), replace: !!e.replace, assembled: !!e.assembled, keep: e.keep ?? [], rotY: e.rotY ?? 0, keepOffset: e.keepOffset ?? [0, 0, 0], place: e.place ?? {} });
  }); }, [machineId]);
  return m;
}

/** GLTFLoader strips . : / [ ] from node names, so "PRS.brgIn" arrives as "PRSbrgIn". */
export const glbKey = (partId: string) => partId.replace(/[[\].:/]/g, "");

/** All meshes of one part as a single geometry in machine coordinates, finishes in the vertices (merge.ts). */
function assembledPart(node: THREE.Object3D) {
  const pieces: Piece[] = [];
  node.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as THREE.MeshStandardMaterial, u = m.userData as { relief?: number; grime?: boolean; glow?: number };
    pieces.push({ id: String(pieces.length), geometry: mesh.geometry, matrix: mesh.matrixWorld,
      finish: { color: m.color.clone(), rough: m.roughness, metal: m.metalness, relief: u.relief, glow: u.glow, grime: u.grime } });
  });
  if (!pieces.length) return null;
  const { geometry } = mergePieces(pieces);
  geometry.userData.assembled = true;
  return geometry;
}
/** One part, in its own frame, drawn with the material preset of the part it replaces. */
function plainPart(node: THREE.Object3D) {
  const inv = node.matrixWorld.clone().invert(), geos: THREE.BufferGeometry[] = [];
  node.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const g = mesh.geometry.clone().applyMatrix4(inv.clone().multiply(mesh.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
    geos.push(g.index ? g.toNonIndexed() : g);
  });
  return geos.length ? weld(mergeGeometries(geos)!) : null;   // welded: shared vertices once
}
/** sanitized part id -> geometry from a loaded glTF scene. */
export function useGlbParts(url: string, assembled = false) {
  const { scene } = useGLTF(url, false, true);         // Meshopt-compressed .glb supported (decoder bundled, no CDN)
  const [parts] = useState(() => {
    const out = new Map<string, THREE.BufferGeometry>();
    scene.updateMatrixWorld(true);
    scene.traverse((node) => {
      const g = node.name ? (assembled ? assembledPart : plainPart)(node) : null;
      if (g) out.set(node.name, g);
    });
    return out;
  });
  return parts;
}
