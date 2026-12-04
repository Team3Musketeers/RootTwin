// Repair bench panel (left): lockout / tagout checklist (in order, or skip it and pay), teardown onto the cart, guided
// refit (the next part glows; hint, auto-place, challenge mode without highlight), then the test run that closes the job.
import { useState } from "react";
import { autoNext, bench, closeBench, expected, startTeardown } from "../scene3d/bench";
import { now } from "../scene3d/fx";
import type { Action } from "../services/floor";
import { PRICE, money, type Job } from "../twin/game";
import { MACHINE, partById } from "../twin/registry";
import { Btn } from "./common";
import { sfx } from "./sfx";

const LOTO: [string, string][] = [
  ["Stop the machine", "cycle stop, then the main isolator to OFF"],
  ["Lock and tag", "my padlock and my name tag on the isolator"],
  ["Release stored energy", "bleed air and hydraulics, block springs and raised loads"],
  ["Verify zero energy", "press START: nothing moves, 0 V measured"],
];
const PHASES = ["Lockout", "Teardown", "Refit", "Test"] as const;
const PHASE_OF = { loto: 0, teardown: 1, assemble: 2, test: 3 } as const;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function RepairPanel({ job, act, onClose }: { job: Job; act: (a: Action) => void; onClose: (done: boolean) => void }) {
  const [checked, setChecked] = useState<boolean[]>(LOTO.map(() => false));
  const [, force] = useState(0);
  const b = bench.s;
  if (!b) return null;
  const ref = { id: job.machineId, code: job.code };
  const ph = PHASE_OF[b.phase], exp = expected(b), guided = !b.challenge || b.hint;
  const name = (id: string) => partById(id)?.name ?? id;
  const elapsed = (b.finished || now()) - b.opened;
  const start = (loto: boolean) => { act({ m: "job", op: "repair", ...ref, v: loto ? 1 : 0 }); sfx.clunk(); startTeardown(); force((x) => x + 1); };
  const abort = () => { if (job.state === "repairing") act({ m: "job", op: "abort", ...ref }); closeBench(); onClose(false); };
  const finish = () => {
    act({ m: "job", op: "done", ...ref, v: b.challenge && !b.hint && !b.autos ? 1 : 0 });
    sfx.ok(); closeBench(); onClose(true);
  };
  const rows = [b.partId, ...b.plan.remove];
  return (
    <aside className="glass rt-slide absolute left-3 top-3 z-20 flex max-h-[calc(100%-150px)] w-[300px] flex-col overflow-hidden text-[11px]" aria-label="Repair bench">
      <div className="flex items-center gap-2 border-b border-hmi-line px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-wider text-hmi-dim">Repair bench · <span className="num">{job.id}</span></div>
          <div className="truncate text-[12.5px] font-medium">{MACHINE[job.machineId].name}</div>
        </div>
        <span className="num text-hmi-muted" title="Time on the bench">{mmss(elapsed)}</span>
        <button onClick={abort} className="px-1 text-hmi-dim hover:text-hmi-text" aria-label="Abort the repair" title="Abort: put everything back">✕</button>
      </div>
      <div className="grid grid-cols-4 gap-1 px-3 pt-2">
        {PHASES.map((l, i) => (
          <div key={l}><div className={`h-[3px] rounded-full transition-colors duration-500 ${i < ph ? "bg-ok" : i === ph ? "bg-sel" : "bg-white/10"}`} />
            <div className={`mt-0.5 text-[9.5px] ${i < ph ? "text-ok" : i === ph ? "text-hmi-text" : "text-hmi-dim"}`}>{l}</div></div>))}
      </div>
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        <div className="flex items-center gap-2 rounded-[4px] border border-hmi-line bg-hmi-bg/60 px-2 py-1.5">
          <span className="text-hmi-muted">Replace</span><span className="flex-1 truncate font-medium text-hmi-text">{name(b.partId)}</span>
          <span className="num text-[10px] text-hmi-dim">{partById(b.partId)?.partNumber}</span>
        </div>

        {b.phase === "loto" && (
          <div key="loto" className="rt-in space-y-1.5">
            <p className="text-hmi-muted">Lockout / tagout, in order. Nobody works inside a machine that can start.</p>
            {LOTO.map(([a, d], i) => (
              <button key={a} disabled={i > 0 && !checked[i - 1]} onClick={() => { sfx.click(); setChecked((c) => c.map((x, k) => (k === i ? !x : k > i ? false : x))); }}
                      className={`rt-lift flex w-full items-start gap-2 rounded-[4px] border p-2 text-left disabled:opacity-40 ${checked[i] ? "border-ok/40 bg-ok/[.07]" : "border-hmi-line hover:border-white/20"}`}>
                <span className={`mt-px grid h-4 w-4 shrink-0 place-items-center rounded-[3px] border ${checked[i] ? "border-ok bg-ok text-[#0d1015]" : "border-hmi-dim"}`}>
                  {checked[i] && <span className="rt-check text-[10px] font-bold leading-none">✓</span>}</span>
                <span className="min-w-0"><span className="font-medium text-hmi-text">{a}</span><span className="block text-[10.5px] text-hmi-muted">{d}</span></span>
              </button>))}
            <label className="flex items-center gap-2 pt-1 text-hmi-muted">
              <input type="checkbox" checked={b.challenge} onChange={() => { b.challenge = !b.challenge; force((x) => x + 1); }} className="accent-[#f59e0b]" />
              Challenge: no highlight, +{money(PRICE.challenge)}</label>
            <Btn c="sky" className="w-full" disabled={!checked.every(Boolean)} onClick={() => start(true)}>Locked out: take it apart</Btn>
            <button onClick={() => start(false)} className="w-full text-center text-[10.5px] text-alarm/80 hover:text-alarm hover:underline">Skip the lockout (−{money(PRICE.lotoSkip)}, safety violation)</button>
          </div>)}

        {b.phase === "teardown" && (
          <div key="teardown" className="rt-in flex items-center gap-2 rounded-[4px] border border-hmi-line p-2 text-hmi-muted">
            <span className="rt-spin block h-3.5 w-3.5 shrink-0 rounded-full border-2 border-hmi-dim border-t-sel" />
            Taking it apart: covers to the cart, the worn part to the scrap bin…
          </div>)}

        {b.phase === "assemble" && exp && (
          <div key="assemble" className="rt-in space-y-1.5">
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-ok transition-[width] duration-500" style={{ width: `${(b.step / b.order.length) * 100}%` }} /></div>
            <p key={b.mistakes} className={`text-[12px] font-medium ${b.mistakes ? "rt-nudge" : ""}`}>
              {b.step === 0 ? <>Fit the new {guided ? name(exp) : "part"}</> : <>Refit {guided ? <>the {name(exp)}</> : "the next part"}</>}
              <span className="num ml-1.5 text-[10.5px] font-normal text-hmi-dim">{b.step + 1}/{b.order.length}</span></p>
            <p className="text-hmi-muted">{guided ? "Click the glowing part: it flies back into place. Inner parts first." : "Which part goes back next? Inner parts first, covers last."}</p>
            <div className="flex gap-1.5">
              {b.challenge && !b.hint && <Btn onClick={() => { b.hint = true; force((x) => x + 1); }} title="Shows the next part (no challenge bonus)">Hint</Btn>}
              <Btn onClick={() => { autoNext(); force((x) => x + 1); }} title="Places the next part for you (no challenge bonus)">Auto-place next</Btn>
              {b.mistakes > 0 && <span className="ml-auto self-center text-[10.5px] text-warn">{b.mistakes} wrong pick{b.mistakes > 1 ? "s" : ""}</span>}
            </div>
          </div>)}

        {b.phase === "test" && (
          <div key="test" className="rt-pop space-y-1.5 rounded-[4px] border border-ok/40 bg-ok/[.07] p-2">
            <div className="text-[12px] font-medium text-ok">✓ Everything is back in place</div>
            <div className="text-hmi-muted">{mmss(elapsed)} on the bench · {b.mistakes} wrong pick{b.mistakes === 1 ? "" : "s"}{b.autos ? ` · ${b.autos} auto-placed` : ""}
              {b.challenge && !b.hint && !b.autos && <span className="text-warn"> · challenge +{money(PRICE.challenge)}</span>}</div>
            <Btn c="green" className="w-full" onClick={finish}>Remove the lock and test run</Btn>
          </div>)}

        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-hmi-dim">Parts</div>
          <div className="space-y-0.5">
            {rows.map((id) => {
              const w = b.where[id], next = id === exp && guided;
              const fitted = w === "machine" && (b.phase === "assemble" || b.phase === "test") && b.order.indexOf(id) < b.step;
              const [icon, text, cls] = w === "tray" ? ["●", "on the cart", "text-sel"] : w === "scrap" ? ["✕", "worn, in the scrap bin", "text-alarm"]
                : w === "crate" ? ["✦", "new part ready", "text-ok"] : fitted ? ["✓", id === b.partId ? "new part fitted" : "refitted", "text-ok"] : ["◼", "mounted", "text-hmi-dim"];
              return (
                <div key={id} className={`flex items-center gap-2 rounded-[3px] px-1.5 py-1 transition-colors ${next ? "bg-[#ff8a1f]/10 shadow-[inset_2px_0_0_#ff8a1f]" : ""}`}>
                  <span className={`w-3 text-center ${cls}`}>{icon}</span>
                  <span className={`flex-1 truncate ${next ? "text-hmi-text" : "text-hmi-muted"}`}>{name(id)}</span>
                  <span className={`text-[10px] ${cls}`}>{text}</span>
                </div>);
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}
