// Component lab: every standard component on the measuring table. Take it apart, look inside, let it wear, and give it the
// size of the one in your own machine: the model, the frequencies and the agents follow.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import lead from "./lead.json";
import { BEARINGS, LIBRARY, MEASURE, TOOL, tones, type Measure, type PartType } from "./library";
import type { DriveSpec } from "./pack";
import { LIMIT } from "./policies";
import { SPOT, type Look } from "./scene/damage";
import { modelOf, reachOf } from "./scene/models";
import { forget } from "./scene/rig";
import { frame, Part, Scene, Table, Window } from "./scene/Stage";
import { pct, Section } from "./ui/bits";
import measured from "./measured.json";
import { Bars, Spectrum } from "./ui/charts";
import { AGENTS, ALARM, PERSON, STOP, Strip, type Moment } from "./ui/TimeMachine";
import { D0 } from "./world";

const TYPES = Object.keys(LIBRARY) as PartType[];
type Lead = { runs: number; saw: number; named: number; limit: number; could: number; person: number; bench?: boolean };
const LEAD = lead.modes as Record<string, Lead | undefined>;
export const SAMPLE_SPEC: Record<PartType, DriveSpec> = Object.fromEntries(TYPES.map((type) => [type, { id: type, type, ...(type === "bearing" ? { bearing: "6310" } : type === "gearbox" ? { teeth: [14, 36] } : type === "motor" ? { kW: 30 } : type === "cylinder" ? { bore: 100 } : type === "pump" ? { vanes: 7 } : type === "belt" ? { ratio: 1.55 } : type === "fan" ? { vanes: 11 } : type === "chain" ? { teeth: [17, 25] } : type === "hose" ? { bore: 25 } : type === "gripper" ? { bore: 50 } : type === "heater" ? { kW: 18 } : {}) }])) as Record<PartType, DriveSpec>;
/** Damage at a share of the way from the first mark (0) to the stop (1): it grows by the same factor in the same time. */
const worn = (share: number) => D0 ** (1 - share), CURVE = Array.from({ length: 73 }, (_, i) => ({ t: i / 72, d: worn(i / 72) }));

