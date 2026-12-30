// Page "?ops": the control room (a playable shift with agents), the component lab, and the wizard that connects a plant.
import { Component, lazy, Suspense, useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { language, type Lang } from "../lang/page";
import { gfx, GFX_LABEL, useGfxSetting, type GfxSetting } from "../scene3d/perf";
import { Segmented } from "../ui/common";
import { Game, PACE, type Role, ROLE } from "./game";
import { Connect } from "./Connect";
import Lab from "./Lab";
import { LivePlant } from "./LivePlant";
import { complete, EXAMPLES, type Plant } from "./pack";
import { Room, type Desk } from "./Room";
import { SCENARIOS } from "./scenarios";
import { Backstage } from "./scene/Stage";
import type { Scenario } from "./session";
import { openShared, type Shared } from "./shared";
import { Start } from "./ui/Start";
import { Invite, Join, Link, myName, useNarrow } from "./ui/Together";
import { plain, primary } from "./ui/bits";

/** A panel that breaks must not take the page with it, least of all in front of an audience. */
class Net extends Component<{ children: ReactNode; again: () => void }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() {
    if (!this.state.broken) return this.props.children;
    return <div role="alert" className="relative z-10 grid min-h-0 flex-1 place-items-center bg-hmi-bg p-8 text-center"><div><p className="text-title text-hmi-text">This part of the page stopped working.</p><p className="mt-1 text-body text-hmi-muted">The rest is fine. Open it again from the beginning.</p><button className={`${primary} mt-4`} onClick={() => { this.props.again(); this.setState({ broken: false }); }}>Open it again</button></div></div>;
  }
}

const WHAT: Record<GfxSetting, string> = { auto: "as this computer can", eco: "cool and quiet", balanced: "shadows and glow", high: "everything, for a projector" };
/** How much of the computer the 3D may use. The same choice as in the factory, kept in this browser. */
function Graphics() {
  const now = useGfxSetting();
  return <label className="flex items-center gap-2" title={WHAT[now]}>Graphics<select value={now} onChange={(e) => gfx.set(e.target.value as GfxSetting)} className="rounded-[4px] border border-hmi-line bg-hmi-bg px-1.5 py-0.5 text-body text-hmi-text">{(Object.keys(GFX_LABEL) as GfxSetting[]).map((k) => <option key={k} value={k}>{GFX_LABEL[k]}</option>)}</select></label>;
}

const TONGUES: [Lang, string, string][] = [["en", "EN", "English"], ["fr", "FR", "Français"]], tongue = () => language.current;
/** English or French, for everything on the page. Kept in this browser; ?lang=fr in the address opens it in French. */
function Language({ className = "" }: { className?: string }) {
  const now = useSyncExternalStore(language.subscribe, tongue);
  return <div role="group" data-as-is aria-label="EN / FR" className={`flex h-7 shrink-0 overflow-hidden rounded-[4px] border border-hmi-line ${className}`}>{TONGUES.map(([l, short, long]) => <button key={l} lang={l} title={long} aria-pressed={now === l} onClick={() => void language.set(l)} className={`cond px-2 text-body ${now === l ? "bg-white/10 text-hmi-text" : "text-hmi-dim hover:text-hmi-text"}`}>{short}</button>)}</div>;
}

/** The three desks, with the number of things that wait at each. */
function Desks({ desk, big = false }: { desk: Desk; big?: boolean }) {
  return <div role="group" aria-label="Role" className={big ? "flex h-14" : "flex h-7 overflow-hidden rounded-[4px] border border-hmi-line"}>{(Object.keys(ROLE) as Role[]).map((r) => <button key={r} aria-pressed={desk.role === r} onClick={() => desk.setRole(r)} className={`cond flex items-center justify-center gap-1.5 whitespace-nowrap px-2.5 text-body font-medium ${big ? "flex-1" : ""} ${desk.role === r ? `bg-sel/20 text-hmi-text ${big ? "shadow-[inset_0_2px_0_var(--color-sel)]" : "shadow-[inset_0_-2px_0_var(--color-sel)]"}` : "text-hmi-muted hover:bg-white/5 hover:text-hmi-text"}`}>{big && r !== "technician" ? ROLE[r].split(" ").pop()!.replace(/^./, (c) => c.toUpperCase()) : ROLE[r]}{desk.waiting[r] > 0 && <span className="num grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-cap font-semibold text-[#15181d]" aria-label={`${desk.waiting[r]} waiting`}>{desk.waiting[r]}</span>}</button>)}</div>;
}

