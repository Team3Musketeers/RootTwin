// A machine of the line: picks what draws it (procedural CAD parts, real robot / AMR / glTF meshes, or a whole real model
// with some CAD parts kept inside), then adds what belongs to it in the hall: beacon stack, part callouts, control station.
// The part tree itself, its motion and its highlights are in rig.ts (no React per part).
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import type { MachineDef, V3 } from "../twin/types";
import { AMR_DIR, useAmrMeshes } from "./amrMeshes";
import { useAsset } from "./assetLoader";
import { hovered, objects, useView } from "./context";
import { fx } from "./fx";
import { GlbMachine } from "./GlbMachine";
import { labelVisible, roomRight } from "./hud";
import { mergePieces, trs, type Piece } from "./merge";
import { glbKey, useGlbParts, useModelUrl } from "./models";
import { PaintMaterial } from "./paint";
import { MachineRig, type Glb, type RigPart } from "./rig";
import { ROBOT_MODELS, useRobotMeshes } from "./robotMeshes";
import { asset } from "../web";

const tmpV = new THREE.Vector3(), tmpW = new THREE.Vector3();

// ------------------------------------------------------------------ callouts
const TAGS = 5;                                        // hovered, selected and up to three faulted parts at once
/** Name tag and leader line of a part, following it. One element is reused for whatever part it has to show. */
function Callout({ rig, pick }: { rig: MachineRig; pick: () => RigPart | undefined }) {
  const g = useRef<THREE.Group>(null), tag = useRef<HTMLDivElement>(null), text = useRef<HTMLSpanElement>(null), number = useRef<HTMLSpanElement>(null);
  const shown = useRef(""), width = useRef(0);
  const line = useMemo(() => {
    const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
    const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: "#8a94a6", transparent: true, opacity: 0.8 }));
    l.frustumCulled = false; l.raycast = () => undefined; l.userData.helper = true;
    return l;
  }, []);
  useFrame(({ camera, gl }) => {
    if (!g.current || !tag.current) return;
    const n = pick();
    let on = !!n && n.shown && !fx.pose.has(n.part.id);
    if (on) on = labelVisible(tmpV.copy(n!.labelAt).applyMatrix4(n!.group.matrixWorld), camera, gl.domElement);   // never under the HUD
    g.current.visible = on;
    tag.current.style.display = on ? "block" : "none";
    if (!on) return;
    if (shown.current !== n!.part.id) { shown.current = n!.part.id; number.current!.textContent = n!.part.partNumber; text.current!.textContent = ` ${n!.part.name}`; width.current = tag.current.offsetWidth; }
    tag.current.style.translate = roomRight() < width.current + 12 ? "-100% -50%" : "0 -50%";          // on the free side, never over a panel
    tag.current.style.borderColor = n!.fault ? "#ef4444" : hovered.part === n!.part.id ? "#64748b" : "#38bdf8";
    const at = tmpW.setFromMatrixPosition(n!.group.matrixWorld), p = line.geometry.attributes.position as THREE.BufferAttribute;
    rig.root.worldToLocal(tmpV); rig.root.worldToLocal(at);
    g.current.position.copy(tmpV);
    p.setXYZ(1, at.x - tmpV.x, at.y - tmpV.y, at.z - tmpV.z); p.needsUpdate = true;
  });
  return (
    <group ref={g} visible={false} userData={{ helper: true }}>
      <primitive object={line} />
      <Html zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <div ref={tag} style={{ display: "none" }} className="whitespace-nowrap border-l-2 rounded-[3px] border border-white/10 bg-[#141820]/90 px-1.5 py-0.5 text-cap text-[#e6eaf0] shadow-sm backdrop-blur">
          <span ref={number} style={{ fontFamily: "var(--font-mono)", color: "#8a94a6" }} /><span ref={text} />
        </div>
      </Html>
    </group>
  );
}
/** Tags for the hovered, selected and faulted parts, or for every part with "All labels" in the exploded view. */
function Callouts({ rig, explodeRef }: { rig: MachineRig; explodeRef: { current: number } }) {
  const v = useView(), part = v.part;
  if (v.labels) return <>{rig.parts.map((n) => <Callout key={n.part.id} rig={rig} pick={() => (explodeRef.current > 0.25 || n.fault || n.part.id === part || n.part.id === hovered.part ? n : undefined)} />)}</>;
  const faulted = (i: number) => { for (const n of rig.parts) if (n.fault && n.part.id !== part && n.part.id !== hovered.part && i-- === 0) return n; };
  return <>{Array.from({ length: TAGS }, (_, i) =>
    <Callout key={i} rig={rig} pick={() => (i === 0 ? rig.get(hovered.part) : i === 1 ? (part !== hovered.part ? rig.get(part) : undefined) : faulted(i - 2))} />)}</>;
}

