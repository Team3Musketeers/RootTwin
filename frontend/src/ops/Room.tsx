// The control room while a shift runs: the plant in 3D, the desk of the role on the right, the shift strip below.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Alert, Game, type Role, ROLE, type Shift } from "./game";
import { mayUse, MODES, low } from "./library";
import { Meanwhile } from "./meanwhile";
import { SPOT, type Look } from "./scene/damage";
import { LineView, viewOf } from "./scene/LineView";
import { frame, Scene, Window } from "./scene/Stage";
import { gfx, stayAwake } from "../scene3d/perf";
import { cash, hurry, plain } from "./ui/bits";
import { Lead } from "./ui/Lead";
import { LivePlay } from "./live/play";
import { LiveTools } from "./ui/Live";
import { Manager } from "./ui/Manager";
import { Report } from "./ui/Report";
import { Talk } from "./ui/Talk";
import { Technician } from "./ui/Technician";
import { Timeline } from "./ui/Timeline";
import { TimeMachine, useFuture } from "./ui/TimeMachine";
import { useNarrow } from "./ui/Together";
import type { Shared } from "./shared";

export interface Desk { role: Role; setRole: (r: Role) => void; waiting: Record<Role, number>; pace: number; setPace: (p: number) => void; next: () => void; hint: string | null; end: () => void; clock: string; stop: string | null; state: NonNullable<Shift["live"]>["state"] | null }
const HOLD: Partial<Record<Alert["kind"], number>> = { case: 5200, ask: 5200, plan: 11000, faster: 6000, job: 600, found: 4500, stop: 5000, late: 2500 };       // seconds of the one-minute show, in ms

const WEIGHT: Record<Alert["kind"], number> = { end: 9, stop: 8, job: 7, faster: 6, plan: 6, ask: 6, late: 4, found: 3, case: 1 };
/** Somebody who has logged in to a live plant stays at the own desk. */
const own = (g: Shift) => (g.live?.me.role && g.live.me.role in ROLE ? (g.live.me.role as Role) : null);
/** Does this device give the clock? Alone always, in a room the one that opened it. */
const leads = (g: Shift) => g.link?.clock ?? true;

