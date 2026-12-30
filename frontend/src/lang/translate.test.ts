import { describe, expect, it } from "vitest";
import { answer, chips } from "../ops/ask";
import { Game } from "../ops/game";
import { LIBRARY, low, MODES, TOOL } from "../ops/library";
import { complete, EXAMPLES } from "../ops/pack";
import { careful } from "../ops/play";
import { SCENARIOS } from "../ops/scenarios";
import fr from "./fr";
import { article, Translator } from "./translate";

const plain = (s: string | null) => s?.replace(/[\u00a0\u202f]/g, " ") ?? null;
describe("the French of the control room", () => {
  const t = new Translator(fr);
  it.each([
    ["Swap the input bearing", "Remplacer le roulement d'entrée"],
    ["Swap the main motor", "Remplacer le moteur principal"],
    ["Hold the vibration analyser on the housing at the input bearing.", "Poser l'analyseur de vibrations sur le carter, près du roulement d'entrée."], ["€640, 1 of 24 futures breaks first", "640 €, casse avant dans 1 futur sur 24"],
    ["Point the thermal camera at the oil cooler.", "Viser le refroidisseur d'huile avec la caméra thermique."], ["Look through the guard at the pump coupling.", "Regarder l'accouplement de pompe à travers le carter."],
    ["In the cabinet, put the clamp meter on the supply lead of the spindle motor, while the machine runs.", "Dans l'armoire, mettre la pince ampèremétrique sur le câble d'alimentation du moteur de broche, machine en marche."],
    ["30 min ago", "il y a 30 min"], ["In 2 days", "Dans 2 jours"],
    ["Order the oil cooler", "Commander le refroidisseur d'huile"],
    ["  Nothing to decide ", "  Rien à décider "],
    ["€48,900", "48 900 €"], ["2.46 mm/s", "2,46 mm/s"], ["Day 2 02:01", "J2 02:01"],
    ["PRS_BEARING_VIBRATION left its normal at 09:21: +6.7 %. No limit is reached yet.", "PRS_BEARING_VIBRATION a quitté sa normale à 09:21 : +6,7 %. Aucun seuil n'est encore atteint."],
    ["It will probably stop in 3 days, between 15 hours and 8 days from now.", "Arrêt probable dans 3 jours, entre 15 heures et 8 jours à partir de maintenant."],
  ])("%s", (en, out) => expect(plain(t.text(en))).toBe(out));
  it("puts the right article before a name", () => {
    expect(article({ text: "Presse à réducteur", gender: "f" }, "du")).toBe("de la presse à réducteur");
    expect(article({ text: "Arbre", gender: "m" }, "le")).toBe("l'arbre");
    expect(article({ text: "Garnitures usées", gender: "fp" }, "du")).toBe("des garnitures usées");
  });
  it("leaves a text alone that nobody has translated", () => { expect(t.text("Bonjour tout le monde ici")).toBeNull(); });
  it("knows every part and every failure", () => {
    const words = [...Object.values(LIBRARY).flatMap((x) => [x.name, x.does]), ...Object.values(MODES).flatMap((m) => [m.name, m.cause, m.sense, m.finding, ...m.steps])].filter(Boolean);
    expect(words.filter((w) => t.text(w) === null)).toEqual([]);
  });
  it("puts every question about every part, and every finding, into one French sentence", () => {
    const own = new Translator(fr), english = /\b(the|at|of|on|you|and|with|while)\b|[.,;:] [.,;:]|\. [a-zà-ÿ]/, parts = [...new Set(EXAMPLES.flatMap((p) => complete(p).comps.map((c) => low(c.name))))];
    const all = [...Object.values(TOOL).flatMap((x) => parts.flatMap((p) => [`${x.asks} ${p}`, `${x.asks} ${p}.`, `${x.asks} ${p}, while the machine runs.`, `Noor is here now. ${x.asks} ${p}`])), ...Object.values(MODES).flatMap((m) => [`If it is the fault, you find ${m.finding}.`, `${m.finding}. The machine runs during the check.`])];
    expect(all.map((s) => [s, own.text(s)] as const).filter(([, f]) => !f || english.test(f)).slice(0, 5)).toEqual([]); expect([...own.missing].slice(0, 5)).toEqual([]);
  });
});

// what the agents say in a whole shift is put together from numbers, names and reasons: no line may stay English
describe("a shift in French", () => {
  const plants = Object.fromEntries(EXAMPLES.map((p) => [p.id, complete(p)]));
  it.each(SCENARIOS.map((s) => s.id))("%s", (id) => {
    const t = new Translator(fr), sc = SCENARIOS.find((s) => s.id === id)!, g = new Game(plants[sc.plant], sc), said = new Set<string>([sc.title, sc.story, sc.lesson]), asked = new Set<string>();
    const look = () => {
      for (const c of g.agents.open()) {
        for (const x of c.checks) { said.add(x.rule); said.add(x.why); }
        for (const o of c.options) said.add(o.label);
        for (const { text, q } of chips(g, c)) { said.add(text); if (asked.has(text)) continue; asked.add(text); const run = answer(g, c, q); let step = run.next(); while (!step.done) step = run.next(); said.add(step.value.text); for (const [a, b] of step.value.rows) { said.add(a); said.add(b); } said.add(`From: ${step.value.from}.`); }
      }
    };
    careful(g, 20, look); g.agents.log.forEach((l) => said.add(l.text)); g.alerts.forEach((a) => said.add(a.text));
    for (const s of said) t.text(s);
    expect([...t.missing].filter((s) => !/^[A-Z0-9_./ -]+$/.test(s) && !plants[sc.plant].pack.crew.some((p) => p.name === s))).toEqual([]);
  }, 60_000);
});
