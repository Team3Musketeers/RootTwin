// A plant pack: one company line in one JSON file (config/schema/plant.schema.json). This file reads it, checks it and
// fills the gaps, so everything behind it (engine, agents, 3D, game) always gets a complete plant.
import schema from "../../../config/schema/plant.schema.json";
import { LIBRARY, MEASURE, type Measure, type PartType, type Skill } from "./library";
import { check, type Problem } from "./schema";

export interface DriveSpec { id: string; type: PartType; name?: string; kW?: number; rpm?: number; ratio?: number; teeth?: number[]; bearing?: string; vanes?: number; bore?: number; stroke?: number }
export type MachineKind = "press" | "mill" | "carousel" | "conveyor" | "tank" | "pumpset" | "robot" | "packer";
export interface StationSpec { id: string; name: string; does?: string; cycleSec: number; buffer: number; machine: MachineKind; tells?: { running?: string; speed?: string; count?: string; product?: string }; units?: number; need?: number; backup?: { name: string; rate: number; costPerUnit: number }; drive: DriveSpec[] }
export interface SignalSpec { tag: string; on: string; measures: Measure; unit?: string; normal?: number; scale?: number; offset?: number }
export interface Spare { part: PartType; stock: number; price: number; leadHours: number; expressHours?: number; expressFee?: number }
export interface Person { id: string; name: string; skills: Skill[]; shift: string; authorised: boolean }
export interface Order { id: string; customer: string; units: number; dueHour: number; latePerHour?: number }
export interface PlantPack {
  schema: string; id: string; name: string; sector: string; about?: string; illustrative: boolean; product: string;
  money: { currency: string; marginPerUnit: number; labourPerHour: number; callOut?: number };
  ambient?: { tag: string; unit?: string; scale?: number; offset?: number };
  calendar: { startsAt: string; zone?: string; shifts: { name: string; from: string; to: string }[]; stops: { name: string; at: string; minutes: number }[] };
  stations: StationSpec[]; signals: SignalSpec[]; crew: Person[]; spares: Spare[]; orders: Order[];
}

/** Where the hall thermometer reports in telemetry: no station may be called so. */
export const HALL = "_hall";

/** Form (schema) first, then sense: names that point nowhere, people without a shift, spares nobody can order. */
export function validate(json: unknown): Problem[] {
  const form = check(schema, json);
  if (form.length) return form;
  const p = json as PlantPack, out: Problem[] = [], say = (at: string, text: string) => out.push({ at, text });
  const twice = (at: string, ids: string[]) => ids.forEach((id, i) => { if (ids.indexOf(id) !== i) say(at, `"${id}" is used twice`); });
  if (p.stations.some((s) => s.id === HALL)) say("stations", `"${HALL}" is the name of the hall thermometer`);
  twice("stations", p.stations.map((s) => s.id)); twice("signals", p.signals.map((s) => s.tag)); twice("crew", p.crew.map((c) => c.id)); twice("orders", p.orders.map((o) => o.id)); twice("spares", p.spares.map((s) => s.part));
  const places = new Set<string>();
  for (const s of p.stations) {
    twice(`stations.${s.id}.drive`, s.drive.map((d) => d.id));
    places.add(s.id); s.drive.forEach((d) => places.add(`${s.id}.${d.id}`));
    if ((s.need ?? 1) > (s.units ?? 1)) say(`stations.${s.id}.need`, `needs ${s.need} machines but only ${s.units ?? 1} installed`);
  }
  for (const s of p.signals) if (!places.has(s.on)) say(`signals.${s.tag}`, `"${s.on}" is not in this plant`);
  for (const c of p.crew) if (!p.calendar.shifts.some((x) => x.name === c.shift)) say(`crew.${c.id}`, `there is no shift called "${c.shift}"`);
  if (!p.crew.some((c) => c.authorised)) say("crew", "nobody is authorised to lock a machine out: no repair would be possible");
  return out;
}

export type Coverage = "direct" | "virtual" | "rounds";
export interface Signal { tag: string; station: number; component: number | null; measure: Measure; unit: string; normal: number; virtual: boolean }
export interface Comp { key: string; station: number; index: number; id: string; type: PartType; name: string; spec: DriveSpec; coverage: Coverage }
export interface Station extends Omit<StationSpec, "units" | "need"> { index: number; units: number; need: number; comps: number[] }
/** A checked pack with every gap filled: numbers instead of names, a spare for every type, at least a cycle time per station. */
export interface Plant { pack: PlantPack; stations: Station[]; comps: Comp[]; signals: Signal[]; spares: Partial<Record<PartType, Required<Spare>>>; start: number }

export const clock = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));

/** How well each component can be watched: by its own signal, by a virtual one (cycle time and motor current show it from
 *  a distance, which needs no new sensor), or only by people on a round. */
function coverage(type: PartType, own: Measure[], around: Measure[]): Coverage {
  const shows = (m: Measure, min: number) => LIBRARY[type].modes.some((x) => Math.abs(x.gain[m] ?? 0) >= min);
  return own.some((m) => shows(m, 0.1)) ? "direct" : around.some((m) => shows(m, 0.05)) ? "virtual" : "rounds";
}

export function complete(pack: PlantPack): Plant {
  const comps: Comp[] = [], stations = pack.stations.map((s, index): Station => ({
    ...s, index, units: s.units ?? 1, need: s.need ?? 1,
    comps: s.drive.map((d) => comps.push({ key: `${s.id}.${d.id}`, station: index, index: comps.length, id: d.id, type: d.type, name: d.name ?? LIBRARY[d.type].name, spec: d, coverage: "rounds" }) - 1),
  }));
  const signals: Signal[] = pack.signals.map((s) => {
    const [st, co] = s.on.split("."), station = stations.findIndex((x) => x.id === st), c = co ? comps.findIndex((x) => x.key === s.on) : -1;
    return { tag: s.tag, station, component: c < 0 ? null : c, measure: s.measures, unit: s.unit ?? MEASURE[s.measures].unit, virtual: false,
      normal: s.normal ?? (s.measures === "cycle" ? stations[station].cycleSec : MEASURE[s.measures].normal) };
  });
  // every automated station has a cycle time, even when nobody records it: the PLC can time it (Ford's "mini-terms")
  for (const s of stations) if (!signals.some((x) => x.station === s.index && x.measure === "cycle"))
    signals.push({ tag: `${s.id}_CYCLE (virtual)`, station: s.index, component: null, measure: "cycle", unit: "s", normal: s.cycleSec, virtual: true });
  for (const c of comps) {
    const here = signals.filter((x) => x.station === c.station);
    c.coverage = coverage(c.type, here.filter((x) => x.component === c.index).map((x) => x.measure), here.filter((x) => x.component !== c.index).map((x) => x.measure));
  }
  const spares: Plant["spares"] = {};
  for (const type of new Set(comps.map((c) => c.type))) {
    const s = pack.spares.find((x) => x.part === type) ?? { part: type, stock: 0, price: 500, leadHours: 24 };        // unknown: nothing on the shelf, one day away
    spares[type] = { ...s, expressHours: s.expressHours ?? Math.max(2, s.leadHours * 0.4), expressFee: s.expressFee ?? Math.max(80, s.price * 0.3) };
  }
  return { pack, stations, comps, signals, spares, start: clock(pack.calendar.startsAt) };
}

import bottling from "../../../config/plants/bottling-plant.json";
import roottwin from "../../../config/plants/roottwin-line.json";
import water from "../../../config/plants/water-station.json";
export const PACKS = [roottwin, bottling, water] as unknown as PlantPack[];
export const SCHEMA = schema;
