// The 3D canvas: environment & lights, hall, machines, flow, camera rig with smooth fly-to / fit, bloom for beacons.
// Rendering cost follows the graphics tier (perf.ts); the canvas is memoised so the 5 Hz HUD refresh never re-renders
// the 3D tree (scene components animate in useFrame and subscribe to what they show).
import { Component, memo, Suspense, useRef, type ReactNode } from "react";
import { advance, Canvas, useFrame, useThree } from "@react-three/fiber";
import { CameraControls, ContactShadows, Environment, Lightformer } from "@react-three/drei";
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { MACHINES } from "../twin/registry";
import { objects, ViewContext, type ViewState } from "./context";
import { partBox } from "./fx";
import { DetailCull, FrameDriver, gfx, markActive, perfStats, useGfx } from "./perf";
import { AlarmLights } from "./MachineView";
import { Flow } from "./Flow";
import { Hall } from "./Hall";
import { ControlStation } from "./ControlStation";
import { MachineView } from "./MachineView";
import { Probes } from "./Probes";
import { Props } from "./Props";
import { RepairBench } from "./RepairBench";
import { Workers } from "./Worker";

export type CameraPreset = "overview" | "logistics" | "machining" | "assembly" | "packaging" | "control";
export const CAMERA_PRESETS: Record<CameraPreset, { label: string; pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { label: "Factory overview", pos: [-8, 34, 40], target: [-4, 0, 0] },
  logistics: { label: "Logistics & AGVs", pos: [-24, 14, 20], target: [-33, 0, 0] },
  machining: { label: "Machining & press", pos: [-6, 9, 15], target: [-5, 1.5, 0] },
  assembly: { label: "Robotic welding cell", pos: [19, 7, 11], target: [14, 1.5, 0] },
  packaging: { label: "Palletizing & outfeed", pos: [30, 8, 9], target: [24.5, 1, -1.5] },
  control: { label: "Electrical & control", pos: [2.5, 2.3, -8.6], target: [0, 1.3, -13] },   // below the catwalk
};

/** Camera directions for a machine, in its own frame (+z = operator side). */
export type ViewDir = "34" | "top" | "front" | "side";
const DIRS: Record<ViewDir | "bench", THREE.Vector3> = {
  "34": new THREE.Vector3(0.75, 0.62, 0.9), top: new THREE.Vector3(0, 1, 0.12), front: new THREE.Vector3(0, 0.32, 1), side: new THREE.Vector3(1, 0.32, 0),
  bench: new THREE.Vector3(0.3, 0.68, 1),                    // repair bench: from the operator side, the cart in the foreground
};
const yawQ = (o: THREE.Object3D) => {
  const q = o.getWorldQuaternion(new THREE.Quaternion());
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), new THREE.Euler().setFromQuaternion(q, "YXZ").y);
};

/** Imperative camera API used by the HUD (presets, fly to machine/part, views, turntable, reset). */
export const cameraApi = {
  controls: null as CameraControls | null,
  spin: false,                                   // turntable: slow orbit around the target until the user grabs the camera
  preset(p: CameraPreset) { const c = CAMERA_PRESETS[p]; this.controls?.setLookAt(...c.pos, ...c.target, true); },
  fit(id: string, padding = 1.2) {
    const o = objects.get(id);
    if (!o || !this.controls) return;
    const box = partBox(o);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const dist = Math.max(size.x, size.y, size.z) * 1.6 * padding + 1.2;
    this.controls.setLookAt(center.x + dist * 0.75, center.y + dist * 0.55, center.z + dist * 0.9, center.x, center.y, center.z, true);
  },
  /** Frame a box from a direction (world), far enough for the whole box to fit the 40 deg view. */
  frameBox(box: THREE.Box3, dir: THREE.Vector3 = DIRS["34"], pad = 1.1) {
    if (!this.controls || box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), r = box.getBoundingSphere(new THREE.Sphere()).radius;
    const eye = dir.clone().normalize().multiplyScalar((r / Math.sin((20 * Math.PI) / 180)) * pad).add(c);
    eye.y = Math.max(eye.y, 0.6);
    this.controls.setLookAt(eye.x, eye.y, eye.z, c.x, c.y, c.z, true);
  },
  /** Machine seen from a standard view (3/4, top, front, side), relative to the machine's own orientation; `extra`
   *  widens the framing (the repair cart). */
  view(id: string, kind: ViewDir | "bench", extra?: THREE.Box3) {
    const o = objects.get(id);
    if (!o) return;
    const box = partBox(o);
    if (extra) box.union(extra);
    this.frameBox(box, DIRS[kind].clone().applyQuaternion(yawQ(o)), kind === "34" ? 0.95 : kind === "bench" ? 0.8 : 0.9);
  },
};
const grabbed = new WeakSet<CameraControls>();
function bindControls(c: CameraControls | null) {        // stable ref callback: one listener per controls instance
  cameraApi.controls = c;
  if (c && !grabbed.has(c)) {
    grabbed.add(c);
    c.addEventListener("controlstart", () => { cameraApi.spin = false; });
    c.addEventListener("update", () => markActive(300));      // camera moving: render at the active frame rate
  }
}

