// After the shift: what it cost, against a good crew without agents and against the agents alone, on exactly the same trouble.
import { useEffect, useRef, useState } from "react";
import { gone, rivals, type Game, type Rival } from "../game";
import { cash, goods, Meter, plain, primary, span, when } from "./bits";
import { Bars } from "./charts";

const lost = (min: number) => (min < 3 ? "no output lost" : `${span(min)} of output lost`);
export function Report({ g, onAgain, onLeave, demo }: { g: Game; onAgain: () => void; onLeave: () => void; demo: boolean }) {
  const [r, setR] = useState<{ rounds: Rival; agents: Rival } | null>(null), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    const work = rivals(g.plant, g.scenario, g.over ? Infinity : g.t);
    let raf = requestAnimationFrame(function go() { const until = performance.now() + 9; let x = work.next(); while (!x.done && performance.now() < until) x = work.next(); if (x.done) setR(x.value); else raf = requestAnimationFrame(go); });
    return () => cancelAnimationFrame(raf);
  }, [g]);
  const w = g.session.world, s = r && g.score(r.rounds.cost), late = w.orders.filter((o) => o.late > 0).length, early = !g.over, played = early ? `${span(g.t)} of ${g.scenario.hours} hours` : `${g.scenario.hours} hours`, due = w.orders.some((o) => o.done !== null || o.due <= g.t), me = demo ? "Agents and one person" : "You";
  return (
    <div className="absolute inset-0 z-40 grid place-items-center overflow-y-auto bg-hmi-bg/80 p-4">
      <div ref={box} tabIndex={-1} role="dialog" aria-label="Report of the shift" className="w-[min(720px,100%)] rounded-[6px] border border-hmi-line bg-hmi-panel outline-none">
        <div className="flex items-start gap-6 border-b border-hmi-line p-6">
          {!demo && !early && <div className="cond grid h-24 w-24 shrink-0 place-items-center rounded-[4px] bg-brand text-[64px] font-semibold leading-none text-[#15181d]" aria-label={s ? `Grade ${s.grade}` : "Grade is being worked out"}>{s?.grade ?? ""}</div>}
          <div><h2 className="cond text-[23px] font-semibold leading-7">{w.failures ? `${w.failures} breakdown${w.failures > 1 ? "s" : ""} in ${played}` : early ? `Ended after ${played}, no breakdown so far` : `${played} without a breakdown`}</h2>
            <p className="mt-1 text-body text-hmi-muted">{goods(w.good, g.plant.pack.product)}, {late ? `${late} order${late > 1 ? "s" : ""} late` : due ? "every order on time" : "no order was due yet"}, {w.stopMin ? `the line stood still for ${span(w.stopMin)}` : "no unplanned stop"}. {g.agents.ledger.rows.length ? `${g.agents.ledger.right} of ${g.agents.ledger.rows.length} calls of the agents were right.` : ""}</p>
            <p className="mt-3 text-body text-hmi-text">{g.scenario.lesson}</p></div>
        </div>
        <div className="grid gap-6 p-6 md:grid-cols-[1fr_210px]">
          <div><h3 className="cond text-title font-semibold">What the trouble cost</h3><p className="mb-2 text-meta text-hmi-dim">Same faults, same people, same shelves{early ? ", the same time" : ""}. Simulated, with invented prices.</p>
            <Bars format={(v) => cash(g, v)} rows={[{ name: me, value: w.spent(), strong: true, note: lost(gone(g.session)) }, ...(r ? [...(demo ? [] : [{ name: "Agents, every plan approved", value: r.agents.cost, note: lost(r.agents.gone) }]), { name: "Good crew, two rounds a shift", value: r.rounds.cost, note: `${lost(r.rounds.gone)}, ${r.rounds.failures} breakdown${r.rounds.failures === 1 ? "" : "s"}` }] : [])]} />
            {!r && <p className="text-body text-hmi-muted">Working out how the others would have done…</p>}</div>
          {!demo && <div><h3 className="cond mb-2 text-title font-semibold">Your score{s && !early ? `: ${s.total}` : ""}</h3>
            {early && <p className="text-body text-hmi-muted">There is a grade for a whole shift. What goes wrong later costs the most.</p>}
            {s && !early && ([["Money", s.money, 40], ["Output", s.uptime, 25], ["Orders on time", s.service, 20], ["Safety", s.safety, 15]] as const).map(([k, v, max]) => <div key={k} className="mb-2"><div className="flex justify-between text-body"><span className="text-hmi-muted">{k}</span><span className="num text-hmi-text">{Math.round(v)} of {max}</span></div><Meter value={v / max} label={k} color={v < max * 0.4 ? "var(--color-alarm)" : "#a0a8b5"} /></div>)}</div>}
        </div>
        {g.session.safety.length > 0 && <div className="border-t border-hmi-line px-6 py-4"><h3 className="cond text-body font-semibold">Rules that were broken</h3><ul className="mt-1 space-y-0.5 text-body text-hmi-muted">{g.session.safety.map((x, i) => <li key={i}><span className="num mr-2 text-hmi-dim">{when(g, x.t)}</span>{x.text}</li>)}</ul></div>}
        <div className="flex gap-2 border-t border-hmi-line px-6 py-4"><button className={primary} onClick={onAgain}>{demo ? "Now play it yourself" : "Same shift again"}</button><button className={plain} onClick={onLeave}>Choose another</button></div>
      </div>
    </div>
  );
}