export default function Lab() {
  const [type, setType] = useState<PartType>("bearing"), [k, setK] = useState(0), [at, setAt] = useState(0), [look, setLook] = useState<Look>("whole"), [size, setSize] = useState<Partial<DriveSpec>>({}), [piece, setPiece] = useState<string | null>(null), [rpm, setRpm] = useState(1480);
  const own = useDeferredValue(size), c = LIBRARY[type], m = c.modes[Math.min(k, c.modes.length - 1)], who = LEAD[m.code], could = who?.could ?? 1 - Math.log(m.notice) / Math.log(D0), custom = Object.keys(own).length > 0;       // without a simulation: from the growth of the damage alone
  const spec = useMemo(() => (custom ? { ...SAMPLE_SPEC[type], ...own } : SAMPLE_SPEC[type]), [type, own, custom]), model = useMemo(() => modelOf(spec), [spec]), d = worn(at), spot = SPOT[m.code], explode = look === "apart" ? 1 : 0;
  // a size that was only tried leaves the memory, a moment later: until then the old picture may still be drawn once
  const shownNow = useRef(spec); shownNow.current = spec;
  useEffect(() => (custom ? () => { setTimeout(() => { if (shownNow.current !== spec) forget(spec); }, 600); } : undefined), [spec, custom]);
  const choose = (t: PartType, mode = 0) => { setType(t); setK(mode); setAt(0); setLook("whole"); setSize({}); setPiece(null); }, go = (share: number) => { setAt(share); if (share > 0.3 && at <= 0.3 && (look === "whole" || spot.look === "apart")) setLook(spot.look); };
  // the whole part while it is healthy, the damage itself once there is something to see
  const f = model.focus, near = at > 0.3 && (look === spot.look || (spot.look !== "apart" && look !== "apart"));
  useEffect(() => {
    if (near) { const v = spot.close ?? spot; frame([v.at[0] - f[0], v.at[1] + v.span * 0.1, v.at[2] - f[2]], v.span * 1.2, v.dir ?? [0.3, 0.42, 1]); }
    else { const [a, b] = reachOf(model); frame([explode ? (a + b) / 2 - f[0] : 0, f[1] + 0.05 + explode * model.span * 0.2, 0], model.span * (1.14 + explode * 0.6), explode ? undefined : model.dir, true, explode * (b - a) * 1.22); }
  }, [near, spot, f, model, explode, type]);
  const scene = useMemo(() => <><Table /><Part spec={spec} mode={m.code} wear={() => d} explode={explode} xray={look === "xray"} select={piece} onPick={setPiece} /></>, [spec, m.code, d, explode, look, piece]);

  const list = useRef<HTMLElement>(null);                    // on a phone the list is a strip: the chosen part comes into view
  useEffect(() => { const n = list.current, b = n?.querySelector<HTMLElement>("[aria-pressed=true]"); if (n && b && n.scrollWidth > n.clientWidth) n.scrollTo({ left: b.offsetLeft - (n.clientWidth - b.offsetWidth) / 2 }); }, [type]);
  const marks: Moment[] = [...(who ? [{ t: who.saw, text: "agents see it", color: AGENTS }] : []), ...(who && who.limit < 1 ? [{ t: who.limit, text: "usual alarm", color: ALARM }] : []), { t: could, text: "a person could notice", color: PERSON }, { t: 1, text: "it stops", color: STOP, solid: true }];
  const words = at >= 0.999 ? "It has stopped." : at >= could ? `Now a person beside it could notice ${m.sense}.` : !who ? "Too early for a person beside it." : at >= who.limit ? "A usual alarm limit is reached." : at >= who.saw ? "Only the agents know it." : "Nobody can know it yet.";
  if (import.meta.env.DEV) (window as unknown as { __lab: unknown }).__lab = { choose, go, setLook, setSize };
  return (
    <div className="flex min-h-0 flex-1 max-[820px]:flex-col">
      <nav ref={list} aria-label="Components" className="relative z-10 w-[188px] shrink-0 overflow-y-auto border-r border-hmi-line bg-hmi-panel py-2 max-[820px]:flex max-[820px]:w-full max-[820px]:overflow-x-auto max-[820px]:border-b max-[820px]:border-r-0 max-[820px]:py-0">
        {TYPES.map((t) => <button key={t} aria-pressed={t === type} onClick={() => choose(t)} className={`cond block w-full border-l-2 px-3.5 py-[7px] text-left text-title font-medium max-[820px]:w-auto max-[820px]:shrink-0 max-[820px]:whitespace-nowrap max-[820px]:border-b-2 max-[820px]:border-l-0 max-[820px]:py-2.5 ${t === type ? "border-brand bg-white/[.06] text-hmi-text" : "border-transparent text-hmi-muted hover:bg-white/[.04] hover:text-hmi-text"}`}>{LIBRARY[t].name}</button>)}
      </nav>
      <Window className="min-w-0 flex-1 max-[820px]:h-[46dvh] max-[820px]:flex-none">
        <Scene>{scene}</Scene>
        <section aria-label="Wear" className="absolute inset-x-3 top-3 z-10 rounded-[6px] border border-hmi-line bg-hmi-bg/90 px-4 pb-2 pt-2.5">
          <div className="flex items-baseline justify-between gap-4"><h2 className="cond whitespace-nowrap text-title font-semibold">{pct(d)} worn<span className="ml-2 font-normal text-hmi-muted max-[820px]:hidden">{at < 0.005 ? "first damage" : at >= 0.999 ? "at the end of the way" : `${pct(at)} of the way to the stop`}</span></h2><p className="text-body text-hmi-muted max-[820px]:text-right max-[820px]:text-meta" aria-live="polite">{words}</p></div>
          <Strip pts={CURVE} start={0} end={1} value={at} onChange={go} marks={marks} label="Way from the first damage to the stop" text={`${pct(at)} of the way, ${pct(d)} worn. ${words}`} />
        </section>
        <div className="absolute inset-x-3 bottom-3 z-10 flex items-end justify-between gap-3">
          <p className={`rounded-[4px] bg-hmi-bg/85 px-2.5 py-1 text-body text-hmi-muted ${piece ? "" : "max-[820px]:hidden"}`}>{piece ? <span className="text-hmi-text">{model.pieces.find((p) => p.id === piece)?.name}</span> : "Click a piece to name it, drag to turn"}</p>
          <div role="group" aria-label="How open" className="ml-auto flex h-8 shrink-0 overflow-hidden rounded-[4px] border border-hmi-line bg-hmi-bg/90">{([["whole", "Closed"], ["xray", "See through"], ["apart", "Taken apart"]] as [Look, string][]).map(([v, l]) => <button key={v} aria-pressed={look === v} onClick={() => setLook(v)} className={`cond whitespace-nowrap px-3 text-body ${look === v ? "bg-white/10 text-hmi-text" : "text-hmi-muted hover:text-hmi-text"}`}>{l}</button>)}</div>
        </div>
      </Window>
      <aside aria-label={c.name} className="relative z-10 flex w-[396px] shrink-0 flex-col overflow-y-auto border-l border-hmi-line bg-hmi-panel max-[820px]:w-full max-[820px]:min-h-0 max-[820px]:flex-1 max-[820px]:border-l-0 max-[820px]:border-t">
        <section className="border-b border-hmi-line px-4 pb-3 pt-4"><h1 className="cond text-[23px] font-semibold leading-7">{c.name}</h1><p className="text-body text-hmi-muted">{c.does}</p>
          <div role="radiogroup" aria-label="How it fails" className="mt-3 flex gap-1.5">{c.modes.map((x, i) => <button key={x.code} role="radio" aria-checked={x === m} onClick={() => { setK(i); setAt(0); setLook("whole"); }} className={`cond flex-1 rounded-[4px] border px-2.5 py-1.5 text-left text-body font-medium ${x === m ? "border-sel bg-sel/20 text-hmi-text" : "border-hmi-line text-hmi-muted hover:text-hmi-text"}`}>{x.name}</button>)}</div>
          <p className="mt-2 text-body text-hmi-muted">{m.cause}</p></section>
        <Section title="Time left when they notice" right={who ? `${who.runs} simulated faults` : "not simulated yet"}>
          {who ? <><Bars format={pct} rows={[{ name: "Agents", value: 1 - who.saw, strong: true }, { name: "Usual alarm limit", value: 1 - who.limit, note: who.limit >= 1 ? "often not before the stop" : undefined }, { name: "Person on rounds", value: 1 - who.person }]} />{who.bench && <p className="mt-1.5 text-meta text-hmi-dim">Simulated on a test bench, beside a motor and with one sensor of its own: this part came later than the three plants behind the other numbers.</p>}</> : <p className="text-body text-hmi-muted">Nobody has simulated yet who sees it first.</p>}
        </Section>
        <Section title="What the sensors show" right={`at ${pct(d)} worn`}><Signature gain={m.gain} d={d} /></Section>
        <Size type={type} spec={{ ...SAMPLE_SPEC[type], ...size }} set={(x) => setSize({ ...size, ...x })} rpm={rpm} setRpm={setRpm} />
        {m.code === "BRG-SPALL" && <Measured show={() => { setSize({ bearing: "6205" }); setRpm(Math.round(measured.outer.rpm)); }} />}
        <Section title="How a person proves it" right={`${TOOL[m.tool].minutes} minutes`}><p className="text-body text-hmi-muted"><span className="text-hmi-text">{TOOL[m.tool].name}:</span> {m.finding}. The machine runs during the check.</p></Section>
        <Section title="The swap" right={`${m.minutes} minutes assumed, ${m.skill}`}><ol className="space-y-0.5 text-body text-hmi-muted">{["Lock out, six steps", ...m.steps].map((s, i) => <li key={s} className="flex gap-2.5"><span className="num w-3 shrink-0 text-hmi-dim">{i + 1}</span>{s}</li>)}</ol></Section>
        <Section title="Pieces" right={String(model.pieces.length)}><div className="flex flex-wrap gap-1.5">{model.pieces.map((p) => <button key={p.id} aria-pressed={p.id === piece} onClick={() => setPiece(p.id === piece ? null : p.id)} className={`rounded-[4px] border px-2 py-0.5 text-meta ${p.id === piece ? "border-sel bg-sel/20 text-hmi-text" : "border-hmi-line text-hmi-muted hover:text-hmi-text"}`}>{p.name}</button>)}</div></Section>
      </aside>
    </div>
  );
}