type Tab = "room" | "live" | "listen" | "lab" | "connect";
const Listen = lazy(() => import("./Listen"));
interface Run { g: Game; demo: boolean; n: number; shared: Shared | null }
const query = new URLSearchParams(location.search), first = (): Tab => { const v = query.get("ops"); return v === "lab" || v === "connect" || v === "live" || v === "listen" ? v : "room"; };
const STATE: Record<NonNullable<Desk["state"]>, [string, string]> = { open: ["live", "var(--color-hmi-muted)"], quiet: ["quiet", "var(--color-warn)"], asleep: ["agents down", "var(--color-warn)"], lost: ["no server", "var(--color-alarm)"] };
// ?ops=show starts the one-minute show by itself (&scenario=two-at-once for another one, &loop to run it again and again on a stand)
const show = query.get("ops") === "show", loop = query.has("loop");
language.begin();
export default function Ops() {
  const [tab, setTab] = useState<Tab>(first), [plants, setPlants] = useState<Plant[]>(() => EXAMPLES.map(complete)), [added, setAdded] = useState(0), [run, setRun] = useState<Run | null>(() => { const s = show && (SCENARIOS.find((x) => x.id === query.get("scenario")) ?? SCENARIOS[0]); return s ? { g: new Game(plants.find((p) => p.pack.id === s.plant)!, s), demo: true, n: 1, shared: null } : null; }), [desk, setDesk] = useState<Desk | null>(null);
  const [code, setCode] = useState(query.get("room")), [invite, setInvite] = useState(false), [trouble, setTrouble] = useState(""), narrow = useNarrow(), shared = run?.shared ?? null, phone = narrow && ((tab === "room" && !!run) || (tab === "live" && !!desk));
  const start = useCallback((plant: Plant, s: Scenario, demo: boolean) => setRun((r) => { r?.shared?.leave(); return { g: new Game(plant, s), demo, n: (r?.n ?? 0) + 1, shared: null }; }), []), onDesk = useCallback((d: Desk | null) => setDesk(d), []);
  const enter = useCallback((s: Shared) => { setCode(null); setRun((r) => ({ g: s.game!, demo: false, n: (r?.n ?? 0) + 1, shared: s })); }, []);
  /** Opens this shift for others. The page goes on when the server has handed the shift back, as every device gets it. */
  const together = useCallback(async (plant: Plant, scenario: Scenario) => {
    setTrouble("");
    try { const s = await openShared({ pack: plant.pack, scenario }, myName.get() || "The lead"), stop = s.subscribe(() => { if (s.game) { stop(); enter(s); setInvite(true); } }); } catch (e) { setTrouble(e instanceof Error ? e.message : "The server does not answer."); }
  }, [enter]);
  const leave = useCallback(() => setRun((r) => { r?.shared?.leave(); return null; }), []);
  const room = useMemo(() => run && <Room key={run.n} g={run.g} demo={run.demo} shared={run.shared} onDesk={onDesk} onLoop={loop && run.demo ? () => start(run.g.plant, run.g.scenario, true) : undefined} onAgain={() => start(run.g.plant, run.g.scenario, false)} onLeave={leave} />, [run, onDesk, start, leave]);
  return (
    <div className="flex h-dvh flex-col text-hmi-text">
      <Backstage />
      <header className="relative z-20 flex h-12 shrink-0 items-center gap-3 border-b border-hmi-line bg-hmi-panel px-3 max-[820px]:overflow-x-auto">
        <a href="./" data-as-is className="flex shrink-0 items-center gap-2 rounded-[3px]" aria-label="RootTwin, back to the 3D factory"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><defs><clipPath id="ops-brand"><rect width="18" height="18" rx="3" /></clipPath></defs><g clipPath="url(#ops-brand)"><rect width="18" height="18" className="fill-brand" /><path d="M-2 14 L4 20 M-2 6 L12 20 M4 0 L20 16 M12 0 L20 8" className="stroke-hmi-bg" strokeWidth="2.6" /></g></svg><span className="cond hidden text-title font-semibold min-[1180px]:inline">Root<span className="text-hmi-muted">Twin</span></span></a>
        {!phone && !code && <Segmented<Tab> label="Page" value={tab} onChange={setTab} options={[["room", narrow ? "Play" : "Control room"], ["live", narrow ? "Live" : "Live plant"], ["listen", "Listen"], ["lab", narrow ? "Parts" : "Component lab"], ["connect", narrow ? "Connect" : "Connect a plant"]]} />}
        {!(tab === "room" && run) && !(tab === "live" && desk) && !narrow && <div className="ml-auto flex items-center gap-4 text-body text-hmi-muted"><a href="./" className="hover:text-hmi-text">3D factory</a><a href="?warning" className="hover:text-hmi-text">The Last Warning</a><Graphics /></div>}
        {tab === "live" && desk && <>
          <div className="ml-2 min-w-[86px] leading-none max-[820px]:ml-0"><div className="cond num text-title font-semibold">{desk.clock}</div><div className="mt-0.5 truncate text-cap text-hmi-dim">{desk.stop ?? "producing"}</div></div>
          {desk.state && <span className="flex items-center gap-1.5 text-body text-hmi-muted"><svg width="9" height="9" aria-hidden><circle cx="4.5" cy="4.5" r="4" fill={desk.state === "open" ? STATE.open[1] : "none"} stroke={STATE[desk.state][1]} strokeWidth="1.5" /></svg>{STATE[desk.state][0]}</span>}
          <div className="ml-auto flex items-center gap-2">{!phone && <Desks desk={desk} />}{!phone && <Graphics />}</div>
        </>}
        {tab === "room" && run && desk && <>
          <div className="ml-2 min-w-[86px] leading-none max-[820px]:ml-0"><div className="cond num text-title font-semibold">{desk.clock}</div><div className="mt-0.5 truncate text-cap text-hmi-dim">{desk.stop ?? "producing"}</div></div>
          {!run.demo ? <div className="flex items-center gap-2">{phone ? <button className={`${plain} h-8 whitespace-nowrap px-2.5`} onClick={() => desk.setPace(desk.pace ? 0 : run.g.tempo)}>{desk.pace ? "Pause" : "Go on"}</button> : <Segmented label="Clock" value={String(desk.pace)} onChange={(v) => desk.setPace(+v)} options={[["0", "Pause"], [String(PACE.slow), "Slow"], [String(PACE.normal), "Normal"], [String(PACE.fast), "Fast"]]} />}<div className="relative"><button className={`${plain} h-7 px-2.5 max-[820px]:h-8`} onClick={desk.next} title="Run until something happens (N)">{phone ? "Next" : "Next event"}</button>{desk.hint && <p role="alert" className="absolute left-0 top-9 z-30 w-[250px] rounded-[4px] border border-hmi-line bg-hmi-bg px-3 py-2 text-body text-hmi-text max-[820px]:fixed max-[820px]:left-3 max-[820px]:top-14">{desk.hint}</p>}</div></div> : <span className="text-body text-hmi-muted max-[820px]:hidden">The agents at work, a person says yes</span>}
          <div className="ml-auto flex items-center gap-2">{shared && <button className={`${plain} h-7 px-2.5 max-[820px]:h-8`} onClick={() => setInvite(true)} title="Who is there, and how to join">{shared.code}</button>}{!phone && <Desks desk={desk} />}<button className={`${plain} h-7 px-2.5 max-[820px]:h-8`} onClick={desk.end}>{phone ? "End" : "End shift"}</button></div>
        </>}
        <Language className={(tab === "room" && run && desk) || (tab === "live" && desk) || (!narrow && !(tab === "room" && run)) ? "" : "ml-auto"} />
      </header>
      {shared && <Link s={shared} />}
      {code !== null ? <Join code={code} onIn={enter} /> : <Net key={tab} again={leave}>{tab === "live" ? <LivePlant onDesk={onDesk} /> : tab === "listen" ? <Suspense><Listen /></Suspense> : tab === "lab" ? <Lab /> : tab === "connect" ? <Connect onRun={(p) => { setPlants((x) => [...x.filter((k) => k.pack.id !== p.pack.id), p]); setAdded((n) => n + 1); leave(); setTab("room"); }} /> : room ?? <Start key={added} plants={plants} own={added > 0} onStart={start} onTogether={together} trouble={trouble} />}</Net>}
      {phone && desk && <nav className="relative z-20 shrink-0 border-t border-hmi-line bg-hmi-panel pb-[env(safe-area-inset-bottom)]"><Desks desk={desk} big /></nav>}
      {shared && invite && <Invite s={shared} started={shared.game!.t > 0} onClose={() => { setInvite(false); if (!shared.game!.t && shared.game!.link?.clock) shared.game!.act({ do: "pace", value: shared.game!.tempo }); }} />}
    </div>
  );
}
