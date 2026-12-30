// A plant pack: one company line in one JSON file (config/schema/plant.schema.json). This file reads it, checks it and
// fills the gaps, so everything behind it (engine, agents, 3D, game) always gets a complete plant.
import schema from "../../../config/schema/plant.schema.json";
import { LIBRARY, MEASURE, type Measure, type PartType, type Skill } from "./library";
import { check, type Problem } from "./schema";

export interface DriveSpec { id: string; type: PartType; name?: string; asset?: string; kW?: number; rpm?: number; ratio?: number; teeth?: number[]; bearing?: string; vanes?: number; bore?: number; stroke?: number }
export type MachineKind = "press" | "mill" | "carousel" | "conveyor" | "tank" | "pumpset" | "robot" | "packer";
export interface StationSpec { id: string; name: string; does?: string; asset?: string; cycleSec: number; buffer: number; machine: MachineKind; tells?: { running?: string; speed?: string; count?: string; product?: string }; units?: number; need?: number; backup?: { name: string; rate: number; costPerUnit: number }; drive: DriveSpec[] }
export interface SignalSpec { tag: string; on: string; measures: Measure; unit?: string; normal?: number; scale?: number; offset?: number }
/** Without `fits` it goes into every part of its kind that no other spare is made for; with it only into these ("PRS.bearing"). */
export interface Spare { part: PartType; stock: number; price: number; leadHours: number; expressHours?: number; expressFee?: number; size?: string; fits?: string[] }
/** `duty`: hours from the first start of the day, [from, to], when somebody does not always work the same shift. */
export interface Person { id: string; name: string; skills: Skill[]; shift: string; authorised: boolean; duty?: [number, number][] }
export interface Order { id: string; customer: string; units: number; dueHour: number; latePerHour?: number }
export interface PlantPack {
  schema: string; id: string; name: string; sector: string; about?: string; illustrative: boolean; life?: number; product: string;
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
  twice("stations", p.stations.map((s) => s.id)); twice("signals", p.signals.map((s) => s.tag)); twice("crew", p.crew.map((c) => c.id)); twice("orders", p.orders.map((o) => o.id)); twice("spares", p.spares.flatMap((s) => s.fits ?? [s.part]));
  const places = new Set<string>();
  for (const s of p.stations) {
    twice(`stations.${s.id}.drive`, s.drive.map((d) => d.id));
    places.add(s.id); s.drive.forEach((d) => places.add(`${s.id}.${d.id}`));
    if ((s.need ?? 1) > (s.units ?? 1)) say(`stations.${s.id}.need`, `needs ${s.need} machines but only ${s.units ?? 1} installed`);
  }
  for (const s of p.spares) for (const k of s.fits ?? []) if (!p.stations.some((x) => x.drive.some((d) => `${x.id}.${d.id}` === k && d.type === s.part))) say(`spares.${s.part}`, `there is no ${s.part} called "${k}"`);
  for (const s of p.signals) if (!places.has(s.on)) say(`signals.${s.tag}`, `"${s.on}" is not in this plant`);
  for (const c of p.crew) if (!p.calendar.shifts.some((x) => x.name === c.shift)) say(`crew.${c.id}`, `there is no shift called "${c.shift}"`);
  if (!p.crew.some((c) => c.authorised)) say("crew", "nobody is authorised to lock a machine out: no repair would be possible");
  else for (const [skill, part] of unable(p.crew, p.stations.flatMap((s) => s.drive.map((d) => d.type)))) say("crew", `nobody with ${skill} skills may lock out: a ${part} could not be repaired`);
  return out;
}

/** Skills that a part of the plant needs and nobody who may lock out has, each with such a part. */
export function unable(crew: Person[], parts: PartType[]): [string, PartType][] {
  const out = new Map<string, PartType>(); for (const type of parts) for (const m of LIBRARY[type].modes) if (!out.has(m.skill) && !crew.some((c) => c.authorised && c.skills.includes(m.skill))) out.set(m.skill, type);
  return [...out];
}

export type Coverage = "direct" | "virtual" | "rounds";
export interface Signal { tag: string; station: number; component: number | null; measure: Measure; unit: string; normal: number; virtual: boolean }
/** `spare`: what to take from the shelf for it, a key of Plant.spares. */
export interface Comp { key: string; station: number; index: number; id: string; type: PartType; name: string; spec: DriveSpec; coverage: Coverage; spare: string }
export interface Station extends Omit<StationSpec, "units" | "need"> { index: number; units: number; need: number; comps: number[] }
/** A checked pack with every gap filled: numbers instead of names, a spare for every type, at least a cycle time per station. */
export interface Plant { pack: PlantPack; stations: Station[]; comps: Comp[]; signals: Signal[]; spares: Record<string, Required<Omit<Spare, "fits" | "size">>>; start: number; life: number }      // life: how many times longer parts last here than in the library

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
    comps: s.drive.map((d) => comps.push({ key: `${s.id}.${d.id}`, station: index, index: comps.length, id: d.id, type: d.type, name: d.name ?? LIBRARY[d.type].name, spec: d, coverage: "rounds", spare: d.type }) - 1),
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
  const plant: Plant = { pack, stations, comps, signals, spares: {}, start: clock(pack.calendar.startsAt), life: pack.life ?? (pack.illustrative ? 1 : 24) };
  shelve(plant, pack.spares);
  return plant;
}
/** Which spare goes into which part. Again when the stock list has been read anew (live plant). */
export function shelve(plant: Plant, list: Spare[]) {
  const spares: Plant["spares"] = {};
  for (const c of plant.comps) {
    const s = list.find((x) => x.fits?.includes(c.key)) ?? list.find((x) => x.part === c.type && !x.fits) ?? { part: c.type, stock: 0, price: 500, leadHours: 24 };        // unknown: nothing on the shelf, one day away
    c.spare = s.fits ? `${s.part} ${s.size ?? s.fits[0]}` : c.type;
    spares[c.spare] = { part: s.part, stock: s.stock, price: s.price, leadHours: s.leadHours, expressHours: s.expressHours ?? Math.max(2, s.leadHours * 0.4), expressFee: s.expressFee ?? Math.max(80, s.price * 0.3) };
  }
  plant.spares = spares;
}

import bottling from "../../../config/plants/bottling-plant.json";
import moulding from "../../../config/plants/moulding-plant.json";
import roottwin from "../../../config/plants/roottwin-line.json";
import water from "../../../config/plants/water-station.json";
/** The three plants behind the published numbers. */
export const PACKS = [roottwin, bottling, water] as unknown as PlantPack[];
/** All that a visitor can choose. The last one came when the agents were finished, nothing in them was adjusted to it: its numbers stand by themselves. */
export const EXAMPLES = [...PACKS, moulding as unknown as PlantPack];
export const SCHEMA = schema;
