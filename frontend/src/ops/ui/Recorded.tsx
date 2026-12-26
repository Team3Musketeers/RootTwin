// What the watcher would have seen in a recording: one small chart per signal, against its own normal.
import { useMemo, useState, type PointerEvent } from "react";
import { LIMIT } from "../policies";
import { watch, type Recording, type Watched } from "../recorded";
import { AGENTS, STOP } from "./TimeMachine";

const INK = "#d4d9e0", DIM = "#808999", percent = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100) < 9.5 ? Math.abs(x * 100).toFixed(1) : Math.round(Math.abs(x * 100))} %`;
export function Recorded({ rec, learn }: { rec: Recording; learn: number }) {
  const w = useMemo(() => watch(rec, learn), [rec, learn]), seen = w.findings.filter((f) => f !== null).sort((a, b) => a!.seen - b!.seen), when = (i: number) => (/^\d+$/.test(rec.time[i]) ? `${rec.step} ${rec.time[i]}` : rec.time[i]);
  return (
    <div className="h-full overflow-y-auto bg-hmi-bg px-5 py-4">
      <h2 className="cond text-[21px] font-semibold leading-7">{seen.length ? `${seen[0]!.tag} left its normal at ${when(seen[0]!.seen)}` : "Every signal stayed normal"}</h2>
      <p className="mt-1 max-w-[760px] text-body text-hmi-muted">{seen.slice(1, 4).map((f) => `${f!.tag} followed at ${when(f!.seen)}. `).join("")}{rec.truth ? `At ${when(rec.truth.at)} the ${rec.truth.text}${seen.length && seen[0]!.seen >= rec.truth.at ? ": the watcher came too late here, the wear was faster than it needs to be sure" : ""}.` : ""} {rec.note}</p>
      <div className="mt-3 grid gap-x-6 gap-y-4 lg:grid-cols-2">{rec.series.map((s, j) => <Track key={s.tag} rec={rec} w={w} j={j} when={when} />)}</div>
    </div>
  );
}
function Track({ rec, w, j, when }: { rec: Recording; w: Watched; j: number; when: (i: number) => string }) {
  const [x, setX] = useState<number | null>(null), W = 480, H = 128, B = 18, n = rec.time.length, v = w.ratio[j], s = rec.series[j], f = w.findings[j], ok = v.filter((a) => Number.isFinite(a)), [hi, lo] = LIMIT[s.measure ?? "vibration"], top = Math.max(0.12, ...ok, (hi - 1) * 1.05 < 1 ? (hi - 1) * 1.05 : 0) * 1.06, low = Math.min(-0.12, ...ok) * 1.06;
  const X = (i: number) => (i / (n - 1)) * W, y = (a: number) => H - B - ((a - low) / (top - low)) * (H - B - 14), i = x === null ? null : Math.max(0, Math.min(n - 1, Math.round(x * (n - 1)))), limit = hi - 1 < top ? hi - 1 : lo > 0 && lo - 1 > low ? lo - 1 : null;
  let path = "", pen = false; const step = Math.max(1, Math.floor(n / 960)); for (let k = 0; k < n; k += step) { if (!Number.isFinite(v[k])) { pen = false; continue; } path += `${pen ? "L" : "M"}${X(k).toFixed(1)} ${y(v[k]).toFixed(1)}`; pen = true; }
  return (
    <figure className="relative">
      <figcaption className="flex items-baseline justify-between gap-3 text-body"><span className="truncate text-hmi-text">{s.tag}</span><span className="shrink-0 text-hmi-muted">{f ? <>seen at <span className="text-hmi-text">{when(f.seen)}</span></> : "stayed normal"}{w.limit[j] !== null ? `, usual limit at ${when(w.limit[j]!)}` : ""}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 block w-full" role="img" aria-label={`${s.tag}: ${f ? `left its normal at ${when(f.seen)}` : "stayed normal"}`}
           onPointerMove={(e: PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); setX((e.clientX - b.left) / b.width); }} onPointerLeave={() => setX(null)}>
        <rect x="0" y="0" width={X(w.learned)} height={H - B} fill="rgb(255 255 255 / .06)" /><text x="4" y={H - B - 5} fontSize="10.5" fill={DIM}>learned as normal</text>
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgb(255 255 255 / .16)" />
        {limit !== null && <><line x1="0" x2={W} y1={y(limit)} y2={y(limit)} stroke={DIM} strokeDasharray="5 4" /><text x={W} y={y(limit) - 4} textAnchor="end" fontSize="10.5" fill={DIM}>usual limit {percent(limit)}</text></>}
        <path d={path} fill="none" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
        {rec.truth && <><line x1={X(rec.truth.at)} x2={X(rec.truth.at)} y1="0" y2={H - B} stroke={STOP} strokeWidth="1.5" /><text x={X(rec.truth.at) + 4} y={H - B - 5} fontSize="10.5" fill={STOP}>worn out</text></>}
        {f && <><line x1={X(f.seen)} x2={X(f.seen)} y1="0" y2={H - B} stroke={AGENTS} strokeWidth="1.5" /><text x={X(f.seen) + (X(f.seen) > W * 0.7 ? -5 : 5)} textAnchor={X(f.seen) > W * 0.7 ? "end" : "start"} y="11" fontSize="10.5" fill={AGENTS}>the watcher saw it</text></>}
        {i !== null && <line x1={X(i)} x2={X(i)} y1="0" y2={H - B} stroke="rgb(255 255 255 / .35)" />}
        {[0, 0.25, 0.5, 0.75].map((q) => <text key={q} x={q * W + 2} y={H - 4} fontSize="10.5" fill={DIM}>{when(Math.round(q * (n - 1)))}</text>)}
      </svg>
      {i !== null && Number.isFinite(v[i]) && <div className="num pointer-events-none absolute top-5 z-10 whitespace-nowrap rounded-[3px] border border-hmi-line bg-hmi-panel px-2 py-1 text-cap text-hmi-text" style={x! < 0.5 ? { left: `calc(${x! * 100}% + 8px)` } : { right: `calc(${(1 - x!) * 100}% + 8px)` }}>{when(i)}: {percent(v[i])}</div>}
    </figure>
  );
}
