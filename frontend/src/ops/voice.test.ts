import { expect, it } from "vitest";
import { answer } from "./ask";
import { Game } from "./game";
import { complete as plant, PACKS } from "./pack";
import { SCENARIOS } from "./scenarios";
import { complete, facts, told } from "./voice";

it("keeps what the model asks for within the limits of a typed question", () => {
  expect(complete("slower", 70)).toEqual({ ask: "slower", speed: 0.7 }); expect(complete("slower", 0.8)).toEqual({ ask: "slower", speed: 0.8 }); expect(complete("slower", 5)).toEqual({ ask: "slower", speed: 0.5 });
  expect(complete("wait", 9999)).toEqual({ ask: "wait", hours: 48 }); expect(complete("late", null)).toEqual({ ask: "late", hours: 10 }); expect(complete("why", 3)).toEqual({ ask: "why" });
});
it("tells the model what the agents know, in lines without holes", () => {
  const g = new Game(plant(PACKS[0]), SCENARIOS[0]);
  expect(facts(g).join("\n")).toMatch(/No open case/);
  while (!g.agents.open().some((c) => c.state === "proposed" && c.options.length)) { g.jump(5); for (const c of g.agents.open()) if (c.ask && g.hands()[0]) g.check(g.hands()[0].id, c.ask.comp, c.ask.tool, c.id); }
  const list = facts(g), all = list.join("\n"); expect(all).not.toMatch(/undefined|NaN|Infinity|null/); expect(all).toMatch(/% sure/); expect(all).toMatch(/waiting for a yes: .+ costs about €[\d,]+/); expect(all).toMatch(/Doing nothing costs about €/); expect(list.length).toBeLessThan(40);
  const it = answer(g, g.agents.open()[0], { ask: "left" }); let r = it.next(); while (!r.done) r = it.next(); expect(told(r.value)[0]).toMatch(/^Forecaster: Likely until/);
}, 30_000);
