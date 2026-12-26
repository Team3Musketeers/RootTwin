// Factory hall: concrete slab with its floor paint, walls, high-bay racks, guard fences, catwalk and - seen from inside -
// the roof. The geometry is built once (hallParts.ts) and drawn as a handful of merged meshes. From outside the hall is
// a cutaway: whatever stands between the camera and the line is not drawn.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { ContactShadows, MeshReflectorMaterial } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HALL } from "../twin/layout";
import { MACHINES } from "../twin/registry";
import { useView } from "./context";
import { buildHall, SIGNS, WALKWAY } from "./hallParts";
import { realTexture } from "./materials";
import { PartBatch, type Piece } from "./merge";
import { PaintMaterial, paintMaterial } from "./paint";
import { useGfx } from "./perf";

const W = HALL.x1 - HALL.x0, D = HALL.z1 - HALL.z0, CX = (HALL.x0 + HALL.x1) / 2, CZ = (HALL.z0 + HALL.z1) / 2;
const TILE = 5;                                             // metres covered by one tile of the concrete scan

/** Scanned PBR set (Poly Haven) when downloaded, else null -> procedural fallback. */
function useScanned(set: string) {
  const [maps, setMaps] = useState<{ map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([realTexture(set, "diff", 1, true), realTexture(set, "nor_gl"), realTexture(set, "rough")]).then(([map, normalMap, roughnessMap]) => {
      if (!live || !map || !normalMap || !roughnessMap) return;
      for (const t of [map, normalMap, roughnessMap]) t.repeat.set(W / TILE, D / TILE);
      setMaps({ map, normalMap, roughnessMap });
    });
    return () => { live = false; };
  }, [set]);
  return maps;
}

/** Ambient occlusion baked in Blender (scripts/bake_ao.py) over the whole floor plane: soft contact darkening under
 *  machines, racks, posts and in the wall corners, at no runtime cost. undefined while checking, null (no AO, contact
 *  shadows instead) when the file is not there. */
function useFloorAo() {
  const [ao, setAo] = useState<THREE.Texture | null | undefined>(undefined);
  useEffect(() => {
    realTexture("bake", "floor_ao", 1).then((t) => {
      if (t) {
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.channel = 0;   // one image over the floor's own UVs
        t.flipY = false; t.needsUpdate = true;                     // Blender writes the image glTF-style (v = 0 on the first row)
      }
      setAo(t);
    });
  }, []);
  return ao;
}
/** three's aoMap only darkens indirect light (hemisphere, environment). Without shadow maps (Low) the sun is most of
 *  the floor's light, so the bake also takes AO_DIRECT of the direct light: it then reads as the contact shadow too.
 *  Chains the material's own onBeforeCompile (MeshReflectorMaterial has one) and keys its program apart. */
