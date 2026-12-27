// Plant manager: what is at stake, which customer feels it, how much risk and how much freedom for the agents.
import { low } from "../library";
import { useMemo } from "react";
import { blast } from "../agents/planner";
import { LEVELS, type Level } from "../agents/ledger";
import type { Case } from "../agents";
import type { Shift } from "../game";
import { cash, goods, Meter, pct, Section, span, when } from "./bits";

const RISK: [number, string, string][] = [[0.03, "Careful", "up to 3 %"], [0.08, "Balanced", "up to 8 %"], [0.2, "Bold", "up to 20 %"]];
export function Manager({ g, chosen }: { g: Shift; chosen: Case | undefined }) {
  const w = g.session.world, open = g.agents.open().filter((c) => c.options.length), stake = open.reduce((a, c) => a + (c.options.find((o) => o.none)?.cost ?? 0), 0), plan = open.reduce((a, c) => a + ((c.chosen ?? c.options[0])?.cost ?? 0), 0), s = g.agents.settings, l = g.agents.ledger, now = l.level(s.ceiling);
  const c = chosen?.forecast && chosen.state !== "closed" ? chosen : open.find((x) => x.forecast), hour = Math.floor(g.t / 60), hit = useMemo(() => (c?.forecast ? blast(g.session.observe(), c.forecast.comp, c.forecast.mode) : null), [c?.id, c?.forecast?.comp, hour]);        // eslint-disable-line react-hooks/exhaustive-deps -- once an hour is enough
  const m = w.money, costs: [string, number][] = [["Lost output", m.lost], ["Late orders", m.late], ["Spares", m.parts + m.express], ["Work", m.labour], ["Other ways to produce", m.backup]];
  return (
    <>
      <Section title="At stake now">
        {stake > 0 ? <p className="text-body text-hmi-muted"><span className="cond num block text-[30px] font-semibold leading-9 text-hmi-text">{cash(g, stake)}</span>if nobody acts on what the agents found. The plans on the table cost {cash(g, plan)}.</p> : <p className="text-body text-hmi-muted">Nothing. No open case, every station behaves as usual.</p>}
      </Section>
      {hit && c?.forecast && <Section title={`If the ${low(g.plant.comps[c.forecast.comp].name)} broke this minute`} right={cash(g, hit.money)}>
        <ul className="space-y-1.5 text-body">{hit.stations.map((b) => { const max = 240; return <li key={b.station} className="grid grid-cols-[132px_1fr_74px] items-center gap-2"><span className="truncate text-hmi-muted">{g.plant.stations[b.station].name}</span><div className="h-2 bg-white/[.06]">{b.after !== null && <div className="h-full bg-alarm/80" style={{ marginLeft: `${Math.min(100, (b.after / max) * 100)}%` }} />}</div><span className="num text-right text-hmi-text">{b.after === null ? "goes on" : b.after < 2 ? "at once" : span(b.after)}</span></li>; })}</ul>
        <p className="mt-2 text-meta text-hmi-muted">Red: the station stands still, over the next four hours. {hit.orders.length ? `Late: ${hit.orders.map((o) => `${o.id} for ${o.customer} (${span(o.late)})`).join(", ")}.` : "No order would be late."}</p>
      </Section>}
      <Section title="Orders">
        <ul className="space-y-2.5 text-body">{w.orders.map((o, i) => { const from = i ? w.orders[i - 1].until : 0, f = Math.max(0, Math.min(1, (w.good - from) / (o.until - from))); return <li key={o.id}><div className="flex justify-between gap-3"><span className="truncate text-hmi-text">{o.id} <span className="text-hmi-muted">{o.customer}</span></span><span className={`shrink-0 ${o.late ? "text-alarm" : "text-hmi-muted"}`}>{o.done !== null ? (o.late ? `${span(o.late)} late` : "on time") : o.late ? "late" : `due ${when(g, o.due)}`}</span></div><div className="mt-1"><Meter value={f} label={`${o.id} progress`} color={o.late ? "var(--color-alarm)" : "#a0a8b5"} /></div></li>; })}</ul>
      </Section>
      <Section title="Spent on trouble so far" right={cash(g, w.spent())}>
        <table className="w-full text-body"><tbody>{costs.filter(([, v]) => v > 0.5).map(([k, v]) => <tr key={k}><td className="py-0.5 text-hmi-muted">{k}</td><td className="num py-0.5 text-right text-hmi-text">{cash(g, v)}</td></tr>)}</tbody></table>
        {w.spent() < 1 && <p className="text-body text-hmi-muted">Nothing yet.</p>}
      </Section>
      <Section title="How much risk is fine?">
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Risk">{RISK.map(([v, name, text]) => <button key={v} role="radio" aria-checked={s.risk === v} onClick={() => g.act({ do: "risk", value: v })} className={`rounded-[4px] border px-2 py-1.5 text-left ${s.risk === v ? "border-sel bg-sel/20" : "border-hmi-line hover:border-white/25"}`}><span className="cond block text-body font-medium text-hmi-text">{name}</span><span className="text-meta text-hmi-muted">{text}</span></button>)}</div>
        <p className="mt-1.5 text-meta text-hmi-dim">Chance that a part breaks before its planned swap.</p>
      </Section>
      <Section title="What the agents may do alone" right={`now: ${low(LEVELS[now].name)}`}>
        <ol className="space-y-1">{LEVELS.map((x, i) => <li key={x.name}><button role="radio" aria-checked={s.ceiling === i} onClick={() => g.act({ do: "ceiling", value: i as Level })} className={`flex w-full gap-2.5 rounded-[4px] border-l-2 px-2 py-1 text-left ${i === s.ceiling ? "border-sel bg-white/[.07]" : "border-transparent hover:bg-white/[.04]"}`}><span className={`cond w-[112px] shrink-0 text-body font-medium ${i <= now ? "text-hmi-text" : "text-hmi-dim"}`}>{x.name}</span><span className="text-meta leading-[18px] text-hmi-muted">{x.may}</span></button></li>)}</ol>
        <p className="mt-1.5 text-meta text-hmi-dim">You set the ceiling. Below it the agents climb by being right: two confirmed findings for "Prepare", five for "Act". They never lock out, restart or move a safety limit.</p>
      </Section>
      <Section title="Track record" right={l.rows.length ? `${l.right} of ${l.rows.length} confirmed` : ""}>
        {l.rows.length ? <ul className="space-y-1 text-body">{l.rows.map((r, i) => <li key={i} className="flex justify-between gap-3"><span className={r.right ? "text-hmi-text" : "text-warn"}>{r.name}</span><span className="shrink-0 text-hmi-muted">{r.right ? `confirmed by ${r.note}` : / not /.test(r.name) ? `${r.note} found another cause` : `${r.note} found nothing`}</span></li>)}</ul> : <p className="text-body text-hmi-muted">Empty. Trust starts at zero and grows with every finding that a technician confirms.</p>}
      </Section>
      <Section title="Uptime" right={pct(w.good / Math.max(1, w.plan))}><Meter value={w.good / Math.max(1, w.plan)} label="Output against plan" /><p className="mt-1 text-meta text-hmi-dim">{goods(w.good, g.plant.pack.product)} of {Math.round(w.plan).toLocaleString("en-US")} planned. {w.stopMin ? `The line stood still for ${span(w.stopMin)} outside planned stops.` : "No unplanned stop so far."}</p></Section>
    </>
  );
}
