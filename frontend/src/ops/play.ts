// Two ways to play a shift, for the tests: a careful player and one who is not there. Not part of the app.
import { passes } from "./agents";
import { Game, LOCKOUT } from "./game";
import { complete, PACKS } from "./pack";
import { rounds } from "./policies";
import { SCENARIOS } from "./scenarios";
import { Session, type Scenario } from "./session";

const plants = Object.fromEntries(PACKS.map((p) => [p.id, complete(p)]));
const start = (sc: Scenario) => new Game(plants[sc.plant], sc);
const alone = (sc: Scenario) => { const s = new Session(plants[sc.plant], sc, false), p = rounds(sc.seed); s.run(1e6, () => p(s)); return s.world.spent(); };
/** A careful player: answers questions, approves what the Guard accepts, locks out in the right order, reports what is on the bench. */
export function careful(g: Game, every = 20) {
  while (!g.over) {
    g.jump(every);
    if (g.work) { for (let i = 0; i < LOCKOUT.length; i++) g.lock(i); g.swapped(); g.report(g.bench(), g.strange()?.name); }
    for (const c of g.agents.open()) {
      if (c.ask && g.hands()[0]) g.check(g.hands()[0].id, c.ask.comp, c.ask.tool, c.id);
      else if (c.suspects[0]?.kind === "sensor" && c.suspects[0].p > 0.75 && !c.ask && g.hands()[0]) g.setSensor(c, g.hands()[0].id);
      else if (c.state === "proposed" && c.options.length && passes(c.checks)) g.approve(c, c.options[0]);
    }
  }
  return g;
}
const absent = (g: Game) => { while (!g.over) { g.jump(); if (g.work) { g.skipLock(); g.swapped(); g.report(true); } } return g; };
/** Grades of both players in one scenario, against a good crew without agents. */
export function compare(id: string) { const sc = SCENARIOS.find((s) => s.id === id)!, cost = alone(sc); return { good: careful(start(sc)).score(cost), bad: absent(start(sc)).score(cost) }; }
