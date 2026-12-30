// Diagnostician: which part, or is it only the sensor? It compares the pattern of all signals of a station with what every
// failure mode of the component library would do to them (Bayes: how often a mode happens x how well it explains the
// readings). When two causes stay close it does not guess: it names the one quick check that is worth the most money. And
// when no cause it knows explains what the signals do, it says so and asks a person to look, instead of naming the least bad.
import { LIBRARY, mayUse, MEASURE, MODES, TOOL, type Tool, low } from "../library";
import { reach, type Observation } from "../sensors";
import type { Ledger, Own } from "./ledger";
import { level } from "./watcher";

export interface Suspect { kind: "part" | "sensor" | "none" | "unknown"; comp: number; mode: string; signal: number; p: number; d: number }      // d: damage that fits best
export interface Test { comp: number; tool: Tool; positive: boolean; t: number }
/** `open`: no choice between two causes, a person has to say what it is. */
export interface Question { comp: number; tool: Tool; worth: number; minutes: number; text: string; between: [string, string]; open?: boolean }

const GRID = Array.from({ length: 22 }, (_, i) => 0.03 * (1 / 0.03) ** (i / 21));      // damage levels tried, 3 % to 100 %
const ERRORS = Array.from({ length: 22 }, (_, i) => 0.008 * (0.6 / 0.008) ** (i / 21));       // sensor errors tried, 1 % to 60 %
const MODEL_ERROR = 0.22;                                // real machines differ from the library by about this much
const SURE = 0.93, FALSE = 0.05;                         // how often a check is right / wrong (assumption); early damage hides better
const STRANGE = 0.07, ANYWHERE = 0.35;                   // odds of a cause that is not in the library, and how far it may move a signal (ln)
const SECOND = 0.1;                                      // how readily a signal is put down to a second fault at the same station, once a person has found the first one (assumption)
const gauss = (x: number, s: number) => Math.exp(-0.5 * (x / s) ** 2) / s;

/** A signal of which nothing is known: it may have stayed quiet or moved anywhere. */
const anywhere = (x: { y: number; s: number }) => 0.5 * (gauss(x.y, x.s) + gauss(x.y, Math.hypot(x.s, ANYWHERE)));