export function Room({ g, demo, shared, onDesk, onAgain, onLeave, onLoop }: { g: Shift; demo: boolean; shared: Shared | null; onLoop?: () => void; onDesk: (d: Desk | null) => void; onAgain: () => void; onLeave: () => void }) {
  const [tick, setTick] = useState(0), [role, setDesk] = useState<Role>(own(g) ?? (shared && !g.link?.clock ? "technician" : "lead")), [caseId, setCase] = useState<number | null>(null), [focus, setFocus] = useState<number | null>(null), [look, setLook] = useState<Look>("whole"), [future, setFuture] = useState<number | null>(null), [swap, setSwap] = useState(-1), [note, setNote] = useState<Alert | null>(null), [done, setDone] = useState(false);
  const redraw = useCallback(() => setTick((x) => x + 1), []), seen = useRef(g.alerts.length), held = useRef(false), chosen = g.agents.cases.find((c) => c.id === caseId) ?? g.agents.open()[0];
  const go = useCallback((comp: number | null) => { setFocus(comp); setFuture(null); setSwap(-1); }, []), narrow = useNarrow();
  const setRole = useCallback((r: Role) => { setDesk(r); shared?.sit(r); }, [shared]), at_desk = useRef(role); at_desk.current = role;
  useEffect(() => shared?.sit(at_desk.current), [shared]);

  /** Something happened that somebody should see. */
  const attend = useCallback((a: Alert) => {
    // with others in the room everybody stays at the own desk, and the phone of the one who is needed buzzes
    const others = (shared?.people.length ?? 0) > 1 || !!own(g), calls = !others || a.role === at_desk.current;
    if (calls || a.kind === "stop" || a.kind === "found") setNote(a);
    if (a.kind === "end") { setDone(true); return; }
    if (!calls) return;
    if (others) navigator.vibrate?.([90, 60, 90]);
    if (a.caseId !== null) setCase(a.caseId);
    if (a.kind === "found") { go(null); setRole("lead"); return; }
    if (a.kind === "ask" || a.kind === "plan" || a.kind === "faster" || a.kind === "job" || a.kind === "stop") { setRole(a.role); go(a.comp); }
  }, [g, go, setRole, shared]);

  useEffect(() => {
    let raf = 0, timer = 0, last = performance.now(), drawn = 0, hold = 0, state = g.live?.state;
    if (demo) g.autopilot = g.show = true;
    if (demo) hold = last + 2200; else if (!g.link && !g.t) g.act({ do: "pace", value: g.tempo });
    // twenty times a second is enough for a plant clock; as fast as the screen only while it runs to the next event
    const again = (loop: () => void) => { if (g.skipping || g.behind > 2) raf = requestAnimationFrame(loop); else timer = window.setTimeout(loop, g.live ? 200 : g.running || hold ? 48 : 130); };
    const loop = () => {
      const now = performance.now();
      const dt = Math.min(0.25, (now - last) / 1000); last = now;
      if (demo || (g.running && !g.live)) stayAwake();                               // a running shift is no empty room; a live plant may run for days without anybody
      if (g.live && g.live.state !== state) { state = g.live.state; setTick((x) => x + 1); }
      if (demo && hold && now > hold) { hold = 0; setFuture(null); g.skipping = true; }
      const stepping = g.skipping, worked = g.advance(dt, g.behind > 2 ? 28 : stepping ? 8 : 14);
      if (g.alerts.length > seen.current) {
        // several things at once: what needs an answer comes before what is only news, and in a room what is for this desk
        const fresh = g.alerts.slice(seen.current), here = shared ? fresh.filter((x) => x.role === at_desk.current) : [], a = (here.length ? here : fresh).reduce((p, x) => (WEIGHT[x.kind] >= WEIGHT[p.kind] ? x : p)); seen.current = g.alerts.length;
        attend(a); setTick((x) => x + 1); drawn = now;
        if (demo) { g.skipping = false; hold = a.kind === "end" ? 0 : now + (HOLD[a.kind] ?? 3000) * hurry(); } else if (a.kind === "case" || a.kind === "found" || a.kind === "late") { held.current = stepping; if (!stepping && leads(g)) g.act({ do: "pace", value: g.tempo }); }         // news, not a decision: the clock goes on, unless somebody goes from event to event
      } else if (worked && now - drawn > (gfx.current.light ? 480 : 240)) { setTick((x) => x + 1); drawn = now; }
      again(loop);
    };
    loop();
    if (import.meta.env.DEV) (window as unknown as { __game: Shift }).__game = g;
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); };
  }, [g, demo, attend]);
  useEffect(() => { if (!done || !onLoop) return; const t = setTimeout(onLoop, 16000); return () => clearTimeout(t); }, [done, onLoop]);
  useEffect(() => { if (!note || note.kind === "end") return; const t = setTimeout(() => setNote(null), 9000); return () => clearTimeout(t); }, [note]);

  // ------------------------------------------------------------ what the picture shows
  const mine = focus !== null ? g.agents.cases.find((c) => c.state !== "closed" && c.forecast?.comp === focus) : undefined, bench = g.work && g.work.job.comp === focus ? g.work : null;
  const broken = focus !== null && g.session.world.down[g.plant.comps[focus].station] === focus, real = bench || broken ? g.inside(focus!) : null, mode = bench ? (bench.stage !== "lock" ? real?.mode ?? null : null) : broken ? real?.mode ?? null : mine?.forecast?.mode ?? null, data = useFuture(g, mine), at = useRef(0);
  const swapping = !!bench && bench.stage !== "lock", steps = bench ? MODES[bench.job.mode].steps.length : 0, half = Math.ceil(steps / 2);
  at.current = bench ? (real && swapping && !(swap >= half && bench.stage === "swap") ? Math.max(0.55, real.d) : 0) : broken ? 1 : data ? data.at(future ?? data.now) : 0;
  const wear = useCallback(() => at.current, []), running = useCallback(() => g.running || demo, [g, demo]), spot = mode ? SPOT[mode] : null;
  const covered = !!data && !bench && !narrow;                                                                            // the time machine lies over the top of the picture
  const near = broken || swapping || (future !== null && !!data && data.at(future) > 0.12);                   // the damage itself is the subject
  const shown: Look = swapping ? ((swap >= 0 && swap < steps - 1) || bench?.stage === "report" ? "apart" : "whole") : look, explode = shown === "apart" ? 1 : 0;
  useEffect(() => { setLook(spot && !bench ? spot.look : "whole"); }, [spot, bench]);
  useEffect(() => { const v = viewOf(g.session, focus, explode, spot && (shown === spot.look || (spot.look !== "apart" && shown !== "apart")) ? (near && spot.close) || spot : null); const low = focus !== null && covered ? 0.09 : 0; frame([v.at[0], v.at[1] + v.span * low, v.at[2]], v.span * (1 + low * 1.8), v.dir, true, v.wide); }, [g, focus, explode, spot, shown, near, covered]);
  // the show: let the part age before the eyes of the audience while the plan is on the table
  const show = demo && note?.kind === "plan" && !!data, t0 = useRef(0);
  useEffect(() => {
    if (!show || !data) return;
    t0.current = performance.now();
    let raf = requestAnimationFrame(function run(now) { const x = Math.min(1, Math.max(0, (now - t0.current - 1200) / 6000)), e = x * x * (3 - 2 * x); setFuture(data.now + (data.stop - data.now) * e); if (x < 1) raf = requestAnimationFrame(run); });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- starts once per plan
  }, [show]);

  // ------------------------------------------------------------ the desk in the header
  const resume = useCallback(() => { if (!demo && !g.over && leads(g)) g.act({ do: "pace", value: g.tempo }); }, [g, demo]);
  // "Next event" is one step. It never runs past a question that waits for somebody, unless it is pressed twice.
  const [hint, setHint] = useState<string | null>(null), step = useRef<() => void>(() => undefined);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(null), 5000); return () => clearTimeout(t); }, [hint]);
  step.current = () => { if (wait.lead + wait.technician > 0 && !hint) { setHint(g.work ? "The machine is locked out. Finish the work first." : "The agents wait for an answer. Press again to go on without one."); return; } if (g.work) return; setHint(null); held.current = false; g.act({ do: "next" }); redraw(); };
  const before = useRef(g.version);
  useEffect(() => { if (g.version !== before.current && !g.running && !g.paused && !g.work && !held.current) { const waiting = g.agents.open().some((c) => (c.ask && !g.session.tasks.some((k) => k.caseId === c.id) && g.hands().some((p) => mayUse(p, c.ask!.tool))) || (c.state === "proposed" && c.options.length > 0)); if (!waiting && !done) resume(); } before.current = g.version; });
  const wait: Record<Role, number> = { manager: 0, lead: g.agents.open().filter((c) => c.state === "proposed" && c.options.length > 0).length, technician: g.agents.open().filter((c) => c.ask && !g.session.tasks.some((k) => k.caseId === c.id)).length + (g.work ? 1 : 0) }, cal = g.session.world.cal, stopNow = cal.stop[cal.minute(g.t)], inStop = stopNow ? g.plant.pack.calendar.stops[stopNow - 1].name : null, key = `${role}|${wait.lead}|${wait.technician}|${g.pace}|${g.skipping}|${cal.label(g.t)}|${inStop}|${hint}|${g.live?.state}`;
  const due = `${wait.lead}|${wait.technician}`;
  useEffect(() => setHint(null), [due]);                        // answered: the reminder has done its work
  useEffect(() => {
    onDesk({ role, setRole, waiting: wait, pace: g.pace, setPace: (p) => { held.current = false; g.act({ do: "pace", value: p }); redraw(); }, next: () => step.current(), hint, end: () => setDone(true), clock: cal.label(g.t), stop: inStop, state: g.live?.state ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for what the header shows
  }, [key]);
  useEffect(() => () => onDesk(null), [onDesk]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if ((e.target as HTMLElement).closest?.("input, select, textarea, button, summary")) return; if (e.key === " ") { e.preventDefault(); held.current = false; g.act({ do: "pace", value: g.pace ? 0 : g.tempo }); redraw(); } else if (e.key === "n") step.current(); else if (e.key === "Escape") go(null); else if ("123".includes(e.key)) setRole((["manager", "lead", "technician"] as Role[])[+e.key - 1]); };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, [g, go, redraw]);

  const scene = useMemo(() => <LineView session={g.session} focus={focus} explode={explode} xray={shown === "xray"} mode={mode} wear={wear} running={running} onPick={go} />, [g, focus, explode, shown, mode, wear, running, go]);
  const comp = focus !== null ? g.plant.comps[focus] : null, press = (f: () => void) => { f(); redraw(); };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-tick={tick}>
      <div className="flex min-h-0 flex-1 max-[820px]:flex-col">
        <Window className="min-w-0 flex-1 max-[820px]:h-[32vh] max-[820px]:flex-none">
          <Scene far={90}>{scene}</Scene>
          {covered && mine && data && <TimeMachine data={data} value={future ?? data.now} onChange={(t) => setFuture(Math.abs(t - data.now) < 8 ? null : t)} name={low(comp!.name)} />}
          {note && note.kind !== "end" && !covered && <div role="alert" className="rt-drop absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-[4px] border border-hmi-line bg-hmi-bg/95 px-4 py-2 text-title text-hmi-text" style={{ boxShadow: `inset 3px 0 0 var(--color-${note.kind === "stop" || note.kind === "late" ? "alarm" : "sel"})` }}>{note.text}</div>}
          <div className="absolute bottom-3 right-3 z-10 flex items-center gap-2">
            {comp && !swapping && <div role="group" aria-label="How open" className="flex h-8 overflow-hidden rounded-[4px] border border-hmi-line bg-hmi-bg/90">{([["whole", "Closed"], ["xray", "See through"], ["apart", "Taken apart"]] as [Look, string][]).map(([k, l]) => <button key={k} aria-pressed={look === k} onClick={() => setLook(k)} className={`cond px-3 text-body ${look === k ? "bg-white/10 text-hmi-text" : "text-hmi-muted hover:text-hmi-text"}`}>{l}</button>)}</div>}
            {comp && !bench && <button className={`${plain} h-8`} onClick={() => go(null)}>Whole line</button>}
          </div>
          {!narrow && <Talk g={g} few={focus !== null} />}
          {g instanceof LivePlay && !narrow && <div className="absolute bottom-14 right-3 z-20 w-[min(430px,46%)]"><LiveTools g={g} /></div>}
          {g.live && g.live.state !== "open" && <p role="status" className="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-[4px] border border-warn bg-hmi-bg/95 px-4 py-2 text-body text-hmi-text">{g.live.state === "quiet" ? "The plant has not spoken for a while. This is the last it said." : g.live.state === "asleep" ? "The agents do not run at the moment. The server starts them again." : "No connection to the server. It tries again by itself."}</p>}
        </Window>
        <aside aria-label={ROLE[role]} className="relative z-10 flex w-[404px] shrink-0 flex-col overflow-y-auto border-l border-hmi-line bg-hmi-panel max-[820px]:w-full max-[820px]:shrink max-[820px]:flex-1 max-[820px]:border-l-0 max-[820px]:border-t" onClickCapture={() => setTimeout(redraw, 0)}>
          {role === "lead" ? <Lead g={g} chosen={chosen} choose={(c) => setCase(c.id)} focus={go} /> : role === "manager" ? <Manager g={g} chosen={chosen} /> : <Technician g={g} focus={go} comp={focus} auto={demo} onSwap={(s) => press(() => { setSwap(s); if (s < 0) go(null); })} />}
          {g instanceof LivePlay && narrow && <div className="px-4 py-3"><LiveTools g={g} /></div>}
        </aside>
      </div>
      {!narrow && g instanceof Game && <Beside g={g} />}
      {!narrow && <Timeline g={g} onPick={(c) => { const x = g.agents.open().find((k) => k.forecast?.comp === c); if (x) setCase(x.id); go(c); }} />}
      {done && g instanceof Game && <Report g={g} demo={demo} onAgain={onAgain} onLeave={onLeave} />}
    </div>
  );
}
/** What the agents are worth, all the time: the same shift with a good crew and no agents runs along. */
function Beside({ g }: { g: Game }) {
  const m = useMemo(() => new Meanwhile(g.plant, g.scenario), [g]), [, again] = useState(0);
  m.follow(g.t);
  // after a jump over many hours it needs a moment, also when the shift is over and nothing else moves on the page
  const behind = g.t - m.s.t > 30 && !m.s.over;
  useEffect(() => { if (!behind) return; const h = setTimeout(() => again((x) => x + 1), 30); return () => clearTimeout(h); });
  const here = g.session.world.spent(), more = m.cost - here;
  return (
    <div className="relative z-10 flex h-8 shrink-0 items-center gap-3 border-t border-hmi-line bg-hmi-panel px-4 text-body" title="Same faults, same people, same shelves, two rounds a shift. Simulated, with invented prices.">
      <span className="cond shrink-0 font-semibold text-hmi-text">The same shift without agents</span>
      <span className={`min-w-0 truncate ${m.stopped && !behind ? "text-alarm" : "text-hmi-muted"}`}>{behind ? `catching up, at ${m.s.world.cal.label(m.s.t)}` : m.status}</span>
      <span className={`num ml-auto shrink-0 text-hmi-muted ${behind ? "invisible" : ""}`}>trouble cost <span className="text-hmi-text">{cash(g, m.cost)}</span> there, <span className="text-hmi-text">{cash(g, here)}</span> here{more > 500 ? <span className="ml-2 text-brand">{cash(g, more)} saved</span> : null}</span>
    </div>
  );
}
