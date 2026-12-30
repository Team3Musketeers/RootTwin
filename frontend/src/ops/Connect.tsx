// Connect a plant: the list of tags that a company already has goes in, a plant that runs comes out. Every guess of the
// computer is on the table with its reason, and a person can change it. Nothing leaves the browser.
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { merge, kindOf, readTable, type Cell } from "./erp";
import { FACTS, KINDS, nextSensor, open, propose, retool, toPack, type Draft, type DraftStation, type Facts, type Match } from "./adapters";
import { LIBRARY, MEASURE, type Measure, type PartType, low } from "./library";
import { clock, complete, validate, type Coverage, type MachineKind, type Plant, type PlantPack } from "./pack";
import { milling, readRecording, type Recording } from "./recorded";
import { SAMPLES, type Sample } from "./samples";
import { LineView } from "./scene/LineView";
import { frame, Scene, Window } from "./scene/Stage";
import { Session } from "./session";
import { plain, primary, Section, Tick } from "./ui/bits";
import { Company, tableOf, useCompany } from "./ui/Company";
import { Recorded } from "./ui/Recorded";

const NONE: Plant["comps"] = [], HIDE = { names: false };
const never = () => 0, yes = () => true, nothing = () => undefined, MAX = 2_000_000;
const KIND: Record<MachineKind, string> = { press: "Press", mill: "Machine tool", carousel: "Rotary machine", conveyor: "Conveyor", tank: "Tanks", pumpset: "Pump set", robot: "Robot cell", packer: "Packer" };
export const COVER: Record<Coverage, string> = { direct: "own sensor", virtual: "seen from a distance", rounds: "only on rounds" };
const field = "rounded-[4px] border border-hmi-line bg-hmi-bg px-1.5 py-1 text-body text-hmi-text";
/** Full, half, empty: how well a part is watched. */
export const Cover = ({ is }: { is: Coverage }) => <svg width="11" height="11" viewBox="0 0 11 11" className="shrink-0" role="img" aria-label={COVER[is]}><circle cx="5.5" cy="5.5" r="4.3" fill={is === "direct" ? "#d4d9e0" : "none"} stroke="#d4d9e0" strokeWidth="1.4" />{is === "virtual" && <path d="M5.5 1.2 A4.3 4.3 0 0 0 5.5 9.8 Z" fill="#d4d9e0" />}</svg>;

