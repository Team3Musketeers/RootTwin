// Technician: a check with a tool in the hand, a lockout in the right order, the swap, an honest report.
import { useEffect, useState } from "react";
import { mayUse, MODES, TOOL, type Tool, low } from "../library";
import { Game, LOCKOUT, type Shift } from "../game";
import { CLEAR_MIN } from "../world";
import { LivePlay } from "../live/play";
import { FAR, field, LiveTechnician } from "./Live";
import { ToolReading } from "./Reading";
import { hurry, nobody, plain, primary, Section, span, when } from "./bits";

export function Technician({ g, focus, comp, onSwap, auto }: { g: Shift; focus: (comp: number) => void; comp: number | null; onSwap: (stage: number) => void; auto: boolean }) {
  const asks = g.agents.open().filter((c) => c.ask && !(g.live && g.session.tasks.some((k) => k.caseId === c.id))), jobs = g.session.world.jobs.filter((j) => j.state === "planned"), hands = g.hands(), [tool, setTool] = useState<Tool>("pen"), res = g.session.result, self = hands.find((p) => mayUse(p, tool));
  if (g.work) return <Bench g={g} onSwap={onSwap} auto={auto} />;
  const running = g.session.world.jobs.filter((j) => /ing$/.test(j.state));
  return (
    <>
      {g instanceof LivePlay && <LiveTechnician g={g} />}
      {!g.live && running.map((j) => <Section key={j.id} title={`${g.session.name(j.who ?? "")} is at the ${low(g.plant.comps[j.comp].name)}`} right={g.plant.stations[g.plant.comps[j.comp].station].name}>
        <Steps names={["Lock out", j.kind === "planned" ? "Swap" : "Repair", "Restart"]} at={{ locking: 0, working: 1, clearing: 2 }[j.state as "locking"] ?? 0} />
        <p className="mt-2 text-body text-hmi-muted">{j.kind === "planned" ? "Planned swap" : "Repair after a breakdown"}, {span(j.left + (j.state === "locking" ? j.minutes + CLEAR_MIN : j.state === "working" ? CLEAR_MIN : 0))} left.</p></Section>)}
      <Section title={asks.length ? "The agents need your hands" : "No check is waiting"}>
        {!asks.length && <p className="text-body text-hmi-muted">When the agents cannot tell two causes apart, they ask for one measurement here.</p>}
        {asks.map((c) => { const q = c.ask!, going = g.session.tasks.find((k) => k.caseId === c.id), may = hands.filter((p) => mayUse(p, q.tool)); return (
          <div key={c.id} className="mb-3 last:mb-0"><p className="text-body text-hmi-text">{q.text}{q.text.endsWith("?") ? "" : "."}</p><p className="text-meta text-hmi-muted">{q.open ? "There is no list for this. Look, listen, and say what you find: the agents learn it from you." : `If it is the fault, you find ${finding(c.suspects.find((s) => s.comp === q.comp && s.kind === "part" && MODES[s.mode].tool === q.tool)?.mode)}.`}</p>
            <div className="mt-2 flex gap-2">{going ? <span className="text-body text-hmi-muted">{g.session.name(going.who)} is {g.live ? "there, the answer is asked for above" : `on the way, ${Math.ceil(going.left)} minutes`}</span> : may.length ? may.slice(0, 2).map((p) => <button key={p.id} className={primary} onClick={() => { focus(q.comp); g.act({ do: "check", who: p.id, comp: q.comp, tool: q.tool, case: c.id }); }}>Go as {p.name}</button>) : <span className="text-body text-warn">{nobody(g, q.tool)}</span>}<button className={plain} onClick={() => focus(q.comp)}>Show me where</button></div></div>); })}
      </Section>
      {res && g.t - res.t < 240 && <Section title="Last check" right={when(g, res.t)}><p className="text-body text-hmi-muted">{g.plant.comps[res.comp].name}, {low(TOOL[res.tool].name)}: <span className={res.positive ? "text-warn" : "text-hmi-text"}>{res.positive ? foundText(g, res.comp, res.tool) : "nothing unusual"}</span>.</p>{g instanceof Game && <ToolReading g={g} />}</Section>}
      <Section title="Look around yourself">
        <p className="text-body text-hmi-muted">{comp === null ? "Pick a component in the picture, take a tool, and check it. The machine keeps running." : `You stand at the ${low(g.plant.comps[comp].name)} of the ${low(g.plant.stations[g.plant.comps[comp].station].name)}.`}</p>
        <div className="mt-2 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Tool">{(Object.keys(TOOL) as Tool[]).map((t) => <button key={t} role="radio" aria-checked={t === tool} onClick={() => setTool(t)} className={`cond h-8 rounded-[4px] border text-body ${t === tool ? "border-sel bg-sel/20 text-hmi-text" : "border-hmi-line text-hmi-muted hover:text-hmi-text"}`}>{TOOL[t].name}</button>)}</div>
        <button className={`${plain} mt-2`} disabled={comp === null || !self} onClick={() => comp !== null && self && g.act({ do: "check", who: self.id, comp, tool, case: g.agents.open(g.plant.comps[comp].station)[0]?.id ?? null })}>{self ? `Check it, ${TOOL[tool].minutes + 5} minutes` : nobody(g, tool)}</button>
      </Section>
      {!g.live && <Section title="Work orders">{jobs.length ? <ul className="space-y-1.5 text-body">{jobs.map((j) => <li key={j.id} className="flex justify-between gap-3"><button className="text-left text-hmi-text hover:underline" onClick={() => focus(j.comp)}>Swap the {low(g.plant.comps[j.comp].name)}</button><span className="num shrink-0 text-hmi-muted">{when(g, j.at)}</span></li>)}</ul> : <p className="text-body text-hmi-muted">No work order yet. When a job starts, you lock the machine out here.</p>}</Section>}
    </>
  );
}
const finding = (mode?: string) => (mode ? MODES[mode].finding : "a reading that agrees with the sensor");
const foundText = (g: Shift, comp: number, tool: Tool) => { const w = g.inside(comp), m = w && MODES[w.mode].tool === tool ? MODES[w.mode] : null; return m ? m.finding : "something is not right here"; };

