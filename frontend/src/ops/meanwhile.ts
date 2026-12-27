// The same shift without agents, beside the one on the screen: same faults, same people, same shelves, same clock, a good crew
// that goes on two rounds a shift. It costs a few hundredths of a millisecond a minute. No React and no graphics here.
import { MODES, low } from "./library";
import type { Plant } from "./pack";
import { rounds, type Policy } from "./policies";
import { Session, type Scenario } from "./session";

export class Meanwhile {
  readonly s: Session; private readonly policy: Policy; private jobs = new Map<number, string>(); private last = "Nobody has noticed anything";
  constructor(plant: Plant, sc: Scenario) { this.s = new Session(plant, sc, false); this.policy = rounds(sc.seed); }
  get cost() { return this.s.world.spent(); }
  get stopped() { return this.s.world.down.some((c) => c >= 0); }
  /** Goes on until minute `t`, at most for `ms`. */
  follow(t: number, ms = 4) {
    const until = performance.now() + ms, { s } = this;
    while (s.t < t && !s.over && performance.now() < until) { s.step(); this.policy(s); this.look(); }
  }
  private look() {
    const { s } = this, w = s.world, { comps, stations } = s.plant;
    for (const j of w.jobs) {
      const was = this.jobs.get(j.id);
      if (was === j.state) continue;
      this.jobs.set(j.id, j.state);
      const c = comps[j.comp];
      if (was === undefined && j.kind === "breakdown") this.last = `The ${low(c.name)} failed, the ${low(stations[c.station].name)} stands still`;
      else if (was === undefined) this.last = `${w.cal.label(s.t)}: a person on a round notices ${MODES[j.mode].sense} at the ${low(c.name)}`;
      else if (j.state === "done") this.last = `${w.cal.label(s.t)}: new ${low(c.name)}, the line runs again`;
    }
  }
  /** What is going on over there, in one sentence. */
  get status(): string {
    const w = this.s.world, i = w.down.findIndex((c) => c >= 0);
    if (i < 0) return this.last;
    const c = this.s.plant.comps[w.down[i]], j = w.jobs.find((x) => x.comp === w.down[i] && x.state !== "done" && x.state !== "cancelled"), at = j ? w.partAt(c.spare, j) : Infinity;
    return `The ${low(this.s.plant.stations[i].name)} stands still: ${j && j.state !== "planned" ? `${this.s.name(j.who ?? "")} repairs the ${low(c.name)}` : at > w.t ? `the ${low(c.name)} failed, the spare comes ${at < Infinity ? w.cal.label(at) : "never"}` : `the ${low(c.name)} failed, nobody is free`}`;
  }
}
