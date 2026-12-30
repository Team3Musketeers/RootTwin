// The 3D canvas of the control room and the component lab: same light, frame governor and graphics tiers as the factory,
// but a quiet dark room and only a few draw calls, so it stays cool on a laptop.
import { Component, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { CameraControls, Environment } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { geometryFor } from "../../scene3d/cad";
import { ENVIRONMENT, SoftLight } from "../../scene3d/light";
import { FrameDriver, markActive, pixelRatio, useCanvasKey, useGfx } from "../../scene3d/perf";
import { DrawChanges } from "../../scene3d/still";
import type { DriveSpec } from "../pack";
import { asset } from "../../web";
import { AXIS } from "./models";
import { PartRig } from "./rig";

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <div className="grid h-full place-items-center text-hmi-muted">3D is not available in this browser. Everything else works.</div> : this.props.children; }
}
export const camera: { controls: CameraControls | null; aspect: number; again: (() => void) | null } = { controls: null, aspect: 1.6, again: null };
/** Looks at `target` from a direction, close enough that `span` metres fill the picture; `wide`: this many metres must fit
 *  from left to right. */
export function frame(target: THREE.Vector3Tuple, span: number, dir: THREE.Vector3Tuple = [0.35, 0.5, 1], move = true, wide = 0) {
  const d = new THREE.Vector3(...dir).normalize().multiplyScalar(Math.max(span * 1.45, wide / 2 / (Math.tan((16 * Math.PI) / 180) * camera.aspect))), c = camera.controls;
  camera.again = () => frame(target, span, dir, false, wide);                  // the canvas was not there yet, or has another shape now
  if (!c) return;
  void c.setLookAt(target[0] + d.x, target[1] + d.y, target[2] + d.z, ...target, move && !matchMedia("(prefers-reduced-motion: reduce)").matches);
  markActive(1200);
}

export const ROOM = "#1a1e24";
// One canvas for all tabs: a page puts its scene in (<Scene>), and says where on the page it is seen (<Window>). Changing
// tabs then costs nothing: no new graphics context, no shaders built twice.
const TABLE = { at: [0, 0, 0] as THREE.Vector3Tuple, half: 1.6 };                                  // what the sun has to light on the component table
const stage = { node: null as ReactNode, far: 26, sun: TABLE, el: null as HTMLElement | null, listeners: new Set<() => void>() }, tell = () => stage.listeners.forEach((l) => l());
const useStage = <T,>(read: () => T) => useSyncExternalStore((l) => { stage.listeners.add(l); return () => stage.listeners.delete(l); }, read);
/** `far`: how far the eye reaches before the room goes dark (m). */
export function Scene({ children, far = 26 }: { children: ReactNode; far?: number }) {
  useLayoutEffect(() => { stage.node = children; stage.far = far; tell(); return () => { if (stage.node === children) { stage.node = null; tell(); } }; }, [children, far]);
  return null;
}
/** The sun throws shadows around `at`, `half` metres to every side. Returns the undo. */
export function sunAt(at: THREE.Vector3Tuple, half: number) { const mine = (stage.sun = { at, half }); tell(); return () => { if (stage.sun === mine) { stage.sun = TABLE; tell(); } }; }
export function Window({ children, className = "" }: { children?: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const el = ref.current; stage.el = el; tell(); return () => { if (stage.el === el) { stage.el = null; tell(); } }; }, []);
  return <div ref={ref} className={`relative overflow-hidden ${className}`}>{children}</div>;
}
/** Lies behind the page and follows the window. It has nothing to do with what the page around it shows: without `memo` the clock in
 *  the header made it new several times a second, the camera was set again each time, and the picture ran at full speed for ever. */
