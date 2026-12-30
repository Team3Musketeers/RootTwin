// What only a connected plant needs on the desks: answers that nobody but a person can give, what has arrived, what stands
// still, and for a simulated plant the hands to break something. Plus the way in: login, or the night watch in this page.
import { useState } from "react";
import { MODES, TOOL, low } from "../library";
import type { LivePlay } from "../live/play";
import { login, TROUBLE, type Sent } from "../live/source";
import type { Task } from "../session";
import { plain, primary, Section, span, when } from "./bits";
import { Company, useCompany } from "./Company";

export const field = "w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1.5 text-body text-hmi-text";
export const FAR: [number, string][] = [[0.15, "Just begun"], [0.4, "Half"], [0.8, "Nearly through"]];

/** A check that somebody is doing: on a real plant only that person knows what it shows. */
function Answer({ g, k }: { g: LivePlay; k: Task }) {
  const c = g.agents.open().find((x) => x.id === k.caseId), open = !!c?.ask?.open, part = g.plant.comps[k.comp], st = g.plant.stations[part.station], [seen, setSeen] = useState<string | null>(null), [found, setFound] = useState<boolean | null>(null);
  const [comp, setComp] = useState(k.comp), [name, setName] = useState(""), [far, setFar] = useState(0.4), [what, setWhat] = useState(""), expected = c?.suspects.find((s) => s.comp === k.comp && s.kind === "part" && MODES[s.mode]?.tool === k.tool);
  const measure = async () => {
    if (open) { const [key, text, d] = (await g.live.hand!("Look", st.id)) as [string, string, number], at = g.plant.comps.findIndex((x) => x.key === key); if (at >= 0) { setComp(at); setName(text); setFar(FAR.reduce((a, [v]) => (Math.abs(v - d) < Math.abs(a - d) ? v : a), 0.4)); setSeen(`You find: ${low(text)}, at the ${low(g.plant.comps[at].name)}.`); } else { setWhat(text); setSeen(text ? `They say: ${text}.` : "Nothing is different."); } return; }
    const yes = (await g.live.hand!("Probe", part.key, k.tool)) as boolean; setFound(yes); setSeen(yes ? `The ${low(TOOL[k.tool].name)} shows ${expected ? MODES[expected.mode].finding : "something that is not right"}.` : `The ${low(TOOL[k.tool].name)} shows nothing unusual.`);
  };
  return (
    <Section title={`${g.session.name(k.who)} is at the ${low(st.name)}`} right={low(TOOL[k.tool].name)}>
      <p className="text-body text-hmi-text">{c?.ask?.text ?? `${TOOL[k.tool].asks} ${low(part.name)}`}.</p>
      {expected && !open && <p className="mt-0.5 text-meta text-hmi-muted">If it is the fault, you find {MODES[expected.mode].finding}.</p>}
      {g.live.hand && !seen && <button className={`${primary} mt-2`} onClick={() => void measure()}>{open ? "Look" : "Measure"}</button>}
      {seen && <p role="status" className="mt-2 text-body text-hmi-text">{seen}</p>}
      {(seen || !g.live.hand) && !open && <div className="mt-2 flex flex-wrap gap-2"><button className={found === false ? plain : primary} onClick={() => g.act({ do: "answer", task: k.id, positive: true })}>I found it</button><button className={found === false ? primary : plain} onClick={() => g.act({ do: "answer", task: k.id, positive: false })}>Nothing unusual</button></div>}
      {(seen || !g.live.hand) && open && <div className="mt-3 space-y-2">
        <label className="block text-meta text-hmi-muted">Something is broken: which part<select className={field} value={comp} onChange={(e) => setComp(+e.target.value)}>{st.comps.map((i) => <option key={i} value={i}>{g.plant.comps[i].name}</option>)}</select></label>
        <label className="block text-meta text-hmi-muted">What is it, in your words<input className={field} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="How far gone">{FAR.map(([v, l]) => <button key={v} role="radio" aria-checked={far === v} onClick={() => setFar(v)} className={`cond h-8 rounded-[4px] border text-body ${far === v ? "border-sel bg-sel/20 text-hmi-text" : "border-hmi-line text-hmi-muted hover:text-hmi-text"}`}>{l}</button>)}</div>
        <button className={primary} disabled={!name.trim()} onClick={() => g.act({ do: "explain", task: k.id, comp, name, worn: far })}>Teach the agents</button>
        <label className="block pt-1 text-meta text-hmi-muted">Or nothing is broken: what has changed<input className={field} value={what} maxLength={100} placeholder="Harder material since this morning" onChange={(e) => setWhat(e.target.value)} /></label>
        <div className="flex flex-wrap gap-2"><button className={plain} disabled={!what.trim()} onClick={() => g.act({ do: "settle", task: k.id, what })}>This is the new normal</button><button className={plain} onClick={() => g.act({ do: "answer", task: k.id, positive: false })}>I see nothing</button></div>
      </div>}
    </Section>
  );
}
/** What no program can or may do here. The agents count on it when somebody says that it is done. */
function Errands({ g }: { g: LivePlay }) {
  const l = g.source.live, { stations } = g.plant, pc = (v: number) => `${Math.round(v * 100)} %`;
  return <>{l.errands.map((e) => { const st = low(stations[e.station].name), turn = l.can.speed && !e.why; return (
    <Section key={e.id} title={e.do === "buy" ? `Order the ${low(g.plant.comps[e.comp].name)}${e.express ? " by express" : ""}` : e.back ? `Run the ${st} as before, at ${pc(e.speed)}` : `Turn the ${st} down to ${pc(e.speed)}`} right={g.t - e.since > 60 ? `for ${span(g.t - e.since)}` : undefined}>
      <p className="text-body text-hmi-muted">{e.do === "buy" ? `None is on the shelf.${Number.isNaN(e.need) ? "" : ` It is needed ${when(g, e.need)}.`} The agents count on it when it is ordered.` : e.why ? `The controller did not take it (${e.why}). Set it at the machine.` : e.back ? "The reason for the lower speed is gone. Nobody turns a machine up without you." : "The plan counts on it until the work begins."}</p>
      <button className={`${primary} mt-2`} onClick={() => g.act({ do: "done", errand: e.id })}>{e.do === "buy" ? "It is ordered" : turn ? `Set it to ${pc(e.speed)}` : "Done"}</button>
    </Section>); })}</>;
}
/** Who does not speak, whose clock is wrong, what the agents cannot do at the moment. */
function Warnings({ g }: { g: LivePlay }) {
  const l = g.source.live, { stations } = g.plant, clocks = Object.entries(g.source.clocks), { cal } = l.world, mute = l.silent.map((t, i) => [t, i] as const).filter(([t]) => t !== null);
  if (!g.trouble && !mute.length && !clocks.length && !g.source.trouble) return null;
  return (
    <Section className="border-l-2 border-l-warn"><ul className="space-y-1.5 text-body text-warn">
      {g.trouble && <li role="alert">{g.trouble}</li>}
      {mute.map(([t, i]) => <li key={i}>No word from the {low(stations[i].name)} since {cal.label(t!)}. The agents cannot see it, look at it yourself.</li>)}
      {clocks.map(([id, min]) => <li key={id}>The clock of the {low(stations.find((s) => s.id === id)?.name ?? id)} is wrong{min ? ` by ${span(Math.abs(min))}` : ""}. The time of the server counts until it is set.</li>)}
      {g.source.trouble && <li>{g.source.trouble}</li>}
    </ul></Section>
  );
}
/** At the technician's desk: answers that are waited for, and work that may begin. */
export function LiveTechnician({ g }: { g: LivePlay }) {
  const w = g.session.world, due = w.jobs.filter((j) => j.state === "planned" || j.state === "working"), { me } = g;
  return <>
    <Warnings g={g} /><Errands g={g} />
    {g.session.tasks.map((k) => <Answer key={k.id} g={g} k={k} />)}
    {due.map((j) => { const c = g.plant.comps[j.comp], spare = (w.stock[c.spare] ?? 0) > 0, now = j.at <= g.t + 30; return (
      <Section key={j.id} title={`${j.kind === "planned" ? "Swap" : "Repair"} the ${low(c.name)}`} right={j.state === "working" ? "at work" : j.at > g.t ? when(g, j.at) : "now"}>
        <p className="text-body text-hmi-muted">{g.plant.stations[c.station].name}. {j.state === "working" ? `${g.session.name(j.who ?? "")} has locked it out.` : !spare ? "The spare is not here yet." : now ? "The spare is here. Begin with the lockout." : `In ${span(j.at - g.t)}.`}</p>
        {j.state === "working" && me && me.id !== j.who
          ? <button className={`${plain} mt-2`} onClick={() => g.act({ do: "takeover", job: j.id })}>Take over the lock from {g.session.name(j.who ?? "")}</button>
          : <button className={`${now && spare ? primary : plain} mt-2`} disabled={!spare && j.state === "planned"} onClick={() => g.act({ do: "begin", job: j.id })}>{j.state === "working" ? "Go on" : "Lock out and begin"}</button>}
      </Section>); })}
  </>;
}
/** The line stands and nobody has said why. The station that stopped first is asked about, but a person may know better. */
function Halted({ g, first }: { g: LivePlay; first: number }) {
  const { stations, comps } = g.plant, w = g.source.live.world, [part, setPart] = useState(stations[first].comps[0]);
  return (
    <Section title={`The ${low(stations[first].name)} stands still`} className="border-l-2 border-l-warn">
      <p className="text-body text-hmi-muted">Outside the planned stops, and nobody has said why. If something broke, say what.</p>
      <div className="mt-2 flex gap-2"><select aria-label="Which part broke" className={field} value={part} onChange={(e) => setPart(+e.target.value)}>{stations.filter((s) => s.index === first || w.halt[s.index]).map((s) => <optgroup key={s.id} label={s.name}>{s.comps.map((c) => <option key={c} value={c}>{comps[c].name}</option>)}</optgroup>)}</select><button className={`${plain} shrink-0`} onClick={() => g.act({ do: "broke", station: comps[part].station, comp: part })}>It broke</button></div>
    </Section>
  );
}
/** At the lead's desk: what stands still, what is not at its usual value, what is on its way. */
export function LiveLead({ g }: { g: LivePlay }) {
  const l = g.source.live, w = l.world, learning = g.plant.stations.filter((s) => !l.ready(s.index));
  return <>
    <Warnings g={g} /><Errands g={g} />
    {learning.length > 0 && <Section title="The agents are still learning"><p className="text-body text-hmi-muted">They need six hours of normal work of each station before they judge. Missing: {learning.map((s) => low(s.name)).join(", ")}.</p></Section>}
    {l.unexplained >= 0 && <Halted key={l.unexplained} g={g} first={l.unexplained} />}
    {[...l.odd].map(([j, m]) => <Section key={j} title={`${g.plant.signals[j].tag} is not at its usual value`}><p className="text-body text-hmi-muted">Since the agents watch it is {Math.abs(Math.round((Math.exp(m) - 1) * 100))} % {m > 0 ? "above" : "below"} what the plant file says. They treat it as a sign, not as normal.</p><button className={`${plain} mt-2`} onClick={() => g.act({ do: "normal", signal: j })}>It is always like that</button></Section>)}
    {g.source.orders && g.source.orders.length > 0 && <Orders g={g} rows={g.source.orders} />}
    <FromErp g={g} />
    {w.jobs.some((j) => j.state === "planned" && j.kind === "planned") && <Section title="Planned work"><ul className="space-y-1.5 text-body">{w.jobs.filter((j) => j.state === "planned" && j.kind === "planned").map((j) => <li key={j.id} className="flex items-center justify-between gap-3"><span className="min-w-0 truncate text-hmi-text">Swap the {low(g.plant.comps[j.comp].name)}, {when(g, j.at)}</span><button className={`${plain} h-7 shrink-0 px-2 text-meta`} onClick={() => g.act({ do: "withdraw", job: j.id, why: "" })}>Take it back</button></li>)}</ul></Section>}
    {w.deliveries.length > 0 && <Section title="On its way"><ul className="space-y-1.5 text-body">{w.deliveries.map((d, i) => <li key={i} className="flex items-center justify-between gap-3"><span className="text-hmi-text">{d.part}{d.express ? ", express" : ""}</span><button className={`${plain} h-7 px-2 text-meta`} onClick={() => g.act({ do: "arrived", part: d.part })}>It is here</button></li>)}</ul></Section>}
  </>;
}

