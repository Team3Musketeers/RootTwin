// The whole line in one view, driven by the running session: drives turn at the speed of their station, products queue in
// the buffers, and a component only gets a colour when somebody should look at it (ISA-101: normal is grey).
import { useEffect, useMemo, useRef } from "react";
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { paintMaterial, PaintMaterial, seeThrough } from "../../scene3d/paint";
import { markActive, need, useGfx } from "../../scene3d/perf";
import type { Look } from "../game";
import { conveyor, DECK, frames, K, layout, lite, outline, PITCH, SHAFT, track, type Body } from "./line";
import type { View } from "./damage";
import { PartRig } from "./rig";

export type Mark = "none" | "watch" | "plan" | "work" | "stop";
export const MARK: Record<Mark, string> = { none: "#59626e", watch: "#4c8ff5", plan: "#4c8ff5", work: "#f5c400", stop: "#f0565b" };
/** What to show for each component right now. */
export function marks(s: Look): Mark[] {
  const out: Mark[] = s.plant.comps.map(() => "none");
  for (const c of s.agents?.open() ?? []) { const top = c.suspects[0]; if (top && top.kind !== "none") out[top.comp] = c.state === "approved" ? "plan" : "watch"; }
  for (const j of s.world.jobs) if (j.state === "locking" || j.state === "working" || j.state === "clearing") out[j.comp] = "work";
  s.world.down.forEach((c) => { if (c >= 0) out[c] = "stop"; });
  return out;
}

export interface LineProps {
  session: Look; focus: number | null; explode: number; xray: boolean; mode: string | null; wear: () => number;
  running: () => boolean; onPick: (comp: number) => void; labels?: boolean;
}
const GHOST = new THREE.MeshBasicMaterial({ color: "#7f93ab", transparent: true, opacity: 0.055, depthWrite: false, side: THREE.DoubleSide }), EDGE = new THREE.LineBasicMaterial({ color: "#8fa3bb", transparent: true, opacity: 0.42 });
const BOXES = 90, PULSE = 5, m4 = new THREE.Matrix4(), color = new THREE.Color();