/** The formula against bearings that were really damaged, on a test rig: not our simulation. */
function Measured({ show }: { show: () => void }) {
  const [ring, setRing] = useState<"outer" | "inner">("outer"), d = measured[ring], tone = tones({ type: "bearing", bearing: "6205" }, d.rpm).find(([n]) => n === `Damaged ${ring} race`)![1];
  return (
    <Section title="Checked on real damaged bearings" right="measured data">
      <Spectrum from={d.from_hz} step={d.step_hz} values={d.spectrum} tone={tone} label={`Measured spectrum: highest line at ${d.measured} Hz, the formula says ${tone.toFixed(1)} Hz`} />
      <p className="mt-1 text-body text-hmi-muted">A 6205 with a pit of 0.18 mm in its {ring} race. From size and speed alone the formula says <span className="num text-hmi-text">{tone.toFixed(1)} Hz</span>. Measured: <span className="num text-hmi-text">{d.measured.toFixed(1)} Hz</span>, the highest line of all.</p>
      <div className="mt-2 flex items-center gap-2">{(["outer", "inner"] as const).map((k) => <button key={k} aria-pressed={ring === k} onClick={() => setRing(k)} className={`cond h-7 rounded-[4px] border px-2.5 text-body ${ring === k ? "border-sel bg-sel/20 text-hmi-text" : "border-hmi-line text-hmi-muted hover:text-hmi-text"}`}>{k === "outer" ? "Outer race" : "Inner race"}</button>)}<button onClick={show} className="ml-auto text-meta text-hmi-muted underline decoration-white/30 hover:text-hmi-text">Set the lab to this bearing</button></div>
      <p className="mt-2 text-meta text-hmi-dim">Data: Case Western Reserve University Bearing Data Center, {Math.round(d.rpm).toLocaleString("en-US")} rpm, no load.</p>
    </Section>
  );
}
/** How far each signal is from its own normal at this wear, and where a usual alarm would come. */
function Signature({ gain, d }: { gain: Partial<Record<Measure, number>>; d: number }) {
  const rows = (Object.entries(gain) as [Measure, number][]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])), max = Math.max(...rows.map(([, v]) => Math.abs(v)), 0.4) * 1.02;
  return (
    <table className="w-full border-separate border-spacing-y-1 text-body"><tbody>{rows.map(([k, v]) => { const x = v * d, limit = v > 0 ? LIMIT[k][0] - 1 : 1 - LIMIT[k][1], over = Math.abs(x) >= limit; return (
      <tr key={k}><th scope="row" className="w-[112px] pr-2 text-left font-normal text-hmi-muted">{MEASURE[k].name}</th>
        <td><div className="relative h-3.5 bg-white/[.05]"><div className={`h-full rounded-r-[3px] ${over ? "bg-warn" : "bg-[#a0a8b5]"}`} style={{ width: `${(Math.abs(x) / max) * 100}%` }} />{limit <= max && <div className="absolute inset-y-[-2px] border-l border-dashed border-hmi-text/70" style={{ left: `${(limit / max) * 100}%` }} title={`Usual alarm limit: ${v > 0 ? "+" : "−"}${pct(limit)}`} />}</div></td>
        <td className={`num w-[58px] pl-2 text-right ${over ? "text-warn" : "text-hmi-text"}`}>{x >= 0 ? "+" : "−"}{Math.abs(x) < 0.095 ? (Math.abs(x) * 100).toFixed(1) : Math.round(Math.abs(x) * 100)} %</td></tr>); })}</tbody>
      <caption className="caption-bottom pt-1 text-left text-meta text-hmi-dim">Dashed: usual alarm limit. The agents compare each signal with its own normal and add up small steps.</caption></table>
  );
}

