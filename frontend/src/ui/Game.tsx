// Maintenance game HUD: shift wallet in the header (count-up, floating rewards), the Jobs tab (work orders with a
// stepper, deadline, reward, hints and the AI suggestion; shop; ledger), the intrusion banner and the shift report.
import { useEffect, useRef, useState } from "react";
import type { Action } from "../services/floor";
import { aiSuggestion } from "../twin/diagnostics";
import { CYBER_GRACE, PRICE, SHIFT_LEN, SHOP, money, type Job } from "../twin/game";
import { MACHINE, partById } from "../twin/registry";
import type { TwinSim } from "../twin/sim";
import { Btn } from "./common";
import { sfx } from "./sfx";

/** Animated number: eases to a new value (big jumps), follows small drifts (downtime) directly. */
function useCountUp(target: number) {
  const [v, setV] = useState(target);
  const r = useRef({ from: target, to: target, v: target, t0: 0, raf: 0 });
  useEffect(() => {
    const s = r.current;
    if (Math.abs(target - s.to) < 0.5) return;
    cancelAnimationFrame(s.raf);
    if (Math.abs(target - s.v) < 25) { s.to = s.v = target; setV(target); return; }
    s.from = s.v; s.to = target; s.t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - s.t0) / 750);
      s.v = s.from + (s.to - s.from) * (1 - (1 - k) ** 3); setV(s.v);
      if (k < 1) s.raf = requestAnimationFrame(step);
    };
    s.raf = requestAnimationFrame(step);
  }, [target]);
  useEffect(() => () => cancelAnimationFrame(r.current.raf), []);
  return v;
}

let floaterSeq = 1;
/** Header: "Start shift" outside a shift; during it the shift clock, the budget and the open work orders. */
export function ShiftHud({ sim, onStart, onOpen }: { sim: TwinSim; onStart: () => void; onOpen: () => void }) {
  const g = sim.game, shown = useCountUp(g.cash);
  const [floaters, setFloaters] = useState<{ id: number; amount: number }[]>([]);
  const last = useRef<unknown>(g.ledger[0]);
  useEffect(() => {
    const head = g.ledger[0];
    if (!head || head === last.current) { last.current = head; return; }
    const fresh: number[] = [];
    for (const e of g.ledger) { if (e === last.current) break; fresh.push(e.amount); }
    last.current = head;
    if (fresh.some((a) => a > 0)) sfx.cash();
    setFloaters((f) => [...f, ...fresh.slice(0, 3).map((amount) => ({ id: floaterSeq++, amount }))].slice(-4));
  });
  if (!g.on) {
    return (
      <button onClick={onStart} className="rt-breathe flex items-center gap-1.5 whitespace-nowrap rounded-[4px] border border-sel/60 bg-sel/15 px-2.5 py-1 font-medium text-hmi-text hover:bg-sel/25">
        <span className="text-[9px]">▶</span> Start shift</button>);
  }
  const active = g.active().length, pct = Math.min(100, (g.elapsed(sim.t) / SHIFT_LEN) * 100);
  return (
    <button onClick={onOpen} title="Shift budget and work orders" className="relative flex items-center gap-2 whitespace-nowrap rounded-[4px] border border-hmi-line px-2 py-1 hover:border-white/20">
      <span className="num text-hmi-muted">{g.clock(sim.t)}</span>
      <span className={`num font-semibold ${g.cash < 0 ? "text-alarm" : "text-hmi-text"}`}>{money(shown)}</span>
      {active > 0 && <span className="num rounded-[3px] bg-warn/15 px-1 text-[10px] text-warn">{active} WO</span>}
      <span className="absolute bottom-0 left-0 h-[2px] rounded-full bg-sel/70 transition-[width] duration-1000" style={{ width: `${pct}%` }} />
      {floaters.map((f, i) => (
        <span key={f.id} onAnimationEnd={() => setFloaters((x) => x.filter((y) => y.id !== f.id))}
              className={`num rt-rise pointer-events-none absolute right-1 top-[calc(100%+16px)] z-50 whitespace-nowrap rounded-[3px] px-1 text-[12px] font-semibold ${f.amount > 0 ? "text-ok" : "text-alarm"}`}
              style={{ animationDelay: `${i * 120}ms`, textShadow: "0 1px 6px rgb(0 0 0 / .8)" }}>
          {f.amount > 0 ? "+" : "−"}{money(Math.abs(f.amount))}</span>))}
    </button>
  );
}

