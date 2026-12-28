// A test bench for parts that none of the three plants behind the numbers has: each one beside a motor, timed by the controller, with the motor
// current and the one sensor that shows its failures best. Here one finds out who notices them first (scripts/ops_leadtimes.ts).
import { shows } from "./adapters";
import { LIBRARY, type Measure, type PartType } from "./library";
import { PACKS, type PlantPack } from "./pack";

const known = new Set(PACKS.flatMap((p) => p.stations.flatMap((s) => s.drive.map((d) => d.type))));
export const ELSEWHERE = (Object.keys(LIBRARY) as PartType[]).filter((t) => !known.has(t));
/** The sensor a technician would put on this part first. */
export const best = (type: PartType) => (["vibration", "temperature", "current", "pressure", "flow"] as Measure[]).reduce((a, m) => (shows(type, m) > shows(type, a) ? m : a));
export function benchOf(types: PartType[]): PlantPack {
  const { schema, money, calendar, crew, orders } = PACKS[0], at = (i: number) => `T${i + 1}`;
  return {
    schema, id: "bench", name: "Test bench", sector: "Test", illustrative: true, product: "part", money, calendar, crew, orders,
    about: "No plant: every part stands beside a motor so that its failures can be tried.",
    stations: types.map((type, i) => ({ id: at(i), name: LIBRARY[type].name, cycleSec: 57, buffer: i < types.length - 1 ? 10 : 0, machine: "mill", drive: [{ id: "motor", type: "motor", kW: 11, rpm: 1480 }, { id: "part", type }] })),
    signals: types.flatMap((type, i) => [{ tag: `${at(i)}_MOTOR_CURRENT`, on: `${at(i)}.motor`, measures: "current" as const }, ...best(type) === "current" ? [] : [{ tag: `${at(i)}_PART_${best(type).toUpperCase()}`, on: `${at(i)}.part`, measures: best(type) }]]),
    spares: ["motor" as const, ...types].map((part) => ({ part, stock: 1, price: 500, leadHours: 24 })),
  };
}
