// Before the shift: choose the trouble, or make your own. Behind it stands the plant, built from its pack.
import { useEffect, useMemo, useRef, useState } from "react";
import { LIBRARY, MODES, low } from "../library";
import type { Plant } from "../pack";
import { LineView } from "../scene/LineView";
import { frame, Scene, Window } from "../scene/Stage";
import { anything, SCENARIOS } from "../scenarios";
import { Session, type Happening, type Scenario } from "../session";
import { network } from "../shared";
import { STRANGERS } from "../strangers";
import { ROUGH } from "../truth";
import { plain, primary, Section } from "./bits";

const never = () => 0, yes = () => true, nothing = () => undefined;
export function Start({ plants, own: first, onStart, onTogether, trouble }: { plants: Plant[]; own: boolean; onStart: (plant: Plant, s: Scenario, demo: boolean) => void; onTogether: (plant: Plant, s: Scenario) => void; trouble: string }) {
  const [server, setServer] = useState(false);
  useEffect(() => { void network().then((n) => setServer(!!n)); }, []);
  const [id, setId] = useState(first ? "own" : SCENARIOS[0].id), form = useRef<HTMLDivElement>(null), own = id === "own", [more, setMore] = useState(first), sc = SCENARIOS.find((s) => s.id === id), [mine, setMine] = useState<{ plant: Plant; s: Scenario } | null>(null);
  const plant = own ? mine?.plant ?? plants[first ? plants.length - 1 : 0] : plants.find((p) => p.pack.id === sc!.plant)!, still = useMemo(() => new Session(plant, { id: "", title: "", story: "", lesson: "", plant: "", hours: 1, seed: 1, happenings: [] }, false), [plant]);
  useEffect(() => { if (own) form.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [own]);
  const n = plant.stations.length, scene = useMemo(() => <LineView session={still} focus={null} explode={0} xray={false} mode={null} wear={never} running={yes} onPick={nothing} />, [still]);
  useEffect(() => { frame([-n * 0.36, 0.7, -0.4], 3.4 * n, [-0.5, 0.4, 1]); }, [n, plant]);
  return (
    <div className="flex min-h-0 flex-1 max-[820px]:flex-col-reverse">
      <aside className="relative z-10 flex w-[430px] shrink-0 flex-col overflow-y-auto border-r border-hmi-line bg-hmi-panel max-[820px]:w-full max-[820px]:shrink max-[820px]:flex-1 max-[820px]:border-r-0 max-[820px]:border-t">
        <div className="px-4 pb-1 pt-5"><h1 className="cond text-[25px] font-semibold leading-8">Something in this plant has started to wear</h1><p className="mt-1.5 text-body text-hmi-muted">Find it, plan the swap, and keep the orders on time before it stops the line. The agents watch and calculate. You decide, and you hold the tools.</p></div>
        <div className="px-2 py-3" role="radiogroup" aria-label="Scenario">
          {(more ? SCENARIOS : SCENARIOS.slice(0, 1)).map((s) => <button key={s.id} role="radio" aria-checked={s.id === id} onClick={() => setId(s.id)} className={`block w-full rounded-[4px] border-l-2 px-3 py-2 text-left ${s.id === id ? "border-brand bg-white/[.06]" : "border-transparent hover:bg-white/[.04]"}`}><span className="flex items-baseline justify-between gap-3"><span className="cond text-title font-semibold text-hmi-text">{s.title}</span><span className="shrink-0 text-meta text-hmi-dim">{plants.find((p) => p.pack.id === s.plant)?.pack.sector}</span></span>{s.id === id && <span className="mt-0.5 block text-body text-hmi-muted">{s.story}</span>}</button>)}
          {more && <button role="radio" aria-checked={own} onClick={() => setId("own")} className={`block w-full rounded-[4px] border-l-2 px-3 py-2 text-left ${own ? "border-brand bg-white/[.06]" : "border-transparent hover:bg-white/[.04]"}`}><span className="cond text-title font-semibold text-hmi-text">Your own trouble</span>{own && <span className="mt-0.5 block text-body text-hmi-muted">Choose the plant, the part and what else goes wrong.</span>}</button>}
          <button aria-expanded={more} onClick={() => { setMore(!more); if (more) setId(SCENARIOS[0].id); }} className="mt-1 px-3 py-1.5 text-body text-hmi-dim hover:text-hmi-text">{more ? "Fewer situations" : "More situations"}</button>
        </div>
        {own && <div ref={form}><Own plants={plants} first={first ? plants.length - 1 : 0} onChange={setMine} /></div>}
        <div className="sticky bottom-0 mt-auto flex flex-wrap gap-2 border-t border-hmi-line bg-hmi-panel px-4 py-3"><button className={primary} disabled={own && !mine} onClick={() => (own ? mine && onStart(mine.plant, mine.s, false) : onStart(plant, sc!, false))}>Start the shift</button><button className={plain} disabled={own && !mine} onClick={() => (own ? mine && onStart(mine.plant, mine.s, true) : onStart(plant, sc!, true))}>Watch the agents, 1 minute</button>{server && <button className={plain} disabled={own && !mine} onClick={() => (own ? mine && onTogether(mine.plant, mine.s) : onTogether(plant, sc!))}>Play with phones</button>}{trouble && <p role="alert" className="w-full text-body text-warn">{trouble}</p>}</div>
      </aside>
      <Window className="min-w-0 flex-1 max-[820px]:h-[26vh] max-[820px]:flex-none"><Scene far={90}>{scene}</Scene>
        <p className="pointer-events-none absolute bottom-4 left-4 max-w-[560px] text-body text-hmi-muted max-[820px]:hidden"><span className="cond block text-title font-semibold text-hmi-text">{plant.pack.name}</span>{plant.pack.about}{plant.pack.illustrative && !/assumption/.test(plant.pack.about ?? "") ? " Prices and names are invented." : ""}</p></Window>
    </div>
  );
}

/** The sandbox: every disturbance the engine knows, on any connected plant. */
function Own({ plants, first, onChange }: { plants: Plant[]; first: number; onChange: (x: { plant: Plant; s: Scenario }) => void }) {
  const [p, setP] = useState(first), [luck, setLuck] = useState(0), plant = plants[Math.min(p, plants.length - 1)], [comp, setComp] = useState(plant.comps[0].key), c = plant.comps.find((x) => x.key === comp) ?? plant.comps[0], modes = [...LIBRARY[c.type].modes, ...STRANGERS.filter((x) => x.type === c.type)], [mode, setMode] = useState(modes[0].code), m = modes.find((x) => x.code === mode) ?? modes[0];
  const [pace, setPace] = useState(1), [supplier, setSupplier] = useState(0), [away, setAway] = useState(""), [rush, setRush] = useState(false), [liar, setLiar] = useState(""), [second, setSecond] = useState(""), [kind, setKind] = useState("");
  useEffect(() => {
    const rough = kind ? { rough: ROUGH[kind].how } : {};
    if (luck) { onChange({ plant, s: { ...anything(plant, luck, 48), ...rough, id: "own", title: "Surprise", lesson: "Nobody planned this trouble. The agents did not know it either." } }); return; }
    const h: Happening[] = [{ at: 180, do: "wear", comp: c.key, mode: m.code, hours: ((m.hours[0] + m.hours[1]) / 2) * pace }], hour = 60;
    if (supplier) h.push({ at: 5 * hour, do: "supplier", hours: supplier });
    if (away) h.push({ at: 6 * hour, do: "away", who: away, hours: 24 });
    if (rush) h.push({ at: 7 * hour, do: "rush", order: { id: "RUSH", customer: "Best customer", units: Math.round(plant.pack.orders[0].units * 0.08), dueHour: 22, latePerHour: (plant.pack.orders[0].latePerHour ?? 500) * 1.5 } });
    if (liar) h.push({ at: 4 * hour, do: "creep", tag: liar, perHour: 0.04 });
    if (second) h.push({ at: 6 * hour, do: "wear", comp: second });
    onChange({ plant, s: { id: "own", title: "Your own trouble", story: "", lesson: "You chose the trouble. Try the same one again and decide differently.", plant: plant.pack.id, hours: 48, seed: 5, happenings: h, ...rough } });
  }, [plant, c, m, pace, supplier, away, rush, liar, second, luck, kind, onChange]);
  const sel = "w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1.5 text-body text-hmi-text", F = ({ name, children }: { name: string; children: React.ReactNode }) => <label className="grid grid-cols-[132px_1fr] items-center gap-2 text-body text-hmi-muted">{name}{children}</label>;
  return (
    <Section className="border-t">
      <div className="space-y-2">
        {F({ name: "Plant", children: <select className={sel} value={p} onChange={(e) => { setP(+e.target.value); setComp(plants[+e.target.value].comps[0].key); setAway(""); setLiar(""); setSecond(""); }}>{plants.map((x, i) => <option key={x.pack.id} value={i}>{x.pack.name}</option>)}</select> })}
        {F({ name: "Its behaviour", children: <select className={sel} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">As the agents know it</option>{Object.entries(ROUGH).map(([k, x]) => <option key={k} value={k}>{x.name}</option>)}</select> })}
        {F({ name: "Trouble", children: <select className={sel} value={luck ? 1 : 0} onChange={(e) => setLuck(+e.target.value ? 1 + Math.floor(Math.random() * 99999) : 0)}><option value={0}>I choose it</option><option value={1}>Surprise me</option></select> })}
        {!luck && <>
        {F({ name: "Part that wears", children: <select className={sel} value={c.key} onChange={(e) => { setComp(e.target.value); setMode(""); }}>{plant.stations.map((s) => <optgroup key={s.id} label={s.name}>{s.comps.map((i) => <option key={i} value={plant.comps[i].key}>{plant.comps[i].name}</option>)}</optgroup>)}</select> })}
        {F({ name: "How it fails", children: <select className={sel} value={m.code} onChange={(e) => setMode(e.target.value)}>{modes.map((x) => <option key={x.code} value={x.code}>{x.name}{"seen" in x ? " (the agents do not know it)" : ""}</option>)}</select> })}
        {F({ name: "How fast", children: <select className={sel} value={pace} onChange={(e) => setPace(+e.target.value)}><option value={0.5}>Fast, half the usual time</option><option value={1}>Usual</option><option value={1.6}>Slow</option></select> })}
        {F({ name: "Second part", children: <select className={sel} value={second} onChange={(e) => setSecond(e.target.value)}><option value="">None</option>{plant.comps.filter((x) => x.station !== c.station).map((x) => <option key={x.key} value={x.key}>{plant.stations[x.station].name}: {low(x.name)}</option>)}</select> })}
        {F({ name: "Supplier", children: <select className={sel} value={supplier} onChange={(e) => setSupplier(+e.target.value)}><option value={0}>On time</option><option value={6}>6 hours behind</option><option value={12}>12 hours behind</option></select> })}
        {F({ name: "Missing person", children: <select className={sel} value={away} onChange={(e) => setAway(e.target.value)}><option value="">Nobody</option>{plant.pack.crew.map((x) => <option key={x.id} value={x.id}>{x.name}, {x.shift.toLowerCase()} shift</option>)}</select> })}
        {F({ name: "Lying sensor", children: <select className={sel} value={liar} onChange={(e) => setLiar(e.target.value)}><option value="">None</option>{plant.signals.filter((s) => !s.virtual).map((s) => <option key={s.tag} value={s.tag}>{s.tag}</option>)}</select> })}
        <label className="flex items-center gap-2 text-body text-hmi-muted"><input type="checkbox" className="accent-sel" checked={rush} onChange={(e) => setRush(e.target.checked)} />A rush order arrives</label></>}
      </div>
      {kind && <p className="mt-2 text-meta text-hmi-muted">This plant does not keep to the library of the agents, and nobody tells them.</p>}
      <p className="mt-2 text-meta text-hmi-dim">{luck ? "Up to three parts, a sensor that lies, a supplier that is late, somebody who is ill. You will find out." : MODES[m.code].cause}</p>
    </Section>
  );
}
