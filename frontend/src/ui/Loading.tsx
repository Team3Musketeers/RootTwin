// Loading screen while the factory's models, textures and lighting stream in (drei useProgress), shown as a line
// start-up checklist: each group of files ticks off when the loader moves past it, then the shaders are built (startup.ts)
// and the view fades in.
// Later lazy loads only show a small corner pill.
import { useProgress } from "@react-three/drei";
import { useEffect, useRef, useState } from "react";
import { usePhase } from "../scene3d/startup";

const base = (s: string) => decodeURIComponent(s.split(/[?#]/)[0].split("/").pop() ?? s);

/** Start-up steps, in the order the scene asks for them; a file belongs to the first step whose test matches. */
const STEPS: { id: string; label: string; test: (url: string) => boolean }[] = [
  { id: "hall", label: "Hall, racks and props", test: (u) => /textures\/|models\/polyhaven\//.test(u) || (/\.(jpe?g|png|ktx2)$/i.test(u) && !/models\//.test(u)) },
  { id: "robots", label: "Robots and AGV fleet", test: (u) => /models\/(robots|amr)\//.test(u) },
  { id: "machines", label: "Machines and stations", test: (u) => /\.(glb|gltf|stl|bin)$/i.test(u) },
  { id: "light", label: "Lighting", test: (u) => /\.(hdr|exr)$/i.test(u) },
  { id: "view", label: "Preparing the view", test: () => false },          // not a file: the last step, until the first frame
];
const stepOf = (url: string) => STEPS.find((s) => s.test(url))?.id;

function Mark({ state }: { state: "done" | "now" | "todo" }) {
  if (state === "done") return (
    <svg width="14" height="14" viewBox="0 0 14 14" className="rt-check shrink-0" aria-label="done"><circle cx="7" cy="7" r="6.5" className="fill-ok/20 stroke-ok" />
      <path d="M4 7.2 L6.1 9.2 L10 5" fill="none" className="stroke-ok" strokeWidth="1.6" /></svg>);
  if (state === "now") return <span className="rt-spin block h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] border-hmi-dim/50 border-t-sel" aria-label="loading" />;
  return <span className="block h-3.5 w-3.5 shrink-0 rounded-full border border-hmi-dim/60" aria-label="waiting" />;
}

export function Loading() {
  const { active, progress, item, loaded, total } = useProgress(), ready = usePhase() === "ready";
  const [phase, setPhase] = useState<"show" | "fade" | "gone">("show");
  const [t0] = useState(() => performance.now());
  const [, tick] = useState(0);
  const seen = useRef<string[]>([]);                      // step ids in the order files arrived
  const s = item ? stepOf(item) : undefined;
  if (s && !seen.current.includes(s)) seen.current.push(s);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 400); return () => clearInterval(t); }, []);
  const settled = !active && (progress >= 100 || performance.now() - t0 > 1800);
  useEffect(() => {
    if (phase === "show" && (ready || performance.now() - t0 > 60000)) { const t = setTimeout(() => setPhase("fade"), 100); return () => clearTimeout(t); }
    if (phase === "fade") { const t = setTimeout(() => setPhase("gone"), 650); return () => clearTimeout(t); }
  }, [phase, ready, t0]);
  if (phase === "gone") {
    return active ? (
      <div className="glass rt-drop pointer-events-none absolute bottom-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 px-2.5 py-1 text-cap text-hmi-muted">
        <span className="rt-spin block h-3 w-3 rounded-full border border-hmi-dim border-t-sel" />Loading {base(item)} <span className="num">{progress.toFixed(0)}%</span>
      </div>) : null;
  }
  const done = settled || progress >= 100;
  const state = (id: string): "done" | "now" | "todo" => {
    if (id === "view") return ready ? "done" : done ? "now" : "todo";
    if (done) return "done";
    const i = seen.current.indexOf(id), last = seen.current.length - 1;
    return i < 0 ? "todo" : i < last ? "done" : "now";
  };
  return (
    <div className={`absolute inset-0 z-50 grid place-items-center bg-hmi-bg transition-opacity duration-500 ${phase === "fade" ? "pointer-events-none opacity-0" : "opacity-100"}`}
         role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Loading the factory">
      <div className="rt-in w-[360px]">
        <div className="flex items-center gap-3">
          <svg width="34" height="34" viewBox="0 0 18 18" aria-hidden>
            <defs><clipPath id="load-clip"><rect width="18" height="18" rx="3" /></clipPath></defs>
            <g clipPath="url(#load-clip)"><rect width="18" height="18" className="fill-brand" />
              <path d="M-2 14 L4 20 M-2 6 L12 20 M4 0 L20 16 M12 0 L20 8" className="stroke-hmi-bg" strokeWidth="2.6" /></g>
          </svg>
          <div>
            <div className="cond text-[28px] font-semibold leading-none tracking-[0.01em]">Root<span className="text-hmi-muted">Twin</span></div>
            <div className="mt-1 text-meta text-hmi-muted">Starting the line 1 digital twin</div>
          </div>
        </div>
        <ul className="mt-6 space-y-2.5">
          {[...seen.current, ...STEPS.map((x) => x.id).filter((id) => !seen.current.includes(id))].map((id) => STEPS.find((x) => x.id === id)!).map((st) => {
            const k = state(st.id);
            return (
              <li key={st.id} className="flex items-center gap-2.5">
                <Mark state={k} />
                <span className={`cond text-body ${k === "todo" ? "text-hmi-dim" : "text-hmi-text"}`}>{st.label}</span>
                {k === "now" && st.id !== "view" && <span className="ml-auto truncate pl-3 text-cap text-hmi-dim">{base(item)}</span>}
              </li>);
          })}
        </ul>
        <div className="mt-6 h-1 overflow-hidden rounded-full bg-white/[.07]">
          <div className="h-full rounded-full bg-sel transition-[width] duration-300 ease-out" style={{ width: `${Math.max(2, progress)}%` }} />
        </div>
        <div className="num mt-1.5 flex justify-between text-cap text-hmi-dim"><span>{loaded} of {Math.max(total, loaded)} files</span><span>{progress.toFixed(0)} %</span></div>
      </div>
    </div>
  );
}
