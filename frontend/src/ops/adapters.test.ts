import { describe, expect, it } from "vitest";
import { FACTS, nextSensor, open, propose, readCsv, readNumber, retool, toPack } from "./adapters";
import { complete, PACKS, validate } from "./pack";
import { SAMPLES } from "./samples";
import { anything } from "./scenarios";
import { Session } from "./session";

const read = (f: string) => { const r = open(SAMPLES.find((s) => s.file === `${f}.csv`)!.text); if (!("tags" in r)) throw new Error("no tags"); return r.tags; };
const where = (d: ReturnType<typeof propose>, tag: string) => { const m = d.matches.find((x) => x.tag.tag === tag)!; return m.use ? `${m.station}.${m.part ?? "-"} ${m.measure}` : m.why; };

describe("a list of tags becomes a plant", () => {
  it("reads separators, quotes and numbers of every country", () => {
    expect(readCsv('a;b;c\n1;"x;y";2\n')).toEqual([["a", "b", "c"], ["1", "x;y", "2"]]);
    expect(readCsv("tag\ttext\nA\tsays \"\"\n")[1][0]).toBe("A");
    expect([readNumber("1.234,5"), readNumber("1,234.5"), readNumber("12,5 °C"), readNumber("-")]).toEqual([1234.5, 1234.5, 12.5, null]);
  });
  it("an American bakery: units are converted, switches and counters stay out", () => {
    const d = propose(read("bakery_tags"));
    expect(d.stations.map((s) => s.name)).toEqual(["Mixer", "Divider", "Oven", "Cooler", "Packer"]);
    expect(where(d, "BKY1.MIXER.GBX_TEMP")).toBe("MIXER.gearbox temperature");
    expect(where(d, "BKY1.COOLER.AIR_FILTER_DP")).toBe("COOLER.filter pressure");
    expect(where(d, "BKY1.OVEN_CONV.DOOR_CLOSED")).toMatch(/safety/); expect(where(d, "BKY1.DIVIDER.PIECE_COUNT")).toMatch(/Counts/);
    const p = toPack(d, FACTS, "x"), s = p.signals.find((x) => x.tag === "BKY1.MIXER.MTR_TEMP")!;
    expect(s.normal).toBeCloseTo((151 - 32) / 1.8, 1); expect(151 * s.scale! + s.offset!).toBeCloseTo(s.normal!, 1);
  });
  it("a German press shop: compound words", () => {
    const d = propose(read("stanzerei_variablen"));
    expect(d.stations.map((s) => s.machine)).toEqual(["press", "robot", "conveyor", "packer"]);
    expect(where(d, "Presse1_Exzenterlager_Temperatur")).toBe("Presse1.bearing temperature"); expect(where(d, "Presse1_Taktzeit")).toBe("Presse1.- cycle");
    expect(where(d, "Foerderband_Drehzahl")).toMatch(/Speed/); expect(d.cycleSec).toBe(4);
  });
  it("a French dairy with ISA letters: areas get the name of their machine", () => {
    const d = propose(read("laiterie_points"));
    expect(d.stations.map((s) => s.name)).toEqual(["Cuve", "Pasteurisateur", "Homogénéisateur", "Soutireuse", "Encaisseuse"]);
    expect(where(d, "IT-103")).toBe("A100.motor current"); expect(where(d, "TT-202")).toBe("A200.bearing temperature"); expect(where(d, "PDT-201")).toBe("A200.filter pressure");
  });
  it("every sample gives a valid pack that runs with agents", () => {
    for (const f of ["bakery_tags", "stanzerei_variablen", "laiterie_points"]) {
      const d = propose(read(f)), pack = toPack(d, { ...FACTS, cycleSec: d.cycleSec ?? 30 }, f), plant = complete(pack);
      expect(validate(pack), f).toEqual([]);
      const s = new Session(plant, anything(plant, 3, 30)).run(1e6);
      expect(s.world.good, f).toBeGreaterThan(s.world.plan * 0.5);
      expect(nextSensor(plant), f).not.toBeNull();
    }
  });
  it("the corrections of a person win", () => {
    const d = propose(read("bakery_tags")), s = retool(d.stations[1], "press");
    expect(s.guessed).toBe(false); expect(s.parts.map((p) => p.type)).toEqual(["motor", "coupling", "gearbox", "cylinder"].filter((t) => s.parts.some((p) => p.type === t)));
    d.matches[0].use = false; expect(toPack(d, FACTS, "x").signals.some((x) => x.tag === d.matches[0].tag.tag)).toBe(false);
  });
  it("opens a finished pack, a JSON list, and a list without a header", () => {
    expect("pack" in open(JSON.stringify(PACKS[0]))).toBe(true);
    const j = open('[{"name":"P1.Motor_Current","description":"Pump motor","unit":"A"},{"name":"P2.Motor_Current","unit":"A"}]'); expect("tags" in j && j.tags.length).toBe(2);
    const r = open("P1.Motor_Current,Pump motor,A,12\nP2.Bearing_Vibration,Pump bearing,mm/s,2"); expect("tags" in r && r.tags[1]).toMatchObject({ unit: "mm/s", normal: 2 });
  });
});