function Spinner() {
  useFrame((_, dt) => { if (cameraApi.spin && cameraApi.controls) void cameraApi.controls.rotate(Math.min(dt, 0.05) * 0.32, 0, true); });
  return null;
}

if (import.meta.env.DEV) Object.assign(window, { __advance: advance, __objects: objects, __camera: cameraApi, __gfx: gfx, __perf: perfStats });   // dev-only: render frames / drive the camera from the console

/** Dev-only `__exportStatic()`: downloads the static hall as scene.glb for the AO bake (scripts/bake_ao.py). Run it
 *  from the factory overview; the exporter is imported on demand and never reaches the production bundle. */
function DevHandles() {
  const scene = useThree((s) => s.scene);
  if (import.meta.env.DEV) Object.assign(window, { __exportStatic: (o?: { download?: boolean }) => import("./bakeExport").then((m) => m.exportStatic(scene, o)) });
  return null;
}

/** Post-processing is optional: if it fails (lost WebGL context, old GPU) the scene renders without it instead of
 *  taking the whole app down. */
class Optional extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn("Post-processing disabled:", e); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** Stable identity: drei's ContactShadows rebuilds (and leaks) its two render targets whenever `scale` changes identity. */
const SHADOW_SCALE: [number, number] = [80, 30];

function Ticker({ v }: { v: ViewState }) {
  useFrame((_, dt) => {                                    // the render loop drives the simulation, in steps of <= 0.1 s
    for (let d = Math.min(dt, 0.5); d > 1e-6; d -= 0.1) v.sim.tick(Math.min(d, 0.1));   // (idle frame rate keeps sim time right)
  });
  return null;
}

const SUN_DIR = new THREE.Vector3(18, 30, 14).normalize();
const tmpT = new THREE.Vector3(), tmpR = new THREE.Vector3(), tmpU = new THREE.Vector3();
/** Hall lights. Intensities follow the hall dimmer every frame (no React render). The sun's shadow frustum follows the
 *  camera target and shrinks with zoom (10-45 m half-size), snapped to whole shadow texels so edges do not shimmer:
 *  close-ups get ~1 cm shadow texels instead of 5 cm for a fixed hall-wide frustum. */