const AO_DIRECT = 0.8;
function aoOnDirect(m: THREE.Material) {
  if (m.userData.aoDirect) return;
  m.userData.aoDirect = true;
  const own = m.onBeforeCompile.bind(m), key = `${m.customProgramCacheKey()}|aoDirect`;
  m.onBeforeCompile = (sh, r) => {
    own(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace("#include <aomap_fragment>", `#include <aomap_fragment>
#ifdef USE_AOMAP
  reflectedLight.directDiffuse *= mix(1.0, ambientOcclusion, ${AO_DIRECT.toFixed(2)});
  reflectedLight.directSpecular *= mix(1.0, ambientOcclusion, ${AO_DIRECT.toFixed(2)});
#endif`);
  };
  m.customProgramCacheKey = () => key;
  m.needsUpdate = true;
}

/** Stable identity: drei's MeshReflectorMaterial rebuilds (and leaks) its four render targets whenever `blur` changes identity. */
const REFLECT_BLUR: [number, number] = [400, 120];
const AO_INTENSITY = 1;
/** The scan is a dark, worn slab; lifted to the light grey of a cared-for shop floor (same tint as the Last Warning page). */
const CONCRETE = new THREE.Color(2.65, 2.86, 3.05), CONCRETE_LOW = new THREE.Color(2.7, 3.03, 3.42);      // Low: the fill lamp leaves no cool sheen (light.tsx)
const PLAIN = new THREE.Color("#ffffff"), RELIEF = new THREE.Vector2(0.44, 0.44);

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
/** Speckled grey concrete, used until (or instead of) the scan. */
function concreteTexture() {
  let seed = 328; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const t = canvasTexture(512, 512, (g) => {
    g.fillStyle = "#7b8284"; g.fillRect(0, 0, 512, 512);
    for (let j = 0; j < 40000; j++) { g.fillStyle = j % 2 ? "#0619251a" : "#e0e8ee16"; g.fillRect(rnd() * 512, rnd() * 512, rnd() * 2, rnd() * 2); }
  });
  t.repeat.set(W / TILE, D / TILE);
  return t;
}
const hazardTexture = () => canvasTexture(128, 128, (g) => {
  g.fillStyle = "#23272c"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#d9a521";
  for (let i = -128; i < 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 32, 0); g.lineTo(i + 160, 128); g.lineTo(i + 128, 128); g.fill(); }
});
/** 50 x 100 mm welded mesh, 4 mm wire; one tile = 10 cm. */
const wireTexture = () => canvasTexture(64, 64, (g) => {
  g.fillStyle = "#20272d"; g.fillRect(0, 0, 2.6, 64); g.fillRect(32, 0, 2.6, 64); g.fillRect(0, 0, 64, 2.6);
});
/** Ground around the slab, fading out: the hall reads as a cutaway model on a table, not as an island in a void. */
const APRON = 42;
function apronTexture() {
  const S = 256, w = W + 2 * APRON, d = D + 2 * APRON;
  const t = canvasTexture(S, S, (g) => {
    const im = g.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = Math.max(0, Math.abs(((i + 0.5) / S - 0.5) * w) - W / 2), z = Math.max(0, Math.abs(((j + 0.5) / S - 0.5) * d) - D / 2);
      const a = Math.max(0, 1 - Math.hypot(x, z) / APRON);
      im.data.set([42, 53, 62, 255 * 0.9 * a * a], (j * S + i) * 4);
    }
    g.putImageData(im, 0, 0);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function Floor({ quality, ao }: { quality: boolean; ao: THREE.Texture | null }) {
  const low = useGfx().light;
  const concrete = useScanned("hangar_concrete_floor");
  const plain = useMemo(concreteTexture, []), apron = useMemo(apronTexture, []);
  const maps = concrete ? (low ? { map: concrete.map, roughnessMap: concrete.roughnessMap } : concrete) : { map: plain };   // the floor is most of the picture: no relief on Low
  const key = `${concrete ? "c" : "p"}${ao ? "a" : ""}${low ? "l" : ""}`;                       // a new map (shader define) needs a new material
  const floor = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => { const m = floor.current?.material; if (m && !Array.isArray(m)) aoOnDirect(m); }, [key, quality]);
  const look = { ...maps, color: !concrete ? PLAIN : low ? CONCRETE_LOW : CONCRETE, metalness: 0.09, normalScale: RELIEF, aoMap: ao, aoMapIntensity: AO_INTENSITY };
  return (
    <group>
      <mesh name="floor" ref={floor} rotation-x={-Math.PI / 2} position={[CX, 0, CZ]} receiveShadow>
        <planeGeometry args={[W, D]} />
        {quality
          ? <MeshReflectorMaterial resolution={1024} mixBlur={1.2} mixStrength={1.1} blur={REFLECT_BLUR} roughness={0.72} depthScale={0.5}
                                   minDepthThreshold={0.3} maxDepthThreshold={1.3} mirror={0.22} {...look} key={key} />
          : <meshStandardMaterial roughness={0.88} {...look} key={key} />}
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[CX, -0.03, CZ]} renderOrder={-1} userData={{ helper: true }}>
        <planeGeometry args={[W + 2 * APRON, D + 2 * APRON]} /><meshBasicMaterial map={apron} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Station signs, one texture for all of them: yellow code, dark plate (same sign as on the Last Warning page). */
function signs() {
  const w = 768, h = 192, n = SIGNS.length;
  const map = canvasTexture(w, h * n, (g) => SIGNS.forEach(([, text], i) => {
    const [code, name] = text.split("|"), y = i * h;
    g.fillStyle = "#14232d"; g.fillRect(0, y, w, h); g.fillStyle = "#d9992a"; g.fillRect(0, y, 218, h);
    g.fillStyle = "#14232d"; g.font = "bold 114px Arial"; g.fillText(code, 44, y + 138);
    g.fillStyle = "#dfe5e8"; g.font = "bold 62px Arial"; g.fillText(name.toUpperCase(), 255, y + 119, 484);
  }));
  const planes = SIGNS.map(([x], i) => {
    const p = new THREE.PlaneGeometry(3.6, 0.9).translate(x, 4.75, HALL.z0 + 0.6), uv = p.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / n);
    return p;
  });
  return { geometry: mergeGeometries(planes), map };
}

/** Merged meshes of the hall, built the first time it is shown. */
function build() {
  const parts = buildHall(), lamps = new PaintMaterial();                     // windows and luminaires follow the hall dimmer
  const mesh = (pieces: Piece[], material: THREE.Material = paintMaterial) => new PartBatch(pieces, material).mesh;
  const flat = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const m = new THREE.Mesh(geometry, material);
    m.receiveShadow = true; m.matrixAutoUpdate = false; m.raycast = () => undefined; m.userData.helper = true;
    return m;
  };
  const wire = wireTexture(); wire.repeat.set(10, 10);
  const marks = mesh(parts.marks); marks.castShadow = false;
  const sign = signs(), walk = new THREE.PlaneGeometry(WALKWAY.x1 - WALKWAY.x0, WALKWAY.w).rotateX(-Math.PI / 2).translate((WALKWAY.x0 + WALKWAY.x1) / 2, 0.003, WALKWAY.z);
  return {
    lamps, marks,
    back: mesh(parts.back, lamps), left: mesh(parts.left, lamps), inside: mesh(parts.inside, lamps), racks: mesh(parts.racks), plant: mesh(parts.plant),
    wire: flat(parts.wire, new THREE.MeshLambertMaterial({ map: wire, transparent: true, depthWrite: false, side: THREE.DoubleSide })),
    signs: flat(sign.geometry, new THREE.MeshStandardMaterial({ map: sign.map, roughness: 0.6 })),
    walk: flat(walk, new THREE.MeshStandardMaterial({ color: "#1f7a68", roughness: 0.8, transparent: true, opacity: 0.5, depthWrite: false })),   // green epoxy, the slab shows through
    hazards: flat(parts.hazards, new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.78 })),
  };
}
let hall: ReturnType<typeof build> | null = null;