const STEPS = ["Accept", "Diagnose", "Repair", "Test"];
const stepOf = (j: Job) => ({ open: 0, accepted: 1, diagnosed: 2, repairing: 3, done: 4, closed: 4 })[j.state];

function Stepper({ j }: { j: Job }) {
  const s = stepOf(j);
  return (
    <div className="mt-2 grid grid-cols-4 gap-1">
      {STEPS.map((l, i) => (
        <div key={l} className="min-w-0">
          <div className={`h-[3px] rounded-full transition-colors duration-500 ${i < s ? "bg-ok" : i === s ? "bg-sel" : "bg-white/10"}`} />
          <div className={`mt-0.5 truncate text-[9.5px] ${i < s ? "text-ok" : i === s ? "text-hmi-text" : "text-hmi-dim"}`}>{i < s ? "✓ " : ""}{l}</div>
        </div>))}
    </div>
  );
}

export interface JobsProps {
  sim: TwinSim; me: string; act: (a: Action) => void; benchJob: string | null;
  onStart: () => void; onGo: (j: Job) => void; onRepair: (j: Job) => void;
}

function JobCard({ j, p }: { j: Job; p: JobsProps }) {
  const g = p.sim.game, m = MACHINE[j.machineId], t = p.sim.t;
  const late = t > j.due, left = Math.round(j.due - t);
  const predictive = j.early && !j.escalated;
  const est = Math.round((j.reward * (predictive ? 1.5 : 1) * (late ? 0.7 : 1)) / 10) * 10;
  const sub = m.subAssemblies.find((s) => s.parts.some((x) => x.id === j.partId));
  const known = !g.on || j.state === "diagnosed" || j.state === "repairing" || j.state === "done" || j.hints >= 2;
  const ai = g.on && g.owned.has("ai") && !known ? aiSuggestion(j.id, j.partId) : null;
  const ref = { id: j.machineId, code: j.code };
  const finished = j.state === "done" || j.state === "closed";
  const tag = j.escalated ? ["Breakdown", "text-alarm border-alarm/50"] : j.early ? ["AI early warning", "text-sel border-sel/50"]
    : j.severity === "critical" ? ["Breakdown", "text-alarm border-alarm/50"] : ["Fault", "text-warn border-warn/50"];
  return (
    <div className={`rt-in rt-lift rounded-[5px] border bg-hmi-bg/60 p-2.5 ${finished ? "border-hmi-line opacity-60" : j.escalated || (!j.early && j.severity === "critical") ? "border-alarm/40 shadow-[inset_3px_0_0_var(--color-alarm)]" : j.early ? "border-sel/40 shadow-[inset_3px_0_0_var(--color-sel)]" : "border-warn/40 shadow-[inset_3px_0_0_var(--color-warn)]"}`}>
      <div className="flex items-center gap-1.5 text-[10.5px]">
        <span className="num text-hmi-dim">{j.id}</span>
        <span className="truncate font-medium text-hmi-text">{m.name}</span>
        <span className={`ml-auto shrink-0 rounded-[3px] border px-1 text-[9px] uppercase tracking-wide ${tag[1]}`}>{tag[0]}</span>
      </div>
      <p className="mt-1 text-[11.5px] leading-snug text-hmi-text">“{j.symptom}”</p>
      {!finished && <Stepper j={j} />}
      <div className="mt-1.5 flex items-center gap-2 text-[10.5px]">
        {finished ? <span className={j.state === "done" ? "text-ok" : "text-hmi-dim"}>{j.state === "done" ? `Done${j.paid ? ` · paid ${money(j.paid)}` : ""}${j.loto === false ? " · no lockout" : ""}` : "Closed"}</span>
          : g.on ? <span className={`num ${late ? "text-alarm" : left < 30 ? "text-warn" : "text-hmi-muted"}`}>{late ? `late ${-left} min` : `due ${g.clock(j.due)} · ${left} min`}</span>
          : <span className="text-hmi-dim">free play</span>}
        {!finished && g.on && <span className="num ml-auto text-hmi-text" title={predictive ? "+50 % if fixed before the breakdown" : undefined}>{money(est)}{predictive && <span className="text-sel"> +50%</span>}</span>}
      </div>
      {!finished && known && <div className="mt-1 text-[10.5px] text-hmi-muted">Faulty part: <span className="text-alarm">{partById(j.partId)?.name}</span></div>}
      {!finished && !known && j.hints >= 1 && sub && <div className="mt-1 text-[10.5px] text-hmi-muted">Hint: look at the <span className="text-hmi-text">{sub.name}</span></div>}
      {!finished && j.wrong > 0 && <div className="mt-0.5 text-[10.5px] text-warn">{j.wrong} wrong diagnos{j.wrong > 1 ? "es" : "is"} (−{money(PRICE.wrong * j.wrong)})</div>}
      {ai && <div className="mt-1 rounded-[3px] border border-sel/30 bg-sel/10 px-1.5 py-1 text-[10.5px] text-hmi-muted">AI assistant: probably the <span className="text-hmi-text">{partById(ai.partId)?.name}</span> <span className="num">({ai.p} %)</span></div>}
      {!finished && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {j.state === "open" && <Btn c="sky" onClick={() => p.onGo(j)}>{g.on ? "Accept & go" : "Go to machine"}</Btn>}
          {j.state === "accepted" && <Btn onClick={() => p.onGo(j)}>Go to machine</Btn>}
          {g.on && (j.state === "open" || j.state === "accepted") && j.hints < 2 &&
            <Btn c="ghost" onClick={() => p.act({ m: "job", op: "hint", ...ref })} title={j.hints ? "Shows the faulty part" : "Shows the sub-assembly"}>Hint −{money(PRICE.hint)}</Btn>}
          {(j.state === "diagnosed" || !g.on && (j.state === "open" || j.state === "accepted")) && <Btn c="amber" onClick={() => p.onRepair(j)}>Repair on the bench</Btn>}
          {j.state === "repairing" && (p.benchJob === j.id ? <span className="text-[10.5px] text-sel">On the bench…</span>
            : j.by === p.me || !j.by ? <Btn c="amber" onClick={() => p.onRepair(j)}>Open the bench</Btn> : <span className="text-[10.5px] text-hmi-muted">In repair by {j.by}</span>)}
        </div>)}
    </div>
  );
}

