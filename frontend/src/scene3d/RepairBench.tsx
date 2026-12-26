// 3D side of the repair bench: the parts cart (blue ESD tray on a trolley), scrap bin and spare-parts crate next to the
// machine, slot marks, the drop target (pulsing ring + dashed guide) for the next part, and the snap flashes.
import { useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import { bench, benchClick, expected, homeWorld, TRAY_Y, updateBench, type Bench } from "./bench";
import { objects } from "./context";
import { fx, now, partBox } from "./fx";
import { useRefresh } from "./perf";

const labelCache = new Map<string, THREE.CanvasTexture>();
function labelTex(text: string, bg: string, fg = "#ffffff") {
  const key = text + bg + fg;
  if (labelCache.has(key)) return labelCache.get(key)!;
  const cv = document.createElement("canvas");
  cv.width = 256; cv.height = 64;
  const c = cv.getContext("2d")!;
  c.fillStyle = bg; c.fillRect(0, 0, 256, 64);
  c.fillStyle = fg; c.font = "bold 34px Arial"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  labelCache.set(key, t);
  return t;
}

/** Open box (bin / crate) standing on the floor, label on the front. */
function Bin({ size, color, label, labelBg }: { size: [number, number, number]; color: string; label: string; labelBg: string }) {
  const [w, h, d] = size, t = 0.025;
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 }), [color]);
  return (
    <group>
      <mesh position={[0, t / 2, 0]} material={mat} castShadow receiveShadow><boxGeometry args={[w, t, d]} /></mesh>
      {([[0, h / 2, d / 2 - t / 2, w, h, t], [0, h / 2, -d / 2 + t / 2, w, h, t], [w / 2 - t / 2, h / 2, 0, t, h, d], [-w / 2 + t / 2, h / 2, 0, t, h, d]] as number[][]).map(([x, y, z, a, b, c], i) => (
        <mesh key={i} position={[x, y, z]} material={mat} castShadow receiveShadow><boxGeometry args={[a, b, c]} /></mesh>))}
      <mesh position={[0, h * 0.62, d / 2 + 0.002]}><planeGeometry args={[w * 0.8, w * 0.2]} /><meshBasicMaterial map={labelTex(label, labelBg)} toneMapped={false} /></mesh>
    </group>
  );
}

function Cart({ b }: { b: Bench }) {
  const { w, d } = b.cart;
  const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: "#9aa3ad", metalness: 0.85, roughness: 0.35 }), []);
  const tray = useMemo(() => new THREE.MeshStandardMaterial({ color: "#1d4f91", roughness: 0.7 }), []);
  const shelf = useMemo(() => new THREE.MeshStandardMaterial({ color: "#56606c", roughness: 0.8 }), []);      // painted: bare metal would mirror the roof lights
  const local = useMemo(() => Object.fromEntries(Object.entries(b.cart.slots).map(([id, p]) => {
    const l = p.clone().sub(b.cart.pos).applyAxisAngle(new THREE.Vector3(0, 1, 0), -b.cart.yaw);
    return [id, [l.x, l.z] as [number, number]];
  })), [b]);
  const marks = useMemo(() => Object.fromEntries(Object.keys(b.cart.slots).map((id) =>
    [id, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false })])), [b]);
  useFrame(({ clock }) => {
    const exp = expected(b);
    for (const [id, m] of Object.entries(marks)) {
      const next = id === exp && b.where[id] === "tray" && (!b.challenge || b.hint);
      m.color.set(next ? "#ff8a1f" : b.where[id] === "tray" ? "#cbd5e1" : "#64748b");
      m.opacity = next ? 0.6 + 0.4 * Math.sin(clock.elapsedTime * 6) : b.where[id] === "tray" ? 0.5 : 0.25;
    }
  });
  const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [x * (w / 2 - 0.04), z * (d / 2 - 0.04)]);
  // invisible click targets: a slot counts as the part lying in it, the crate as the new part (small or hollow parts
  // such as a bearing ring are hard to hit with the pointer)
  const hit = (id: () => string | null) => ({
    onClick: (ev: ThreeEvent<MouseEvent>) => { ev.stopPropagation(); const i = id(); if (i) benchClick(i); },
    onPointerOver: (ev: ThreeEvent<PointerEvent>) => { ev.stopPropagation(); if (b.phase === "assemble" && id()) document.body.style.cursor = "pointer"; },
    onPointerOut: () => { document.body.style.cursor = ""; },
  });
  return (
    <group position={b.cart.pos} rotation={[0, b.cart.yaw, 0]}>
      {/* trolley: two shelves, legs, push handle, casters */}
      <mesh position={[0, TRAY_Y - 0.045, 0]} material={tray} castShadow receiveShadow><boxGeometry args={[w, 0.05, d]} /></mesh>
      {([[0, d / 2], [0, -d / 2]] as const).map(([x, z], i) => <mesh key={`a${i}`} position={[x, TRAY_Y, z]} material={tray}><boxGeometry args={[w, 0.06, 0.02]} /></mesh>)}
      {([[w / 2, 0], [-w / 2, 0]] as const).map(([x, z], i) => <mesh key={`b${i}`} position={[x, TRAY_Y, z]} material={tray}><boxGeometry args={[0.02, 0.06, d]} /></mesh>)}
      <mesh position={[0, 0.26, 0]} material={shelf} castShadow receiveShadow><boxGeometry args={[w - 0.04, 0.025, d - 0.04]} /></mesh>
      {legs.map(([x, z], i) => <mesh key={`l${i}`} position={[x, (TRAY_Y - 0.07) / 2 + 0.07, z]} material={steel} castShadow><cylinderGeometry args={[0.018, 0.018, TRAY_Y - 0.07, 10]} /></mesh>)}
      {legs.map(([x, z], i) => <mesh key={`c${i}`} position={[x, 0.04, z]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.04, 0.04, 0.03, 14]} /><meshStandardMaterial color="#111827" roughness={0.9} /></mesh>)}
      <mesh position={[-w / 2 - 0.05, TRAY_Y + 0.12, 0]} rotation={[Math.PI / 2, 0, 0]} material={steel}><cylinderGeometry args={[0.014, 0.014, d * 0.8, 10]} /></mesh>
      {/* slot marks on the tray: one outline per part, its own footprint */}
      {Object.entries(local).map(([id, [x, z]]) => {
        const [sw, sd] = b.cart.size[id].map((v) => v - 0.04), t = 0.016;
        return (
          <group key={id} position={[x, TRAY_Y - 0.018, z]}>
            {([[0, -sd / 2, sw, t], [0, sd / 2, sw, t], [-sw / 2, 0, t, sd], [sw / 2, 0, t, sd]] as number[][]).map(([mx, mz, a, c], i) => (
              <mesh key={i} position={[mx, 0, mz]} material={marks[id]}><boxGeometry args={[a, 0.004, c]} /></mesh>))}
          </group>);
      })}
      <group position={[w / 2 + 0.55, 0, 0]}><Bin size={[0.55, 0.6, 0.55]} color="#b91c1c" label="SCRAP" labelBg="#7f1d1d" /></group>
      <group position={[-(w / 2 + 0.55), 0, 0]}>
        <Bin size={[0.6, 0.42, 0.45]} color="#475569" label="NEW PARTS" labelBg="#15803d" />
        <mesh visible={false} position={[0, 0.3, 0]} {...hit(() => (b.where[b.partId] === "crate" ? b.partId : null))}><boxGeometry args={[0.6, 0.6, 0.45]} /></mesh>
      </group>
      {Object.entries(local).map(([id, [x, z]]) => (
        <mesh key={`hit-${id}`} visible={false} position={[x, TRAY_Y + 0.12, z]} {...hit(() => (b.where[id] === "tray" ? id : null))}>
          <boxGeometry args={[b.cart.size[id][0], 0.24, b.cart.size[id][1]]} />
        </mesh>))}
    </group>
  );
}