/** Soft footprint shadow (occlusion + oil darkening) so machines sit on the floor instead of floating. */
export function footprintTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.filter = "blur(10px)"; g.fillStyle = "rgba(0,0,0,0.85)"; g.fillRect(22, 22, 84, 84);
  g.filter = "blur(4px)"; g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(30, 30, 68, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function Grounding() {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: footprintTexture(), transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -4 }), []);
  return (
    <group>
      {MACHINES.filter((m) => m.type !== "agv").map((m) => (
        <mesh key={m.id} material={mat} rotation-x={-Math.PI / 2} position={[m.position[0], 0.006, m.position[2]]} scale={[m.size[0] * 1.35 + 0.6, m.size[2] * 1.35 + 0.6, 1]} renderOrder={1}>
          <planeGeometry />
        </mesh>))}
    </group>
  );
}

/** Stable identity: drei's ContactShadows rebuilds (and leaks) its two render targets whenever `scale` changes identity. */
const SHADOW_SCALE: [number, number] = [80, 30];

export function Hall({ quality, structures }: { quality: boolean; structures: boolean }) {
  const v = useView(), ao = useFloorAo(), lowRes = useGfx().light;
  const h = (hall ??= build());
  useFrame(({ camera }) => {
    const { x, y, z } = camera.position, m = 1.2;
    h.lamps.gain.value = v.sim.line.lighting;
    h.back.visible = h.signs.visible = z > HALL.z0 + 0.2; h.left.visible = x > HALL.x0 + 0.2;
    h.inside.visible = y < HALL.height - 1.8 && z < HALL.z1 - m && x < HALL.x1 - m && h.back.visible && h.left.visible;
  });
  return (
    <group>
      <Floor quality={quality} ao={ao ?? null} />
      <primitive object={h.walk} /><primitive object={h.marks} /><primitive object={h.hazards} />
      {ao === null && (<>{/* no baked AO: the old runtime contact shadow (a 2048² render target) and footprint decals */}
        <Grounding />
        <ContactShadows position={[-3, 0.005, 0]} scale={SHADOW_SCALE} resolution={lowRes ? 1024 : 2048} blur={1.6} opacity={0.75} far={3} frames={1} color="#0a0c10" />
      </>)}
      <group visible={structures}>
        {[h.back, h.left, h.inside, h.racks, h.plant, h.signs, h.wire].map((m) => <primitive key={m.uuid} object={m} />)}
      </group>
    </group>
  );
}