const H = ({ children }: { children: React.ReactNode }) => <h4 className="mb-1.5 mt-1 text-[10px] font-semibold uppercase tracking-wider text-hmi-dim">{children}</h4>;

export function JobsPanel(p: JobsProps) {
  const g = p.sim.game, t = p.sim.t;
  const active = g.active().sort((a, b) => a.due - b.due), past = g.jobs.filter((j) => (j.state === "done" || j.state === "closed") && (!g.on || j.created >= g.t0)).slice(0, 5);   // during a shift: this shift only
  return (
    <div className="space-y-3 text-[11px]">
      {!g.on ? (
        <section className="rt-in rounded-[5px] border border-sel/30 bg-sel/[.06] p-3">
          <div className="text-[13px] font-medium">Maintenance shift</div>
          <p className="mt-0.5 text-hmi-muted">8 hours in 8 minutes. The AI watches every sensor and warns you before a machine breaks.</p>
          <ol className="rt-stagger mt-2 space-y-1">
            {[["Accept", "the work order: you get the operator's symptom, not the part"], ["Measure", "with the vibration pen, the multimeter or the thermal camera, then tag the faulty part"],
              ["Lock out", "the machine and swap the part on the repair bench"], ["Test run", "and get paid: +50 % when fixed before the breakdown"]].map(([a, b], i) => (
              <li key={a} className="flex gap-2"><span className="num grid h-4 w-4 shrink-0 place-items-center rounded-full bg-sel/25 text-[9.5px] text-hmi-text">{i + 1}</span>
                <span className="text-hmi-muted"><b className="font-medium text-hmi-text">{a}</b> {b}</span></li>))}
          </ol>
          <p className="mt-2 text-[10.5px] text-hmi-dim">Good parts +{money(PRICE.part)} · downtime −{money(PRICE.downtime)}/min · wrong tag −{money(PRICE.wrong)} · no lockout −{money(PRICE.lotoSkip)} · watch out for intruders.</p>
          <Btn c="sky" className="mt-2.5 w-full" onClick={p.onStart}>▶ Start shift</Btn>
        </section>
      ) : (
        <section className="rt-in rounded-[5px] border border-hmi-line bg-hmi-bg/60 p-2.5">
          <div className="flex items-baseline gap-2">
            <span className="num text-[18px] font-semibold">{g.clock(t)}</span><span className="text-hmi-dim">/ 14:00</span>
            <span className={`num ml-auto text-[15px] font-semibold ${g.cash < 0 ? "text-alarm" : "text-hmi-text"}`}>{money(g.cash)}</span>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-sel transition-[width] duration-1000" style={{ width: `${(g.elapsed(t) / SHIFT_LEN) * 100}%` }} /></div>
          <div className="mt-2 grid grid-cols-4 gap-px overflow-hidden rounded-[3px] border border-hmi-line bg-hmi-line text-center">
            {[["Repairs", g.stats.repairs], ["Early", g.stats.early], ["Wrong", g.stats.wrong], ["Downtime", money(g.stats.downtime)]].map(([k, v]) => (
              <div key={k} className="bg-hmi-panel px-1 py-1"><div className="text-[9px] uppercase tracking-wider text-hmi-dim">{k}</div><div className="num truncate">{v}</div></div>))}
          </div>
        </section>
      )}
      <section>
        <H>Work orders ({active.length})</H>
        {!active.length && <p className="text-hmi-dim">{g.on ? "No open work order. The line is healthy: keep an eye on the AI warnings." : "No open work order. Faults (forced or from the line) appear here."}</p>}
        <div className="space-y-2">{active.map((j) => <JobCard key={j.id} j={j} p={p} />)}</div>
        {past.length > 0 && <div className="mt-2 space-y-1.5">{past.map((j) => <JobCard key={j.id} j={j} p={p} />)}</div>}
      </section>
      <section>
        <H>Shop</H>
        <div className="space-y-1.5">
          {SHOP.map((it) => {
            const owned = g.on && g.owned.has(it.id);
            return (
              <div key={it.id} className="flex items-start gap-2 rounded-[4px] border border-hmi-line p-2">
                <div className="min-w-0 flex-1"><div className="font-medium">{it.name}</div><div className="text-[10.5px] leading-snug text-hmi-muted">{it.text}</div></div>
                <Btn c={owned ? "green" : "sky"} disabled={!g.on || owned || g.cash < it.price} onClick={() => p.act({ m: "buy", item: it.id })}
                     title={!g.on ? "Free outside a shift" : undefined}>{!g.on ? "Free play" : owned ? "Owned" : money(it.price)}</Btn>
              </div>);
          })}
        </div>
      </section>
      {g.on && g.ledger.length > 0 && (
        <section>
          <H>Ledger</H>
          <div className="num space-y-0.5 text-[10.5px]">
            {g.ledger.slice(0, 8).map((e, i) => (
              <div key={`${e.t}-${i}`} className="flex gap-2"><span className="text-hmi-dim">{g.clock(e.t)}</span><span className="flex-1 truncate font-sans text-hmi-muted">{e.text}</span>
                <span className={e.amount > 0 ? "text-ok" : "text-alarm"}>{e.amount > 0 ? "+" : "−"}{money(Math.abs(e.amount))}</span></div>))}
          </div>
        </section>)}
      {g.on && <Btn c="ghost" className="w-full" onClick={() => p.act({ m: "shift", op: "end" })}>End the shift now</Btn>}
    </div>
  );
}

