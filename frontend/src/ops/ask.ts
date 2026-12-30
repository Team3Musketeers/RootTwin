// Questions to the agents, answered from their state and from new runs of the twin. No language model: every number comes from
// tested code, every answer says which agent stands behind it, and a question that is not understood says so.
import { MEASURE, MODES, low } from "./library";
import { money, nameOf, type Agent, type Case, type Option } from "./agents";
import { stakes, type Suspect } from "./agents/diagnostician";
import { blast, type Bites } from "./agents/planner";
import { frozen, reach, type Belief, type Observation } from "./sensors";
import { recent } from "./agents/watcher";
import type { World } from "./world";
import type { Shift } from "./game";

export type Question =
  | { ask: "why" } | { ask: "cost" } | { ask: "sure" } | { ask: "left" } | { ask: "who" } | { ask: "blind" } | { ask: "wrong" } | { ask: "alone" } | { ask: "prices" } | { ask: "now" }
  | { ask: "job" } | { ask: "slower"; speed: number } | { ask: "late"; hours: number } | { ask: "ill" } | { ask: "wait"; hours: number };
export interface Answer { by: Agent | "Twin"; text: string; rows: [string, string][]; from: string; comp?: number }       // from: where the numbers come from
/** What makes sense to ask right now: chips above the box, one click each. */
export function chips(g: Shift, c: Case | undefined): { text: string; q: Question }[] {
  if (!c?.forecast || !c.options.length) return [{ text: "What can you not see?", q: { ask: "blind" } }, { text: "What did you do alone?", q: { ask: "alone" } }, { text: "Where do the prices come from?", q: { ask: "prices" } }];
  const part = low(g.plant.comps[c.forecast.comp].name), other = c.suspects[1]?.kind === "part" && c.suspects[1].comp !== c.suspects[0].comp ? low(g.plant.comps[c.suspects[1].comp].name) : null;
  return [{ text: other ? `Why the ${part}, not the ${other}?` : `Why the ${part}?`, q: { ask: "why" } }, { text: "What if you are wrong?", q: { ask: "wrong" } }, { text: "What if we wait a day?", q: { ask: "wait", hours: 24 } }, { text: "What if we run at 70 %?", q: { ask: "slower", speed: 0.7 } }, { text: "What if the spare is 10 hours late?", q: { ask: "late", hours: 10 } }, { text: "What if it breaks now?", q: { ask: "now" } }, { text: "Who can do it?", q: { ask: "who" } }];
}
const WORDS: [Question["ask"], RegExp][] = [
  ["sure", /\b(sure|certain|confident|sûrs?|certains?)\b/], ["job", /(how long|how much time|combien de temps).*(repair|swap|work|job|replac|chang|répar|rempla|travail)|(repair|swap|job|réparation).*(take|last|dure|prend)|how long (does|will|would) (it|this|that) take/],
  ["why", /what('s| is| was) (wrong|the (matter|problem|cause|fault|failure|reason))|quel(le)?s? (est|sont) (le |la |les )?(cause|panne|problème|raison|défaut)|(ne va pas|cloche)|seen (this|it) before|déjà vu/],
  ["prices", /where.*(price|cost|euro)|(price|cost).*come from|d'où.*(prix|co[uû]t|chiffre)|(prix|co[uû]ts?).*(vien)/],
  ["wrong", /wrong|mistak|false|tromp|erreur|faux/], ["late", /(spare|supplier|part|delivery|piece|pièce|fourniss|livrais).*(late|delay|retard)|(late|delay|retard).*(spare|supplier|part|piece|pièce|fourniss)/], ["slower", /slow|speed|\b(run|at|à)\b.*\d+ ?%|ralent|vitesse/], ["ill", /\bill\b|sick|\baway\b|absent|malade/],
  ["now", /\b(break|fail|stop)\w*\b.*\bnow\b|\bnow\b.*\b(break|fail)|casse.*maintenant|maintenant.*(casse|panne)/], ["left", /(how (many|much)|combien d).*(left|before|until|avant|reste)|dans combien/], ["cost", /(do|doing) nothing|rien faire|(fai\w*|fass\w*) rien|ignor/],
  ["wait", /wait|later|tomorrow|day|attend|demain|plus tard|jour/], ["who", /\bwho\b|\bqui\b|person|technician/], ["cost", /how much|\bcosts?\b|co[uû]t|combien|\brisk|risque|\borders?\b|deliver|commande|livr|client|customer|worth/], ["left", /how long|time left|when.*(stop|break|fail)|combien de temps|quand/], ["sure", /sure|certain|confiden|probab|s[uû]r/],
  ["blind", /not see|cannot see|blind|miss|sensor|voir|capteur/], ["alone", /alone|without asking|yourself|seul/], ["prices", /price|euro|money|cost come|prix|argent/], ["why", /why|because|reason|unknown|\bknown\b|seen before|pourquoi|raison|inconnu|connu/],
];
/** Free text: English or French key words, numbers taken from the text. Null = not understood. */
export function understand(text: string): Question | null {
  const t = text.toLowerCase(), hit = WORDS.find(([, re]) => re.test(t))?.[0], n = Number(/(\d+(?:[.,]\d+)?)/.exec(t)?.[1]?.replace(",", ".") ?? NaN), hours = Number.isNaN(n) ? NaN : /day|jour/.test(t) ? n * 24 : /\d ?min/.test(t) ? n / 60 : n;
  if (!hit) return null;
  if (hit === "slower") return { ask: "slower", speed: Math.max(0.5, Math.min(1, (Number.isNaN(n) ? 70 : n) / 100)) };
  if (hit === "late") return { ask: "late", hours: Math.max(1, Math.min(48, Number.isNaN(hours) ? 10 : hours)) };
  if (hit === "wait") return { ask: "wait", hours: Math.max(0.25, Math.min(48, Number.isNaN(hours) ? 24 : hours)) };
  return { ask: hit } as Question;
}

interface Trial { cost: number; risk: number; late: number }
/** One plan in copies of the plant in which something else has changed. The same change happens to the healthy plant it is compared with. */
function* trial(o: Observation, c: Case, others: Belief[], x: Pick<Option, "start" | "speed" | "who" | "buy" | "backup">, change: (w: World) => void, runs = 24): Bites<Trial> {
  const f = c.forecast!, part = o.plant.comps[f.comp].spare, st = o.plant.comps[f.comp].station, until = Math.min(o.t + 3600, f.late + 840); let cost = 0, broke = 0, late = 0, base: number | null = null;
  for (let i = 0; i < runs; i++) {
    if (base === null || others.length) { const h = o.fork(others, 1000 + (others.length ? i : 0) * 7919); change(h); base = h.run(until).spent(); }
    const w = o.fork([...others, f.samples[(i * 37) % f.samples.length]], 1000 + i * 7919); change(w);
    for (const j of w.jobs) if (j.comp === f.comp && j.state === "planned") j.state = "cancelled";
    if ((x.buy === "normal" || x.buy === "express") && w.partAt(part) === Infinity) w.buy(part, x.buy === "express");
    w.schedule(f.comp, f.mode, x.start, x.who?.id ?? null); w.setSpeed(st, x.speed); w.setBackup(st, x.backup);
    w.run(Math.min(x.start, until)); if (w.jobs.some((j) => j.comp === f.comp && j.kind === "breakdown")) broke++;
    w.setSpeed(st, 1); w.run(until); cost += w.spent() - base; late += w.orders.reduce((a, k) => a + k.late, 0);
    if (i % 4 === 3) yield;
  }
  return { cost: Math.max(0, cost / runs), risk: broke / runs, late: late / runs };
}
/** The signal that speaks most clearly for `a` and against `b`: seen, expected with a, expected with b (relative change). */
export function decisive(o: Observation, a: Suspect, b: Suspect) {
  const e = (s: Suspect, j: number) => (s.kind === "part" ? (MODES[s.mode].gain[o.plant.signals[j].measure] ?? 0) * reach(o.plant, j, s.comp) * s.d : s.kind === "sensor" && s.signal === j ? recent(o, j) - o.mean[j] : 0);
  return o.plant.signals.map((s, j) => ({ j, s })).filter(({ s }) => s.station === o.plant.comps[a.comp].station).map(({ j }) => { const y = recent(o, j) - o.mean[j], sd = o.sd[j] / 2.2 + 0.002; return { j, y, a: e(a, j), b: e(b, j), says: ((y - e(b, j)) ** 2 - (y - e(a, j)) ** 2) / (2 * sd * sd) }; }).sort((p, q) => q.says - p.says);
}
const pc = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0)} %`, hours = (m: number) => (m < 90 ? `${Math.round(m)} min` : `${Math.round(m / 60)} h`);

/** Works in small bites, so that the page goes on. */
export function* answer(g: Shift, c: Case | undefined, q: Question): Bites<Answer> {
  const o = frozen(g.session.observe(), g.session.world), eur = (v: number) => money(v, g.plant.pack.money.currency), cal = o.cal, open = c && c.state !== "closed" ? c : undefined, f = open?.forecast, x = open?.chosen ?? open?.options[0], twin = `24 futures tried just now, ${g.live ? "in the twin of this plant" : "in this simulation"}`;
  if (q.ask === "prices") { const m = g.plant.pack.money; return { by: "Planner", text: g.plant.pack.illustrative ? "Invented for this demonstration. They stand in the plant file and a company replaces them by its own." : "From the plant file of the company.", rows: [[`Lost per missing ${g.plant.pack.product}`, eur(m.marginPerUnit)], ["One hour of a stopped line", eur(o.rate * 60 * m.marginPerUnit)], ["One hour of work", eur(m.labourPerHour)]], from: "plant pack" }; }
  if (q.ask === "alone") { const d = g.agents.log.filter((k) => /without asking|Asked the controller/.test(k.text)); return { by: "Planner", text: d.length ? "These things, and each can be taken back." : "Nothing. So far a person said yes to everything.", rows: d.map((k) => [cal.label(k.t), k.text]), from: "log of the agents" }; }
  if (q.ask === "blind") { const b = g.plant.comps.filter((k) => k.coverage === "rounds"), v = g.plant.comps.filter((k) => k.coverage === "virtual"); return { by: "Watcher", text: b.length ? `${b.length} part${b.length > 1 ? "s" : ""} without any signal near ${b.length > 1 ? "them" : "it"}: there we are as blind as everybody. ${v.length} more we only see from a distance, by the cycle time or the motor current.` : `Every part has at least one signal near it. ${v.length} we only see from a distance.`, rows: b.map((k) => [k.name, g.plant.stations[k.station].name]), from: "plant pack and component library" }; }
  if (!open || !f || !x) return { by: "Watcher", text: "There is no open case with a forecast. Ask again when the agents have noticed something.", rows: [], from: "" };
  const part = o.plant.comps[f.comp], others = g.agents.open().filter((k) => k !== open && k.forecast).map((k) => ({ comp: k.forecast!.comp, mode: k.forecast!.mode, d: k.forecast!.d, k: k.forecast!.k }));
  const job = g.session.world.jobs.find((j) => j.comp === f.comp && /ing$/.test(j.state)), m = MODES[f.mode];
  // somebody is at the machine: what would happen with another plan is no question any more, and the twin would try it on a machine that is taken apart
  if (job && ["slower", "wait", "late", "ill", "now", "who"].includes(q.ask)) return { by: "Planner", comp: f.comp, text: `The work has begun: ${g.session.name(job.who ?? "")} is at the ${low(o.plant.stations[part.station].name)}. ${q.ask === "who" ? "" : "Another plan does not help now."}`.trim(), rows: [["Work left", job.state === "working" ? `about ${Math.max(1, Math.round(job.left))} min, then lock off and test` : `about ${job.minutes} min of work`]], from: "work order" };
  switch (q.ask) {
    case "job": return { by: "Planner", comp: f.comp, text: `${m.minutes} minutes of work and 14 to lock, test and release. ${x.stop ? `In the ${low(x.stop)} it costs no output.` : `The ${low(o.plant.stations[part.station].name)} stands still meanwhile.`}`, rows: m.steps.map((s, i): [string, string] => [`${i + 1}`, s]), from: g.plant.pack.illustrative ? "library, assumed times" : "library, corrected by what people report" };
    case "why": {
      // the causes were weighed some time ago: what they lead us to expect is worked out for the wear of now
      const k = f.comp === open.suspects[0].comp ? f.d / Math.max(0.005, open.suspects[0].d) : 1, grown = <T extends Suspect | undefined>(s: T): T => (s ? { ...s, d: Math.min(1, s.d * k) } : s);
      const a = grown(open.suspects[0]), b = grown(open.suspects.find((s) => s.kind === "part" && s.comp !== a.comp) ?? open.suspects[1]), list = b ? decisive(o, a, b).filter((k) => k.says > 0.1).slice(0, 3) : [], first = list[0];
      return { by: "Diagnostician", comp: a.comp, text: `${Math.round(a.p * 100)} % ${nameOf(o, a)}${b ? `, ${Math.round(b.p * 100)} % ${nameOf(o, b)}` : ""}. ${first ? `${MEASURE[o.plant.signals[first.j].measure].name} decides: it changed by ${pc(first.y)}. With the first cause we expect ${pc(first.a)}, with the second ${pc(first.b)}.` : ""}${open.tests.some((t) => t.positive && t.comp === a.comp) ? " And a person measured it on the machine." : ""}`, rows: list.map((k) => [o.plant.signals[k.j].tag, `${pc(k.y)}, expected ${pc(k.a)} or ${pc(k.b)}`]), from: "readings of the last half hour, component library" };
    }
    case "cost": {
      const none = open.options.find((k) => k.none), list = open.options.filter((k) => !k.none).slice(0, 5), first = (k: Option) => `${eur(k.cost)}, ${Math.round(k.risk * 100)} % breaks first`;
      return { by: "Planner", comp: f.comp, text: `${open.chosen ? "The approved plan" : "The best plan"} costs about ${eur(x.cost)}, with a risk of ${Math.round(x.risk * 100)} % that it breaks first.${none ? ` Doing nothing costs about ${eur(none.cost)}.` : ""} ${x.late < 5 ? "No order would be late." : `Orders would be about ${hours(x.late)} late.`}`, rows: [...list.map((k): [string, string] => [k.label, first(k)]), ...(none ? [[none.label, eur(none.cost)] as [string, string]] : [])], from: `${x.runs} futures of each plan` };
    }
    case "sure": { const l = g.agents.ledger; return { by: "Diagnostician", text: `${Math.round(open.suspects[0].p * 100)} % for ${nameOf(o, open.suspects[0])}. ${open.tests.length ? `${open.tests.length} check by hand${open.tests.length > 1 ? "s" : ""} so far.` : "Nobody has checked it by hand yet."} Record: ${l.right} of ${l.rows.length} calls confirmed.`, rows: open.suspects.slice(0, 3).map((s) => [nameOf(o, s), `${Math.round(s.p * 100)} %`]), from: "Bayes over the signals of the station" }; }
    case "left": return { by: "Forecaster", comp: f.comp, text: `Likely until ${cal.label(f.likely)}. One time in ten it stops before ${cal.label(f.early)}, one time in ten it lasts longer than ${cal.label(f.late)}.`, rows: [["Worn now", `${Math.round(f.d * 100)} %`], ["Likely", hours(f.likely - o.t)], ["Range", `${hours(f.early - o.t)} to ${hours(f.late - o.t)}`]], from: `${f.points} readings` };
    case "who": { const skill = MODES[f.mode].skill, people = o.people(skill, x.start); return { by: "Planner", text: people.length ? `${people[0].name} at ${cal.label(x.start)}. It needs ${skill} skills and the right to lock out.` : `Nobody with ${skill} skills is free at ${cal.label(x.start)}.`, rows: g.plant.pack.crew.map((p) => [p.name, `${p.skills.join(" and ")}, ${p.shift.toLowerCase()}${p.authorised ? "" : ", may not lock out"}`]), from: "crew in the plant pack" }; }
    case "wrong": { const s = stakes(o, f.comp, f.mode), none = open.options.find((k) => k.none)?.cost ?? s.crash, needless = Math.max(1, x.cost), even = needless / Math.max(needless, none); return { by: "Guard", text: `Then we have swapped a good part for about ${eur(needless)}. Doing nothing costs about ${eur(none)} if we are right. The swap pays as soon as we are right in ${Math.max(1, Math.ceil(even * 100))} of 100 cases. We are ${Math.round(open.suspects[0].p * 100)} % sure.`, rows: [["Swap for nothing", eur(needless)], ["Breakdown", eur(none)]], from: "plan and price of doing nothing" }; }
    case "now": { const b = blast(o, f.comp, f.mode); return { by: "Twin", comp: f.comp, text: `The ${low(o.plant.stations[part.station].name)} stops at once${b.stations.some((k) => k.station !== part.station && k.after !== null) ? `, the ${low(o.plant.stations[[...b.stations].filter((k) => k.station !== part.station && k.after !== null).sort((p, r) => p.after! - r.after!)[0].station].name)} ${hours([...b.stations].filter((k) => k.station !== part.station && k.after !== null).sort((p, r) => p.after! - r.after!)[0].after!)} later` : ""}. It would cost about ${eur(b.money)}${b.orders.length ? ` and ${b.orders.map((k) => k.id).join(", ")} would be late` : ", no order would be late"}.`, rows: b.stations.map((k) => [o.plant.stations[k.station].name, k.after === null ? "goes on" : k.after < 2 ? "at once" : `after ${hours(k.after)}`]), from: "one run of the twin" }; }
    default: {
      const same = yield* trial(o, open, others, x, () => undefined);
      let alt = { ...x }, change: (w: World) => void = () => undefined, head = "";
      if (q.ask === "slower") { alt = { ...x, speed: q.speed }; head = `${Math.round(q.speed * 100)} % speed until the swap`; }
      if (q.ask === "wait") { const at = Math.max(o.t + q.hours * 60, x.start + q.hours * 60), s = cal.nextStop(at); alt = { ...x, start: s && s.at - at < 240 ? s.at : at }; head = `The swap ${cal.label(alt.start)} instead of ${cal.label(x.start)}`; }
      if (q.ask === "late") { change = (w) => { w.supplierDelay += q.hours; for (const d of w.deliveries) d.at += q.hours * 60; }; head = `The supplier ${q.hours} h behind`; }
      if (q.ask === "ill") { const who = x.who; if (!who) return { by: "Planner", text: "Nobody has the job yet.", rows: [], from: "" }; change = (w) => { w.away.set(who.id, [o.t, o.t + 2880]); }; head = `${who.name} away for two days`; }
      const other = yield* trial(o, open, others, alt, change), more = other.cost - same.cost, r = (k: Trial) => `${eur(k.cost)}, ${k.risk ? `${Math.round(k.risk * 24)} of 24 futures` : "none of 24 futures"} break${k.risk && Math.round(k.risk * 24) === 1 ? "s" : ""} first`;
      return { by: "Twin", comp: f.comp, text: `${head}: ${Math.abs(more) < Math.max(100, same.cost * 0.1) ? "about the same" : more > 0 ? `${eur(more)} more` : `${eur(-more)} less`}. ${other.risk > g.agents.settings.risk ? `That is more risk than you allow (${Math.round(g.agents.settings.risk * 100)} %).` : ""}`.trim(), rows: [["The plan as it is", r(same)], [head, r(other)]], from: twin };
    }
  }
}
