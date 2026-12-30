// What a tool shows in the hand of a person: numbers and a spectrum from the real state of the part. Early damage hides in it:
// without the agents nobody would have held the tool there. The lines of the spectrum stand where the geometry says (tones()
// in library.ts, checked on really damaged bearings); their height is an assumption.
import { MODES, LIBRARY, TOOL, tones, type Tool, low } from "./library";
import type { Plant } from "./pack";
import { Rng, type World } from "./world";

export interface Reading {
  comp: number; tool: Tool; kind: "spectrum" | "values" | "none"; title: string; unit: string;
  from: number; step: number; values: number[];                       // spectrum: one height per `step` Hz from `from`; values: one per place
  marks: { at: number; text: string }[];                              // spectrum: frequency (Hz) of each line to look for; values: index and name of the place
  normal: number[];
}
/** Early damage hides: nothing at 3 %, clear at 8 %. The diagnostician weighs an answer with the same idea. */
export const visible = (d: number) => Math.max(0, Math.min(1, (d - 0.03) / 0.05)) * (0.35 + 0.65 * d);

/** For every quick check that is not a spectrum: places, unit, healthy and worn out. Assumptions, chosen to be readable. */
const SHOWS: Record<string, { places: string[]; unit: string; good: number[]; bad: number[]; digits: number }> = {
  "BRG-LUBE": { places: ["Ring at the shaft", "Housing", "Next machine part"], unit: "°C", good: [53, 50, 45], bad: [118, 74, 47], digits: 1 },
  "GBX-OIL": { places: ["Housing at the gears", "Oil sump", "Next machine part"], unit: "°C", good: [58, 55, 46], bad: [112, 41, 48], digits: 1 },
  // both failures of a motor share the meter, so it always shows the same lines. With a clamp while it runs: insulation resistance needs a dead motor
  "MOT-WIND": { places: ["Leakage to earth, mA", "Lowest current, % of normal", "Highest current, % of normal"], unit: "at the motor cable", good: [0.4, 99, 101], bad: [38, 147, 152], digits: 1 },
  "MOT-ROTOR": { places: ["Leakage to earth, mA", "Lowest current, % of normal", "Highest current, % of normal"], unit: "at the motor cable", good: [0.4, 99, 101], bad: [0.6, 74, 136], digits: 1 },
  "SCR-WEAR": { places: ["Way out", "Reversal", "Way back"], unit: "% of normal", good: [100, 101, 99], bad: [108, 165, 110], digits: 0 },
  "GBX-PIT": { places: ["Steel flakes in the sample", "Longest flake"], unit: "count, 0.1 mm", good: [3, 1], bad: [140, 14], digits: 0 },
  "CPL-SPIDER": { places: ["Dust patch under the guard"], unit: "cm wide", good: [1], bad: [18], digits: 0 },
  "BLT-SLIP": { places: ["Sag of the slack side"], unit: "mm", good: [6], bad: [34], digits: 0 },
  "SEA-LEAK": { places: ["Drops under the shaft"], unit: "per minute", good: [0], bad: [48], digits: 0 },
  "FLT-CLOG": { places: ["Clogging gauge"], unit: "% of the red mark", good: [22], bad: [112], digits: 0 },
  "CYL-LEAK": { places: ["Stroke 1", "Stroke 2", "Stroke 3"], unit: "s", good: [1.8, 1.8, 1.8], bad: [2.4, 2.4, 2.5], digits: 2 },
  "VLV-STICK": { places: ["Stroke 1", "Stroke 2", "Stroke 3"], unit: "s", good: [1.8, 1.8, 1.8], bad: [2.2, 3.1, 1.9], digits: 2 },
  "FAN-BLADE": { places: ["Longest crack at a blade"], unit: "mm", good: [0], bad: [70], digits: 0 },
  "CHN-WEAR": { places: ["Links lifted off the sprocket"], unit: "mm", good: [0.2], bad: [3.4], digits: 1 },
  "CHN-DRY": { places: ["Chain", "Sprocket", "Next machine part"], unit: "°C", good: [41, 40, 38], bad: [88, 61, 40], digits: 1 },
  "GRP-PAD": { places: ["Ribs left on the pads"], unit: "mm", good: [2.2], bad: [0], digits: 1 },
  "GRP-DUST": { places: ["Grip 1", "Grip 2", "Grip 3"], unit: "s", good: [0.4, 0.4, 0.4], bad: [0.7, 1.1, 0.6], digits: 2 },
  "HTR-OPEN": { places: ["Phase 1", "Phase 2", "Phase 3"], unit: "% of normal", good: [100, 99, 101], bad: [4, 97, 98], digits: 0 },
  "HTR-LOOSE": { places: ["Lid over terminal 1", "Lid over terminal 2", "Lid over terminal 3"], unit: "°C", good: [41, 40, 41], bad: [66, 53, 44], digits: 1 },
  "HSE-CHAFE": { places: ["Rubbed spot on the cover"], unit: "mm", good: [0], bad: [55], digits: 0 },
  "GDE-DRY": { places: ["Marked length of the rail"], unit: "mm", good: [0], bad: [260], digits: 0 },
  "CLR-FOUL": { places: ["Oil inlet", "Oil outlet", "Front of the fins"], unit: "°C", good: [62, 48, 41], bad: [79, 75, 31], digits: 1 },
  "BRK-WEAR": { places: ["Stop 1", "Stop 2", "Stop 3"], unit: "s", good: [0.6, 0.6, 0.6], bad: [1.4, 1.5, 1.5], digits: 2 },
  "BRK-DRAG": { places: ["Current in the magnet coil"], unit: "% of normal", good: [100], bad: [54], digits: 0 },
};
const HZ = 260, STEP = 1;
/** `rpm`: speed of the shaft at this part. `seed`: the same check at the same minute shows the same thing on every device. */
export function read(plant: Plant, w: Pick<World, "wear" | "speed">, comp: number, tool: Tool, seed: number): Reading {
  const c = plant.comps[comp], wear = w.wear[comp], rng = new Rng((seed * 2654435761) >>> 0), modes = LIBRARY[c.type].modes, real = wear && MODES[wear.mode].tool === tool ? visible(wear.d) : 0;
  const mode = (real ? modes.find((m) => m.code === wear!.mode) : undefined) ?? modes.find((m) => m.tool === tool);
  const none: Reading = { comp, tool, kind: "none", title: `${TOOL[tool].name} at the ${low(c.name)}`, unit: "", from: 0, step: 1, values: [], marks: [], normal: [] };
  if (tool === "pen") {
    const rpm = (plant.comps[plant.stations[c.station].comps.find((i) => plant.comps[i].spec.rpm) ?? comp].spec.rpm ?? 1480) * w.speed[c.station], list = tones(c.spec, rpm);
    if (!list.length) return none;
    const fr = rpm / 60, level = 1.8, h = Array.from({ length: HZ }, () => 0.05 * Math.abs(rng.normal())), add = (hz: number, a: number) => { for (let k = Math.max(0, Math.floor(hz - 3)); k <= Math.min(HZ - 1, hz + 3); k++) h[k] += a * Math.exp(-(((k - hz) / 0.9) ** 2)); };
    add(fr, 0.32 * level); add(2 * fr, 0.1 * level);                                                                         // every shaft has a little of both
    const code = wear && real ? wear.mode : "", hit = (name: string) => list.find(([n]) => n === name)?.[1] ?? 0, full = wear ? (MODES[wear.mode].gain.vibration ?? 0) * level * real : 0;
    if (code === "BRG-SPALL") [1, 0.55, 0.3].forEach((k, i) => add(hit("Damaged outer race") * (i + 1), full * k * 0.8));
    if (code === "CPL-ALIGN") add(2 * fr, full);
    if (code === "FAN-DUST") add(fr, full);
    if (code === "SHF-CRACK") { add(fr, full * 0.6); add(2 * fr, full * 0.8); }
    if (code === "PMP-CAV") for (let k = 60; k < HZ; k++) h[k] += full * 0.22 * Math.abs(rng.normal());
    const look: Record<string, string[]> = { bearing: ["Damaged outer race", "Damaged inner race"], coupling: ["Twice per turn"], shaft: ["Once per turn", "Twice per turn"], pump: ["Vanes"], gearbox: ["Tooth mesh"], fan: ["Once per turn"], chain: ["Chain links"] };
    return { ...none, kind: "spectrum", unit: "mm/s", from: 0, step: STEP, values: h.map((x) => Math.round(x * 100) / 100), marks: list.filter(([n, hz]) => look[c.type]?.includes(n) && hz < HZ).map(([text, at]) => ({ at: Math.round(at * 10) / 10, text })) };
  }
  const s = mode && SHOWS[mode.code];
  if (!s) return none;
  const values = s.good.map((g, i) => { const x = g + (s.bad[i] - g) * (wear?.mode === mode.code ? real : 0), noise = Math.max(Math.abs(g) * 0.012, s.digits ? 0.03 : 0.4); return Math.max(0, Number((x + noise * rng.normal()).toFixed(s.digits))); });
  return { ...none, kind: "values", unit: s.unit, values, normal: s.good, marks: s.places.map((text, at) => ({ at, text })) };
}
