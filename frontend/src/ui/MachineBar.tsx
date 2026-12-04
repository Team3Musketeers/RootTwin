// Machine toolbar (top centre while a machine is selected): standard camera views and a turntable, the diagnosis
// tools (vibration pen, multimeter, thermal camera), the find-the-part quiz and a shortcut to a diagnosed repair.
import type { ReactNode } from "react";
import * as THREE from "three";
import { objects } from "../scene3d/context";
import { flash, fx, glow, now, partBox } from "../scene3d/fx";
import type { ViewDir } from "../scene3d/TwinCanvas";
import { T_MAX, T_MIN, TOOLS, heatGradientCss, type Tool } from "../twin/diagnostics";
import type { Job } from "../twin/game";
import { MACHINE, allParts, partById } from "../twin/registry";
import { Btn } from "./common";
import { sfx } from "./sfx";

export type ToolMode = "select" | Tool;

// ------------------------------------------------------------------ find-the-part quiz
export interface Quiz { machineId: string; targets: string[]; i: number; found: number; first: number; tries: number; t0: number; t1: number }
export function newQuiz(machineId: string, n = 5): Quiz | null {
  const pool = allParts(MACHINE[machineId]).filter((p) => objects.has(p.id) && !fx.inside.has(p.id) && !/label|plate|hazard|decal|sticker/i.test(`${p.id} ${p.name}`));
  if (pool.length < 3) return null;
  const ids = pool.map((p) => p.id).sort(() => Math.random() - 0.5).slice(0, n);
  return { machineId, targets: ids, i: 0, found: 0, first: 0, tries: 0, t0: now(), t1: 0 };
}
const centre = (id: string) => { const o = objects.get(id); return o ? partBox(o).getCenter(new THREE.Vector3()) : new THREE.Vector3(); };
const advance = (q: Quiz) => { q.i++; q.tries = 0; if (q.i >= q.targets.length) q.t1 = now(); };
/** A click during the quiz: right part (green flash), wrong one (amber blink; after two misses the answer is shown). */
export function quizAnswer(q: Quiz, partId: string): "ok" | "wrong" | "ignore" {
  const target = q.targets[q.i];
  if (!target || q.t1) return "ignore";
  if (partId === target) {
    q.found++; if (!q.tries) q.first++;
    glow(partId, "#22c55e", 1.3); flash(centre(partId), "#22c55e"); sfx.ok();
    advance(q);
    return "ok";
  }
  q.tries++; glow(partId, "#f59e0b", 0.8, true); sfx.error();
  if (q.tries >= 2) { glow(target, "#ff8a1f", 2.4); flash(centre(target), "#ff8a1f"); advance(q); }
  return "wrong";
}
export function skipQuestion(q: Quiz) { const t = q.targets[q.i]; if (t && !q.t1) { glow(t, "#ff8a1f", 2); advance(q); } }

export function QuizCard({ q, onAgain, onClose }: { q: Quiz; onAgain: () => void; onClose: () => void }) {
  const n = q.targets.length, target = q.targets[q.i], p = target ? partById(target) : undefined;
  if (q.t1) {
    const s = q.t1 - q.t0;
    return (
      <div className="glass rt-pop pointer-events-auto flex items-center gap-3 px-3 py-2 text-[11.5px]">
        <span className="text-[18px]">{q.first === n ? "★" : q.found >= n - 1 ? "✓" : "○"}</span>
        <span>Found <b className="num">{q.found}/{n}</b> <span className="text-hmi-muted">({q.first} at first try) in <span className="num">{Math.round(s)} s</span></span></span>
        <Btn c="sky" onClick={onAgain}>Again</Btn><Btn c="ghost" onClick={onClose}>Close</Btn>
      </div>);
  }
  return (
    <div className="glass rt-drop pointer-events-auto flex items-center gap-3 px-3 py-2 text-[11.5px]">
      <span className="text-[10px] uppercase tracking-wider text-hmi-dim">Find the part <span className="num">{q.i + 1}/{n}</span></span>
      <span key={`${q.i}-${q.tries}`} className={q.tries ? "rt-nudge" : "rt-pop"}><b className="font-semibold text-hmi-text">{p?.name}</b> <span className="num text-[10px] text-hmi-dim">{p?.partNumber}</span></span>
      {q.tries > 0 && <span className="text-[10.5px] text-warn">not that one</span>}
      <span className="num text-hmi-muted">{q.found} ✓</span>
      <Btn c="ghost" onClick={() => skipQuestion(q)}>Show me</Btn><Btn c="ghost" onClick={onClose}>Stop</Btn>
    </div>);
}

