import { describe, expect, it } from "vitest";
import { answer, chips, understand, type Question } from "./ask";
import { Game } from "./game";
import { complete, PACKS } from "./pack";
import { SCENARIOS } from "./scenarios";

describe("questions to the agents", () => {
  it("are understood in English and French, and what is not understood says so", () => {
    const q: [string, Question | null][] = [["Why this part?", { ask: "why" }], ["Pourquoi ce roulement ?", { ask: "why" }], ["what happens if the supplier is 6 hours late", { ask: "late", hours: 6 }], ["et si on attend 2 jours ?", { ask: "wait", hours: 48 }], ["can we run at 80 %", { ask: "slower", speed: 0.8 }], ["are you sure?", { ask: "sure" }], ["who does it", { ask: "who" }], ["what if it breaks now", { ask: "now" }], ["et si vous vous trompez ?", { ask: "wrong" }], ["how long will it last", { ask: "left" }], ["what is the weather", null], ["Sacha is ill", { ask: "ill" }],
      // what a jury may type
      ["Do you know when it will break?", { ask: "left" }], ["Why are you only 91 % sure?", { ask: "sure" }], ["How can you be 91% sure?", { ask: "sure" }], ["What if we wait 30 minutes?", { ask: "wait", hours: 0.5 }], ["Is this an unknown failure?", { ask: "why" }], ["How long does the repair take?", { ask: "job" }], ["combien de temps prend la réparation ?", { ask: "job" }], ["run it at 85%", { ask: "slower", speed: 0.85 }],
      // the most natural ones
      ["Quelle est la cause ?", { ask: "why" }], ["Quelle est la panne ?", { ask: "why" }], ["What is wrong with the press?", { ask: "why" }], ["Avez-vous déjà vu cette panne ?", { ask: "why" }], ["What if you are wrong?", { ask: "wrong" }],
      ["Combien ça coûte ?", { ask: "cost" }], ["Quel est le coût ?", { ask: "cost" }], ["What does it cost?", { ask: "cost" }], ["Que se passe-t-il si on ne fait rien ?", { ask: "cost" }], ["What if we do nothing?", { ask: "cost" }], ["Quel est le risque ?", { ask: "cost" }], ["How risky is it?", { ask: "cost" }], ["Peut-on finir la commande ?", { ask: "cost" }],
      ["What does it cost if we wait a day?", { ask: "wait", hours: 24 }], ["Combien de jours avant la panne ?", { ask: "left" }], ["How many hours are left?", { ask: "left" }], ["Dans combien de temps ça casse ?", { ask: "left" }], ["How long does it take?", { ask: "job" }], ["Where do the prices come from?", { ask: "prices" }], ["D'où viennent les prix ?", { ask: "prices" }],
      ["Combien de personnes faut-il ?", { ask: "who" }], ["Est-ce dangereux ?", null]];
    for (const [text, is] of q) expect(understand(text), text).toEqual(is);
  });
  it("while somebody is at the machine, other plans are no question any more", () => {
    const sc = SCENARIOS.find((s) => s.id === "quiet-bearing")!, g = new Game(complete(PACKS[0]), sc);
    while (!g.work) { g.jump(5); for (const c of g.agents.open()) { if (c.ask && g.hands()[0]) g.check(g.hands()[0].id, c.ask.comp, c.ask.tool, c.id); if (c.state === "proposed" && c.options.length) g.approve(c, c.options[0]); } }
    const c = g.agents.open()[0]; for (const q of [{ ask: "wait", hours: 24 }, { ask: "slower", speed: 0.7 }, { ask: "who" }] as Question[]) expect(run(g, c, q).text).toMatch(/^The work has begun: \w+ is at the gearbox press\./);
    expect(run(g, c, { ask: "job" }).rows.length).toBeGreaterThan(3); expect(run(g, c, { ask: "why" }).text).toMatch(/we expect \+\d/);
  }, 30_000);
  it("are answered with numbers from the twin, and nothing in the shift changes", () => {
    const sc = SCENARIOS.find((s) => s.id === "quiet-bearing")!, g = new Game(complete(PACKS[0]), sc);
    expect(chips(g, undefined).length).toBe(3); expect(run(g, undefined, { ask: "why" }).text).toMatch(/no open case/);
    while (!g.agents.open().some((c) => c.state === "proposed" && c.options.length)) { g.jump(5); for (const c of g.agents.open()) if (c.ask && g.hands()[0]) g.check(g.hands()[0].id, c.ask.comp, c.ask.tool, c.id); }
    const c = g.agents.open()[0], before = JSON.stringify([g.t, g.session.world.wear, g.session.world.money, g.session.world.stock]);
    for (const k of [...chips(g, c), { text: "blind", q: { ask: "blind" as const } }, { text: "prices", q: { ask: "prices" as const } }, { text: "sure", q: { ask: "sure" as const } }, { text: "left", q: { ask: "left" as const } }, { text: "cost", q: { ask: "cost" as const } }, { text: "ill", q: { ask: "ill" as const } }]) {
      const a = run(g, c, k.q); expect(a.text.length, k.text).toBeGreaterThan(15); expect(`${a.text} ${a.rows.flat().join(" ")}`, k.text).not.toMatch(/undefined|NaN|Infinity/);
    }
    const wait = run(g, c, { ask: "wait", hours: 48 }), cost = (s: string) => Number(/€([\d,]+)/.exec(s)![1].replace(/,/g, "")); expect(cost(wait.rows[1][1])).toBeGreaterThan(cost(wait.rows[0][1]));       // two days later is dearer than the plan
    expect(JSON.stringify([g.t, g.session.world.wear, g.session.world.money, g.session.world.stock])).toBe(before);
  }, 30_000);
});
function run(g: Game, c: Parameters<typeof answer>[1], q: Question) { const it = answer(g, c, q); let r = it.next(); while (!r.done) r = it.next(); return r.value; }
