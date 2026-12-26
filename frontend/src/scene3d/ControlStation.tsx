// Operator control station next to each machine (IEC 60204-1 / ISO 13850 colours): Start (green), Stop (red),
// Reset (blue), AUTO/MANUAL key selector, latching E-stop mushroom on a yellow plate, pilot lamp, and a spoked
// handwheel that adjusts the machine's main setpoint by dragging. Buttons are spring-returned (they dip and come back).
import { useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { stationAt } from "../twin/registry";
import type { MachineDef } from "../twin/types";
import { useView } from "./context";
import { cameraApi } from "./TwinCanvas";
import { labelVisible } from "./hud";
import { mergePieces, painted, trs, type Finish, type Piece } from "./merge";
import { paintMaterial } from "./paint";
import { player } from "./Worker";

const REACH = 2.6;
const tmp = new THREE.Vector3();      // m: in worker mode you must stand at the panel to operate it

// ------------------------------------------------------------------ shapes, made once and shared by every station
const SLOPE: [number, number, number] = [Math.PI / 6, 0, 0], FRONT = trs([0, 1.08, 0], SLOPE), WHEEL_AT: [number, number, number] = [0.22, 0.9, 0], WHEEL_TURN: [number, number, number] = [0, Math.PI / 2, 0];
const BUTTONS = [{ color: "#16a34a", x: -0.12, label: "I", m: "start" }, { color: "#dc2626", x: -0.05, label: "O", m: "stop" }, { color: "#2563eb", x: 0.02, label: "R", m: "reset" }] as const;
const STEEL: Finish = { color: "#9ca3af", rough: 0.28, metal: 0.92 };
const cyl = (r: number, r2: number, h: number, seg = 24) => new THREE.CylinderGeometry(r, r2, h, seg);
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const merged = (list: [THREE.BufferGeometry, THREE.Matrix4, Finish][]) =>
  mergePieces(list.map(([geometry, matrix, finish], i): Piece => ({ id: String(i), geometry, matrix, finish }))).geometry;
const lazy = <T,>(make: () => T) => { let v: T | undefined; return () => (v ??= make()); };
/** Everything that never moves: pedestal, enclosure, button collars, E-stop plate, wheel hub. */
const body = (hub: boolean) => {
  const onFront = (pos: number[]) => FRONT.clone().multiply(trs(pos));
  return merged([
    [cyl(0.04, 0.05, 1.06, 16), trs([0, 0.53, 0]), { color: "#4b5563", rough: 0.4, metal: 0.6 }],
    [cyl(0.16, 0.18, 0.02), trs([0, 0.01, 0]), { color: "#374151", rough: 0.45, metal: 0.5, grime: true }],
    [box(0.36, 0.06, 0.26), FRONT, { color: "#c9ccd1", rough: 0.45, metal: 0.2, relief: 0.2 }],
    ...BUTTONS.map((b): [THREE.BufferGeometry, THREE.Matrix4, Finish] => [cyl(0.036, 0.036, 0.01), onFront([b.x, 0.028, 0.07]), STEEL]),
    [box(0.1, 0.004, 0.09), onFront([0, 0.032, -0.07]), { color: "#facc15", rough: 0.5, metal: 0 }],
    [cyl(0.018, 0.02, 0.025, 16), onFront([0, 0.04, -0.07]), { color: "#1f2937", rough: 0.6, metal: 0 }],
    ...(hub ? [[cyl(0.025, 0.03, 0.05, 16), trs(WHEEL_AT, WHEEL_TURN).multiply(trs([0, 0, -0.02], [Math.PI / 2, 0, 0])), { color: "#4b5563", rough: 0.4, metal: 0.8 }] as [THREE.BufferGeometry, THREE.Matrix4, Finish]] : []),
  ]);
};
const SHAPE = {
  body: lazy(() => body(false)), bodyHub: lazy(() => body(true)),
  buttons: BUTTONS.map((b) => lazy(() => painted(cyl(0.028, 0.028, 0.022), { color: b.color, rough: 0.3, metal: 0, glow: 0.15 }))),
  selector: lazy(() => painted(cyl(0.026, 0.026, 0.02), { color: "#111827", rough: 0.4, metal: 0 })),
  key: lazy(() => painted(box(0.044, 0.016, 0.01), { color: "#d1d5db", rough: 0.3, metal: 0.8 })),
  mushroom: lazy(() => painted(new THREE.SphereGeometry(0.035, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), { color: "#e11d1d", rough: 0.25, metal: 0 })),
  wheel: lazy(() => merged([
    [new THREE.TorusGeometry(0.11, 0.012, 10, 40), trs(), STEEL],
    ...[0, 1, 2].map((i): [THREE.BufferGeometry, THREE.Matrix4, Finish] => [box(0.22, 0.012, 0.012), trs([0, 0, 0], [0, 0, (i * Math.PI * 2) / 3]), STEEL]),
    [cyl(0.012, 0.012, 0.07, 12), trs([0.1, 0, 0.04], [Math.PI / 2, 0, 0]), { color: "#111827", rough: 0.6, metal: 0 }],
  ])),
};

/** Spring-returned push button: dips when pressed and comes back. */
function Button({ i, onPress }: { i: number; onPress: () => void }) {
  const ref = useRef<THREE.Mesh>(null), t = useRef(10), { x, label } = BUTTONS[i];
  useFrame((_, dt) => { t.current += dt; if (ref.current && t.current < 2) ref.current.position.y = 0.04 - 0.012 * Math.exp(-t.current * 9); });
  return <mesh ref={ref} name={label} position={[x, 0.04, 0.07]} geometry={SHAPE.buttons[i]()} material={paintMaterial}
               onClick={(e) => { e.stopPropagation(); t.current = 0; onPress(); }}
               onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = "pointer"; }} onPointerOut={() => { document.body.style.cursor = ""; }} />;
}