export const Backstage = memo(function Backstage() {
  const el = useStage(() => stage.el), node = useStage(() => stage.node), far = useStage(() => stage.far), box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!el || !box.current) return;
    const fit = () => { const a = el.getBoundingClientRect(), b = box.current!; Object.assign(b.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` }); };
    fit(); const o = new ResizeObserver(fit); o.observe(el); window.addEventListener("resize", fit);
    return () => { o.disconnect(); window.removeEventListener("resize", fit); };
  }, [el]);
  return <div ref={box} className="fixed" style={{ visibility: el ? "visible" : "hidden" }}><OpsCanvas far={far}>{node}</OpsCanvas></div>;
});
const hold = (c: CameraControls | null) => { camera.controls = c; if (c) camera.again?.(); };

function OpsCanvas({ children, far }: { children: ReactNode; far: number }) {
  const g = useGfx(), key = useCanvasKey();
  return (
    <Guard>
      <Canvas key={key} shadows frameloop="never" dpr={pixelRatio(g)} camera={{ position: [1.2, 1.1, 2.4], fov: 32, near: 0.02, far: 120 }}
              gl={{ antialias: true, preserveDrawingBuffer: g.light, toneMapping: THREE.NeutralToneMapping, powerPreference: "high-performance" }}>
        <color attach="background" args={[ROOM]} />
        <fog attach="fog" args={[ROOM, far * 0.42, far]} />
        <hemisphereLight args={["#e8f0fa", "#565d68", 1.15]} />
        <SoftLight />
        <Sun />
        <Suspense fallback={null}><Environment files={asset("hdri/industrial_pipe_and_valve_01_1k.hdr")} environmentIntensity={ENVIRONMENT * 1.35} /></Suspense>
        {children}
        <Aspect />
        <CameraControls ref={hold} makeDefault smoothTime={0.4} maxPolarAngle={1.52} minDistance={0.25} maxDistance={70} onChange={() => markActive(250)} />
        {g.light && <DrawChanges />}
        <FrameDriver />
      </Canvas>
    </Guard>
  );
}

const SUN = new THREE.Vector3(3.5, 7, 4);
function Sun() {
  const g = useGfx(), { at, half } = useStage(() => stage.sun), ref = useRef<THREE.DirectionalLight>(null), size = half > 4 ? 2048 : 1024;
  useLayoutEffect(() => {
    const l = ref.current!, c = l.shadow.camera, away = Math.max(1, half / 5);
    l.position.copy(SUN).multiplyScalar(away).add(l.target.position.set(...at)); l.target.updateMatrixWorld();
    Object.assign(c, { left: -half, right: half, top: Math.min(half, 7), bottom: -Math.min(half, 7), near: 0.5, far: 20 * away }); c.updateProjectionMatrix();
    l.shadow.normalBias = 0.012 * Math.max(1, half / 4); l.shadow.bias = -0.0004;
    if (l.shadow.mapSize.x !== size) { l.shadow.mapSize.set(size, size); l.shadow.map?.dispose(); l.shadow.map = null; }
    markActive(300);
  }, [at, half, size]);
  return <directionalLight ref={ref} intensity={3.1} color="#fff1dc" castShadow={g.shadows} />;
}
const GRANITE = new THREE.MeshStandardMaterial({ color: "#2c3138", roughness: 0.46, metalness: 0.05 });
const Aspect = () => {
  const a = useThree((s) => s.size.width / Math.max(1, s.size.height));
  useEffect(() => { if (Math.abs(a - camera.aspect) > 0.02) { camera.aspect = a; camera.again?.(); } }, [a]);
  return null;
};

/** The granite table on which parts are measured, with a 100 mm grid cut into it. */
export function Table({ y = -AXIS, w = 1.7, d = 1.1 }) {
  const { slab, grid } = useMemo(() => {
    const g = geometryFor({ kind: "rbox", size: [w, 0.09, d], r: 0.012 }), p: number[] = [];
    for (let x = -Math.floor(w * 5 - 0.5) / 10; x < w / 2 - 0.02; x += 0.1) p.push(x, 0, -d / 2 + 0.03, x, 0, d / 2 - 0.03);
    for (let z = -Math.floor(d * 5 - 0.5) / 10; z < d / 2 - 0.02; z += 0.1) p.push(-w / 2 + 0.03, 0, z, w / 2 - 0.03, 0, z);
    return { slab: g, grid: new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3)) };
  }, [w, d]);
  return (
    <group position={[0, y, 0]}>
      <mesh geometry={slab} material={GRANITE} position={[0, -0.0462, 0]} receiveShadow raycast={() => undefined} userData={{ noCull: true }} />
      <lineSegments geometry={grid} position={[0, 0.0004, 0]} raycast={() => undefined}><lineBasicMaterial color="#8892a0" transparent opacity={0.22} /></lineSegments>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.72, 0]} raycast={() => undefined}><circleGeometry args={[40, 40]} /><meshStandardMaterial color="#1f242b" roughness={0.95} /></mesh>
    </group>
  );
}

export interface PartProps { spec: DriveSpec; mode: string | null; wear: () => number; explode: number; xray: boolean; speed?: () => number; select?: string | null; onPick?: (id: string | null) => void }
/** One component on the table. */
export function Part({ spec, mode, wear, explode, xray, speed = () => 1, select = null, onPick }: PartProps) {
  const rig = useMemo(() => new PartRig(spec), [spec]), e = useRef(explode), quiet = useRef(0);
  useEffect(() => () => rig.dispose(), [rig]);
  useEffect(() => { rig.setMode(mode); }, [rig, mode]);
  useFrame((s, dt) => {
    const step = Math.min(dt, 0.1);
    e.current += (explode - e.current) * Math.min(1, step * 5);
    if (Math.abs(e.current - explode) > 0.003) markActive(200);
    quiet.current += (((explode > 0.05 ? 0 : speed()) - quiet.current)) * Math.min(1, step * 3);           // parts in the air do not turn
    rig.update({ time: s.clock.elapsedTime, dt: step, speed: quiet.current, explode: e.current, xray, wear: wear(), select });
  });
  const f = rig.model.focus;
  return <primitive object={rig.root} position={[-f[0], 0, -f[2]]} onClick={(ev: { stopPropagation(): void; object: THREE.Object3D; delta: number }) => {
    const id = ev.object.userData.piece as string | undefined;
    if (!onPick || !id || ev.delta > 4 || (xray && rig.get(id)?.def.housing)) return;                     // a drag, or the glass in front of the part
    ev.stopPropagation(); onPick(id); markActive(300);
  }} />;
}