const Steps = ({ names, at }: { names: string[]; at: number }) => (
  <ol className="flex gap-1.5" aria-label="Progress">{names.map((l, i) => <li key={l} className="flex-1"><div className={`h-1 ${i < at ? "bg-hmi-muted" : i === at ? "bg-brand" : "bg-white/10"}`} /><span className={`text-meta ${i === at ? "text-hmi-text" : "text-hmi-dim"}`}>{l}</span></li>)}</ol>
);
/** Hands-on: the plant clock waits. `auto`: the show, the steps go by themselves. */
function Bench({ g, onSwap, auto }: { g: Shift; onSwap: (stage: number) => void; auto: boolean }) {
  const w = g.work!, c = g.plant.comps[w.job.comp], m = MODES[w.job.mode], [no, setNo] = useState<number | null>(null), [step, setStep] = useState(-1), [, again] = useState(0), [other, setOther] = useState(""), [far, setFar] = useState(0.4);
  const strange = g.strange(), odd = strange && low(strange.name) !== low(m.name) ? strange : null, real = !!g.live && !g.live.hand, tell = (worn: boolean, name = "") => { g.act({ do: "report", worn, other: name, ...(real ? { far } : {}) }); onSwap(-1); };
  useEffect(() => { if (no === null) return; const t = setTimeout(() => setNo(null), 900); return () => clearTimeout(t); }, [no]);
  useEffect(() => {
    if (step < 0 || w.stage !== "swap") return;
    onSwap(step);
    if (step >= m.steps.length) { g.act({ do: "swapped" }); return; }
    const t = setTimeout(() => setStep(step + 1), (auto ? 900 : 1150) * hurry());
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per step
  }, [step, w.stage]);
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => { if (w.stage === "lock") { g.act({ do: "lock", step: w.done }); again((n) => n + 1); } else if (w.stage === "swap") setStep((x) => Math.max(0, x)); else tell(g.bench(), odd?.name); }, (w.stage === "lock" ? (w.done ? 420 : 1300) : w.stage === "swap" ? 500 : 2400) * hurry());
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per stage
  }, [auto, w.stage, w.done]);
  return (
    <>
      <Section title={`Swap the ${low(c.name)}`} right={g.plant.stations[c.station].name}>
        <Steps names={["Lock out", "Swap", "Report"]} at={{ lock: 0, swap: 1, report: 2 }[w.stage]} />
      </Section>
      {w.stage === "lock" && <Section title="What comes first?" right={`${w.done} of ${LOCKOUT.length}`}>
        <p className="mb-2 text-body text-hmi-muted">Bring the six steps into the right order. Until the last one, the machine can still hurt you.</p>
        <ul className="space-y-1.5">{w.order.map((i) => <li key={i}><button disabled={i < w.done} onClick={() => { if (i !== w.done) setNo(i); g.act({ do: "lock", step: i }); }} className={`flex w-full items-center gap-2.5 rounded-[4px] border px-3 py-2 text-left text-body ${i < w.done ? "border-transparent bg-white/[.05] text-hmi-muted" : no === i ? "rt-nudge border-alarm text-hmi-text" : "border-hmi-line bg-hmi-raised text-hmi-text hover:border-white/25"}`}><span className="num grid h-5 w-5 shrink-0 place-items-center rounded-full border border-current text-cap">{i < w.done ? i + 1 : ""}</span>{LOCKOUT[i]}</button></li>)}</ul>
        {no !== null && <p role="alert" className="mt-2 text-meta text-alarm">Not yet. Something else has to happen before that.</p>}
        {!g.live && <button className="mt-3 text-meta text-hmi-dim underline hover:text-hmi-muted" onClick={() => g.act({ do: "skip" })}>Skip the lockout and save eight minutes</button>}
      </Section>}
      {w.stage === "swap" && <Section title={step < 0 ? "Safe to work" : "At work"}>
        {!w.job.locked && <p className="mb-2 text-body text-alarm">{w.hurt ? "The machine moved while a hand was inside. The line waits for the investigation." : "Nothing happened this time. It was luck, and it is in the record."}</p>}
        <ol className="space-y-1 text-body">{m.steps.map((s, i) => <li key={s} className={i < step ? "text-hmi-dim" : i === step ? "text-hmi-text" : "text-hmi-muted"}><span className="num mr-2 text-hmi-dim">{i + 1}</span>{s}</li>)}</ol>
        {step < 0 && !auto && <button className={`${primary} mt-3`} onClick={() => setStep(0)}>Start the swap</button>}
      </Section>}
      {w.stage === "report" && <Section title="What was on the bench?">
        <p className="text-body text-hmi-muted">Look at the old part in the picture. The agents expected {low(m.name)}. They learn from your answer, so it has to be true.</p>
        {odd && <p className="mt-2 text-body text-hmi-text">You see: {low(odd.seen)}.</p>}
        {real && <div className="mt-3"><p className="text-meta text-hmi-muted">How far gone was it?</p><div className="mt-1 grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="How far gone">{FAR.map(([v, l]) => <button key={v} role="radio" aria-checked={far === v} onClick={() => setFar(v)} className={`cond h-8 rounded-[4px] border text-body ${far === v ? "border-sel bg-sel/20 text-hmi-text" : "border-hmi-line text-hmi-muted hover:text-hmi-text"}`}>{l}</button>)}</div></div>}
        <div className="mt-3 grid gap-2">{odd && <button className={primary} onClick={() => tell(true, odd.name)}>It was something else: {low(odd.name)}</button>}<button className={odd ? plain : primary} onClick={() => tell(true)}>It was worn, as expected</button><button className={plain} onClick={() => tell(false)}>There was nothing wrong with it</button></div>
        {real && <div className="mt-3 flex gap-2"><input aria-label="What it was instead" className={field} placeholder="It was something else" value={other} maxLength={60} onChange={(e) => setOther(e.target.value)} /><button className={plain} disabled={!other.trim()} onClick={() => tell(true, other.trim())}>Report</button></div>}
      </Section>}
    </>
  );
}
