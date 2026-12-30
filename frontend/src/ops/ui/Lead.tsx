// Maintenance lead: what is going on, what it costs to wait, which plan, yes or no.
import { useEffect, useState } from "react";
import { mayUse, MODES, low } from "../library";
import type { Case, Option } from "../agents";
import { nameOf, passes } from "../agents";
import { pricing, type Bites, type Wait } from "../agents/planner";
import type { Shift } from "../game";
import { frozen } from "../sensors";
import { cash, nobody, pct, plain, primary, Section, span, Tick, when } from "./bits";
import { Trend, WaitCurve } from "./charts";
import { LivePlay } from "../live/play";
import { Ask } from "./Ask";
import { LiveLead } from "./Live";

const worst = (c: Case) => c.options.find((o) => o.none)?.cost ?? 0;
/** The price of waiting, worked out a few milliseconds at a time whenever the plan changes. */
export function useWaiting(g: Shift, c: Case | undefined) {
  const [points, set] = useState<Wait[] | null>(null), key = c?.forecast && c.options.length ? `${c.id}|${c.plannedAt}` : "";
  useEffect(() => {
    if (!key || !c?.forecast) { set(null); return; }
    const o = frozen(g.session.observe(), g.session.world), others = g.agents.open().filter((x) => x !== c && x.forecast).map((x) => ({ comp: x.forecast!.comp, mode: x.forecast!.mode, d: x.forecast!.d, k: x.forecast!.k }));
    const work: Bites<Wait[]> = pricing(o, c.forecast, others, 36, 8);
    let raf = requestAnimationFrame(function go() { const until = performance.now() + 6; let r = work.next(); while (!r.done && performance.now() < until) r = work.next(); if (r.done) set(r.value.length > 2 ? r.value : null); else raf = requestAnimationFrame(go); });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for the plan
  }, [key]);
  return points;
}

