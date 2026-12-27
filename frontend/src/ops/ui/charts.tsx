// The charts of the control room. One series each, so no legend: the title names it. Colour only where the plant is not
// normal, a hover line on every plot, and the words that matter written next to the mark.
import { useMemo, useState, type PointerEvent, type ReactNode } from "react";
import type { Case } from "../agents";
import type { Wait } from "../agents/planner";
import type { Shift } from "../game";
import { MEASURE, low } from "../library";
import { LIMIT } from "../policies";
import { cash, pct, when } from "./bits";

const INK = "#d4d9e0", DIM = "#808999", GRID = "rgb(255 255 255 / .08)";
/** Hover helper: which x (0..1) the pointer is at. */
function useHover() {
  const [x, set] = useState<number | null>(null);
  return { x, on: { onPointerMove: (e: PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); set((e.clientX - b.left) / b.width); }, onPointerLeave: () => set(null) } };
}
const Tip = ({ x, children }: { x: number; children: ReactNode }) => (
  <div className="num pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-[3px] border border-hmi-line bg-hmi-bg px-2 py-1 text-cap text-hmi-text" style={x < 0.5 ? { left: `calc(${x * 100}% + 8px)` } : { right: `calc(${(1 - x) * 100}% + 8px)` }}>{children}</div>
);

