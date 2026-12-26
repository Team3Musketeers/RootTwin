// Shared HMI controls (ISA-101 high-performance style): neutral by default, colour only carries state.
import { useState, type ReactNode } from "react";
import type { TwinSim } from "../twin/sim";

export const btn = "inline-flex items-center justify-center gap-1.5 rounded-[4px] border px-2.5 py-1 text-meta font-medium transition-colors disabled:opacity-35 disabled:pointer-events-none";
// old tone names kept for call sites: sky = selection, green = run/ok, amber = warning/manual, red = fault/stop
export const tone = {
  slate: "border-hmi-line bg-hmi-raised text-hmi-text hover:border-white/20",
  ghost: "border-transparent bg-transparent text-hmi-muted hover:bg-white/5 hover:text-hmi-text",
  sky: "border-sel/60 bg-sel/15 text-hmi-text hover:bg-sel/25",
  green: "border-ok/40 bg-hmi-raised text-ok hover:bg-ok/10",
  amber: "border-warn/40 bg-hmi-raised text-warn hover:bg-warn/10",
  red: "border-alarm/50 bg-hmi-raised text-alarm hover:bg-alarm/10",
};

export function Btn({ c = "slate", children, ...p }: { c?: keyof typeof tone; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...p} className={`${btn} ${tone[c]} ${p.className ?? ""}`}>{children}</button>;
}

/** Segmented control: one hairline group, active item = steel-blue selection. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T | null; options: [T, string, boolean?][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex h-7 overflow-hidden rounded-[4px] border border-hmi-line bg-hmi-panel">
      {options.map(([v, l, disabled]) => (
        <button key={v} onClick={() => onChange(v)} disabled={disabled} aria-pressed={value === v}
                className={`cond whitespace-nowrap px-2.5 text-body font-medium transition-colors focus-visible:-outline-offset-2 disabled:opacity-35 ${value === v ? "bg-sel/20 text-hmi-text shadow-[inset_0_-2px_0_var(--color-sel)]" : "text-hmi-muted hover:bg-white/[.04] hover:text-hmi-text"}`}>{l}</button>
      ))}
    </div>
  );
}

export type Level = "critical" | "warning" | "ok" | "off" | "advice";
const LEVEL_TEXT: Record<Level, string> = { critical: "alarm", warning: "warning", ok: "running", off: "stopped", advice: "AI early warning" };
/** State mark, shape-coded so it reads without colour (ISA-101): alarm = square, warning = triangle, AI early warning =
 *  diamond, running = small dot, stopped = hollow ring. */
export function Dot({ level, size = 9 }: { level: Level; size?: number }) {
  const s = size, h = s / 2;
  const shape = {
    critical: <rect x={0.5} y={0.5} width={s - 1} height={s - 1} rx={1} className="fill-alarm" />,
    warning: <path d={`M${h} 0.6 L${s - 0.4} ${s - 0.8} L0.4 ${s - 0.8} Z`} className="fill-warn" />,
    advice: <path d={`M${h} 0.4 L${s - 0.4} ${h} L${h} ${s - 0.4} L0.4 ${h} Z`} className="fill-sel" />,
    ok: <circle cx={h} cy={h} r={s * 0.28} className="fill-ok" />,
    off: <circle cx={h} cy={h} r={s * 0.3} className="fill-none stroke-hmi-dim" strokeWidth={1.2} />,
  }[level];
  return <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} className="inline-block shrink-0" role="img" aria-label={LEVEL_TEXT[level]}><title>{LEVEL_TEXT[level]}</title>{shape}</svg>;
}

/** Health of a machine (or a set of parts) for the status dots that bubble up the tree. */
export function levelOf(sim: TwinSim, machineIds: string[], partIds?: string[]): "critical" | "warning" | "ok" | "off" {
  const fs = sim.faults.filter((f) => machineIds.includes(f.machineId) && (!partIds || (partIds.includes(f.partId) && sim.game.revealed(f))));   // sub-assembly dots never give an undiagnosed part away
  if (fs.some((f) => f.severity === "critical")) return "critical";
  if (fs.length) return "warning";
  if (!partIds && machineIds.every((id) => sim.rt[id].status !== "RUN")) return "off";
  return "ok";
}