function Lights({ v, shadows, mapSize }: { v: ViewState; shadows: boolean; mapSize: number }) {
  const hemi = useRef<THREE.HemisphereLight>(null), fill = useRef<THREE.DirectionalLight>(null), sun = useRef<THREE.DirectionalLight>(null);
  const scene = useThree((s) => s.scene);
  const ext = useRef(0);
  useFrame(({ camera }) => {
    const k = v.sim.line.lighting;
    if (hemi.current) hemi.current.intensity = 0.9 * k;
    if (fill.current) fill.current.intensity = 0.55 * k;
    scene.environmentIntensity = 0.8 * k;
    const s = sun.current;
    if (!s) return;
    s.intensity = 2.2 * k;
    if (!shadows) return;
    const c = cameraApi.controls;
    if (c) c.getTarget(tmpT); else tmpT.set(-4, 0, 0);
    const e = THREE.MathUtils.clamp(camera.position.distanceTo(tmpT) * 1.3, 10, 45);
    const cam = s.shadow.camera;
    if (Math.abs(e - ext.current) > ext.current * 0.08) {        // re-fit only on a real zoom change
      ext.current = e;
      cam.left = -e; cam.right = e; cam.top = e; cam.bottom = -e; cam.near = 1; cam.far = 140;
      cam.updateProjectionMatrix();
    }
    const texel = (2 * ext.current) / mapSize;                    // snap the target to the shadow texel grid
    tmpR.crossVectors(SUN_DIR, THREE.Object3D.DEFAULT_UP).normalize(); tmpU.crossVectors(tmpR, SUN_DIR);
    const r = Math.round(tmpT.dot(tmpR) / texel) * texel, u = Math.round(tmpT.dot(tmpU) / texel) * texel, f = tmpT.dot(SUN_DIR);
    tmpT.copy(tmpR).multiplyScalar(r).addScaledVector(tmpU, u).addScaledVector(SUN_DIR, f);
    s.target.position.copy(tmpT); s.target.updateMatrixWorld();
    s.position.copy(tmpT).addScaledVector(SUN_DIR, 70);
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={["#dfe9f5", "#3b3a36", 0.9]} />
      <directionalLight ref={fill} position={[-20, 18, -16]} intensity={0.55} color="#c7dcff" />
      <directionalLight ref={sun} position={[18, 30, 14]} intensity={2.2} color="#fff1dc" castShadow={shadows} key={mapSize}
                        shadow-mapSize={[mapSize, mapSize]} shadow-bias={-0.0003} shadow-normalBias={0.02} />
    </>
  );
}

export const TwinCanvas = memo(function TwinCanvas({ view }: { view: ViewState }) {
  const g = useGfx();
  const structures = view.mode === "factory";
  return (
    <Canvas shadows frameloop="never" dpr={[1, Math.min(g.dpr, window.devicePixelRatio || 1)]} camera={{ position: CAMERA_PRESETS.overview.pos, fov: 40, near: 0.1, far: 400 }}
            gl={{ antialias: true, toneMapping: THREE.NeutralToneMapping, powerPreference: "high-performance" }} onPointerMissed={() => view.hover(null)}>
      <ViewContext.Provider value={view}>
        {/* industrial atmosphere: light haze instead of a black void, warm key + cool fill + bounce from the floor */}
        <color attach="background" args={["#1a1f27"]} />
        <fog attach="fog" args={["#1a1f27", 55, 150]} />
        <Lights v={view} shadows={g.shadows} mapSize={g.shadowMap} />
        <Suspense fallback={null}>
          {/* CC0 HDRI (Poly Haven "Industrial Pipe and Valve 01"), shipped locally: reflections on metal and floor */}
          <Environment files="/hdri/industrial_pipe_and_valve_01_1k.hdr" environmentIntensity={0.8}>
            {/* studio softboxes baked into the env map: crisp highlight streaks on paint, chrome and glass */}
            <Lightformer form="rect" intensity={3} position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={[40, 4, 1]} />
            <Lightformer form="rect" intensity={1.6} position={[-20, 6, 10]} rotation-y={Math.PI / 3} scale={[12, 3, 1]} />
            <Lightformer form="rect" intensity={1.6} position={[20, 6, -10]} rotation-y={-Math.PI / 3} scale={[12, 3, 1]} />
            <Lightformer form="ring" color="#bae6fd" intensity={2} position={[0, 4, 20]} scale={4} />
          </Environment>
        </Suspense>
        <Hall quality={g.reflections} structures={structures} />
        <ContactShadows position={[-3, 0.005, 0]} scale={SHADOW_SCALE} resolution={g.tier === "low" ? 1024 : 2048} blur={1.6} opacity={0.75} far={3} frames={1} color="#0a0c10" />
        {MACHINES.filter((m) => m.type !== "agv").map((m) => (
          <MachineView key={m.id} def={m}>{m.id !== "CNV" && (view.mode === "factory" || view.machine === m.id) && <ControlStation def={m} />}</MachineView>))}
        <AlarmLights count={g.lights} />
        <group name="dynamic">{/* not part of the baked AO (bakeExport.ts) */}
          <Workers />
          <Flow />
          <RepairBench />
          <Probes />
        </group>
        <Props />
        <Ticker v={view} />
        <Spinner />
        <FrameDriver />
        <DetailCull />
        {import.meta.env.DEV && <DevHandles />}
        <CameraControls ref={bindControls} maxPolarAngle={Math.PI / 2.05} minDistance={1.5} maxDistance={120} smoothTime={0.45} />
        {g.post && (<Optional key={g.tier}>
          {g.ao ? (
            <EffectComposer multisampling={0} enableNormalPass={false}>
              <N8AO aoRadius={1.1} distanceFalloff={0.8} intensity={3} quality="medium" halfRes />
              {/* threshold 1: only HDR emissives (LEDs, laser beams, crimson faults, arcs) bloom */}
              <Bloom intensity={0.9} luminanceThreshold={1} luminanceSmoothing={0.15} mipmapBlur />
              <ToneMapping mode={ToneMappingMode.NEUTRAL} />
              <SMAA />
            </EffectComposer>
          ) : (
            <EffectComposer multisampling={0} enableNormalPass={false}>
              <Bloom intensity={0.9} luminanceThreshold={1} luminanceSmoothing={0.15} mipmapBlur />
              <ToneMapping mode={ToneMappingMode.NEUTRAL} />
              <SMAA />
            </EffectComposer>
          )}
        </Optional>)}
      </ViewContext.Provider>
    </Canvas>
  );
});