const GRADE_COLOR: Record<string, string> = { S: "#facc15", A: "#10b981", B: "#3b82f6", C: "#f59e0b", D: "#ef4444" };

export function ShiftSummary({ sim, onClose, onAgain }: { sim: TwinSim; onClose: () => void; onAgain: () => void }) {
  const s = sim.game.summary!;
  const c = GRADE_COLOR[s.grade] ?? "#8a94a6";
  const tiles: [string, string, string?][] = [["Work orders done", `${s.done} / ${s.jobs}`], ["Fixed before breakdown", String(s.early), "text-sel"],
    ["Good parts revenue", money(s.revenue), "text-ok"], ["Downtime cost", money(s.downtime), s.downtime ? "text-alarm" : undefined],
    ["All costs", money(s.costs)], ["Lockouts skipped", String(s.lotoSkips), s.lotoSkips ? "text-alarm" : "text-ok"], ["Intrusions contained", String(s.blocked)]];
  return (
    <div className="rt-fade absolute inset-0 z-50 grid place-items-center bg-black/45 backdrop-blur-[2px]" onClick={onClose}>
      <div className="glass rt-pop w-[390px] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Shift report">
        <div className="text-[10px] uppercase tracking-wider text-hmi-dim">Shift report · 06:00 - {s.ended}</div>
        <div className="mt-3 flex items-center gap-4">
          <div className="rt-pop grid h-20 w-20 shrink-0 place-items-center rounded-[12px] border-2 text-[46px] font-bold" style={{ color: c, borderColor: c, boxShadow: `0 0 28px ${c}55`, animationDelay: "180ms" }}>{s.grade}</div>
          <div>
            <div className="text-[11px] text-hmi-muted">Profit</div>
            <div className={`num text-[26px] font-semibold ${s.profit < 0 ? "text-alarm" : "text-hmi-text"}`}>{s.profit < 0 ? "−" : "+"}{money(Math.abs(s.profit))}</div>
            <div className="text-[10.5px] text-hmi-dim">S ≥ €5,000 · A ≥ €3,500 · B ≥ €2,000 · C ≥ €500</div>
          </div>
        </div>
        <div className="rt-stagger mt-4 grid grid-cols-2 gap-1.5">
          {tiles.map(([k, v, cls]) => (
            <div key={k} className="rounded-[4px] border border-hmi-line bg-hmi-bg/60 px-2 py-1.5"><div className="text-[9.5px] uppercase tracking-wider text-hmi-dim">{k}</div><div className={`num text-[13px] ${cls ?? "text-hmi-text"}`}>{v}</div></div>))}
        </div>
        <div className="mt-4 flex gap-2"><Btn c="sky" className="flex-1" onClick={onAgain}>New shift</Btn><Btn className="flex-1" onClick={onClose}>Close</Btn></div>
      </div>
    </div>
  );
}