/** Stable identity: drei <Line> rebuilds its geometry whenever `points` changes identity. */
const GUIDE_PTS: [number, number, number][] = [[0, 0, 0], [0, 0.01, 0]];

const sizeCache = new Map<string, number>();
function radiusOf(id: string) {
  if (!sizeCache.has(id)) {
    const o = objects.get(id);
    const s = o ? partBox(o).getBoundingSphere(new THREE.Sphere()).radius : 0.2;
    sizeCache.set(id, Math.max(0.12, Math.min(0.7, s * 0.9)));
  }
  return sizeCache.get(id)!;
}

export function RepairBench() {
  useRefresh(10, () => !!bench.s);                        // bench steps (clicks, assembly order) show within 0.1 s
  const [, force] = useState(0);
  const ring = useRef<THREE.Mesh>(null);
  const guide = useRef<any>(null);
  const flashes = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock, camera }) => {
    if (updateBench()) force((x) => x + 1);
    const b = bench.s, exp = b ? expected(b) : null;
    const show = !!b && !!exp && (!b.challenge || b.hint) && !Object.keys(b.flights).length;
    if (ring.current) {
      ring.current.visible = show;
      if (show) {
        ring.current.position.copy(homeWorld(exp!));
        ring.current.quaternion.copy(camera.quaternion);
        ring.current.scale.setScalar(radiusOf(exp!) * (1 + 0.15 * Math.sin(clock.elapsedTime * 5)));
      }
    }
    if (guide.current) {
      guide.current.visible = show;
      if (show) {
        const from = fx.pose.get(exp!)?.pos ?? homeWorld(exp!), to = homeWorld(exp!);
        guide.current.geometry.setPositions([from.x, from.y, from.z, to.x, to.y, to.z]);
        guide.current.material.dashOffset = -clock.elapsedTime * 0.4;
      }
    }
    const t = now();
    flashes.current.forEach((m, i) => {
      const f = fx.flashes[i];
      if (!m) return;
      const k = f ? (t - f.t0) / 0.6 : 1;
      m.visible = !!f && k < 1;
      if (!f || k >= 1) return;
      m.position.copy(f.pos); m.quaternion.copy(camera.quaternion);
      m.scale.setScalar(0.1 + k * 0.6);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(f.color); mat.opacity = 1 - k;
    });
  });
  const b = bench.s;
  return (
    <>
      {b && <Cart key={b.opened} b={b} />}
      <mesh ref={ring} visible={false} renderOrder={30}>
        <torusGeometry args={[1, 0.06, 8, 48]} />
        <meshBasicMaterial color="#ff8a1f" transparent opacity={0.95} depthTest={false} toneMapped={false} />
      </mesh>
      <Line ref={guide} points={GUIDE_PTS} color="#ff8a1f" dashed dashSize={0.08} gapSize={0.06} lineWidth={1.6} visible={false} depthTest={false} transparent />
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} ref={(m) => { flashes.current[i] = m; }} visible={false} renderOrder={31}>
          <torusGeometry args={[1, 0.05, 8, 48]} />
          <meshBasicMaterial transparent depthTest={false} toneMapped={false} />
        </mesh>))}
    </>
  );
}
