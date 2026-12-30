// Guard: the agent that says no. It did not make the plan and cannot be talked round: seven plain rules, each with its
// answer. A plan that fails one is shown with the reason and cannot be approved by the autopilot. Language models tend to
// report success too early (see the research brief), so nothing here depends on what another agent says about itself.
import { MODES, low } from "../library";
import type { Observation } from "../sensors";
import type { Suspect, Test } from "./diagnostician";
import type { Forecast } from "./forecaster";
import type { Option } from "./planner";
import type { Drift } from "./watcher";

/** `ask`: not met, but a person may accept it with open eyes. */
export interface Check { rule: string; ok: boolean; why: string; ask?: boolean }
const CONFIDENT = 0.75;
/** From this chance on, a change counts as a jump that stays: a person is asked before anybody touches a part. */
export const STILL = 0.6;
const GROWN = 180;
/** Has the change grown since it began? Three hours are needed to say so, days where parts last for weeks. Until then only a check by hand is evidence. */
export const grows = (age: number, f: Forecast | null | undefined, life: number) => age >= GROWN * life && (f?.steady ?? 1) < 0.3;

export function review(o: Observation, x: Option, top: Suspect, drifts: Drift[], tests: Test[], plannedAt: number, limit: number, f?: Forecast | null): Check[] {
  const m = MODES[top.mode], c = o.plant.comps[top.comp], out: Check[] = [], say = (rule: string, ok: boolean, why: string, ask = false) => out.push({ rule, ok, why, ask: ask && !ok });
  const age = drifts.length ? o.t - Math.min(...drifts.map((d) => d.since)) : 0, proven = tests.some((t) => t.comp === top.comp && t.positive), signs = drifts.length;
  say("Evidence", proven || (signs >= 2 && grows(age, f, o.plant.life)), !proven && signs >= 2 && !grows(age, f, o.plant.life) ? (age < GROWN * o.plant.life ? "wear grows, and it is too early to see that: a person must check" : "the signals jumped once and have hardly grown since: a person must check") : proven ? "a person measured it on the machine" : signs < 2 ? "one signal alone can lie: a person must check" : `${signs} signals drift since ${Math.round(age)} minutes`);
  say("Cause", top.p >= CONFIDENT || (proven && top.p >= 0.5), `${Math.round(top.p * 100)} % sure${proven ? ", confirmed by hand" : top.p >= CONFIDENT ? "" : ": check first"}`);
  say("Spare part", x.buy === "stock" || x.eta <= x.start, x.buy === "stock" ? "on the shelf" : `here ${o.cal.label(x.eta)}, before the work starts`);
  const p = x.who && o.plant.pack.crew.find((k) => k.id === x.who!.id);
  say("Person", !!p && p.authorised && p.skills.includes(m.skill), p ? `${p.name}: ${m.skill}, may lock out${x.who!.duty ? "" : ", called in"}` : `nobody with ${m.skill} skills is free`);
  say("Lockout", m.steps.length > 0, `${8 + 6} minutes for lock, test and release are in the plan`);
  const near = x.risk > limit && Math.round(x.risk * 100) === Math.round(limit * 100) ? 1 : 0;                // 8.4 against 8 must not read as 8 against 8
  say("Risk", x.risk <= limit, `${(x.risk * 100).toFixed(near)} % chance that the ${low(c.name)} breaks first, the limit is ${Math.round(limit * 100)} %${x.risk > limit ? ". No other plan is better: your decision" : ""}`, true);
  say("Proof", x.runs >= 20 && o.t - plannedAt <= 200, `${x.runs} futures tried ${Math.round(o.t - plannedAt)} minutes ago`);
  return out;
}
export const passes = (c: Check[]) => c.every((x) => x.ok || x.ask);
/** Nothing at all speaks against it. */
export const spotless = (c: Check[]) => c.every((x) => x.ok);
