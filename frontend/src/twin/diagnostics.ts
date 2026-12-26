// Diagnosis by measurement (ServiceIT-style tools): a vibration pen for moving parts, a multimeter for electrical
// parts and sensors, and a thermal camera that shows every part's temperature. Readings come from the active faults
// (the faulty part reads abnormal, its neighbours a little raised, the rest nominal) with small deterministic noise,
// so the technician has to measure and compare instead of being shown the red part.
import { MACHINE, machineOfPart, partById } from "./registry";
import type { Fault, MachineRuntime, Part } from "./types";
import type { TwinSim } from "./sim";

export type Tool = "pen" | "meter" | "thermal";
export type Level = "ok" | "watch" | "alarm" | "na";
export interface Reading { tool: Tool; partId: string; value: string; unit: string; level: Level; detail: string; gauge: number }

export const TOOLS: Record<Tool, { name: string; text: string }> = {
  pen: { name: "Vibration pen", text: "Click a moving part: vibration (mm/s, ISO 10816) or, on actuators, stroke time." },
  meter: { name: "Multimeter", text: "Click an electrical part or a sensor: voltage, current, insulation, signal loop." },
  thermal: { name: "Thermal camera", text: "Infrared view of the machine: hot bearings, motors and drives glow." },
};

/** Stable pseudo-random number in [0, 1) per string (measurement noise that does not flicker). */
export function hash01(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

const posCache = new Map<string, [number, number, number]>();
/** Approximate position of a part in its machine frame (parent offsets summed, rotations ignored). */
export function machinePos(partId: string): [number, number, number] {
  const hit = posCache.get(partId);
  if (hit) return hit;
  const p = partById(partId);
  if (!p) return [0, 0, 0];
  const up = p.parent ? machinePos(p.parent) : [0, 0, 0];
  const out: [number, number, number] = [up[0] + p.pos[0], up[1] + p.pos[1], up[2] + p.pos[2]];
  posCache.set(partId, out);
  return out;
}
const dist = (a: string, b: string) => { const p = machinePos(a), q = machinePos(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
/** 1 next to the faulty part, 0 beyond `range` metres. */
const near = (a: string, b: string, range = 0.9) => Math.max(0, 1 - dist(a, b) / range);

const HEAT = /BRG|PSU|J\d|SPMOT|MOTOR|DRIVE|VFD|-OC|GEAR|COOL|BATT|SEAL|LEAK|TIP|-IO$/;
const MECH = /BRG|GEAR|J\d|TOOL|TIP/;
const ELEC_MOTOR = /MOTOR|SPMOT|DRIVE|-OC/;
const CAT_HEAT: Record<Part["category"], number> = { electrical: 20, mechanical: 13, actuator: 11, sensor: 7, tooling: 9, structural: 2 };

function machineFaults(sim: TwinSim, partId: string): Fault[] {
  const m = machineOfPart(partId);
  return m ? sim.faults.filter((f) => f.machineId === m.id) : [];
}

/** What the part's own temperature sensor says, so its card and the thermal camera agree on a hot part; -Infinity without one. */
function ownSensor(rt: MachineRuntime, part: Part): number {
  const own = part.telemetry && Object.entries(part.telemetry(rt)).find(([k]) => /^(temperature|(winding|bearing|heatsink) temp)$/.test(k));
  return own ? parseFloat(own[1]) : -Infinity;
}
/** Surface temperature of a part in °C. */
export function partTemp(sim: TwinSim, part: Part): number {
  const m = machineOfPart(part.id);
  if (!m) return 22;
  const rt = sim.rt[m.id], running = rt.status === "RUN" && sim.line.state === "RUNNING";
  const load = running ? 1 : 0.45;
  let t = 22 + CAT_HEAT[part.category] * load + (/motor|spmot|j\dm|vfd|psu|pump|hpu/i.test(part.id) ? 9 * load : 0) + (hash01(part.id) - 0.5) * 3;
  if (part.housing) t = 22 + (t - 22) * 0.35;                          // covers stay close to ambient
  for (const f of machineFaults(sim, part.id)) {
    const sev = f.severity === "critical" ? 1 : 0.6;
    if (/FAN/.test(f.code)) { t += f.partId === part.id ? -5 : 11 * sev; continue; }   // dead fan: cold fan, warm cabinet
    const heat = HEAT.test(f.code);
    if (f.partId === part.id) t = Math.max(t + (heat ? 50 : 10) * sev, ownSensor(rt, part));
    else t += (heat ? 20 : 4) * sev * near(f.partId, part.id);
  }
  return t;
}

/** Ironbow palette for the thermal camera: 20 °C deep indigo -> 100 °C near white (sRGB, 0..1). */
const STOPS: [number, [number, number, number]][] = [
  [0, [0.07, 0.04, 0.18]], [0.2, [0.23, 0.05, 0.42]], [0.4, [0.56, 0.11, 0.43]], [0.58, [0.82, 0.22, 0.29]],
  [0.72, [0.95, 0.45, 0.17]], [0.86, [0.98, 0.75, 0.14]], [1, [1, 0.97, 0.84]],
];
export const T_MIN = 20, T_MAX = 100;
export function heatColor(tempC: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, (tempC - T_MIN) / (T_MAX - T_MIN)));
  for (let i = 1; i < STOPS.length; i++) {
    const [x1, c1] = STOPS[i];
    if (x <= x1) {
      const [x0, c0] = STOPS[i - 1], k = (x - x0) / (x1 - x0);
      return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
    }
  }
  return STOPS[STOPS.length - 1][1];
}
export const heatGradientCss = `linear-gradient(90deg, ${STOPS.map(([x, c]) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")}) ${x * 100}%`).join(", ")})`;

const na = (tool: Tool, partId: string, detail: string): Reading => ({ tool, partId, value: "--", unit: "", level: "na", detail, gauge: 0 });
const zone = (v: number): Level => (v <= 2.8 ? "ok" : v <= 4.5 ? "watch" : "alarm");

/** Vibration (ISO 10816-3, mm/s RMS) or, on actuators, stroke time. Measured during a jog run if the machine is stopped. */
function pen(sim: TwinSim, part: Part): Reading {
  if (part.category === "electrical" || part.category === "sensor") return na("pen", part.id, "Nothing moves here: use the multimeter on electrical parts and sensors.");
  const faults = machineFaults(sim, part.id), own = faults.find((f) => f.partId === part.id), n = hash01(part.id + "v");
  if (part.category === "actuator") {
    const leak = own && /SEAL|LEAK|PUSH|DIVERT|CLAMP|DOOR|VAC/.test(own.code);
    const s = leak ? 1.9 + n * 0.5 : 1.05 + n * 0.12;
    return { tool: "pen", partId: part.id, value: s.toFixed(2), unit: "s stroke", level: leak ? "alarm" : "ok", gauge: Math.min(1, s / 2.5),
      detail: leak ? "Slow stroke (nominal 1.1 s): pressure is leaking past the seal or the valve." : "Stroke time nominal (1.1 s), end positions reached." };
  }
  if (own && /FAN/.test(own.code)) return { tool: "pen", partId: part.id, value: "0.04", unit: "mm/s", level: "alarm", gauge: 0.02, detail: "No rotation at all: the fan has stopped." };
  if (own && /VAC/.test(own.code)) return { tool: "pen", partId: part.id, value: "-0.21", unit: "bar vacuum", level: "alarm", gauge: 0.3, detail: "Vacuum far below nominal (-0.65 bar): a suction cup or the ejector leaks." };
  const rotating = /brg|gear|g(in|mid|out)|shaft|motor|spindle|coupl|drum|wheel|j\d|fan|screw|auger|pump/i.test(part.id) ? 1.3 : 1;
  let v = (0.55 + n * 0.6) * rotating, detail = "Clean spectrum: 1× running speed only.";
  for (const f of faults) {
    const sev = f.severity === "critical" ? 1 : 0.7;
    if (f.partId === part.id && MECH.test(f.code)) {
      v = (7 + n * 2.2) * sev + 1;
      detail = /BRG/.test(f.code) ? "Peak at the bearing outer-race frequency (BPFO) with harmonics: worn bearing."
        : /GEAR/.test(f.code) ? "Gear-mesh frequency with sidebands: damaged tooth." : /J\d/.test(f.code) ? "Cyclic torque ripple at the reducer: worn gearbox."
        : /TIP/.test(f.code) ? "Jerky wire feed: spatter is blocking the contact tip." : "Chatter at the tooth-pass frequency: worn tool.";
    } else if (f.partId === part.id && ELEC_MOTOR.test(f.code)) {
      v = 4.2 + n * 0.5; detail = "Strong 2× line frequency (100 Hz) peak: electrical origin in the motor.";
    } else if (f.partId === part.id) {
      v = 5 + n * 1.5; detail = "Rough, irregular running: something is wrong with this part.";
    } else if (MECH.test(f.code) && near(f.partId, part.id) > 0) {
      v += 2.6 * sev * near(f.partId, part.id); detail = "Raised broadband level, transmitted from a part nearby.";
    }
  }
  return { tool: "pen", partId: part.id, value: v.toFixed(2), unit: "mm/s", level: zone(v), gauge: Math.min(1, v / 10), detail };
}

/** Multimeter: supplies, drives, I/O, motors (current, insulation), sensors (4-20 mA loop). */
function meter(sim: TwinSim, part: Part): Reading {
  if (part.category !== "electrical" && part.category !== "sensor") return na("meter", part.id, "No electrical connection here: use the vibration pen on moving parts.");
  const own = machineFaults(sim, part.id).find((f) => f.partId === part.id), id = part.id.toLowerCase(), n = hash01(part.id + "m");
  const r = (value: string, unit: string, level: Level, gauge: number, detail: string): Reading => ({ tool: "meter", partId: part.id, value, unit, level, gauge, detail });
  if (/psu/.test(id)) return own ? r("19.6", "V DC", "alarm", 0.55, "Output sags under load, ripple 2.1 Vpp: the power supply is failing.") : r((24 + n * 0.1).toFixed(2), "V DC", "ok", 0.8, "Stable 24 V, ripple below 50 mV.");
  if (/vfd/.test(id)) return own ? r("612", "V DC bus", "alarm", 0.95, "DC bus overvoltage, braking chopper not switching: the drive trips.") : r(String(560 + Math.round(n * 10)), "V DC bus", "ok", 0.75, "DC bus nominal, no stored drive fault.");
  if (/io\d/.test(id)) return own ? r("0.0", "V on ch 3", "alarm", 0.05, "24 V supply OK but channel 3 reads 0 V: the I/O module has an open channel.") : r("24.0", "V", "ok", 0.8, "All 16 channels switch correctly.");
  if (/batt/.test(id)) return own ? r("44.6", "V", "alarm", 0.35, "Cell imbalance 0.31 V: one cell group is dying.") : r((51 + n).toFixed(1), "V", "ok", 0.85, "Pack balanced, 86 % charge.");
  if (/motor|spmot|j\dm|pump|hpu/.test(id)) {
    const rated = 6 + Math.round(n * 14);
    if (!own) return r((rated * (0.55 + n * 0.2)).toFixed(1), `A (rated ${rated})`, "ok", 0.45, "Current normal, insulation above 200 MΩ.");
    if (/COOL/.test(own.code)) return r((rated * 0.15).toFixed(1), `A (rated ${rated})`, "alarm", 0.1, "Almost no current: the pump runs dry, impeller or coupling broken.");
    return r((rated * 1.55).toFixed(1), `A (rated ${rated})`, "alarm", 0.95, "Overcurrent and insulation only 0.4 MΩ: winding damage, the motor must be replaced.");
  }
  if (part.category === "sensor") return own ? (n > 0.5 ? r("0.0", "mA", "alarm", 0, "Open 4-20 mA loop: broken cable or dead sensor.") : r("21.9", "mA", "alarm", 1, "Signal over range: the sensor is faulty or dirty."))
    : r((8 + n * 8).toFixed(1), "mA", "ok", 0.5, "4-20 mA loop in range, signal plausible.");
  return own ? r("0.6", "MΩ", "alarm", 0.1, "Insulation breakdown: this part is damaged.") : r("> 200", "MΩ", "ok", 0.9, "Continuity OK, insulation above 200 MΩ.");
}

export function probe(sim: TwinSim, partId: string, tool: Tool): Reading {
  const part = partById(partId);
  if (!part) return na(tool, partId, "Unknown part");
  if (tool === "pen") return pen(sim, part);
  if (tool === "meter") return meter(sim, part);
  const t = partTemp(sim, part);
  return { tool, partId, value: t.toFixed(1), unit: "°C", level: t > 70 ? "alarm" : t > 55 ? "watch" : "ok", gauge: (t - T_MIN) / (T_MAX - T_MIN), detail: "Surface temperature (emissivity 0.95)." };
}

/** What the AI assistant suggests for a work order: right ~75 % of the time (like the T19 Bayesian network). */
export function aiSuggestion(jobId: string, partId: string): { partId: string; p: number } {
  const m = machineOfPart(partId);
  const x = hash01(jobId + partId), p = Math.round(55 + hash01(jobId) * 35);
  if (x < 0.75 || !m) return { partId, p };
  const others = MACHINE[m.id].faults.map((f) => f.partId).filter((id) => id !== partId);
  return { partId: others[Math.floor(hash01(jobId + "alt") * others.length)] ?? partId, p: Math.round(p * 0.7) };
}