/** The numbers on the type plate of your own part. Everything else follows from them. */
function Size({ type, spec, set, rpm, setRpm }: { type: PartType; spec: DriveSpec; set: (x: Partial<DriveSpec>) => void; rpm: number; setRpm: (v: number) => void }) {
  const list = tones(spec, rpm), slider = (name: string, value: number, min: number, max: number, step: number, on: (v: number) => void, unit = "") => (
    <label key={name} className="grid grid-cols-[112px_1fr_70px] items-center gap-2 text-body text-hmi-muted">{name}<input type="range" className="hmi w-full" min={min} max={max} step={step} value={value} onChange={(e) => on(+e.target.value)} /><span className="num text-right text-hmi-text">{value.toLocaleString("en-US")}{unit}</span></label>);
  const fields = type === "bearing" ? [<label key="b" className="grid grid-cols-[112px_1fr] items-center gap-2 text-body text-hmi-muted">Designation<select className="rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1 text-hmi-text" value={spec.bearing} onChange={(e) => set({ bearing: e.target.value })}>{Object.entries(BEARINGS).map(([n, b]) => <option key={n} value={n}>{n}: {b.d} × {b.D} × {b.B} mm, {b.balls} balls</option>)}</select></label>]
    : type === "gearbox" ? [slider("Pinion teeth", spec.teeth![0], 11, 30, 1, (v) => set({ teeth: [v, spec.teeth![1]] })), slider("Wheel teeth", spec.teeth![1], 24, 80, 1, (v) => set({ teeth: [spec.teeth![0], v] }))]
    : type === "pump" ? [slider("Vanes", spec.vanes!, 4, 9, 1, (v) => set({ vanes: v }))] : type === "fan" ? [slider("Blades", spec.vanes!, 6, 12, 1, (v) => set({ vanes: v }))] : type === "hose" ? [slider("Bore", spec.bore!, 16, 32, 1, (v) => set({ bore: v }), " mm")] : type === "gripper" ? [slider("Bore", spec.bore!, 32, 60, 1, (v) => set({ bore: v }), " mm")]
    : type === "chain" ? [slider("Drive teeth", spec.teeth![0], 15, 23, 1, (v) => set({ teeth: [v, spec.teeth![1]] })), slider("Driven teeth", spec.teeth![1], 21, 33, 1, (v) => set({ teeth: [spec.teeth![0], v] }))] : type === "cylinder" ? [slider("Bore", spec.bore!, 63, 125, 1, (v) => set({ bore: v }), " mm")] : type === "belt" ? [slider("Ratio", spec.ratio!, 1, 1.85, 0.05, (v) => set({ ratio: v }))] : [];
  if (!fields.length && !list.length) return null;
  return (
    <Section title="The size of yours">
      <div className="space-y-2">{fields}{list.length > 0 && slider("Shaft speed", rpm, 100, 3600, 10, setRpm, " rpm")}</div>
      {list.length > 0 && <><table className="mt-2 w-full text-body"><tbody>{list.map(([n, hz]) => <tr key={n}><th scope="row" className="py-0.5 text-left font-normal text-hmi-muted">{n}</th><td className="num py-0.5 text-right text-hmi-text">{hz.toFixed(1)} Hz</td></tr>)}</tbody></table><p className="mt-1 text-meta text-hmi-dim">Where an analyser looks for the peak. This is geometry: true on any machine to within about 2 %.</p></>}
    </Section>
  );
}