export function diagnose(o: Observation, station: number, tests: Test[], ledger?: Ledger): Suspect[] {
  const { plant } = o, signals = plant.signals.map((_, j) => j).filter((j) => plant.signals[j].station === station);
  const seen = signals.map((j) => ({ j, ...level(o, j) }));
  const list: Suspect[] = [], comps = plant.stations[station].comps, total = comps.reduce((a, c) => a + LIBRARY[plant.comps[c].type].rate, 0);
  const asked = (s: Guess) => tests.reduce((k, t) => k * likely(s, t.comp, t.tool, t.positive), 1);
  for (const c of comps) for (const m of [...LIBRARY[plant.comps[c].type].modes, ...(ledger?.own ?? []).filter((x) => x.type === plant.comps[c].type)]) {
    const g = seen.map((x) => (m.gain[plant.signals[x.j].measure] ?? 0) * reach(plant, x.j, c)), open = seen.map((x) => !!(m as Partial<Own>).unseen?.includes(plant.signals[x.j].measure));
    // Two parts of one station can fail at the same time, and then no single cause explains every signal. What a person has found
    // stays the cause, and what it does not explain may belong to something else: that shows by itself when this part is new.
    const found = tests.some((t) => t.positive && t.comp === c && t.tool === m.tool);
    let sum = 0, best = 0, d = 0;
    for (const D of GRID) {
      let l = 1;
      for (let i = 0; i < seen.length; i++) { if (open[i]) { l *= anywhere(seen[i]); continue; } const e = Math.log(Math.max(0.05, 1 + g[i] * D)); const fit = gauss(seen[i].y - e, Math.hypot(seen[i].s, MODEL_ERROR * e)); l *= found ? fit + SECOND * anywhere(seen[i]) : fit; }
      sum += l / GRID.length; if (l > best) { best = l; d = D; }
    }
    const s = { kind: "part" as const, comp: c, mode: m.code };
    list.push({ ...s, signal: -1, d, p: 0.8 * (LIBRARY[plant.comps[c].type].rate / total) * m.share * (ledger?.weight(m.code) ?? 1) * sum * asked({ ...s, d }) });
  }
  const quiet = seen.map((x) => gauss(x.y, x.s)), all = quiet.reduce((a, b) => a * b, 1);
  seen.forEach((x, i) => {                                // one signal wanders alone, up or down, the others are quiet: the sensor itself
    const alone = ERRORS.reduce((a, e) => a + 0.5 * (gauss(x.y - e, Math.hypot(x.s, 0.1 * e)) + gauss(x.y + e, Math.hypot(x.s, 0.1 * e))), 0) / ERRORS.length;
    const s = { kind: "sensor" as const, comp: plant.signals[x.j].component ?? comps[0], mode: "", d: 0 };
    const rest = quiet.reduce((a, b, k) => (k === i ? a : a * b), 1);
    list.push({ ...s, signal: x.j, p: (0.17 / seen.length) * rest * alone * (ledger?.weight("SENSOR") ?? 1) * asked(s) });
  });
  list.push({ kind: "none", comp: comps[0], mode: "", signal: -1, d: 0, p: 0.03 * all * asked({ kind: "none", comp: -1, mode: "", d: 0 }) });
  // something the library does not know
  list.push({ kind: "unknown", comp: comps[0], mode: "", signal: -1, d: 0, p: STRANGE * seen.reduce((a, x) => a * anywhere(x), 1) * asked({ kind: "unknown", comp: -1, mode: "", d: 0 }) });
  const sum = list.reduce((a, s) => a + s.p, 0) || 1;
  for (const s of list) s.p /= sum;
  return list.sort((a, b) => b.p - a.p);
}
type Guess = Pick<Suspect, "kind" | "comp" | "mode" | "d">;
/** Chance of this answer if the suspect were guilty. */
function likely(s: Guess, comp: number, tool: Tool, positive: boolean) {
  const hit = s.kind === "part" && s.comp === comp, clear = Math.max(0, Math.min(1, (s.d - 0.04) / 0.08)), yes = hit ? (MODES[s.mode].tool === tool ? 0.45 + (SURE - 0.45) * clear : 0.05 + 0.25 * clear) : FALSE;
  return positive ? yes : 1 - yes;
}

/** Money at stake: a planned swap, and a breakdown (repair time plus the wait for an express spare). */
export function stakes(o: Observation, comp: number, mode: string) {
  const c = o.plant.comps[comp], m = MODES[mode], s = o.plant.spares[c.spare], { labourPerHour, marginPerUnit } = o.plant.pack.money, st = o.plant.stations[c.station];
  const covered = st.units > st.need ? 1 : st.backup ? st.backup.rate : 0, perMin = o.rate * marginPerUnit * (1 - covered);
  const wait = o.stock(c.spare) > 0 ? 0 : s.expressHours * 60;
  return { swap: s.price + ((m.minutes + 14) / 60) * labourPerHour, crash: s.price * 1.8 + (wait ? s.expressFee : 0) + (m.minutes * 1.7 + 14 + wait) * perMin };
}
export const nameOf = (o: Observation, s: Suspect) => (s.kind === "part" ? `${o.plant.comps[s.comp].name}: ${low(MODES[s.mode].name)}` : s.kind === "sensor" ? `sensor ${o.plant.signals[s.signal].tag}` : s.kind === "unknown" ? "a pattern that is not in the library" : "nothing wrong");

/** The one question: the check whose answer changes the cheapest decision the most (value of information). `must`: a
 *  single signal speaks, so the best suspect is checked by hand even if the numbers would not ask for it. */