const decimals = [0, 1, 2].map((d) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d }));   // made once: a new one per number is slow
const fmtNum = (x: number, step: number) => decimals[step < 1 ? (step < 0.1 ? 2 : 1) : 0].format(x);

/** Precision parameter row: label, setpoint / actual readout, 2 px slider, inline numeric entry. Amber above the safe limit. */
export function ValueControl({ label, unit, min, max, step, value, actual, onChange, safe }: {
  label: string; unit: string; min: number; max: number; step: number; value: number; actual?: number; onChange: (v: number) => void; safe?: number;
}) {
  const id = `vc-${label.replace(/\W/g, "")}`;
  const over = safe !== undefined && value >= safe;
  return (
    <div className="space-y-1 py-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="truncate text-meta text-hmi-muted">{label}</label>
        <span className={`num text-meta ${over ? "text-warn" : "text-hmi-text"}`}>
          {fmtNum(value, step)}{actual !== undefined && <span className="text-hmi-dim"> / {fmtNum(actual, step)}</span>} <span className="text-hmi-dim">{unit}</span>
        </span>
      </div>
      <div className="flex items-center gap-2">
        <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} className="hmi flex-1" />
        <input type="number" min={min} max={max} step={step} value={Number(value.toFixed(3))} aria-label={`${label} exact value`}
               onChange={(e) => { const x = +e.target.value; if (Number.isFinite(x)) onChange(Math.max(min, Math.min(max, x))); }}
               className={`hmi num w-16 rounded-[3px] border bg-hmi-bg px-1.5 py-0.5 text-right text-meta outline-none focus:border-sel ${over ? "border-warn/60" : "border-hmi-line"}`} />
      </div>
      {safe !== undefined && <div className="text-cap text-hmi-dim">safe ≤ <span className="num">{fmtNum(safe, step)}</span> {unit}{over && <span className="text-warn"> · over limit: damage in 4 s</span>}</div>}
    </div>
  );
}

/** Guarded emergency stop: flip the yellow guard, then press the red mushroom (two deliberate actions, like the real one). */
export function GuardedEstop({ onPress, latched, onReset, label = "E-STOP" }: { onPress: () => void; latched: boolean; onReset?: () => void; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`flex items-center gap-2 rounded-[4px] border px-2 py-1.5 ${latched ? "border-alarm/60 bg-alarm/10" : "border-hmi-line bg-hmi-raised"}`}>
      <button onClick={() => (open ? (onPress(), setOpen(false)) : setOpen(true))} aria-label={open ? "Press emergency stop" : "Lift emergency stop guard"}
              className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 transition ${open ? "border-yellow-400" : "border-yellow-500/70"} bg-yellow-400/15`}>
        <span className={`h-6 w-6 rounded-full bg-gradient-to-b from-red-500 to-red-800 shadow-[inset_0_-2px_3px_rgba(0,0,0,.5)] ${latched ? "scale-90" : ""}`} />
        {!open && <span className="absolute inset-0 rounded-full border border-yellow-300/50 bg-yellow-200/10 backdrop-blur-[1px]" aria-hidden />}
      </button>
      <div className="min-w-0 flex-1 leading-tight">
        <div className={`text-meta font-semibold tracking-wide ${latched ? "text-alarm" : "text-hmi-text"}`}>{latched ? `${label} LATCHED` : label}</div>
        <div className="text-cap text-hmi-dim">{latched ? "Remove the cause, then reset" : open ? "Guard open: press to stop all motion" : "Click to lift the guard"}</div>
      </div>
      {latched && onReset && <Btn c="sky" onClick={onReset}>Reset</Btn>}
    </div>
  );
}
