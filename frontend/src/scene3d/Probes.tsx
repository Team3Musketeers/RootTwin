// Measurement tags in 3D: each probe reading floats above the measured part (value, ISO zone colour, gauge, what it
// means) with a "Tag as faulty" button when a work order on that machine still needs its diagnosis.
import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { TOOLS, type Reading } from "../twin/diagnostics";
import { partById } from "../twin/registry";
import { objects } from "./context";
import { fx, now, partBox } from "./fx";
import { labelVisible } from "./hud";
import { useRefresh } from "./perf";

export interface Probe extends Reading { at: number; key: number }
export const probes = {
  list: [] as Probe[],
  seq: 1,
  canTag: (_partId: string) => false,
  onTag: (_partId: string) => {},
  add(r: Reading) { this.list = [{ ...r, at: now(), key: this.seq++ }, ...this.list.filter((p) => p.partId !== r.partId)].slice(0, 4); },
  clear() { this.list = []; },
};
export const LEVEL_COLOR = { ok: "#30a46c", watch: "#f0a020", alarm: "#f0565b", na: "#a0a8b5" } as const;
const LEVEL_TEXT = { ok: "normal", watch: "watch", alarm: "abnormal", na: "no reading" } as const;

function Tag({ p }: { p: Probe }) {
  const g = useRef<THREE.Group>(null), card = useRef<HTMLDivElement>(null);
  const lift = useMemo(() => {
    const o = objects.get(p.partId);
    return o ? partBox(o).getSize(new THREE.Vector3()).y / 2 + 0.18 : 0.3;
  }, [p.partId]);
  useFrame(({ camera, gl }) => {
    const o = objects.get(p.partId);
    if (!g.current || !o) return;
    const pose = fx.pose.get(p.partId);
    if (pose) g.current.position.copy(pose.pos); else o.getWorldPosition(g.current.position);
    g.current.position.y += lift;
    if (card.current) card.current.style.visibility = labelVisible(g.current.position, camera, gl.domElement) ? "visible" : "hidden";
  });
  const c = LEVEL_COLOR[p.level];
  return (
    <group ref={g}>
      <Html center zIndexRange={[25, 10]} style={{ pointerEvents: "none" }}>
        <div ref={card} className="rt-pop w-56 rounded-[5px] border border-white/10 bg-hmi-panel/95 p-2 text-cap text-hmi-text shadow-xl" style={{ boxShadow: `inset 3px 0 0 ${c}` }}>
          <div className="flex items-center gap-1.5 label">
            <span>{TOOLS[p.tool].name}</span><span className="truncate normal-case tracking-normal text-hmi-text/80">· {partById(p.partId)?.name}</span>
          </div>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="num text-[17px] font-semibold" style={{ color: c }}>{p.value}</span>
            <span className="num text-cap text-hmi-muted">{p.unit}</span>
            <span className="ml-auto rounded-[3px] border px-1 text-cap uppercase" style={{ borderColor: `${c}80`, color: c }}>{LEVEL_TEXT[p.level]}</span>
          </div>
          {p.level !== "na" && <div className="mt-1 h-1 overflow-hidden rounded bg-white/10"><div className="rt-grow h-1 rounded" style={{ width: `${Math.max(4, Math.min(100, p.gauge * 100))}%`, background: c }} /></div>}
          <p className="mt-1 leading-snug text-hmi-muted">{p.detail}</p>
          {probes.canTag(p.partId) && p.level !== "na" && (
            <button style={{ pointerEvents: "auto" }} onClick={(e) => { e.stopPropagation(); probes.onTag(p.partId); }}
                    className="mt-1.5 w-full rounded-[4px] border border-alarm/50 bg-alarm/10 py-1 text-cap font-medium text-[#fca5a5] hover:bg-alarm/20">
              Tag as the faulty part</button>)}
        </div>
      </Html>
    </group>
  );
}

export function Probes() {
  useRefresh(4, () => probes.list.length > 0);             // new readings, expiry, "tag" button availability
  const t = now();
  probes.list = probes.list.filter((p) => t - p.at < 25);
  return <>{probes.list.map((p) => <Tag key={p.key} p={p} />)}</>;
}
