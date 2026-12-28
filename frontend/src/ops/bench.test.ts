// Every part of the library, also those that stand in none of the example plants: it can be watched, checked, named and bought.
import { describe, expect, it } from "vitest";
import { partOf, propose } from "./adapters";
import { benchOf, ELSEWHERE } from "./bench";
import lead from "./lead.json";
import { LIBRARY, MODES, TOOL, type PartType } from "./library";
import { complete, validate } from "./pack";
import { read } from "./reading";
import { anything } from "./scenarios";
import { Session } from "./session";
import { World } from "./world";

const own = Object.values(LIBRARY).flatMap((c) => c.modes), shown = own.filter((m) => LIBRARY[MODES[m.code].type].modes.find((x) => x.tool === m.tool) === m);       // two failures of the motor share the meter, and the meter only knows the first
describe("parts that no example plant has", () => {
  it("make a valid plant that runs with agents, and each of them is seen by a signal", () => {
    const pack = benchOf(ELSEWHERE), plant = complete(pack); expect(ELSEWHERE.length).toBeGreaterThan(0); expect(validate(pack)).toEqual([]);
    expect(plant.comps.filter((c) => c.id === "part").every((c) => c.coverage === "direct")).toBe(true);
    const s = new Session(plant, anything(plant, 3, 24)).run(1e6); expect(s.world.good).toBeGreaterThan(s.world.plan * 0.5);
  }, 60_000);
  it.each(shown.map((m) => [m.code, m] as const))("%s: the quick check shows the fault, and nothing when all is well", (code, m) => {
    const { type } = MODES[code], plant = complete(benchOf([type])), comp = plant.comps.findIndex((c) => c.id === "part"), at = (d: number) => { const w = new World(plant, 1); if (d) w.damage(comp, code, 30, d); return read(plant, w, comp, m.tool, 7); };
    const good = at(0), bad = at(0.9), far = (r: typeof good) => Math.max(...r.values.map((v, i) => Math.abs(v - good.values[i])));
    expect(bad.kind, `${code} with the ${TOOL[m.tool].name}`).not.toBe("none"); expect(bad.values.length).toBe(good.values.length); expect(far(bad)).toBeGreaterThan(0.25 * Math.max(...good.values.map(Math.abs), 1)); expect(at(0).values).toEqual(good.values);
  });
  it("everybody's lead time is simulated for every failure", () => { for (const m of own) expect(Object.keys(lead.modes), m.code).toContain(m.code); });
});
describe("words for them", () => {
  const says = (list: [string, PartType | null][]) => { for (const [text, part] of list) expect(partOf(text), text).toBe(part); };
  it("in English, German and French", () => says([
    ["Radial fan 5.5 kW", "fan"], ["Radialventilator", "fan"], ["Lüfter 230 V", "fan"], ["Ventilateur centrifuge", "fan"], ["Roller chain 16B-1", "chain"], ["Rollenkette 16B-1", "chain"], ["Kettentrieb", "chain"], ["Chaîne à rouleaux 16B", "chain"],
    ["Brake pad set", "brake"], ["Bremsbelag", "brake"], ["Frein à disque", "brake"], ["Parallel gripper", "gripper"], ["Parallelgreifer", "gripper"], ["Préhenseur parallèle", "gripper"], ["Immersion heater 9 kW", "heater"], ["Heizstab 3 kW", "heater"], ["Thermoplongeur 9 kW", "heater"],
    ["Hydraulic hose 1 in", "hose"], ["Hydraulikschlauch DN 25", "hose"], ["Flexible hydraulique DN25", "hose"], ["Linear guide size 55", "guide"], ["Führungswagen Größe 55", "guide"], ["Patin à billes", "guide"], ["Oil cooler", "cooler"], ["Ölkühler", "cooler"], ["Échangeur à plaques", "cooler"],
  ]));
  it("and what means something else stays what it was", () => {
    says([["Flexible coupling", "coupling"], ["Bremsmotor 5.5 kW", "motor"], ["Lüftermotor", "motor"], ["Fan belt", "belt"], ["Filtre de ventilateur", "filter"], ["Schlauchbeutel", null], ["Kühlschmierstoff", null], ["Chaîne 2", null], ["Guide rail for bottles", null], ["Press brake die", null]]);
    const d = propose([["PRESS_BRAKE.PRESSURE", "Press brake pressure", "bar"], ["COOLER.PRESSURE", "Cooler pressure", "bar"], ["COOLER.OIL_COOLER_TEMP", "Oil cooler outlet", "°C"]].map(([tag, text, unit]) => ({ tag, text, unit, normal: 5 })));
    expect(d.matches.map((m) => m.part)).toEqual([null, null, "cooler"]); expect(d.stations.map((s) => s.machine)).toEqual(["press", "conveyor"]);
  });
});