/** Unauthorized remote setpoint write (OPC UA): restore it before the overload damages the machine, lock writes. */
export function IntrusionBanner({ sim, act }: { sim: TwinSim; act: (a: Action) => void }) {
  const a = sim.game.cyber.attack;
  if (!a) return null;
  const m = MACHINE[a.id], c = m.controls.find((x) => x.key === a.key)!;
  const left = Math.max(0, CYBER_GRACE - (sim.rt[a.id].phase[`over_${a.key}`] ?? 0));
  return (
    <div className="glass rt-drop pointer-events-auto w-[470px] border-alarm/60 p-3 shadow-[inset_3px_0_0_var(--color-alarm)]" role="alert">
      <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-alarm"><span className="rt-blink">●</span> INTRUSION · unauthorized OPC UA write</div>
      <p className="mt-1 text-[11.5px] leading-snug">{m.name}: <b className="font-medium">{c.label}</b> set to <span className="num">{sim.rt[a.id].set[a.key]}</span> {c.unit} by an unknown client.
        {" "}{left > 0 ? <>Damage in <span className="num text-alarm">{left.toFixed(0)} min</span> at this load.</> : <span className="text-alarm">The machine is being damaged.</span>}</p>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-alarm transition-[width] duration-200" style={{ width: `${(left / CYBER_GRACE) * 100}%` }} /></div>
      <div className="mt-2 flex gap-1.5">
        <Btn c="red" onClick={() => act({ m: "cyber", op: "restore" })}>Restore the setpoint</Btn>
        <Btn onClick={() => act({ m: "cyber", op: "lock" })} disabled={sim.game.cyber.locked}>{sim.game.cyber.locked ? "Remote writes locked" : "Lock remote writes"}</Btn>
      </div>
    </div>
  );
}