const WAY: Record<Sent["state"], string> = { ready: "goes out now", sending: "goes out now", waiting: "waits, the other side is busy", unsure: "may have arrived: asking", sent: "arrived", look: "look for it there", refused: "refused", withdrawn: "taken back in time" };
/** What has become of the approved work orders on the other side. */
function Orders({ g, rows }: { g: LivePlay; rows: Sent[] }) {
  return (
    <Section title="Work orders sent out" right={rows[0].system}>
      <ul className="space-y-2 text-body">{rows.slice(-4).reverse().map((r) => <li key={r.key}><div className="flex justify-between gap-3"><span className="min-w-0 truncate text-hmi-text" title={r.title}>{r.title}</span><span className={`shrink-0 ${r.state === "refused" || r.state === "look" || r.hold ? "text-warn" : "text-hmi-muted"}`}>{r.remote ? `no. ${r.remote}` : WAY[r.state]}</span></div>
        <p className="text-meta text-hmi-dim">{r.hold ? `${r.hold}. ` : ""}{r.remote ? "" : `${r.why}${r.why ? ". " : ""}`}Approved by {low(r.by)}, our number {r.ref}.</p>
        {(r.state === "refused" || r.state === "look") && <button className={`${plain} mt-1 h-7 px-2 text-meta`} onClick={() => void g.source.resend(r.key)}>Try again</button>}</li>)}</ul>
    </Section>
  );
}
/** Orders, stock and the shift plan of the company, brought up to date while the plant runs. */
function FromErp({ g }: { g: LivePlay }) {
  const l = g.source.live, now = Number.isNaN(l.feed.clock.epoch) ? Date.now() : l.feed.clock.epoch + Math.floor(g.t / 1440) * 86_400_000, c = useCompany(g.plant.comps, now, { names: true, trusted: g.plant.pack.crew.filter((p) => p.authorised).map((p) => p.name) }), { lists } = c;
  return (
    <details className="shrink-0 border-b border-hmi-line px-4 py-3"><summary className="cond cursor-pointer text-body font-semibold text-hmi-text">Orders, stock and shifts of the company{l.company.from ? <span className="ml-2 font-normal text-hmi-dim">by {low(l.company.from)}</span> : ""}</summary>
      <div className="mt-2"><Company c={c} note="As your ERP exports them. The agents plan with them at once. What a late order costs is in no list: here it counts as nothing." />
        {lists && <button className={`${primary} mt-3`} disabled={!!lists.crew && !lists.crew.rows.some((p) => p.authorised)} onClick={() => void g.bring({ do: "import", anchor: c.anchor, spares: lists.stock?.rows, orders: lists.orders?.rows, crew: lists.crew?.rows }).then((why) => { if (!why) c.clear(); })}>Use these lists</button>}</div>
    </details>
  );
}
/** At the edge of the picture: break something, and look at what comes in. */
export function LiveTools({ g, first = null }: { g: LivePlay; first?: "break" | "wire" | null }) {
  const [open, setOpen] = useState(first), { source } = g, [comp, setComp] = useState(g.plant.comps.findIndex((c) => c.type === "bearing")), kinds = TROUBLE.filter((x) => x.type === g.plant.comps[comp].type), [kind, setKind] = useState("spall"), at = kinds.find((x) => x.kind === kind) ?? kinds[0], [hours, setHours] = useState(24), [said, setSaid] = useState(""), [pace, setPace] = useState(300);
  const tab = (k: "break" | "wire", text: string) => <button className={`cond h-8 px-3 text-body ${open === k ? "bg-white/10 text-hmi-text" : "text-hmi-muted hover:text-hmi-text"}`} aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)}>{text}</button>;
  return (
    <div className="flex flex-col-reverse items-end gap-1.5 max-[820px]:flex-col max-[820px]:items-stretch">
      <div className="flex self-end overflow-hidden rounded-[4px] border border-hmi-line bg-hmi-bg/90">{source.hand && tab("break", "Break something")}{tab("wire", "What comes in")}</div>
      {open === "break" && <div className="w-full rounded-[6px] border border-hmi-line bg-hmi-bg/95 p-3">
        <p className="text-body text-hmi-muted">The agents are not told. They only get the readings of the controller.</p>
        <div className="mt-2 grid grid-cols-[92px_1fr] items-center gap-2 text-body text-hmi-muted">
          <label htmlFor="lt-part">Part</label><select id="lt-part" className={field} value={comp} onChange={(e) => { setComp(+e.target.value); setSaid(""); }}>{g.plant.stations.map((s) => <optgroup key={s.id} label={s.name}>{s.comps.filter((i) => TROUBLE.some((x) => x.type === g.plant.comps[i].type)).map((i) => <option key={i} value={i}>{g.plant.comps[i].name}</option>)}</optgroup>)}</select>
          <label htmlFor="lt-kind">Failure</label><select id="lt-kind" className={field} value={at.kind} onChange={(e) => { setKind(e.target.value); setSaid(""); }}>{kinds.map((x) => <option key={x.kind} value={x.kind}>{x.name}{x.mode.startsWith("X-") ? " (unknown to the agents)" : ""}</option>)}</select>
          <label htmlFor="lt-time">It lasts</label><select id="lt-time" className={field} value={hours} onChange={(e) => setHours(+e.target.value)}><option value={14}>14 hours</option><option value={24}>24 hours</option><option value={40}>40 hours</option></select>
          <label htmlFor="lt-pace">Time runs</label><select id="lt-pace" className={field} value={pace} onChange={(e) => { setPace(+e.target.value); void source.hand!("Pace", +e.target.value); }}><option value={60}>1 hour a minute</option><option value={300}>5 hours a minute</option><option value={900}>15 hours a minute</option></select>
        </div>
        <button className={`${primary} mt-3`} disabled={g.plant.stations.some((s) => !source.live.ready(s.index))} onClick={() => void source.hand!("Trouble", g.plant.comps[comp].key, at.kind, hours).then((ok) => setSaid(ok ? `Done at ${g.session.world.cal.label(g.t)}. Now wait.` : "This part is broken already."))}>Break it, quietly</button>
        {(said || g.plant.stations.some((s) => !source.live.ready(s.index))) && <p role="status" className="mt-2 text-body text-hmi-text">{said || "First the agents have to learn what is normal here."}</p>}
      </div>}
      {open === "wire" && <div className="w-full rounded-[6px] border border-hmi-line bg-hmi-bg/95 p-3"><p className="text-body text-hmi-muted">From {source.from}. {source.live.feed.counts.read.toLocaleString("en-US")} messages, {source.live.feed.counts.gaps} gaps, {source.live.feed.counts.bad} values the controller did not trust.{source.live.feed.unknown.size ? ` Not in the plant file: ${[...source.live.feed.unknown].slice(0, 4).join(", ")}.` : ""}</p>
        <ol className="mt-2 max-h-[34vh] space-y-1 overflow-y-auto text-cap leading-[15px]">{source.wire.slice(-14).reverse().map((m, i) => <li key={`${m.at}${m.topic}${i}`}><span className="text-hmi-dim">{m.topic}</span><br /><span className="break-all text-hmi-muted">{m.body}</span></li>)}</ol></div>}
    </div>
  );
}

