// What the tool showed: a spectrum with the lines that mean something, or the numbers beside their normal ones.
import { useMemo } from "react";
import type { Game } from "../game";
import { read } from "../reading";

export function ToolReading({ g }: { g: Game }) {
  const res = g.session.result, r = useMemo(() => (res ? read(g.plant, g.session.world, res.comp, res.tool, res.t) : null), [g, res]);       // as it was at that minute: it does not change any more
  if (!r || r.kind === "none") return null;
  if (r.kind === "values") return (
    <table className="mt-2 w-full text-meta"><thead className="text-left text-hmi-dim"><tr><th className="font-normal">{r.unit}</th><th className="text-right font-normal">measured</th><th className="text-right font-normal">normal</th></tr></thead>
      <tbody>{r.marks.map((m) => <tr key={m.text}><td className="py-0.5 text-hmi-muted">{m.text}</td><td className="num py-0.5 text-right text-hmi-text">{r.values[m.at]}</td><td className="num py-0.5 text-right text-hmi-dim">{r.normal[m.at]}</td></tr>)}</tbody></table>
  );
  const W = 360, H = 96, B = 16, top = Math.max(0.8, ...r.values) * 1.12, n = r.values.length, X = (hz: number) => (hz / (n * r.step)) * W, y = (v: number) => H - B - (v / top) * (H - B - 14);
  return (
    <figure className="mt-2"><svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label={`Vibration by frequency, up to ${n * r.step} hertz. Lines to look for: ${r.marks.map((m) => `${m.text} at ${m.at} Hz`).join(", ")}`}>
      {r.marks.map((m, i) => <g key={m.text}><line x1={X(m.at)} x2={X(m.at)} y1={12 + i * 11} y2={H - B} stroke="var(--color-brand)" strokeWidth="4" opacity=".35" /><text x={X(m.at) + (X(m.at) > W * 0.55 ? -5 : 5)} textAnchor={X(m.at) > W * 0.55 ? "end" : "start"} y={11 + i * 11} fontSize="10.5" fill="#f5c400">{m.text}, {m.at} Hz</text></g>)}
      <path d={r.values.map((v, k) => `${k ? "L" : "M"}${X(k * r.step).toFixed(1)} ${y(v).toFixed(1)}`).join("")} fill="none" stroke="#d4d9e0" strokeWidth="1.3" strokeLinejoin="round" />
      <line x1="0" x2={W} y1={H - B} y2={H - B} stroke="rgb(255 255 255 / .2)" />{[50, 100, 150, 200].map((hz) => <text key={hz} x={X(hz)} y={H - 4} textAnchor="middle" fontSize="10.5" fill="#808999">{hz} Hz</text>)}</svg>
      <figcaption className="text-meta text-hmi-dim">{r.unit}. The yellow lines are where the geometry of the part puts the hits.</figcaption></figure>
  );
}
