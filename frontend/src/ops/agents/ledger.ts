// Learner: the memory of what technicians found. Every closed job says whether the agents were right. That moves the odds of
// the next diagnosis, corrects how fast parts wear in this plant, and decides how much the agents may do without asking.
// Trust is counted, not claimed. And a failure that no library knew gets its place here, under the name a person gave it.
import { MODES, type Measure, type Mode, type PartType } from "../library";

export interface Row { t: number; code: string; name: string; right: boolean; note: string }
export type Level = 0 | 1 | 2 | 3;
export const LEVELS: { name: string; may: string }[] = [
  { name: "Watch", may: "only show what they see" },
  { name: "Advise", may: "propose a plan, a person decides" },
  { name: "Prepare", may: "also order the spare part" },
  { name: "Act within limits", may: "also slow a machine down, which can be undone" },
];
/** A failure that this plant taught the agents. */
export interface Own extends Mode { type: PartType; from: string; unseen: Measure[] }        // unseen: nobody measured this where it was found, so nobody knows whether it changes
const PLANT = 0.4, MACHINE = 0.3;                        // ln: how far a plant may lie from the library as a whole, and one machine from its plant (assumptions)
export class Ledger {
  rows: Row[] = []; own: Own[] = [];
  /** ln of the life of parts here against the library, and its variance. */
  life = { m: 0, v: PLANT ** 2 };
  add(r: Row) { this.rows.unshift(r); }
  get right() { return this.rows.filter((r) => r.right).length; }
  /** Share of confirmed calls, careful while there are few (two imaginary calls, one right). */
  get trust() { return (this.right + 1) / (this.rows.length + 2); }
  /** Odds of a failure mode, from past findings. */
  weight(code: string) { let k = 1; for (const r of this.rows) if (r.code === code) k *= r.right ? 1.25 : 0.7; return Math.max(0.3, Math.min(3, k)); }
  /** What the record allows. The plant manager sets the ceiling. */
  level(ceiling: Level): Level {
    const n = this.rows.length, earned: Level = n >= 5 && this.trust >= 0.8 ? 3 : n >= 2 && this.trust >= 0.7 ? 2 : 1;
    return Math.min(ceiling, earned) as Level;
  }
  /** A worn part came out: how long would it have lasted, against the library (1: as expected)? One machine says little, five say something. */
  wore(ratio: number) { const n = MACHINE ** 2 + 0.2 ** 2, g = this.life.v / (this.life.v + n); this.life = { m: this.life.m + g * (Math.log(Math.max(0.1, Math.min(10, ratio))) - this.life.m), v: this.life.v * (1 - g) }; }
  /** What the forecaster should expect of the next part. */
  get pace() { return { factor: Math.exp(this.life.m), sd: Math.hypot(Math.sqrt(this.life.v), MACHINE) }; }
  /** A failure nobody had told the agents about. From now on they look for it at every part of this type. */
  learn(m: Omit<Own, "code">): Own {
    const own: Own = { ...m, code: `OWN-${this.own.length + 1}` };
    this.own.push(own); MODES[own.code] = own;
    return own;
  }
  /** After a restart: names and steps are looked up in one place. */
  remember() { for (const m of this.own) MODES[m.code] = m; }
}
