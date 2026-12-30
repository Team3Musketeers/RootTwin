// A language model at our own server, where there is one (roottwin/voice.py): it chooses which of the tested questions somebody means
// and puts the answers into words. It never calculates and never decides, and the server throws away what holds another number than
// the facts. Without it (the online demo, no credentials, no network) the page answers by itself, as always.
import { money, nameOf, type Case } from "./agents";
import { low } from "./library";
import type { Answer, Question } from "./ask";
import type { Shift } from "./game";
import { network } from "./shared";

export interface Turn { question: string; answer: string }
let known: Promise<boolean> | null = null;
/** Is a model there? Asked once, and only where our server is. */
export const hasVoice = () => (known ??= network().then(async (n) => { if (!n) return false; const r = await fetch("/voice"); return r.ok && !!((await r.json()) as { on: boolean }).on; }).catch(() => false));

async function post<T>(what: string, body: object, ms: number): Promise<T | null> {
  try { const r = await fetch(`/voice/${what}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }); return r.ok ? ((await r.json()) as T) : null; } catch { return null; }
}
/** What the agents know at this moment, one line each. All numbers come from their state. */
export function facts(g: Shift): string[] {
  const o = g.session.observe(), eur = (v: number) => money(Math.max(0, v), g.plant.pack.money.currency), at = (t: number) => o.cal.label(t), pc = (x: number) => `${Math.round(x * 100)} %`, open = g.agents.open(), w = g.session.world;
  const out = [`Plant: ${g.plant.pack.name}. It is ${at(g.t)}.${g.live ? "" : " This is a simulation."}${g.plant.pack.illustrative ? " Prices and names are invented." : ""}`, `Spent on trouble so far: ${eur(w.spent())}.`];
  if (!open.length) out.push(`No open case. The agents watch ${g.plant.signals.filter((s) => !s.virtual).length} signals and see nothing unusual.`);
  for (const c of [...open].sort((a, b) => worth(b) - worth(a)).slice(0, 4)) {
    const name = g.plant.stations[c.station].name, f = c.forecast, top = c.suspects[0], x = c.chosen ?? c.options.find((k) => !k.none), none = c.options.find((k) => k.none);
    out.push(`Case at the ${low(name)}, open since ${at(c.opened)}, state: ${c.state}.${top ? ` Cause: ${nameOf(o, top)}, ${pc(top.p)} sure.` : ""}${c.suspects[1] ? ` Second cause: ${nameOf(o, c.suspects[1])}, ${pc(c.suspects[1].p)}.` : ""}`);
    if (f) out.push(`${g.plant.comps[f.comp].name}: ${pc(f.d)} worn, likely to stop ${at(f.likely)}, between ${at(f.early)} and ${at(f.late)}.`);
    if (x) out.push(`${c.chosen ? "Approved plan" : "Best plan, waiting for a yes"}: ${x.label}${x.who ? `, by ${x.who.name}` : ""}, costs about ${eur(x.cost)}, ${pc(x.risk)} chance that it breaks first.`);
    if (none) out.push(`Doing nothing costs about ${eur(none.cost)}.`);
    if (c.ask) out.push(`The agents have a question for a person: ${c.ask.text}.`);
    for (const k of c.checks.filter((k) => !k.ok)) out.push(`Rule not met: ${k.rule}, ${k.why}.`);
  }
  for (const p of g.plant.pack.crew) out.push(`${p.name}: ${p.skills.join(" and ")}, ${p.shift.toLowerCase()} shift, ${w.isAway(p.id) ? "away" : o.cal.onDuty(p, g.t) ? "on duty now" : "not on duty now"}.`);
  for (const k of w.orders.filter((k) => k.done === null).slice(0, 3)) out.push(`Order ${k.id} for ${k.customer}: due ${at(k.due)}.`);
  return out;
}
const worth = (c: Case) => c.options.find((k) => k.none)?.cost ?? 0;
/** No more than the server takes: 80 lines, 12,000 characters. The first ones answer the question. */
const short = (lines: string[]) => { let left = 11_500; return lines.slice(0, 80).map((l) => l.slice(0, 600)).filter((l) => (left -= l.length) > 0); };
/** The answers of tested code as facts, with every row of their tables. */
export const told = (a: Answer) => [`${a.by}: ${a.text}`, ...a.rows.map(([k, v]) => `${k}: ${v}`), ...(a.from ? [`(${a.from})`] : [])];

/** Which tested questions are meant. Null: the model did not answer, the key words have to do. When they have understood it already, the model gets four seconds. */
export async function listen(question: string, before: Turn[], known: string[], understood: boolean): Promise<Question[] | null> {
  const r = await post<{ asks: { ask: Question["ask"]; value: number | null }[] | null }>("understand", { question, before, facts: short(known) }, understood ? 4000 : 20_000);
  return r?.asks ? r.asks.map(({ ask, value }) => complete(ask, value)) : null;
}
/** The model gives a kind of question and perhaps a number. The limits are the same as for a question that is typed. */
export function complete(ask: Question["ask"], value: number | null): Question {
  const v = value !== null && Number.isFinite(value) ? Math.abs(value) : null, within = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
  if (ask === "slower") return { ask, speed: within((v ?? 70) <= 1 ? (v ?? 0.7) : (v ?? 70) / 100, 0.5, 1) };
  if (ask === "late") return { ask, hours: within(v ?? 10, 1, 48) };
  if (ask === "wait") return { ask, hours: within(v ?? 24, 0.25, 48) };
  return { ask };
}
export const speak = (question: string, lang: string, before: Turn[], known: string[]) => post<{ text: string | null }>("say", { question, lang, before, facts: short(known) }, 40_000).then((r) => r?.text ?? null);
