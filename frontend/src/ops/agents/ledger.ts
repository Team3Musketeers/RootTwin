// Learner: the memory of what technicians found. Every closed job says whether the agents were right. That moves the odds
// of the next diagnosis, and it decides how much the agents may do without asking. Trust is counted, not claimed.
export interface Row { t: number; code: string; name: string; right: boolean; note: string }
export type Level = 0 | 1 | 2 | 3;
export const LEVELS: { name: string; may: string }[] = [
  { name: "Watch", may: "only show what they see" },
  { name: "Advise", may: "propose a plan, a person decides" },
  { name: "Prepare", may: "also order the spare part" },
  { name: "Act within limits", may: "also slow a machine down, which can be undone" },
];
export class Ledger {
  rows: Row[] = [];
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
}