export function ControlStation({ def }: { def: MachineDef }) {
  const v = useView();
  const rt = v.sim.rt[def.id];
  const wheelCtl = def.controls.find((c) => !/J\d$/.test(c.key) && c.key !== "grip");
  const local = stationAt(def);
  const world = useMemo(() => new THREE.Vector3(def.position[0] + local[0], 0, def.position[2] + local[2]), [def]);   // machines are not rotated
  const lamp = useRef<THREE.MeshStandardMaterial>(null), wheel = useRef<THREE.Mesh>(null), key = useRef<THREE.Mesh>(null);
  const drag = useRef<{ x: number } | null>(null);
  const tag = useRef<HTMLDivElement>(null);

  /** Reach and ownership check before any physical action. */
  const can = () => {
    if (v.walk && Math.hypot(player.x - world.x, player.z - world.z) > REACH) { v.sim.log("warning", `Walk to the ${def.name} panel to operate it`); return false; }
    const owner = v.sim.owner[def.id];
    if (owner && owner !== v.floor.myName) { v.sim.log("warning", `${def.name} is operated by ${owner}`); return false; }
    return true;
  };
  const act = (a: Parameters<typeof v.act>[0], always = false) => { if (always || can()) v.act(a); };

  useFrame(({ clock, camera, gl }) => {
    const faulty = v.sim.machineFaults(def.id).length > 0;
    if (lamp.current) {
      lamp.current.color.set(faulty ? "#ff1a1a" : rt.status === "RUN" ? "#22c55e" : "#f59e0b");
      lamp.current.emissive.copy(lamp.current.color);
      lamp.current.emissiveIntensity = faulty ? 1.5 + Math.sin(clock.elapsedTime * 8) : 1.6;
    }
    if (wheel.current && wheelCtl) wheel.current.rotation.z = -((rt.set[wheelCtl.key] ?? 0) - wheelCtl.min) / (wheelCtl.max - wheelCtl.min) * Math.PI * 6;
    if (key.current) key.current.rotation.y = rt.manual ? Math.PI / 4 : -Math.PI / 4;
    if (tag.current) {                              // panel tag only for the machine in focus or the one the worker stands at
      // one tag only: in worker mode at the panel you stand at, unless your own worker tag already says you operate it
      const near = v.walk && Math.hypot(player.x - world.x, player.z - world.z) < 4 && v.sim.owner[def.id] !== v.floor.myName;
      tag.current.style.display = near && labelVisible(tmp.set(world.x, 1.5, world.z), camera, gl.domElement) ? "block" : "none";
    }
    if (tag.current && Math.round(clock.elapsedTime * 60) % 12 === 0) {      // ~5 Hz text refresh, no React render
      const o = v.sim.owner[def.id];
      tag.current.textContent = `${def.id} · ${rt.manual ? "MANUAL" : "AUTO"}${wheelCtl ? ` · ${wheelCtl.key} ${(rt.set[wheelCtl.key] ?? 0).toFixed(wheelCtl.step < 1 ? 2 : 0)}` : ""} · ${o ?? "unclaimed"}`;

    }
  });

  const onWheelDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (!wheelCtl || !can()) return;
    drag.current = { x: e.clientX };
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (cameraApi.controls) cameraApi.controls.enabled = false;
  };
  const onWheelMove = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current || !wheelCtl) return;
    const dv = ((e.clientX - drag.current.x) / 400) * (wheelCtl.max - wheelCtl.min);
    if (Math.abs(dv) < wheelCtl.step) return;
    drag.current.x = e.clientX;
    const nv = Math.min(wheelCtl.max, Math.max(wheelCtl.min, Math.round(((rt.set[wheelCtl.key] ?? 0) + dv) / wheelCtl.step) * wheelCtl.step));
    v.act({ m: "set", id: def.id, key: wheelCtl.key, v: nv });
  };
  const onWheelUp = () => { drag.current = null; if (cameraApi.controls) cameraApi.controls.enabled = true; };

  return (
    <group position={local}>
      {/* pedestal + enclosure with a 30° sloped front */}
      <mesh geometry={wheelCtl ? SHAPE.bodyHub() : SHAPE.body()} material={paintMaterial} castShadow receiveShadow />
      <group position={[0, 1.08, 0]} rotation={SLOPE}>
        {BUTTONS.map((b, i) => <Button key={b.m} i={i} onPress={() => act({ m: b.m, id: def.id })} />)}
        {/* AUTO / MANUAL key selector */}
        <mesh position={[0.11, 0.04, 0.07]} geometry={SHAPE.selector()} material={paintMaterial} onClick={(e) => { e.stopPropagation(); act({ m: "mode", id: def.id }); }} />
        <mesh ref={key} position={[0.11, 0.058, 0.07]} geometry={SHAPE.key()} material={paintMaterial} />
        {/* E-stop: red mushroom on a yellow plate (always allowed, no ownership check) */}
        <mesh position={[0, 0.05, -0.07]} geometry={SHAPE.mushroom()} material={paintMaterial} onClick={(e) => { e.stopPropagation(); act({ m: "estop", id: def.id }, true); }} />
        <mesh position={[-0.13, 0.04, -0.07]}><sphereGeometry args={[0.018, 16, 12]} /><meshStandardMaterial ref={lamp} toneMapped={false} /></mesh>
      </group>
      {/* handwheel (MPG / pressure valve) on the side: drag left-right to turn */}
      {wheelCtl && (
        <group position={WHEEL_AT} rotation={WHEEL_TURN}>
          <mesh ref={wheel} geometry={SHAPE.wheel()} material={paintMaterial} castShadow onPointerDown={onWheelDown} onPointerMove={onWheelMove} onPointerUp={onWheelUp} onPointerCancel={onWheelUp} />
        </group>
      )}
      <Html position={[0, 1.5, 0]} center zIndexRange={[12, 0]} style={{ pointerEvents: "none" }}>
        <div ref={tag} style={{ display: "none", fontFamily: "var(--font-mono)" }} className="whitespace-nowrap rounded-[3px] border border-white/10 bg-[#141820]/90 px-1.5 py-0.5 text-cap text-[#e6eaf0] shadow-sm backdrop-blur">{def.id}</div>
      </Html>
    </group>
  );
}