export function Lead({ g, chosen, choose, focus }: { g: Shift; chosen: Case | undefined; choose: (c: Case) => void; focus: (comp: number) => void }) {
  const open = [...g.agents.open()].sort((a, b) => worst(b) - worst(a)), w = g.session.world, points = useWaiting(g, chosen?.state === "closed" ? undefined : chosen);
  return (
    <>
      {g instanceof LivePlay && <LiveLead g={g} />}
      {w.down.map((c, i) => c >= 0 && <Broken key={i} g={g} station={i} comp={c} focus={focus} />)}
      <Section title={open.length ? "Open cases, most expensive first" : w.down.some((c) => c >= 0) ? "No open case" : "Nothing to decide"} right={`${g.plant.signals.length} signals watched`}>
        {!open.length && <p className="text-body text-hmi-muted">The agents look at every signal every five minutes. When one leaves its own normal, a case opens here.</p>}
        <ul className="-mx-2">{open.map((c) => { const top = c.suspects[0], o = g.session.observe(); return (
          <li key={c.id}><button onClick={() => { choose(c); focus(top.comp); }} aria-pressed={c === chosen} className={`flex w-full items-baseline gap-3 rounded-[4px] px-2 py-1.5 text-left ${c === chosen ? "bg-white/[.07]" : "hover:bg-white/[.04]"}`}>
            <span className="min-w-0 flex-1"><span className="block truncate text-body text-hmi-text">{top.p < 0.75 ? "Maybe " : ""}{nameOf(o, top)}</span><span className="text-meta text-hmi-muted">{g.plant.stations[c.station].name}, {STATE[c.state](c)}</span></span>
            <span className="num shrink-0 text-right text-body text-hmi-text">{worst(c) ? cash(g, worst(c)) : ""}<span className="block text-meta text-hmi-dim">{worst(c) ? "if nothing is done" : ""}</span></span></button></li>); })}</ul>
      </Section>
      {chosen && chosen.state !== "closed" && <Decision g={g} c={chosen} points={points} />}
      <Ask g={g} c={chosen} />
      {!g.live && <ByHand g={g} station={chosen?.station ?? null} />}
      <Section title="People and spares">
        <ul className="space-y-1 text-body">{g.plant.pack.crew.map((p) => { const duty = w.cal.onDuty(p, g.t), task = g.session.tasks.find((k) => k.who === p.id), job = w.jobs.find((j) => j.who === p.id && /ing$/.test(j.state)); return (
          <li key={p.id} className="flex justify-between gap-3"><span className={duty ? "text-hmi-text" : "text-hmi-dim"}>{p.name}, {p.skills.join(" and ")}</span><span className="text-right text-hmi-muted">{w.isAway(p.id) ? "away" : job ? `at the ${low(g.plant.comps[job.comp].name)}` : task ? `checks the ${low(g.plant.comps[task.comp].name)}` : duty ? "free" : `${p.shift.toLowerCase()} shift`}</span></li>); })}</ul>
        <p className="mt-2 text-meta text-hmi-muted">On the shelf: {Object.entries(w.stock).filter(([, n]) => (n ?? 0) > 0).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing"}.</p>
      </Section>
    </>
  );
}
/** A station that broke down: what it waits for, what it costs, and the other way to go on. */
function Broken({ g, station, comp, focus }: { g: Shift; station: number; comp: number; focus: (comp: number) => void }) {
  const w = g.session.world, s = g.plant.stations[station], c = g.plant.comps[comp], j = w.jobs.find((x) => x.comp === comp && x.state !== "done" && x.state !== "cancelled"), at = j ? w.partAt(c.spare, j) : Infinity, spare = at <= g.t, perHour = w.rate * 60 * g.plant.pack.money.marginPerUnit, busy = j && j.state !== "planned";
  return (
    <Section title={`${s.name} stopped`} right={`${cash(g, perHour)} an hour`} className="border-l-2 border-l-alarm">
      <p className="text-body text-hmi-muted"><button className="text-hmi-text underline decoration-white/30 hover:decoration-white" onClick={() => focus(comp)}>{c.name}</button> failed. {busy ? `${g.session.name(j!.who ?? "")} works on it${g.live ? "" : `, about ${span(j!.left + (j!.state === "locking" ? j!.minutes + 6 : j!.state === "working" ? 6 : 0))} left`}.` : spare ? (g.live ? "The spare is here, the repair waits at the desk of the technician." : "The spare is here, the work starts as soon as somebody with the right skill is free.") : at < Infinity ? `The spare arrives ${when(g, at)}, in ${span(at - g.t)}.` : "There is no spare."} It broke its neighbours too, so the repair takes longer than a planned swap.</p>
      {s.backup && !g.live && <button className={`${plain} mt-2`} onClick={() => g.act({ do: "backup", station, on: !w.backup[station] })}>{w.backup[station] ? `Stop: ${low(s.backup.name)}` : `Go on with: ${low(s.backup.name)}, ${pct(s.backup.rate)} of the output`}</button>}
    </Section>
  );
}
const STATE: Record<Case["state"], (c: Case) => string> = { watching: () => "agents are looking", asking: (c) => (c.ask ? "waits for a check" : "Guard says not yet"), proposed: () => "waits for your yes", approved: () => "planned", closed: () => "closed" };

function Decision({ g, c, points }: { g: Shift; c: Case; points: Wait[] | null }) {
  const [pick, setPick] = useState<string | null>(null), o = g.session.observe(), top = c.suspects[0], second = c.suspects[1], part = top.kind === "part" ? g.plant.comps[top.comp] : null, f = c.forecast, best = c.options[0], x: Option | undefined = c.options.find((k) => k.id === pick) ?? best, ok = passes(c.checks);
  useEffect(() => setPick(null), [c.id, c.plannedAt]);
  const strong = [...c.drifts].sort((a, b) => Math.abs(b.size) / g.session.sensors.sd[b.signal] - Math.abs(a.size) / g.session.sensors.sd[a.signal]).slice(0, 2), hand = g.hands()[0], tester = c.ask ? g.hands().find((p) => mayUse(p, c.ask!.tool)) : undefined;
  return (
    <>
      <Section title={part ? `${part.name}: ${low(MODES[top.mode].name)}` : top.kind === "sensor" ? "The sensor, not the machine" : top.kind === "unknown" ? "The agents do not know this one" : "Perhaps nothing"} right={top.kind === "unknown" ? "not in the library" : `${pct(top.p)} sure`}>
        {part && <p className="text-body text-hmi-muted">{MODES[top.mode].cause}{f && c.state !== "approved" ? ` It will probably stop in ${span(f.likely - g.t)}, between ${span(f.early - g.t)} and ${span(f.late - g.t)} from now.` : ""}</p>}
        {!part && top.kind === "sensor" && <p className="text-body text-hmi-muted">Only {g.plant.signals[top.signal].tag} drifts. Nothing near it moves with it.</p>}
        {top.kind === "unknown" && <p className="text-body text-hmi-muted">Something changes at the {low(g.plant.stations[c.station].name)}, but no failure in the library moves the signals like this. Better one honest question than a wrong plan. What a person finds, the agents keep: next time they know it.</p>}
        {second && second.p > 0.05 && <p className="mt-1 text-meta text-hmi-dim">Could also be {low(nameOf(o, second))} ({pct(second.p)}).</p>}
      </Section>
      {c.ask && (
        <Section title="The agents have one question">
          <p className="text-body text-hmi-text">{c.ask.text.endsWith("?") ? c.ask.text : `${c.ask.text}, while the machine runs.`}</p>
          <p className="mt-1 text-meta text-hmi-muted">It decides between {low(c.ask.between[0])} and {low(c.ask.between[1])}.{c.ask.worth > 100 ? ` The answer is worth about ${cash(g, c.ask.worth)}, it takes ${c.ask.minutes} minutes.` : ` It takes ${c.ask.minutes} minutes.`}</p>
          <button className={`${primary} mt-2`} disabled={!tester || g.session.tasks.some((k) => k.caseId === c.id)} onClick={() => tester && g.act({ do: "check", who: tester.id, comp: c.ask!.comp, tool: c.ask!.tool, case: c.id })}>{g.session.tasks.some((k) => k.caseId === c.id) ? "On the way" : tester ? `Send ${tester.name}` : nobody(g, c.ask.tool)}</button>
        </Section>)}
      {top.kind === "sensor" && !c.ask && <Section><button className={primary} disabled={!hand} onClick={() => hand && g.act({ do: "sensor", case: c.id, who: hand.id })}>{hand ? `${hand.name} changes the sensor` : nobody(g)}</button><p className="mt-1 text-meta text-hmi-dim">Fifteen minutes, the machine keeps running.</p></Section>}
      {part && x && c.state !== "approved" && (
        <Section title="What to do" right={`${x.runs * c.options.length} futures tried`}>
          <div role="radiogroup" aria-label="Options" className="-mx-2">{c.options.map((k) => (
            <button key={k.id} role="radio" aria-checked={k === x} disabled={k.none} onClick={() => setPick(k.id)} className={`flex w-full items-baseline gap-3 rounded-[4px] border-l-2 px-2 py-1.5 text-left ${k === x ? "border-sel bg-white/[.07]" : "border-transparent hover:bg-white/[.04]"} ${k.none ? "opacity-70" : ""}`}>
              <span className="min-w-0 flex-1 text-body text-hmi-text">{k.start <= g.t + 5 && !k.none ? k.label.replace(/^Stop now, [^,]*/, "Stop now") : k.label}<span className="block text-meta text-hmi-muted">{k.none ? "for comparison" : `${k.who ? `${k.who.name}${k.who.duty ? "" : ", called in"}` : "nobody free"}, spare ${SPARE[k.buy]}`}</span></span>
              <span className="num shrink-0 text-right text-body text-hmi-text">{cash(g, k.cost)}<span className={`block text-meta ${k.risk > g.agents.settings.risk ? "text-warn" : "text-hmi-dim"}`}>{pct(k.risk)} breaks first</span></span></button>))}</div>
          {points && <div className="mt-3"><h4 className="mb-1 text-meta text-hmi-muted">The price of waiting: cost of the same swap by starting time</h4><WaitCurve g={g} points={points} start={x.none ? null : x.start} /></div>}
          <details className="mt-3" open={!ok}><summary className="cursor-pointer text-meta text-hmi-muted">Guard: {c.checks.every((k) => k.ok) ? "all seven rules met" : ok ? "six rules met, one is your decision" : `${c.checks.filter((k) => !k.ok && !k.ask).length} rule${c.checks.filter((k) => !k.ok && !k.ask).length > 1 ? "s" : ""} not met`}</summary>
            <ul className="mt-1.5 space-y-1">{c.checks.map((k) => <li key={k.rule} className="flex gap-2 text-meta"><Tick ok={k.ok} ask={k.ask} /><span><span className="text-hmi-text">{k.rule}: </span><span className="text-hmi-muted">{k.why}</span></span></li>)}</ul></details>
        </Section>)}
      {c.state === "approved" && c.chosen && <Section title="Planned" right={when(g, c.chosen.start)}><p className="text-body text-hmi-muted">{c.chosen.label}. {c.chosen.who?.name} has the job. The agents keep watching the wear until then.</p></Section>}
      {strong.length > 0 && <Section title="What the agents saw"><div className="space-y-3">{strong.map((d) => <Trend key={d.signal} g={g} signal={d.signal} c={c} />)}</div></Section>}
      {part && x && c.state !== "approved" && <div className="sticky bottom-0 z-10 order-last flex items-center gap-2 border-t border-hmi-line bg-hmi-panel px-4 py-2.5"><button className={primary} disabled={x.none || !x.who} onClick={() => g.act({ do: "approve", case: c.id, option: x.id })}>{ok ? "Approve this plan" : "Approve anyway"}</button><button className={plain} onClick={() => g.act({ do: "decline", case: c.id, why: "not now" })}>Not now</button><span className="num ml-auto text-right text-meta text-hmi-muted">{x.start <= g.t + 5 ? "now" : when(g, x.start)}<span className="block text-hmi-text">{cash(g, x.cost)}</span></span></div>}
    </>
  );
}
const SPARE: Record<Option["buy"], string> = { stock: "on the shelf", ordered: "on its way", normal: "by normal order", express: "by express" };

/** What a lead can always do without the agents. */
function ByHand({ g, station }: { g: Shift; station: number | null }) {
  const [at, setAt] = useState(0), w = g.session.world, i = station ?? at, s = g.plant.stations[i];
  return (
    <details className="shrink-0 border-b border-hmi-line px-4 py-3"><summary className="cond cursor-pointer text-body font-semibold text-hmi-text">Do it by hand</summary>
      <div className="mt-2 space-y-2 text-body">
        <label className="flex items-center justify-between gap-3 text-hmi-muted">Station<select className="rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1 text-hmi-text" value={i} disabled={station !== null} onChange={(e) => setAt(+e.target.value)}>{g.plant.stations.map((x) => <option key={x.id} value={x.index}>{x.name}</option>)}</select></label>
        <label className="flex items-center gap-3 text-hmi-muted"><span className="w-24">Speed {pct(w.speed[i])}</span><input type="range" className="hmi flex-1" min="50" max="100" step="5" value={Math.round(w.speed[i] * 100)} onChange={(e) => g.act({ do: "speed", station: i, value: +e.target.value / 100 })} /></label>
        {s.backup && <label className="flex items-center gap-2 text-hmi-muted"><input type="checkbox" className="accent-sel" checked={w.backup[i]} onChange={(e) => g.act({ do: "backup", station: i, on: e.target.checked })} />{s.backup.name} takes over when it stops ({pct(s.backup.rate)} of the output)</label>}
        <div className="flex flex-wrap gap-1.5">{s.comps.map((c) => { const k = g.plant.comps[c]; return <button key={c} className={`${plain} h-7 px-2 text-meta`} title={`${k.name}: ${cash(g, g.plant.spares[k.spare].price)}, ${g.plant.spares[k.spare].leadHours} h`} onClick={() => g.act({ do: "buy", part: k.spare })}>Order {k.spare}</button>; })}</div>
      </div>
    </details>
  );
}