export function bestQuestion(o: Observation, list: Suspect[], tests: Test[], must = false): Question | null {
  const top = list.slice(0, 6), worst = Math.max(0, ...top.filter((s) => s.kind === "part").map((s) => stakes(o, s.comp, s.mode).crash));       // nobody knows what a stranger does: count with the worst
  const cost = top.map((s) => (s.kind === "part" ? stakes(o, s.comp, s.mode) : s.kind === "unknown" ? { swap: 60, crash: worst } : { swap: 40, crash: 0 }));
  // choices: act on one suspect, or do nothing. Acting on the wrong one leaves the real fault in place.
  const cheapest = (p: number[]) => Math.min(p.reduce((a, x, h) => a + x * cost[h].crash, 0), ...top.map((_, a) => cost[a].swap + p.reduce((sum, x, h) => (h === a ? sum : sum + x * cost[h].crash), 0)));
  const now = cheapest(top.map((s) => s.p));
  // first what somebody who is there may do. Then what has to wait for an electrician
  const found: { best: Question | null; any: Question | null }[] = [{ best: null, any: null }, { best: null, any: null }];
  for (const s of top) {
    if (s.kind === "none" || s.kind === "unknown" || s.p < 0.04) continue;
    const tool: Tool = s.kind === "part" ? MODES[s.mode].tool : MEASURE_TOOL[o.plant.signals[s.signal].measure] ?? "pen", comp = s.comp;
    if (tests.some((t) => t.comp === comp && t.tool === tool)) continue;
    let after = 0;
    for (const positive of [true, false]) {
      const joint = top.map((h) => h.p * likely(h, comp, tool, positive)), p = joint.reduce((a, x) => a + x, 0);
      if (p > 1e-9) after += p * cheapest(joint.map((x) => x / p));
    }
    const minutes = TOOL[tool].minutes + 5, worth = now - after - (minutes / 60) * o.plant.pack.money.labourPerHour;      // 5: the walk
    const other = top.find((h) => h !== s && h.p > 0.02 && h.kind !== "none") ?? s, q = { comp, tool, worth: Math.max(0, worth), minutes, text: `${TOOL[tool].asks} ${low(o.plant.comps[comp].name)}`, between: [nameOf(o, s), other === s ? "a sensor that lies" : nameOf(o, other)] as [string, string] };
    const f = found[able(o, tool) ? 0 : 1]; f.any ??= q;
    if (worth > (f.best?.worth ?? 25)) f.best = q;
  }
  return found[0].best ?? (must ? found[0].any : null) ?? found[1].best ?? (must ? found[1].any : null);
}
/** Is somebody on duty who may do this check? At night, when nobody is there at all, every question waits alike. */
export function able(o: Observation, tool: Tool) { const there = o.plant.pack.crew.filter((p) => o.cal.onDuty(p, o.t)); return !there.length || there.some((p) => mayUse(p, tool)); }
/** It jumped and does not grow: wear does not do that, people do. */
export function changeQuestion(o: Observation, station: number): Question {
  const st = o.plant.stations[station];
  return { comp: st.comps[0], tool: "look", worth: 0, minutes: 20, open: true, text: `Ask at the ${low(st.name)}: has somebody changed the load, a setting or the material?`, between: ["a new normal", "wear that rests"] };
}
/** Nothing known fits: somebody who knows the machine has to look, where the signals speak loudest. */
export function openQuestion(o: Observation, station: number): Question {
  const st = o.plant.stations[station], loud = o.plant.signals.map((s, j) => ({ s, z: s.station === station ? Math.abs(level(o, j).y) / o.sd[j] : -1 })).sort((a, b) => b.z - a.z), at = loud.find((x) => x.z >= 0 && x.s.component !== null)?.s.component ?? st.comps[0];
  return { comp: at, tool: "look", worth: 0, minutes: 20, open: true, text: `Look at the ${low(st.name)} and say what is different`, between: ["a failure nobody told the agents about", "a change that is no failure"] };
}
const MEASURE_TOOL: Partial<Record<keyof typeof MEASURE, Tool>> = { vibration: "pen", temperature: "camera", current: "meter", cycle: "watch", particles: "oil", pressure: "look", flow: "look" };
