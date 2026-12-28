// The time machine of one part: drag it into its future and watch the damage grow, with the moments that answer the
// question of the jury: when the agents saw it, when a person would notice it, when it stops.
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Case } from "../agents";
import { damageAt } from "../agents/forecaster";
import type { Shift } from "../game";
import { MODES } from "../library";
import { pct, span } from "./bits";

export interface Moment { t: number; text: string; color: string; solid?: boolean }
export const AGENTS = "#9dbdf5", PERSON = "#e9ecef", STOP = "#f0565b", ALARM = "#a0a8b5";
/** Damage over time with its moments. One slider for the hand, the keyboard and the screen reader. */
export function Strip({ pts, start, end, now, value, onChange, marks, label, text }: { pts: { t: number; d: number }[]; start: number; end: number; now?: number; value: number; onChange: (t: number) => void; marks: Moment[]; label: string; text: string }) {
  const W = 1000, H = 60, X = (t: number) => ((t - start) / (end - start)) * W, y = (d: number) => H - 4 - d * (H - 12), line = pts.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${y(p.d).toFixed(1)}`).join("");
  const key = (e: KeyboardEvent) => { const s = (end - start) / 40, to = e.key === "ArrowRight" ? value + s : e.key === "ArrowLeft" ? value - s : null; if (to !== null) { e.preventDefault(); onChange(Math.max(start, Math.min(end, to))); } };
  const box = useRef<HTMLDivElement>(null), [px, setPx] = useState(800);
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setPx(Math.max(120, e.contentRect.width))); o.observe(box.current!); return () => o.disconnect(); }, []);
  const rows: number[] = [], place = [...marks].sort((a, b) => a.t - b.t).map((m) => {                    // a label that would touch another one goes a line down
    const x = X(m.t) / 10, w = (m.text.length * 640) / px, from = x > 82 ? x - w : x < 8 ? x : x - w / 2; let row = 0;
    while (row < 2 && from < (rows[row] ?? -1) + 1) row++;
    rows[row] = from + w;
    return { ...m, x, row };
  });
  return (
    <>
      <div ref={box} className="relative mt-1.5">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[52px] w-full" aria-hidden>{now !== undefined && <rect x={X(now)} y="0" width={Math.max(0, W - X(now))} height={H} fill="rgb(255 255 255 / .03)" />}<path d={`${line}L${W} ${H - 4}L0 ${H - 4}Z`} fill="rgb(240 160 32 / .14)" /><path d={line} fill="none" stroke="#f0a020" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {marks.map((m) => <line key={m.text} x1={X(m.t)} x2={X(m.t)} y1="0" y2={H - 4} stroke={m.color} strokeWidth="1.5" strokeDasharray={m.solid ? undefined : "4 3"} vectorEffect="non-scaling-stroke" />)}
          <line x1={X(value)} x2={X(value)} y1="0" y2={H} stroke="var(--color-brand)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" /></svg>
        <input type="range" aria-label={label} aria-valuetext={text} min={start} max={end} step={(end - start) / 1000} value={value} onKeyDown={key} onChange={(e) => onChange(+e.target.value)} className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
      </div>
      <div className="relative text-meta" style={{ height: 16 + 16 * Math.max(...place.map((m) => m.row)) }}>{place.map((m) => <button key={m.text} onClick={() => onChange(m.t)} className="absolute whitespace-nowrap hover:underline" style={{ top: m.row * 16, color: m.color, ...(m.x > 82 ? { right: `${100 - m.x}%` } : m.x < 8 ? { left: `${m.x}%` } : { left: `${m.x}%`, transform: "translateX(-50%)" }) }}>{m.text}</button>)}</div>
    </>
  );
}

export function useFuture(g: Shift, c: Case | undefined) {
  const f = c?.forecast ?? null, key = f ? `${c!.id}|${Math.floor(g.t / 15)}|${f.likely}` : "";
  return useMemo(() => {
    if (!f || !c) return null;
    // one possible future, the most likely one: it ends a little after its stop. How early or late it may be stands on the timeline
    const o = g.session.observe(), start = Math.min(c.opened, g.t) - 60, end = Math.max(f.likely + Math.max(240, 0.12 * (f.likely - start)), g.t + 360), n = 72, speed = g.session.world.speed[c.station], pts: { t: number; d: number }[] = [];
    for (let i = 0; i <= n; i++) { const t = start + ((end - start) * i) / n; pts.push({ t, d: t >= g.t ? damageAt(o, f, t, speed) : f.d * Math.exp(f.k * (t - g.t)) }); }
    const m = MODES[f.mode], cross = (x: number) => pts.find((p) => p.d >= x)?.t ?? null;
    return { pts, start, end, now: g.t, seen: c.opened, notice: cross(m.notice), stop: cross(0.999) ?? f.likely, mode: m, at: (t: number) => { const i = Math.max(0, Math.min(n, ((t - start) / (end - start)) * n)), a = pts[Math.floor(i)], b = pts[Math.ceil(i)]; return a.d + (b.d - a.d) * (i % 1); } };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for the forecast
  }, [key]);
}
export function TimeMachine({ data, value, onChange, name }: { data: NonNullable<ReturnType<typeof useFuture>>; value: number; onChange: (t: number) => void; name: string }) {
  const d = data.at(value), marks: Moment[] = [{ t: data.seen, text: "agents saw it", color: AGENTS }, ...(data.notice && data.notice < data.stop ? [{ t: data.notice, text: "a person would notice", color: PERSON }] : []), { t: data.stop, text: "it stops", color: STOP, solid: true }];
  const words = d >= 0.999 ? "The machine has stopped." : d >= data.mode.notice ? `Now a person on a round would notice ${data.mode.sense}.` : value < data.seen ? "Nobody can know it yet." : "Only the agents know it. A person would notice nothing.";
  return (
    <section aria-label={`Time machine of the ${name}`} className="absolute inset-x-3 top-3 z-10 rounded-[6px] border border-hmi-line bg-hmi-bg/90 px-4 pb-2 pt-2.5">
      <div className="flex items-baseline justify-between gap-4"><h2 className="cond text-title font-semibold">{value > data.now + 5 ? `In ${span(value - data.now)}` : value < data.now - 5 ? `${span(data.now - value)} ago` : "Now"}<span className="ml-2 font-normal text-hmi-muted">{name}, {pct(d)} worn</span></h2><p className="text-body text-hmi-muted" aria-live="polite">{words}</p></div>
      <Strip pts={data.pts} start={data.start} end={data.end} now={data.now} value={value} onChange={onChange} marks={marks} label="Time" text={`${value > data.now ? "in" : "before"} ${span(Math.abs(value - data.now))}, ${pct(d)} worn`} />
    </section>
  );
}