// ------------------------------------------------------------------ toolbar
const I = ({ d }: { d: string }) => <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const ICON: Record<ToolMode, ReactNode> = {
  select: <I d="M3 2l9 5-4 1.2L6.5 13z" />,
  pen: <I d="M11.5 2.5l2 2-7 7-3 1 1-3zM2 14h4" />,
  meter: <I d="M2.5 11a5.5 5.5 0 1 1 11 0M8 11l2.6-3.4M4.5 13.5h7" />,
  thermal: <I d="M7 2.5a1.5 1.5 0 0 1 3 0v6.6a3 3 0 1 1-3 0zM8.5 7v4" />,
};
const seg = (on: boolean) => `flex items-center gap-1.5 px-2.5 text-[11px] transition-colors disabled:opacity-35 ${on ? "bg-sel/20 text-hmi-text shadow-[inset_0_-2px_0_var(--color-sel)]" : "text-hmi-muted hover:text-hmi-text"}`;

export function MachineBar(p: {
  tool: ToolMode; setTool: (t: ToolMode) => void; thermalOk: boolean; spin: boolean; onSpin: () => void; onView: (v: ViewDir) => void;
  quizOn: boolean; onQuiz: () => void; repair: Job | null; onRepair: (j: Job) => void; maxTemp: number | null;
}) {
  return (
    <div className="rt-drop pointer-events-auto flex max-w-full flex-col items-center gap-1.5">
      <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
        <div className="glass flex h-9 items-center px-1.5">
        <div role="group" aria-label="Camera view" className="flex h-7 overflow-hidden rounded-[4px] border border-hmi-line">
          {([["34", "3/4"], ["top", "Top"], ["front", "Front"], ["side", "Side"]] as [ViewDir, string][]).map(([v, l]) => (
            <button key={v} onClick={() => p.onView(v)} className={seg(false)}>{l}</button>))}
          <button onClick={p.onSpin} aria-pressed={p.spin} title="Turntable (stops when you move the camera)" className={seg(p.spin)}>
            <span className={p.spin ? "rt-spin inline-block" : "inline-block"}>⟳</span></button>
        </div>
        </div>
        <div className="glass flex h-9 items-center px-1.5">
        <div role="group" aria-label="Diagnosis tool" className="flex h-7 overflow-hidden rounded-[4px] border border-hmi-line">
          {(["select", "pen", "meter", "thermal"] as ToolMode[]).map((t) => (
            <button key={t} onClick={() => p.setTool(t)} aria-pressed={p.tool === t} disabled={t === "thermal" && !p.thermalOk}
                    title={t === "select" ? "Select parts" : t === "thermal" && !p.thermalOk ? "Buy the thermal camera in the shop (Jobs tab)" : TOOLS[t].text} className={seg(p.tool === t)}>
              {ICON[t]}{t === "select" ? "Select" : t === "pen" ? "Vibration" : t === "meter" ? "Meter" : "Thermal"}{t === "thermal" && !p.thermalOk && " 🔒"}
            </button>))}
        </div>
        </div>
        <div className="glass flex h-9 items-center gap-1.5 px-1.5">
          <Btn c={p.quizOn ? "sky" : "slate"} onClick={p.onQuiz} title="Quiz: find the named part on this machine">Find the part</Btn>
          {p.repair && <Btn c="amber" className="rt-breathe" onClick={() => p.onRepair(p.repair!)}>Repair {p.repair.id}</Btn>}
        </div>
      </div>
      {p.tool !== "select" && (
        <div key={p.tool} className="glass rt-drop flex items-center gap-2.5 px-2.5 py-1 text-[10.5px] text-hmi-muted">
          {p.tool === "thermal" ? <>
            <span className="num">{T_MIN} °C</span>
            <span className="h-2 w-40 rounded-full" style={{ background: heatGradientCss }} />
            <span className="num">{T_MAX} °C</span>
            {p.maxTemp !== null && <span className="num text-hmi-text">max {p.maxTemp.toFixed(1)} °C</span>}
            <span>· click a part for its temperature</span>
          </> : <span>{TOOLS[p.tool].text}</span>}
        </div>)}
    </div>
  );
}