// ------------------------------------------------------------------ parts
/** The part tree of a machine. Clicks go to the game tools first (repair bench, find-the-part quiz, probes). */
function Parts({ def, glb, explodeRef }: { def: MachineDef; glb: Glb; explodeRef: { current: number } }) {
  const v = useView(), view = useRef(v);
  view.current = v;
  const rig = useMemo(() => new MachineRig(def, glb), [def, glb]);
  useEffect(() => rig.attach(), [rig]);
  useFrame(({ clock, camera }) => rig.update(view.current, explodeRef.current, clock.elapsedTime, camera));
  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const id = e.object.userData.part as string | undefined;
    if (id && hovered.part !== id) { v.hover(id); document.body.style.cursor = "pointer"; }
  };
  return (
    <>
      <primitive object={rig.root}
                 onClick={(e: ThreeEvent<MouseEvent>) => {
                   e.stopPropagation();
                   const id = e.object.userData.part as string;
                   if (v.pick?.(id, def.id)) return;
                   if (v.machine === def.id && v.mode !== "factory") v.selectPart(id); else v.selectMachine(def.id);
                 }}
                 onDoubleClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); v.isolate(def.id); }}
                 onPointerOver={over} onPointerMove={over}
                 onPointerOut={() => { v.hover(null); document.body.style.cursor = ""; }} />
      {v.machine === def.id && <Callouts rig={rig} explodeRef={explodeRef} />}
    </>
  );
}
type PartsProps = { def: MachineDef; explodeRef: { current: number } };
const AmrParts = (p: PartsProps) => <Parts {...p} glb={useAmrMeshes()} />;
const RobotParts = (p: PartsProps) => <Parts {...p} glb={useRobotMeshes(p.def.id)} />;
const GlbParts = ({ url, assembled, ...p }: PartsProps & { url: string; assembled: boolean }) => <Parts {...p} glb={useGlbParts(url, assembled)} />;
/** Only some CAD parts (part ids or sub-assembly ids) next to a real model; the others keep their place, unseen. */
function KeptParts({ keep, place, def: own, ...p }: PartsProps & { keep: string[]; place: Record<string, V3> }) {
  const def = useMemo<MachineDef>(() => ({ ...own, subAssemblies: own.subAssemblies.map((s) => ({ ...s, parts: s.parts.map((x) => (place[x.id] ? { ...x, pos: place[x.id] } : x)) })) }), [own, place]);
  const glb = useMemo(() => {
    const out = new Map<string, THREE.BufferGeometry | null>();
    for (const s of def.subAssemblies) for (const x of s.parts) if (!keep.includes(x.id) && !keep.includes(s.id)) out.set(glbKey(x.id), null);
    return out;
  }, [def, keep]);
  return <Parts {...p} def={def} glb={glb} />;
}

// ------------------------------------------------------------------ beacon stack
/** Critical-fault beacons that want to light up their surroundings (machine id -> world position + pulse 0..1). */
const alarmGlow = new Map<string, { pos: THREE.Vector3; level: number }>();
const LAMPS = ["#ff1a1a", "#ffb020", "#22c55e"];       // red / amber / green (IEC 60073)
const stacks = new Map<number, THREE.BufferGeometry>();
/** The whole stack as one geometry with one lamp lit (-1 = none); four exist, shared by all machines. */
function stackGeometry(lit: number) {
  let g = stacks.get(lit);
  if (!g) {
    const cyl = (r: number, h: number, r2 = r) => new THREE.CylinderGeometry(r, r2, h, 20);
    const piece = (geometry: THREE.BufferGeometry, y: number, finish: Piece["finish"]): Piece => ({ id: String(y), geometry, matrix: trs([0, y, 0]), finish });
    g = mergePieces([
      piece(cyl(0.02, 0.36), 0.18, { color: "#9ca3af", rough: 0.35, metal: 0.9 }), piece(cyl(0.05, 0.05, 0.02), 0.01, { color: "#2f343c", rough: 0.5, metal: 0.3 }),
      ...LAMPS.map((color, i) => piece(cyl(0.055, 0.09), 0.61 - i * 0.1, { color, rough: 0.3, metal: 0, glow: i === lit ? 4 : 0 })),
      piece(cyl(0.05, 0.04, 0.055), 0.68, { color: "#1f2937", rough: 0.5, metal: 0 }),
    ]).geometry;
    stacks.set(lit, g);
  }
  return g;
}
/** Where each stack stands (machine frame): on the machine's own top, or on a guard post of the fenced cells. */
const STACK_AT: Record<string, [number, number | null, number]> = { WLD: [3.4, 2.2, 3.8], PAL: [4.2, 2.2, 2.2], PRS: [-0.95, null, 0.4], PLC: [0.8, null, 0.1], CNC: [0.75, null, 0.45] };
const down = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0);
function Beacon({ def, explodeRef }: PartsProps) {
  const v = useView(), ref = useRef<THREE.Mesh>(null), placed = useRef(false);
  const mat = useMemo(() => new PaintMaterial(), []);
  useEffect(() => () => { alarmGlow.delete(def.id); mat.dispose(); }, [def.id, mat]);
  const [x, fixed, z] = STACK_AT[def.id] ?? [0, null, 0];
  useLayoutEffect(() => {                                    // stand on what is really there
    const root = objects.get(def.id), m = ref.current;
    if (!root || !m) return;
    let y = fixed;
    if (y === null) {
      root.updateWorldMatrix(true, true);
      down.set(root.localToWorld(new THREE.Vector3(x, 12, z)), DOWN);
      const body = root.children.filter((o) => o.userData.body), hit = down.intersectObjects(body, true)[0];
      y = hit ? root.worldToLocal(hit.point.clone()).y : def.size[1];
    }
    m.position.set(x, y, z); m.updateMatrix(); placed.current = true;
  }, [def, x, z, fixed]);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    m.visible = placed.current && explodeRef.current === 0;     // nothing to stand on while the machine is taken apart
    const faults = v.sim.machineFaults(def.id), crit = faults.some((f) => f.severity === "critical");
    const lit = crit ? 0 : faults.length ? 1 : v.sim.rt[def.id].status === "RUN" && v.sim.line.state === "RUNNING" ? 2 : -1;
    const pulse = 0.5 + 0.5 * Math.abs(Math.sin(clock.elapsedTime * 5)), g = stackGeometry(lit);
    if (m.geometry !== g) m.geometry = g;
    mat.gain.value = lit === 2 ? 0.75 : pulse;
    if (crit && v.mode === "factory") {
      const a = alarmGlow.get(def.id) ?? { pos: new THREE.Vector3(), level: 0 };
      m.getWorldPosition(a.pos).y += 0.6; a.level = pulse; alarmGlow.set(def.id, a);
    } else alarmGlow.delete(def.id);
  });
  return <mesh ref={ref} geometry={stackGeometry(-1)} material={mat} visible={false} matrixAutoUpdate={false} />;
}