/** The way in: a person of the plant, or the whole chain inside this page. */
export function LiveGate({ needs, onLogin, onPage }: { needs: "login" | "nothing" | "wait"; onLogin: () => void; onPage: () => void }) {
  const [name, setName] = useState(""), [secret, setSecret] = useState(""), [why, setWhy] = useState(""), big = "mt-1 w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-3 py-2.5 text-title text-hmi-text";
  if (needs === "wait") return <main className="grid flex-1 place-items-center bg-hmi-bg"><p className="text-body text-hmi-muted">Looking for the plant</p></main>;
  if (needs === "login") return (
    <main className="grid flex-1 place-items-center overflow-y-auto bg-hmi-bg p-5"><form className="w-[min(380px,100%)]" onSubmit={(e) => { e.preventDefault(); void login(name, secret).then((w) => (w ? setWhy(w) : onLogin())); }}>
      <h1 className="cond text-[26px] font-semibold leading-8">Log in to the plant</h1><p className="mt-1.5 text-body text-hmi-muted">What you decide here is written down with your name.</p>
      <label className="mt-5 block text-body text-hmi-muted">Name<input className={big} value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoFocus required /></label>
      <label className="mt-3 block text-body text-hmi-muted">Password<input className={big} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="current-password" required /></label>
      <button className={`${primary} mt-5 h-11 w-full text-title`}>Log in</button>{why && <p role="alert" className="mt-3 text-body text-warn">{why}</p>}
    </form></main>);
  return (
    <main className="grid flex-1 place-items-center overflow-y-auto bg-hmi-bg p-5"><div className="w-[min(640px,100%)]">
      <h1 className="cond text-[28px] font-semibold leading-9">The same agents on a plant that really talks</h1>
      <p className="mt-2 text-title text-hmi-muted">Not a game: here the agents get messages from a controller and nothing else. They learn the normal, notice what leaves it, ask a person, and plan. They go on when nobody looks.</p>
      <div className="mt-5 flex flex-wrap items-center gap-3"><button className={`${primary} h-11 px-5 text-title`} onClick={onPage}>Start it in this page</button><p className="text-body text-hmi-muted">A simulated plant sends messages, five hours a minute. Break a part and see who notices.</p></div>
      <h2 className="cond mt-7 text-title font-semibold">With a controller that speaks OPC UA</h2>
      <p className="mt-1 text-body text-hmi-muted">On a computer with the project: <span className="text-hmi-text">Start-Live-Plant.cmd</span> starts a simulated PLC, the connector and the night watch. For a real plant fill in the block <span className="text-hmi-text">live</span> of config/enterprise.yaml. It only reads.</p>
    </div></main>
  );
}
