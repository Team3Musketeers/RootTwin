// Loading screen while the factory's models, textures and HDRI stream in (drei useProgress): progress bar with a
// shimmer, asset count and the file being loaded, then a fade. Later lazy loads only show a small corner pill.
import { useProgress } from "@react-three/drei";
import { useEffect, useState } from "react";

const base = (s: string) => decodeURIComponent(s.split(/[?#]/)[0].split("/").pop() ?? s);

export function Loading() {
  const { active, progress, item, loaded, total } = useProgress();
  const [phase, setPhase] = useState<"show" | "fade" | "gone">("show");
  const [t0] = useState(() => performance.now());
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 400); return () => clearInterval(t); }, []);
  const settled = !active && (progress >= 100 || performance.now() - t0 > 1800);
  useEffect(() => {
    if (phase === "show" && (settled || performance.now() - t0 > 30000)) { const t = setTimeout(() => setPhase("fade"), 300); return () => clearTimeout(t); }
    if (phase === "fade") { const t = setTimeout(() => setPhase("gone"), 650); return () => clearTimeout(t); }
  }, [phase, settled, t0]);
  if (phase === "gone") {
    return active ? (
      <div className="glass rt-drop pointer-events-none absolute right-3 top-3 z-30 flex items-center gap-2 px-2.5 py-1 text-[10.5px] text-hmi-muted">
        <span className="rt-spin block h-3 w-3 rounded-full border border-hmi-dim border-t-sel" />Loading {base(item)} <span className="num">{progress.toFixed(0)}%</span>
      </div>) : null;
  }
  return (
    <div className={`absolute inset-0 z-50 grid place-items-center bg-[radial-gradient(ellipse_at_center,#1a2130_0%,#0d1015_70%)] transition-opacity duration-500 ${phase === "fade" ? "pointer-events-none opacity-0" : "opacity-100"}`}>
      <div className="rt-pop w-[340px]">
        <div className="text-[22px] font-semibold tracking-tight">Root<span className="text-hmi-muted">Twin</span></div>
        <div className="mt-0.5 text-[11px] text-hmi-muted">Loading the factory: machines, robots, textures, lighting</div>
        <div className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-white/[.06]">
          <div className="h-full rounded-full bg-sel transition-[width] duration-300 ease-out" style={{ width: `${Math.max(3, progress)}%` }} />
          <div className="rt-shimmer absolute inset-0" />
        </div>
        <div className="mt-2 flex justify-between gap-3 text-[10.5px] text-hmi-dim">
          <span className="truncate">{item ? base(item) : "Preparing the scene"}</span>
          <span className="num shrink-0">{loaded}/{Math.max(total, loaded)} · {progress.toFixed(0)}%</span>
        </div>
        <div className="mt-5 space-y-1.5" aria-hidden>
          {[78, 64, 70].map((w, i) => <div key={i} className="rt-shimmer h-2 rounded" style={{ width: `${w}%`, animationDelay: `${i * 120}ms` }} />)}
        </div>
      </div>
    </div>
  );
}