type Source = { name: string; draft: Draft | null; pack: PlantPack | null; error: string; rec?: Recording };
export function Connect({ onRun }: { onRun: (plant: Plant) => void }) {
  const [src, setSrc] = useState<Source | null>(null), [facts, setFacts] = useState<Facts>(FACTS), [view, setView] = useState<"tags" | "parts">("tags"), [paste, setPaste] = useState(""), [learn, setLearn] = useState(20), file = useRef<HTMLInputElement>(null);
  const play = (rec: Recording) => { setSrc({ name: rec.name, draft: null, pack: null, error: "", rec }); setLearn(rec.truth ? 20 : Math.max(12, Math.round(rec.time.length * 0.12))); };
  const read = (name: string, text: string, sample?: Sample) => {
    try {
      const r = open(text);
      if ("pack" in r) { const bad = validate(r.pack); setSrc({ name, draft: null, pack: bad.length ? null : (r.pack as PlantPack), error: bad.length ? `This plant pack has ${bad.length} mistake${bad.length > 1 ? "s" : ""}: ${bad.slice(0, 4).map((b) => `${b.at}: ${b.text}`).join("; ")}` : "" }); return; }
      const rec = readRecording(r.table, name);
      if (rec) { play(rec); return; }
      const table = readTable(text);
      if (kindOf(table)) { bring(name, table); return; }
      if (!r.tags.length) throw new Error("No tags found. The first column has to be the name of the tag.");
      const draft = propose(r.tags.slice(0, 400));
      setFacts({ ...FACTS, name: sample?.own ?? name.replace(/\.[a-z]+$/i, "").replace(/[_-]+/g, " "), cycleSec: draft.cycleSec ?? FACTS.cycleSec, ...(sample ? { sector: sample.sector, product: sample.product, marginPerUnit: sample.margin } : {}) });
      setSrc({ name, draft, pack: null, error: "" }); setView("tags");
    } catch (e) { setSrc({ name, draft: null, pack: null, error: e instanceof SyntaxError ? "This looks like JSON but cannot be read. Check for a missing bracket or comma." : (e as Error).message }); }
  };
  const take = async (f: File | undefined) => {
    if (!f) return;
    if (/\.xlsx$/i.test(f.name)) {
      try { const table = await tableOf(f); if (kindOf(table)) bring(f.name, table); else read(f.name, table.map((r) => r.map((c) => String(c).replace(/\s+/g, " ")).join("\t")).join("\n")); } catch (e) { setSrc({ name: f.name, draft: null, pack: null, error: (e as Error).message }); }
      return;
    }
    if (f.size > MAX) { setSrc({ name: f.name, draft: null, pack: null, error: "This file is larger than 2 MB. Export the tag list only, without the recorded values." }); return; }
    const bytes = await f.arrayBuffer(); let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1252").decode(bytes); }       // what a spreadsheet saves by default in Europe
    read(f.name, text);
  };
  const base = useMemo(() => {
    if (!src || (!src.draft && !src.pack)) return null;
    const pack = src.pack ?? toPack(src.draft!, facts, src.name), problems = src.pack ? [] : validate(pack);
    return { pack, problems, plant: problems.length ? null : complete(pack) };
  }, [src, facts]);
  // the lists of the company take the place of the assumptions
  const comps = base?.plant?.comps ?? NONE, today = useMemo(() => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }, []), company = useCompany(comps, today + clock(base?.pack.calendar.startsAt ?? "06:00") * 60_000, HIDE);
  /** A list that came through the big door. It waits until there is a plant for it. */
  const bring = (name: string, table: Cell[][]) => { company.add(name, table); if (!src?.draft && !src?.pack) setSrc({ name, draft: null, pack: null, error: "This list is kept. Now bring the tag list or the plant pack it belongs to." }); };
  // no list says what a late hour costs: a fifth of what the line makes in an hour is assumed, shown, and can be changed
  const [late, setLate] = useState<number | null>(null), fifth = base?.plant ? Math.round(base.pack.money.marginPerUnit * (3600 / Math.max(...base.plant.stations.map((s) => s.cycleSec))) * 0.2) : 0;
  const made = useMemo(() => {
    if (!base?.plant || !company.lists) return base;
    const pack = merge(base.pack, company.lists, late ?? fifth), problems = validate(pack);
    return { pack, problems, plant: problems.length ? null : complete(pack) };
  }, [base, company.lists, late, fifth]);
  const plant = useDeferredValue(made?.plant ?? base?.plant ?? null), change = (d: Draft) => setSrc({ ...src!, draft: d });
  const save = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(made!.pack, null, 2)], { type: "application/json" })); a.download = `${made!.pack.id}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  const num = (k: "marginPerUnit" | "cycleSec" | "labourPerHour" | "leadHours" | "people", name: string, unit: string, min: number, max: number) => <label className="flex items-center justify-between gap-3 text-body text-hmi-muted">{name}<span className="flex items-center gap-1.5"><input type="number" className={`hmi num w-20 text-right ${field}`} min={min} max={max} step="any" value={facts[k]} onChange={(e) => { const v = +e.target.value; if (v >= min && v <= max) setFacts({ ...facts, [k]: v }); }} /><span className="w-9 text-meta text-hmi-dim">{unit}</span></span></label>;
  if (import.meta.env.DEV) (window as unknown as { __connect: unknown }).__connect = { read, setView };
  return (
    <div className="flex min-h-0 flex-1 max-[820px]:flex-col-reverse" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void take(e.dataTransfer.files[0]); }}>
      <aside className="relative z-10 flex w-[372px] shrink-0 flex-col overflow-y-auto border-r border-hmi-line bg-hmi-panel max-[820px]:min-h-0 max-[820px]:w-full max-[820px]:flex-1 max-[820px]:border-r-0">
        <div className="px-4 pb-3 pt-4"><h1 className="cond text-[23px] font-semibold leading-7">Your machines are different. Their parts are not.</h1><p className="mt-1.5 text-body text-hmi-muted">Bring the tag list of your controller, SCADA or historian: the plant, its 3D model and its agents build themselves from it. Or bring recorded readings: the watcher reads them. The file stays in this browser.</p>
          <input ref={file} type="file" accept=".csv,.txt,.tsv,.json,.xlsx" className="hidden" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
          <button className={`${primary} mt-3`} onClick={() => file.current?.click()}>Choose a file</button><span className="ml-3 text-meta text-hmi-dim">CSV, Excel or JSON, or drop it here</span></div>
        <Section title="Or try one of these" className="border-t">
          <div className="-mx-2">{SAMPLES.map((s) => <button key={s.file} aria-pressed={src?.name === s.file} onClick={() => read(s.file, s.text, s)} className={`flex w-full items-baseline justify-between gap-3 rounded-[4px] border-l-2 px-2.5 py-1.5 text-left ${src?.name === s.file ? "border-brand bg-white/[.06]" : "border-transparent hover:bg-white/[.04]"}`}><span className="cond text-title font-medium text-hmi-text">{s.name}</span><span className="text-meta text-hmi-muted">{s.note}</span></button>)}</div>
          <h4 className="cond mb-1 mt-3 text-body font-semibold">Real recordings</h4>
          <div className="-mx-2">{([[1, "Milling tool, 17 runs", "UC Berkeley"], [5, "Milling tool, 6 runs", "UC Berkeley"]] as const).map(([k, n, from]) => <button key={k} aria-pressed={src?.name === n} onClick={() => { void milling(k).then(play); }} className={`flex w-full items-baseline justify-between gap-3 rounded-[4px] border-l-2 px-2.5 py-1.5 text-left ${src?.name === n ? "border-brand bg-white/[.06]" : "border-transparent hover:bg-white/[.04]"}`}><span className="cond text-title font-medium text-hmi-text">{n}</span><span className="text-meta text-hmi-muted">{from}</span></button>)}</div>
          <details className="mt-2"><summary className="cursor-pointer text-body text-hmi-muted">Paste a list</summary><textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={5} spellCheck={false} aria-label="List of tags" placeholder={"Tag;Description;Unit;Normal\nP1_Motor_Current;Main motor;A;12"} className={`mt-1.5 w-full ${field}`} /><button className={`${plain} mt-1 h-8`} disabled={!paste.trim()} onClick={() => read("pasted list", paste)}>Read it</button></details>
        </Section>
        {src?.rec && <Section title="What is normal?" right={`first ${learn} of ${src.rec.time.length} readings`}>
          <input type="range" className="hmi w-full" aria-label="Readings that count as normal" min={8} max={Math.max(12, Math.floor(src.rec.time.length * 0.5))} value={learn} onChange={(e) => setLearn(+e.target.value)} />
          <p className="mt-2 text-body text-hmi-muted">The watcher learns these and then reads on, one reading after the other. It is the same agent as in the control room, and it knows nothing of the machine. Your own recording works too: first column the time, one column per signal.</p>
        </Section>}
        {src?.draft && <Section title="What no list can say" right="assumed until you change it">
          <div className="space-y-1.5">
            <label className="flex items-center justify-between gap-3 text-body text-hmi-muted">Name<input className={`w-[172px] ${field}`} value={facts.name} maxLength={40} onChange={(e) => setFacts({ ...facts, name: e.target.value || "My plant" })} /></label>
            {num("marginPerUnit", `Lost per missing ${facts.product}`, facts.currency, 0.01, 1e6)}{num("cycleSec", `Seconds per ${facts.product}`, "s", 0.1, 86400)}{num("leadHours", "A spare takes", "h", 1, 2000)}{num("people", "People per shift", "", 1, 3)}
            <label className="flex items-center justify-between gap-3 text-body text-hmi-muted">Shifts<select className={`w-[127px] ${field}`} value={facts.shifts} onChange={(e) => setFacts({ ...facts, shifts: +e.target.value as Facts["shifts"] })}><option value={1}>Morning</option><option value={2}>Two shifts</option><option value={3}>Day and night</option></select></label>
          </div>
        </Section>}
        {(src?.draft || src?.pack || company.files.length > 0) && !src?.rec && <Section title="Lists from your ERP" right="read in this browser"><Company c={company} />
          {company.lists?.orders?.rows.some((o) => o.latePerHour === undefined) && <label className="mt-3 flex items-center justify-between gap-3 text-body text-hmi-muted">One late order costs, an hour<span className="flex items-center gap-1.5"><input type="number" className={`hmi num w-20 text-right ${field}`} min={0} max={1e7} step="any" value={late ?? fifth} onChange={(e) => { const v = +e.target.value; if (v >= 0 && v <= 1e7) setLate(v); }} />{base?.pack.money.currency}</span></label>}
          {company.lists?.orders?.rows.some((o) => o.latePerHour === undefined) && <p className="mt-1 text-meta text-hmi-dim">No list says it. {late === null ? "Assumed: a fifth of what the line makes in an hour." : "Your value."}</p>}</Section>}
        <div className={`sticky bottom-0 mt-auto gap-2 border-t border-hmi-line bg-hmi-panel px-4 py-3 ${src?.rec ? "hidden" : "flex"}`}><button className={primary} disabled={!made?.plant} onClick={() => made?.plant && onRun(made.plant)}>Run this plant</button><button className={plain} disabled={!made?.plant} onClick={save}>Save as plant pack</button></div>
      </aside>
      {src?.rec ? <div className="relative z-10 min-w-0 flex-1 max-[820px]:h-[58dvh] max-[820px]:flex-none max-[820px]:overflow-y-auto"><Recorded rec={src.rec} learn={learn} /></div> : <div className={`flex min-w-0 flex-1 flex-col max-[820px]:h-[58dvh] max-[820px]:flex-none ${src ? "" : "max-[820px]:hidden"}`}>
        <Window className="min-h-[210px] flex-[0_0_44%]">{plant ? <Preview plant={plant} /> : <div className="grid h-full place-items-center bg-hmi-bg px-8 text-center text-hmi-muted">{src?.error ? <p role="alert" className="max-w-[560px] text-title text-hmi-text">{src.error}</p> : <p className="max-w-[440px] text-title">The plant builds itself here as soon as there is a list.</p>}</div>}</Window>
        <div className="relative z-10 flex min-h-0 flex-1 flex-col border-t border-hmi-line bg-hmi-panel">
          {made && made.problems.length > 0 && <ul role="alert" className="border-b border-hmi-line px-4 py-2 text-body text-warn">{made.problems.slice(0, 4).map((p) => <li key={p.at + p.text}>{p.at}: {p.text}</li>)}</ul>}
          {src?.draft && <>
            <div className="flex items-center gap-4 border-b border-hmi-line px-4 pt-2">{([["tags", `Tags (${src.draft.matches.length})`], ["parts", `Stations and parts (${src.draft.stations.length})`]] as const).map(([k, l]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)} className={`cond border-b-2 pb-1.5 text-title font-medium ${view === k ? "border-brand text-hmi-text" : "border-transparent text-hmi-muted hover:text-hmi-text"}`}>{l}</button>)}<span className="ml-auto pb-1.5 text-body text-hmi-muted">{view === "tags" ? count(src.draft.matches) : "In the order the product passes them"}</span></div>
            <div className="min-h-0 flex-1 overflow-y-auto max-[820px]:overflow-x-auto">{view === "tags" ? <Tags d={src.draft} change={change} /> : <Stations d={src.draft} change={change} plant={made?.plant ?? null} />}</div>
          </>}
          {src?.pack && made?.plant && <p className="px-4 py-3 text-body text-hmi-muted">A finished plant pack: {made.plant.stations.length} stations, {made.plant.comps.length} parts, {src.pack.signals.length} tags. It passed the schema and every cross-check, so it can run as it is.</p>}
        </div>
      </div>}
    </div>
  );
}
const count = (m: Match[]) => { const n = (s: Match["sure"]) => m.filter((x) => x.sure === s).length; return `${n("check") ? `${n("check")} to check, ` : ""}${n("sure")} clear, ${n("no")} left out`; };

/** The plant as it stands now, and what the agents could see of it. */
function Preview({ plant }: { plant: Plant }) {
  const still = useMemo(() => new Session(plant, { id: "", title: "", story: "", lesson: "", plant: "", hours: 1, seed: 1, happenings: [] }, false), [plant]), n = plant.stations.length;
  const scene = useMemo(() => <LineView session={still} focus={null} explode={0} xray={false} mode={null} wear={never} running={yes} onPick={nothing} />, [still]), by = (c: Coverage) => plant.comps.filter((x) => x.coverage === c).length, next = nextSensor(plant);
  useEffect(() => { frame([0, 0.95, -0.7], 3.6, [-0.12, 0.34, 1], false, Math.max(3, n) * 4.4 + 2.4); }, [n]);
  return (
    <><Scene far={90}>{scene}</Scene>
      <p className="pointer-events-none absolute inset-x-4 bottom-2.5 text-body text-hmi-muted"><span className="text-hmi-text">{plant.comps.length} parts:</span> {by("direct")} with their own sensor, {by("virtual")} seen from a distance, {by("rounds")} only on rounds.{next && <> Next sensor worth its price: <span className="text-hmi-text">{low(MEASURE[next.measure].name)} on the {low(plant.comps[next.comp].name)} of the {plant.stations[plant.comps[next.comp].station].name}</span>.</>}</p></>
  );
}

const Mark = ({ is }: { is: Match["sure"] }) => (is === "no" ? <span className="block w-[13px] text-center text-hmi-dim" role="img" aria-label="left out">–</span> : <Tick ok={is === "sure"} ask={is === "check"} />);
export function Tags({ d, change }: { d: Draft; change: (d: Draft) => void }) {
  const set = (m: Match, x: Partial<Match>) => change({ ...d, matches: d.matches.map((k) => (k === m ? { ...k, ...x, sure: "sure", why: "Set by you" } : k)) }), rank = { check: 0, sure: 1, no: 2 };
  const order = useMemo(() => d.matches.map((m, i) => ({ i, r: rank[m.sure] })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.i), [d.matches.length, d.stations.length]);        // eslint-disable-line react-hooks/exhaustive-deps -- rows must not jump while somebody edits them
  return (
    <table className="w-full text-body max-[820px]:w-[960px]"><thead className="sticky top-0 z-10 bg-hmi-panel text-left text-meta text-hmi-dim"><tr><th className="w-10 py-1.5 pl-4 font-normal"><span className="sr-only">Clear</span></th><th className="py-1.5 font-normal">Tag</th><th className="py-1.5 font-normal">Station</th><th className="py-1.5 font-normal">Part</th><th className="py-1.5 font-normal">Shows</th><th className="py-1.5 pr-4 font-normal">Because</th></tr></thead>
      <tbody>{order.map((i) => { const m = d.matches[i], s = d.stations.find((x) => x.id === m.station); return !m ? null : (
        <tr key={m.tag.tag + i} className={`border-t border-hmi-line align-top ${m.use ? "" : "text-hmi-dim"}`}>
          <td className="py-2 pl-4 pr-2"><Mark is={m.sure} /></td>
          <td data-as-is className="max-w-[270px] py-1.5 pr-3"><span className={`block truncate ${m.use ? "text-hmi-text" : ""}`} title={m.tag.tag}>{m.tag.tag}</span><span className="block truncate text-meta text-hmi-dim" title={m.tag.text}>{m.tag.text}</span></td>
          <td className="py-1.5 pr-2">{m.use && <select aria-label={`Station of ${m.tag.tag}`} className={`w-[132px] ${field}`} value={m.station} onChange={(e) => set(m, { station: e.target.value, part: null })}>{d.stations.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</td>
          <td className="py-1.5 pr-2">{m.use && m.measure !== "cycle" && <select aria-label={`Part of ${m.tag.tag}`} className={`w-[118px] ${field}`} value={m.part ?? ""} onChange={(e) => set(m, { part: e.target.value || null })}><option value="">Whole station</option>{s?.parts.filter((p) => p.use).map((p) => <option key={p.id} value={p.id}>{nameOf(s, p.id)}</option>)}</select>}</td>
          <td className="py-1.5 pr-3"><select aria-label={`Measure of ${m.tag.tag}`} className={`w-[118px] ${field}`} value={m.use ? m.measure ?? "" : ""} onChange={(e) => (e.target.value ? set(m, { use: true, measure: e.target.value as Measure }) : change({ ...d, matches: d.matches.map((k) => (k === m ? { ...k, use: false, sure: "no", why: "Left out by you" } : k)) }))}><option value="">Not used</option>{(Object.keys(MEASURE) as Measure[]).map((x) => <option key={x} value={x}>{MEASURE[x].name}</option>)}</select></td>
          <td className="py-1.5 pr-4 text-meta leading-[17px] text-hmi-muted">{m.why}{m.use && (m.scale || m.offset) ? <span className="block text-hmi-dim">{m.tag.unit} becomes {m.unit}</span> : null}</td>
        </tr>); })}</tbody></table>
  );
}
const nameOf = (s: DraftStation, id: string) => { const p = s.parts.find((x) => x.id === id)!; return `${LIBRARY[p.type].name}${id === p.type ? "" : ` ${id.slice(p.type.length)}`}`; };

export function Stations({ d, change, plant }: { d: Draft; change: (d: Draft) => void; plant: Plant | null }) {
  const put = (i: number, s: DraftStation) => change({ ...d, stations: d.stations.map((x, k) => (k === i ? s : x)) }), move = (i: number, by: number) => { const a = [...d.stations]; [a[i], a[i + by]] = [a[i + by], a[i]]; change({ ...d, stations: a }); };
  const arrow = (up: boolean, off: boolean, on: () => void, label: string): ReactNode => <button className="grid h-[18px] w-6 place-items-center rounded-[3px] text-hmi-muted hover:bg-white/10 hover:text-hmi-text disabled:opacity-25" disabled={off} onClick={on} aria-label={label}><svg width="10" height="6" viewBox="0 0 10 6" aria-hidden><path d={up ? "M1 5 L5 1 L9 5" : "M1 1 L5 5 L9 1"} fill="none" stroke="currentColor" strokeWidth="1.6" /></svg></button>;
  return (
    <><ul>{d.stations.map((s, i) => (
      <li key={s.id} className="flex items-start gap-3 border-b border-hmi-line px-4 py-2.5 max-[820px]:flex-wrap">
        <div className="flex flex-col">{arrow(true, i === 0, () => move(i, -1), `${s.name} earlier`)}{arrow(false, i === d.stations.length - 1, () => move(i, 1), `${s.name} later`)}</div>
        <input aria-label="Name of the station" className={`w-[158px] ${field}`} value={s.name} maxLength={32} onChange={(e) => put(i, { ...s, name: e.target.value || s.id })} />
        <div className="w-[132px]"><select aria-label={`Kind of ${s.name}`} className={`w-full ${field}`} value={s.machine} onChange={(e) => put(i, retool(s, e.target.value as MachineKind))}>{KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select>{s.guessed && <span className="mt-0.5 flex items-center gap-1 text-meta text-warn"><Tick ok={false} ask />a guess</span>}</div>
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5 max-[820px]:basis-full">{s.parts.map((p) => { const c = plant?.comps.find((x) => x.key === `${s.id}.${p.id}`); return (
          <button key={p.id} aria-pressed={p.use} onClick={() => put(i, { ...s, parts: s.parts.map((x) => (x === p ? { ...x, use: !x.use } : x)) })} title={`${p.from === "named" ? "Named in your list" : "Usual for such a machine, not named in your list"}. Click to ${p.use ? "leave it out" : "put it in"}.`} className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-body ${p.from === "usual" ? "border-dashed" : ""} ${p.use ? "border-white/25 text-hmi-text" : "border-hmi-line text-hmi-dim line-through"}`}>{p.use && c && <Cover is={c.coverage} />}{nameOf(s, p.id)}</button>); })}
          <select aria-label={`Add a part to ${s.name}`} className={`w-[92px] ${field} py-0.5 text-hmi-muted`} value="" onChange={(e) => { const type = e.target.value as PartType, n = s.parts.filter((p) => p.type === type).length; put(i, { ...s, parts: [...s.parts, { id: n ? `${type}${n + 1}` : type, type, from: "named", use: true }] }); }}><option value="">Add</option>{(Object.keys(LIBRARY) as PartType[]).map((t) => <option key={t} value={t}>{LIBRARY[t].name}</option>)}</select></div>
      </li>))}</ul>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-meta text-hmi-muted">{(Object.keys(COVER) as Coverage[]).map((c) => <span key={c} className="inline-flex items-center gap-1.5"><Cover is={c} />{COVER[c]}</span>)}<span className="inline-flex items-center gap-1.5"><span className="h-3 w-5 rounded-[3px] border border-dashed border-white/40" />usual for such a machine, not in your list</span></p></>
  );
}
