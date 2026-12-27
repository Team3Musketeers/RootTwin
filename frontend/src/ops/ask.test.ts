import { describe, expect, it } from "vitest";
import { answer, chips, understand, type Question } from "./ask";
import { Game } from "./game";
import { complete, PACKS } from "./pack";
import { SCENARIOS } from "./scenarios";

describe("questions to the agents", () => {
  it("are understood in English and French, and what is not understood says so", () => {
    const q: [string, Question | null][] = [["Why this part?", { ask: "why" }], ["Pourquoi ce roulement ?", { ask: "why" }], ["what happens if the supplier is 6 hours late", { ask: "late", hours: 6 }], ["et si on attend 2 jours ?", { ask: "wait", hours: 48 }], ["can we run at 80 %", { ask: "slower", speed: 0.8 }], ["are you sure?", { ask: "sure" }], ["who does it", { ask: "who" }], ["what if it breaks now", { ask: "now" }], ["et si vous vous trompez ?", { ask: "wrong" }], ["how long will it last", { ask: "left" }], ["what is the weather", null], ["Sacha is ill", { ask: "ill" }]];
    for (const [text, is] of q) expect(understand(text), text).toEqual(is);
  });
  it("are answered with numbers from the twin, and nothing in the shift changes", () => {
    const sc = SCENARIOS.find((s) => s.id === "quiet-bearing")!, g = new Game(complete(PACKS[0]), sc);
    expect(chips(g, undefined).length).toBe(3); expect(run(g, undefined, { ask: "why" }).text).toMatch(/no open case/);
    while (!g.agents.open().some((c) => c.state === "proposed" && c.options.length)) { g.jump(5); for (const c of g.agents.open()) if (c.ask && g.hands()[0]) g.check(g.hands()[0].id, c.ask.comp, c.ask.tool, c.id); }
    const c = g.agents.open()[0], before = JSON.stringify([g.t, g.session.world.wear, g.session.world.money, g.session.world.stock]);
    for (const k of [...chips(g, c), { text: "blind", q: { ask: "blind" as const } }, { text: "prices", q: { ask: "prices" as const } }, { text: "sure", q: { ask: "sure" as const } }, { text: "left", q: { ask: "left" as const } }, { text: "ill", q: { ask: "ill" as const } }]) {
      const a = run(g, c, k.q); expect(a.text.length, k.text).toBeGreaterThan(15); expect(`${a.text} ${a.rows.flat().join(" ")}`, k.text).not.toMatch(/undefined|NaN|Infinity/);
    }
    const wait = run(g, c, { ask: "wait", hours: 48 }), cost = (s: string) => Number(/€([\d,]+)/.exec(s)![1].replace(/,/g, "")); expect(cost(wait.rows[1][1])).toBeGreaterThan(cost(wait.rows[0][1]));       // two days later is dearer than the plan
    expect(JSON.stringify([g.t, g.session.world.wear, g.session.world.money, g.session.world.stock])).toBe(before);
  }, 30_000);
});
function run(g: Game, c: Parameters<typeof answer>[1], q: Question) { const it = answer(g, c, q); let r = it.next(); while (!r.done) r = it.next(); return r.value; }