/** One signal against its own normal, with the limit where a usual alarm would come. */
export function Trend({ g, signal, c }: { g: Shift; signal: number; c: Case }) {
  const s = g.session, sig = g.plant.signals[signal], { x, on } = useHover(), W = 360, H = 86, n = s.sensors.times.length, from = Math.max(0, n - 216), drift = c.drifts.find((d) => d.signal === signal);
  const pts = s.sensors.r[signal].slice(from).map((r, i) => ({ t: s.sensors.times[from + i], v: Number.isNaN(r) ? NaN : Math.exp(r - s.sensors.mean[signal]) - 1, raw: s.sensors.x[signal][from + i] })), last = pts[pts.length - 1];
  const [hi, lo] = LIMIT[sig.measure], down = (drift && !drift.up) || (lo > 0 && hi > 3), limit = down ? lo - 1 : hi - 1, sd = s.sensors.sd[signal] * 3, vals = pts.map((p) => p.v).filter((v) => !Number.isNaN(v));
  const top = Math.max(sd * 1.6, limit * 1.12, ...vals) * 1.04, bottom = Math.min(-sd * 1.6, limit * 1.12, ...vals) * 1.04, y = (v: number) => H - 14 - ((v - bottom) / (top - bottom)) * (H - 20), X = (i: number) => (i / Math.max(1, pts.length - 1)) * W;
  let path = "", pen = false;
  pts.forEach((p, i) => { if (Number.isNaN(p.v)) { pen = false; return; } path += `${pen ? "L" : "M"}${X(i).toFixed(1)} ${y(p.v).toFixed(1)}`; pen = true; });
  const seen = pts.findIndex((p) => p.t >= c.opened), at = x === null ? null : pts[Math.max(0, Math.min(pts.length - 1, Math.round(x * (pts.length - 1))))], now = [...pts].reverse().find((p) => !Number.isNaN(p.v)) ?? last;
  const show = (v: number) => (sig.normal >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
  return (
    <figure className="relative">
      <figcaption className="flex items-baseline justify-between text-meta"><span className="text-hmi-muted">{MEASURE[sig.measure].name}{sig.component !== null ? ` at the ${low(g.plant.comps[sig.component].name)}` : ""}</span>
        <span className="num text-hmi-text">{now ? show(now.raw) : "–"} {sig.unit} <span className="text-hmi-dim">normal {show(sig.normal)}</span></span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 block w-full" role="img" aria-label={`${MEASURE[sig.measure].name}: ${now ? pct(now.v) : ""} from normal`} {...on}>
        <rect x="0" y={y(sd)} width={W} height={Math.max(1, y(-sd) - y(sd))} fill="rgb(255 255 255 / .05)" />
        <line x1="0" x2={W} y1={y(limit)} y2={y(limit)} stroke={DIM} strokeDasharray="5 4" /><text x="0" y={y(limit) + (down ? 11 : -4)} fontSize="10.5" fill={DIM}>usual alarm limit</text>
        <path d={path} fill="none" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
        {seen > 0 && <><line x1={X(seen)} x2={X(seen)} y1="4" y2={H - 14} stroke="var(--color-sel)" strokeWidth="1.5" /><text x={X(seen) + (X(seen) > W * 0.6 ? -5 : 5)} y={H - 3} textAnchor={X(seen) > W * 0.6 ? "end" : "start"} fontSize="10.5" fill="#9dbdf5">agents saw it</text></>}
        {at && <line x1={x! * W} x2={x! * W} y1="0" y2={H - 14} stroke="rgb(255 255 255 / .35)" />}
      </svg>
      {at && <Tip x={x!}>{when(g, at.t)} {Number.isNaN(at.v) ? "stopped" : `${show(at.raw)} ${sig.unit} (${at.v >= 0 ? "+" : ""}${(at.v * 100).toFixed(1)} %)`}</Tip>}
    </figure>
  );
}

/** What the same swap costs if it is done at each later hour. Valleys are planned stops. */
export function WaitCurve({ g, points, start }: { g: Shift; points: Wait[]; start: number | null }) {
  const { x, on } = useHover(), W = 360, H = 118, B = 18, t0 = g.t, t1 = points[points.length - 1].t, max = Math.max(...points.map((p) => p.cost)) * 1.06, cal = g.session.world.cal;
  const X = (t: number) => ((t - t0) / (t1 - t0)) * W, y = (v: number) => H - B - (Math.max(0, v) / max) * (H - B - 12), line = points.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${y(p.cost).toFixed(1)}`).join("");
  const stops = useMemo(() => { const out: [number, number, string][] = []; for (let t = t0; t < t1; ) { const s = cal.nextStop(t); if (!s || s.at > t1) break; out.push([s.at, s.at + s.minutes, s.name]); t = s.at + s.minutes + 1; } return out; }, [cal, t0, t1]);
  const near = x === null ? null : points.reduce((a, p) => (Math.abs(X(p.t) - x * W) < Math.abs(X(a.t) - x * W) ? p : a)), chosen = start === null ? null : points.reduce((a, p) => (Math.abs(p.t - start) < Math.abs(a.t - start) ? p : a));
  return (
    <figure className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Cost of the swap by starting time" {...on}>
        {[0.5, 1].map((f) => <g key={f}><line x1="0" x2={W} y1={y(max * f * 0.94)} y2={y(max * f * 0.94)} stroke={GRID} /><text x="2" y={y(max * f * 0.94) - 3} fontSize="10.5" fill={DIM}>{cash(g, max * f * 0.94)}</text></g>)}
        {stops.map(([a, b]) => <rect key={a} x={X(a)} y="0" width={Math.max(2, X(b) - X(a))} height={H - B} fill="rgb(255 255 255 / .09)" />)}
        {points[0].t - t0 > 60 && <text x={X(points[0].t) / 2} y={H - B - 6} textAnchor="middle" fontSize="10.5" fill={DIM}>no spare yet</text>}
        <path d={line} fill="none" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
        <line x1="0" x2={W} y1={H - B} y2={H - B} stroke="rgb(255 255 255 / .2)" />
        {[0, 0.25, 0.5, 0.75].map((f) => <text key={f} x={f * W + 2} y={H - 5} fontSize="10.5" fill={DIM}>{f ? when(g, t0 + f * (t1 - t0)).replace("Day ", "D") : "now"}</text>)}
        {chosen && <circle cx={X(chosen.t)} cy={y(chosen.cost)} r="5" fill="var(--color-sel)" stroke="var(--color-hmi-panel)" strokeWidth="2" />}
        {near && <><line x1={X(near.t)} x2={X(near.t)} y1="0" y2={H - B} stroke="rgb(255 255 255 / .35)" /><circle cx={X(near.t)} cy={y(near.cost)} r="3.5" fill={INK} /></>}
      </svg>
      {near && <Tip x={X(near.t) / W}>{when(g, near.t)}{near.stop ? `, ${near.stop.toLowerCase()}` : ""}: {cash(g, near.cost)}, {pct(near.risk)} breaks first</Tip>}
    </figure>
  );
}

/** Lengths to compare, longest first or as given. The value stands at the end of its bar. */
export function Bars({ rows, format }: { rows: { name: string; value: number; strong?: boolean; note?: string }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <table className="w-full border-separate border-spacing-y-1.5 text-body"><tbody>
      {rows.map((r) => <tr key={r.name}><th scope="row" className={`w-[172px] pr-3 text-left font-normal ${r.strong ? "text-hmi-text" : "text-hmi-muted"}`}>{r.name}{r.note && <span className="block text-meta text-hmi-dim">{r.note}</span>}</th>
        <td><div className="flex items-center gap-2"><div className="h-4 rounded-r-[4px]" style={{ width: `${(r.value / max) * 74}%`, minWidth: 2, background: r.strong ? "var(--color-brand)" : "#6d7786" }} /><span className="num whitespace-nowrap text-hmi-text">{format(r.value)}</span></div></td></tr>)}
    </tbody></table>
  );
}

/** Measured spectrum with the places where the formula expects the hits. */
export function Spectrum({ from, step, values, tone, label }: { from: number; step: number; values: number[]; tone: number; label: string }) {
  const { x, on } = useHover(), W = 360, H = 104, B = 16, to = from + step * (values.length - 1), X = (hz: number) => ((hz - from) / (to - from)) * W, y = (v: number) => H - B - v * (H - B - 14), i = x === null ? null : Math.max(0, Math.min(values.length - 1, Math.round(x * (values.length - 1))));
  return (
    <figure className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={label} {...on}>
        {[1, 2, 3].filter((n) => n * tone < to).map((n) => <g key={n}><line x1={X(n * tone)} x2={X(n * tone)} y1={n === 1 ? 12 : 26} y2={H - B} stroke="var(--color-brand)" strokeWidth={n === 1 ? 5 : 3} opacity={n === 1 ? 0.42 : 0.22} /><text x={X(n * tone) + (n === 3 ? -5 : 5)} textAnchor={n === 3 ? "end" : "start"} y={n === 1 ? 11 : 24} fontSize="10.5" fill={n === 1 ? "#f5c400" : DIM}>{n === 1 ? `formula ${tone.toFixed(1)} Hz` : `${n} ×`}</text></g>)}
        <path d={values.map((v, k) => `${k ? "L" : "M"}${X(from + k * step).toFixed(1)} ${y(v).toFixed(1)}`).join("")} fill="none" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
        <line x1="0" x2={W} y1={H - B} y2={H - B} stroke="rgb(255 255 255 / .2)" />
        {[100, 200, 300].map((hz) => <text key={hz} x={X(hz)} y={H - 4} textAnchor="middle" fontSize="10.5" fill={DIM}>{hz} Hz</text>)}
        {i !== null && <line x1={X(from + i * step)} x2={X(from + i * step)} y1="0" y2={H - B} stroke="rgb(255 255 255 / .35)" />}
      </svg>
      {i !== null && <Tip x={X(from + i * step) / W}>{(from + i * step).toFixed(1)} Hz: {pct(values[i])} of the highest line</Tip>}
    </figure>
  );
}