/** A small fixed pool of red point lights, moved to the critical beacons each frame. One light per beacon would put
 *  ~8 lights in every lit pixel's shader for the whole session; a fixed count also never forces a shader recompile. */
export function AlarmLights({ count }: { count: number }) {
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  useFrame(() => {
    const on = [...alarmGlow.values()];
    lights.current.forEach((l, i) => {
      if (!l) return;
      const a = on[i];
      l.intensity = a ? 3 * a.level : 0;
      if (a) l.position.copy(a.pos);
    });
  });
  return <>{Array.from({ length: count }, (_, i) => <pointLight key={i} ref={(l) => { lights.current[i] = l; }} color="#ff1a1a" distance={4} intensity={0} />)}</>;
}

// ------------------------------------------------------------------ machine
export function MachineView({ def, children, groupRef, exteriorOnly }: { def: MachineDef; exteriorOnly?: boolean; children?: ReactNode; groupRef?: (g: THREE.Group | null) => void }) {
  const v = useView(), explodeRef = useRef(0), group = useRef<THREE.Group>(null);
  const model = useModelUrl(def.id);
  const robots = useAsset(ROBOT_MODELS[def.id] ? asset(`models/robots/${ROBOT_MODELS[def.id][0].dir}/base_link.dae`) : null);
  const amr = useAsset(def.type === "agv" ? `${AMR_DIR}/mir_250_base.stl` : null);
  useLayoutEffect(() => {
    const g = group.current;
    if (!g) return;
    objects.set(def.id, g);
    if (!groupRef) { g.updateMatrix(); g.matrixAutoUpdate = false; }                  // bolted to the floor
    return () => { objects.delete(def.id); };
  }, [def.id, groupRef]);
  useFrame((_, dt) => {
    const target = v.machine === def.id && v.mode === "exploded" ? v.explode : 0;
    explodeRef.current += (target - explodeRef.current) * Math.min(1, dt * 4);     // smooth, frame-rate independent
    if (Math.abs(target - explodeRef.current) < 0.002) explodeRef.current = target;  // settled: the parts merge again
  });
  const known = model !== undefined && robots !== undefined && amr !== undefined;       // which files exist is still being checked
  const p = { def, explodeRef };
  return (
    <group ref={(g) => { (group as { current: THREE.Group | null }).current = g; groupRef?.(g); }}
           position={def.position} rotation={[0, def.rotation ?? 0, 0]}>
      {known && <Suspense fallback={null}>
        <group userData={{ body: true }}>
          {robots ? <RobotParts {...p} /> : amr ? <AmrParts {...p} />
            : !model ? <Parts {...p} glb={null} />
            : !model.replace ? <GlbParts {...p} url={model.url} assembled={model.assembled} />
            : <>
                <GlbMachine url={model.url} def={def} explodeRef={explodeRef} rotY={model.rotY} />
                {!exteriorOnly && <group position={model.keepOffset}><KeptParts {...p} keep={model.keep} place={model.place} /></group>}
              </>}
        </group>
        {/* same boundary as the body: mounted once the real model is there to stand on */}
        {!exteriorOnly && def.id !== "CNV" && def.type !== "agv" && <Beacon {...p} />}
      </Suspense>}
      {children}
    </group>
  );
}