export function LineView({ session, focus, explode, xray, mode, wear, running, onPick, labels = true }: LineProps) {
  const { plant } = session, bays = useMemo(() => layout(plant), [plant]), steel = useMemo(() => frames(bays), [bays]), belt = useMemo(() => conveyor(bays), [bays]), way = useMemo(() => track(bays), [bays]);
  const parts = useMemo(() => bays.flatMap((b) => b.units.flatMap((uz, u) => b.places.map((p) => {
    const l = lite(p.model, paintMaterial);
    l.root.position.set(p.x, p.y, p.z + uz); l.root.scale.setScalar(K); l.root.userData.comp = p.comp;
    return { ...p, ...l, unit: u, bay: b, own: null as PaintMaterial | null, angle: 0, phase: 0 };
  }))), [bays]);
  const ghosts = useMemo(() => bays.map((b) => ({ x: b.x, back: b.units[b.units.length - 1], ...outline(b.station.machine) })), [bays]);
  const pads = useRef<THREE.InstancedMesh>(null), boxes = useRef<THREE.InstancedMesh>(null), speeds = useRef(plant.stations.map(() => 1)), glass = useMemo(() => { const g = seeThrough(); g.opacity = 0.12; return g; }, []);
  const spec = focus === null ? null : plant.comps[focus].spec, rig = useMemo(() => (spec ? new PartRig(spec) : null), [spec]), e = useRef(0), flow = useRef(0), sent = useRef({ pads: "", at: new Float64Array(BOXES).fill(NaN) }), g = useGfx();
  useEffect(() => () => rig?.dispose(), [rig]);
  useEffect(() => { rig?.setMode(mode); e.current = 0; }, [rig, mode]);
  useEffect(() => () => { setTimeout(() => { steel.dispose(); belt.dispose(); ghosts.forEach((g) => { g.solid.dispose(); g.edges.dispose(); }); parts.forEach((p) => p.own?.dispose()); glass.dispose(); }, 300); }, [steel, belt, ghosts, parts, glass]);          // later: the old picture may be drawn once more

  useFrame((s, dt0) => {
    const dt = Math.min(dt0, 0.1), w = session.world, go = running(), now = s.clock.elapsedTime, state = marks(session), stop = w.cal.inStop(w.t), home = focus === null ? -1 : plant.comps[focus].station;
    if (Math.abs(e.current - explode) > 0.003) { e.current += (explode - e.current) * Math.min(1, dt * 5); markActive(200); }
    plant.stations.forEach((_, i) => { const to = !go || stop || w.running(i) <= 0 ? 0 : w.speed[i]; const v = speeds.current[i]; speeds.current[i] = Math.abs(to - v) < 0.01 ? to : v + (to - v) * Math.min(1, dt * 2.5); });
    // on the light settings a mark pulses in a few steps a second: in between nothing has changed, and nothing is drawn
    const beat = g.light ? Math.floor(now * PULSE) / PULSE : now; let places = "";
    parts.forEach((p, k) => {
      const mark = p.unit === 0 ? state[p.comp] : "none", v = speeds.current[p.bay.station.index], hide = p.unit === 0 && home === p.bay.station.index && (p.comp === focus || e.current > 0.02);
      p.root.visible = !hide;
      p.angle += dt * v * 5; p.phase += dt * v * 1.5;
      const at = 0.5 - 0.5 * Math.cos(p.phase);
      for (const b of p.bodies as Body[]) { if (b.spin) b.mesh.rotation.x = p.angle * b.spin; if (b.slide) b.mesh.position.x = b.home.x + b.slide * at; }
      let mat: THREE.Material = paintMaterial;
      if (focus !== null && (home !== p.bay.station.index || p.unit > 0)) mat = glass;
      else if (mark !== "none") {
        const own = (p.own ??= new PaintMaterial()), pulse = mark === "stop" ? 0.5 + 0.5 * Math.sin(beat * 6) : mark === "watch" ? 0.35 + 0.25 * Math.sin(beat * 2.4) : 0.3;
        color.set(MARK[mark]); own.over.value.set(color.r, color.g, color.b, 0.3); own.emissive.copy(color); own.emissiveIntensity = pulse * 0.55; mat = own;
      }
      for (const b of p.bodies) { b.mesh.material = mat; b.mesh.castShadow = mat !== glass; }
      if (pads.current) {
        const show = focus === null || (home === p.bay.station.index && p.unit === 0 && e.current < 0.02);
        m4.makeScale(show ? p.model.len * K * 0.92 : 1e-6, 1, 1).setPosition(p.x + (p.model.len * K) / 2, DECK + 0.004, p.bay.units[p.unit] + (p.z > 0.5 * K ? 0.8 : 0.34) * K);
        pads.current.setMatrixAt(k, m4); pads.current.setColorAt(k, color.set(MARK[mark]).multiplyScalar(mark === "none" ? 0.55 : 1.6)); places += `${show ? 1 : 0}${mark}`;
      }
    });
    // an instance list counts as changed when it is sent: only when it is
    if (pads.current && places !== sent.current.pads) { sent.current.pads = places; pads.current.instanceMatrix.needsUpdate = true; if (pads.current.instanceColor) pads.current.instanceColor.needsUpdate = true; }
    if (rig && focus !== null) {
      const p = parts.find((x) => x.comp === focus && x.unit === 0)!;
      rig.root.position.copy(p.root.position); rig.root.scale.setScalar(K);
      rig.update({ time: now, dt, speed: e.current > 0.02 ? 0 : speeds.current[home], explode: e.current, xray, wear: wear() });
    }
    // products on the conveyor: as many as wait in each buffer, and a few on the way
    if (boxes.current && (boxes.current.visible = focus === null)) {
      if (go && !stop && w.running(plant.stations.length - 1) > 0) flow.current = (flow.current + dt * 0.35) % 0.42;
      let n = 0, moved = false; const { at } = sent.current;
      const put = (x: number) => { if (n < BOXES && x > way.x0 && x < way.x1) { if (!(Math.abs(at[n] - x) <= 1e-5)) { at[n] = x; moved = true; m4.makeTranslation(x, way.y, way.z); boxes.current!.setMatrixAt(n, m4); } n++; } };
      for (let i = -1; i < bays.length; i++) {
        const st = i >= 0 ? plant.stations[i] : null, full = i < 0 ? 5 : i === bays.length - 1 ? 4 : Math.round(9 * Math.min(1, w.buf[i] / Math.max(1, st!.buffer))), x1 = i + 1 < bays.length ? bays[i + 1].x - 0.3 : way.x1;
        for (let k = 0; k < full; k++) put(x1 - k * 0.42 + (full < 9 ? flow.current : 0) - 0.42);
      }
      boxes.current.count = n; if (moved) boxes.current.instanceMatrix.needsUpdate = true;
    }
    const turns = speeds.current.some((v) => v > 0), open = rig !== null && (Math.abs(e.current - explode) > 0.003 || wear() > 0.02);
    // the whole line is seen from 25 metres away, a box moves two pixels between two pictures: an integrated chip needs no more
    need.fps = open || (turns && (focus !== null || !g.light)) ? Infinity : turns ? (g.tier === "eco" ? 10 : 15) : state.some((m) => m === "stop" || m === "watch") ? PULSE : PULSE - 1;
  });
  useEffect(() => () => { need.fps = Infinity; }, []);
  const pick = (ev: { stopPropagation(): void; object: THREE.Object3D; delta: number }) => { if (ev.delta > 4) return; ev.stopPropagation(); let o: THREE.Object3D | null = ev.object; while (o && o.userData.comp === undefined) o = o.parent; if (o) onPick(o.userData.comp as number); };
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow raycast={() => undefined}><planeGeometry args={[160, 120]} /><meshStandardMaterial color="#1e2329" roughness={0.93} /></mesh>
      <mesh geometry={steel} material={paintMaterial} castShadow receiveShadow raycast={() => undefined} />
      <group visible={focus === null}><mesh geometry={belt} material={paintMaterial} castShadow receiveShadow raycast={() => undefined} />
      {ghosts.map((g, i) => <group key={i} position={[g.x, 0, g.back]}><mesh geometry={g.solid} material={GHOST} raycast={() => undefined} /><lineSegments geometry={g.edges} material={EDGE} raycast={() => undefined} /></group>)}</group>
      <group onClick={pick} onPointerOver={() => { document.body.style.cursor = "pointer"; }} onPointerOut={() => { document.body.style.cursor = ""; }}>
        {parts.map((p, i) => <primitive key={i} object={p.root} />)}
      </group>
      <instancedMesh ref={pads} args={[undefined, undefined, parts.length]} raycast={() => undefined} frustumCulled={false}><boxGeometry args={[1, 0.006, 0.05]} /><meshBasicMaterial toneMapped={false} /></instancedMesh>
      <instancedMesh ref={boxes} args={[undefined, undefined, BOXES]} raycast={() => undefined} frustumCulled={false} castShadow><boxGeometry args={[0.3, 0.2, 0.3]} /><meshStandardMaterial color="#847d70" roughness={0.85} /></instancedMesh>
      {rig && <primitive object={rig.root} />}
      {labels && focus === null && bays.map((b) => <Html key={b.station.id} position={[b.x, 3.35, b.units[b.units.length - 1] - 1.9]} center zIndexRange={[5, 0]} pointerEvents="none"><StationTag session={session} i={b.station.index} /></Html>)}
    </group>
  );
}
function StationTag({ session, i }: { session: Look; i: number }) {
  const ref = useRef<HTMLDivElement>(null), st = session.plant.stations[i];
  useEffect(() => {
    const show = () => {
      const w = session.world, el = ref.current?.lastElementChild as HTMLElement | null;
      if (!el) return;
      const text = w.cal.inStop(w.t) ? "planned stop" : w.down[i] >= 0 ? "stopped" : w.waits(i) ? "waiting" : w.running(i) <= 0 ? "in repair" : w.speed[i] < 1 ? `${Math.round(w.speed[i] * 100)} % speed` : "running";
      if (el.textContent !== text) { el.textContent = text; el.style.color = text === "stopped" ? "var(--color-alarm)" : text === "running" ? "var(--color-hmi-dim)" : "var(--color-hmi-muted)"; }
    };
    show(); const t = setInterval(show, 300);
    return () => clearInterval(t);
  }, [session, i]);
  return <div ref={ref} className="whitespace-nowrap text-center leading-tight"><div className="cond text-title font-semibold text-hmi-text max-[820px]:text-meta"><span className="max-[820px]:hidden">{st.name}</span><span className="hidden max-[820px]:inline">{st.id}</span></div><div className="text-meta text-hmi-dim max-[820px]:text-[9px]">running</div></div>;
}
/** What the camera frames: the whole line, or one component where it stands. */
export function viewOf(session: Look, focus: number | null, explode: number, spot?: View | null): { at: THREE.Vector3Tuple; span: number; dir: THREE.Vector3Tuple; wide: number } {
  const bays = layout(session.plant), n = bays.length;
  if (focus === null) return { at: [0, 1.25, -0.8], span: 4, dir: [0.03, 0.3, 1], wide: Math.max(3, n) * PITCH - 0.5 };
  const p = bays.flatMap((b) => b.places).find((x) => x.comp === focus)!, f = p.model.focus;
  if (spot) return { at: [p.x + spot.at[0] * K, p.y + spot.at[1] * K, p.z + spot.at[2] * K], span: spot.span * K, dir: spot.dir ?? [0.3, 0.42, 1], wide: 0 };
  return { at: [p.x + f[0] * K, SHAFT + (f[1] + explode * p.model.span * 0.17) * K, p.z + f[2] * K], span: p.model.span * K * (1.1 + explode * 0.5), dir: [0.3, 0.42, 1], wide: 0 };
}
