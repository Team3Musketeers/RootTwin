// The shift on one strip: every station a row, time from left to right. Planned stops, people, spares, orders and the
// forecasts of the agents share one clock, because a repair is a question of finding the place where they all fit.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Shift } from "../game";
import { MODES, low } from "../library";
import { DAY, LOCK_MIN, CLEAR_MIN } from "../world";
import { span, when } from "./bits";

const LEFT = 150, HEAD = 34, ROW = 21, FOOT = 30;
export function Timeline({ g, onPick }: { g: Shift; onPick: (comp: number) => void }) {
  const box = useRef<HTMLDivElement>(null), [W, setW] = useState(1100), [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(Math.max(500, e.contentRect.width))); o.observe(box.current!); return () => o.disconnect(); }, []);
  const { plant } = g, w = g.session.world, cal = w.cal, begin = g.live ? Math.floor(g.t / 60) * 60 - 720 : 0, end = g.live ? begin + 2880 : g.session.end, H = HEAD + plant.stations.length * ROW + FOOT, X = (t: number) => LEFT + ((Math.max(begin, Math.min(end, t)) - begin) / (end - begin)) * (W - LEFT - 12), row = (i: number) => HEAD + i * ROW, foot = HEAD + plant.stations.length * ROW;
  const say = (text: string) => ({ onPointerMove: (e: React.PointerEvent) => { const b = box.current!.getBoundingClientRect(); setTip({ x: e.clientX - b.left, y: e.clientY - b.top, text }); }, onPointerLeave: () => setTip(null) });
  const stops: [number, number, string][] = [], shifts: [number, string][] = [], hours: number[] = [];
  for (const s of plant.pack.calendar.stops) for (let d = Math.floor(begin / DAY); d * DAY < end + DAY; d++) { const at = ((+s.at.slice(0, 2) * 60 + +s.at.slice(3) - plant.start + DAY) % DAY) + d * DAY; if (at < end && at + s.minutes > begin) stops.push([at, at + s.minutes, s.name]); }
  for (let t = begin; t < end; t += 60) { if (t === begin || cal.shiftName(t) !== cal.shiftName(t - 1)) shifts.push([t, cal.shiftName(t)]); if (cal.minute(t) % 240 === 0) hours.push(t); }
  const crew = (t: number) => plant.pack.crew.filter((p) => cal.onDuty(p, t + 60)).map((p) => p.name).join(", ") || "nobody";
  const cases = g.agents.open().filter((c) => c.forecast), clip = (t: number) => Math.min(end, t);
  // The strip changes a few times an hour, the clock moves all the time. So the picture stands still, and only the line for "now"
  // and the shade over the past move above it: two layers that the browser shifts without painting anything again.
  const sign = [begin, W, w.down.join(), g.spans.length, g.spans.reduce((a, s) => a + Math.round(s.to / 10), 0), cases.map((c) => [c.id, c.forecast!.early, c.forecast!.likely, c.forecast!.late].map(Math.round)).join(), w.jobs.map((j) => (j.state === "planned" ? `${j.id}:${j.at <= g.t ? Math.round(g.t / 10) : j.at}:${j.who}` : "")).join(), w.deliveries.map((d) => d.part + Math.round(d.at)).join(), w.orders.map((o) => `${o.id}${o.late > 0}${o.done !== null}`).join()].join("|");
  const picture = useMemo(() => (
      <svg width={W} height={H} role="img" aria-label="Timeline of the shift">
        <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="rgb(255 255 255 / .035)" /><line x1="0" y1="0" x2="0" y2="6" stroke="rgb(255 255 255 / .16)" strokeWidth="1.6" /></pattern></defs>
        {shifts.map(([t, name], i) => { const x = X(t), x2 = X(shifts[i + 1]?.[0] ?? end); return <g key={t} {...say(`${name} shift: ${crew(t)}`)}><rect x={x} y="0" width={x2 - x} height={HEAD - 2} fill={i % 2 ? "rgb(255 255 255 / .02)" : "rgb(255 255 255 / .05)"} />{x2 - x > 70 && <text x={x + 6} y="13" fontSize="11.5" fill="#a0a8b5">{name}<tspan fill="#808999" dx="5">{x2 - x > 130 ? crew(t) : ""}</tspan></text>}</g>; })}
        {hours.map((t) => <g key={t}><line x1={X(t)} x2={X(t)} y1={HEAD - 8} y2={foot} stroke="rgb(255 255 255 / .06)" /><text x={X(t) + 3} y={HEAD - 6} fontSize="10.5" fill="#808999">{cal.label(t).slice(-5)}</text></g>)}
        {plant.stations.map((s, i) => <g key={s.id}><line x1="0" x2={W} y1={row(i)} y2={row(i)} stroke="rgb(255 255 255 / .06)" /><text x="16" y={row(i) + 15} fontSize="12.5" fill={w.down[i] >= 0 ? "#f0565b" : "#e9ecef"}>{s.name.length > 22 ? `${s.name.slice(0, 21)}…` : s.name}</text></g>)}
        <line x1="0" x2={W} y1={foot} y2={foot} stroke="rgb(255 255 255 / .12)" />
        {stops.map(([a, b, name]) => <rect key={`${a}${name}`} x={X(a)} y={HEAD} width={Math.max(2, X(b) - X(a))} height={foot - HEAD} fill="url(#hatch)" {...say(`${name}, ${cal.label(a)}, ${b - a} min. Work here costs no production.`)} />)}
        {/* what happened */}
        {g.spans.filter((s) => s.to > begin).map((s, i) => <rect key={i} x={X(s.from)} y={row(s.station) + (s.kind === "waiting" ? 14 : 4)} width={Math.max(1.5, X(s.to) - X(s.from))} height={s.kind === "waiting" ? 3 : ROW - 8} rx="1.5" fill={s.kind === "stop" ? "#f0565b" : s.kind === "repair" ? "#8d97a6" : "#f0a020"} opacity={s.kind === "waiting" ? 0.8 : 1}
          {...say(`${plant.stations[s.station].name} ${s.kind === "stop" ? "stopped" : s.kind === "repair" ? "in repair" : "waited for parts"} for ${span(s.to - s.from)}`)} />)}
        {/* what the agents expect */}
        {cases.map((c) => { const f = c.forecast!, y = row(c.station) + ROW - 3, a = X(f.early), m = X(clip(f.likely)), b = X(clip(f.late)); return <g key={c.id} className="cursor-pointer" onClick={() => onPick(f.comp)} {...say(`${plant.comps[f.comp].name}: ${low(MODES[f.mode].name)}. Likely to stop ${when(g, f.likely)}, between ${when(g, f.early)} and ${when(g, f.late)}.`)}>
          <path d={`M${a} ${y} L${m} ${row(c.station) + 3} L${Math.max(b, m + 2)} ${row(c.station) + 3} L${Math.max(b, m + 2)} ${y} Z`} fill="#f0a020" opacity=".3" /><path d={`M${a} ${y} L${m} ${row(c.station) + 3} L${Math.max(b, m + 2)} ${row(c.station) + 3}`} fill="none" stroke="#f0a020" strokeWidth="1.5" /></g>; })}
        {w.jobs.filter((j) => j.state === "planned").map((j) => { const c = plant.comps[j.comp], i = c.station, len = j.minutes + LOCK_MIN + CLEAR_MIN, part = w.partAt(c.spare, j), from = Math.max(j.at, g.t, part < Infinity ? part : 0); return <g key={j.id} className="cursor-pointer" onClick={() => onPick(j.comp)} {...say(`Work order ${j.id}: ${plant.comps[j.comp].name}, ${when(g, from)}, ${span(len)}${j.who ? `, ${g.session.name(j.who)}` : ""}`)}><rect x={X(from)} y={row(i) + 3} width={Math.max(7, X(from + len) - X(from))} height={ROW - 6} rx="2" fill="#4c8ff5" /></g>; })}
        {/* spares and orders */}
        <text x="16" y={foot + 19} fontSize="12.5" fill="#a0a8b5">Spares and orders</text>
        {w.deliveries.map((d, i) => <g key={i} {...say(`${d.express ? "Express" : "Normal"} delivery: ${d.part}, ${when(g, d.at)}`)}><rect x={X(d.at) - 5} y={foot + 9} width="10" height="10" rx="1" fill="none" stroke="#9dbdf5" strokeWidth="1.8" /><text x={X(d.at) + 9} y={foot + 18} fontSize="11" fill="#a0a8b5">{d.part}</text></g>)}
        {w.orders.map((o) => o.due < end + 1 && o.due > begin && <g key={o.id} {...say(`${o.id}, ${o.customer}: ${o.units} due ${when(g, o.due)}${o.done !== null ? (o.late ? `, ${Math.round(o.late)} min late` : ", delivered on time") : o.late ? ", late" : ""}`)}><path d={`M${X(o.due)} ${foot + 4} v20 M${X(o.due)} ${foot + 4} h-11 v9 h11`} fill={o.done !== null && !o.late ? "#6d7786" : "none"} stroke={o.late ? "#f0565b" : "#a0a8b5"} strokeWidth="1.6" /><text x={X(o.due) - 15} y={foot + 12} textAnchor="end" fontSize="11" fill={o.late ? "#f0565b" : "#a0a8b5"}>{o.id}</text></g>)}
      </svg>
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sign stands for everything that is drawn here
  ), [sign, plant]);
  const now = X(g.t) - LEFT, wide = W - LEFT - 12;
  return (
    <div ref={box} className="relative z-20 select-none border-t border-hmi-line bg-hmi-panel" style={{ height: H + 4 }}>
      {picture}
      <div className="pointer-events-none absolute will-change-transform" style={{ left: LEFT, top: HEAD, width: wide, height: foot - HEAD, background: "rgb(21 24 29 / .35)", transformOrigin: "left", transform: `scaleX(${Math.max(0, now) / wide})` }} />
      <div className="pointer-events-none absolute will-change-transform" style={{ left: LEFT - 1, top: 16, width: 2, height: H - 16, background: "var(--color-brand)", transform: `translateX(${now}px)` }} />
      {tip && <div className="pointer-events-none absolute z-20 max-w-[340px] rounded-[3px] border border-hmi-line bg-hmi-bg px-2 py-1 text-meta text-hmi-text" style={{ bottom: H - tip.y + 12, ...(tip.x < W / 2 ? { left: tip.x + 8 } : { right: W - tip.x + 8 }) }}>{tip.text}</div>}
    </div>
  );
}
