// Failures that happen in real plants and that nobody put into the component library. The engine knows them, the agents do
// not: a test makes sure that no agent reads this file. They show whether the agents admit what they do not know, ask a
// person, and learn. Patterns follow maintenance practice, sizes are assumptions like those of the library.
import { MODES, type Mode, type PartType } from "./library";

export interface Stranger extends Mode { type: PartType; seen: string }          // seen: what a person finds who looks at the machine
const like = (type: PartType, code: string, name: string, seen: string, sense: string, gain: Mode["gain"], hours: [number, number], minutes: number, step: string, notice = 0.6): Stranger => ({
  type, code, name, seen, cause: seen, share: 0, hours, stress: 2, gain, notice, sense, minutes, skill: "mechanical", tool: "look", finding: seen,
  steps: ["Open the guard", step, "Clean the seat and check it for marks", "Turn it by hand", "Refit the guard"],
});
export const STRANGERS: Stranger[] = [
  like("motor", "X-BRAKE", "Dragging brake", "the holding brake of the motor does not open fully, it smells and is blue from heat", "a smell of hot brake lining", { current: 0.6, cycle: 0.15, temperature: 0.45 }, [24, 36], 40, "Swap the motor with its brake"),
  like("bearing", "X-CREEP", "Bearing creeps on its shaft", "the inner ring turns on the shaft, there is red dust around it", "red dust around the shaft", { temperature: 0.6, vibration: 0.15, cycle: 0.06, current: 0.2 }, [24, 38], 50, "Draw the bearing and fit a new one with a tight seat"),
  like("gearbox", "X-OIL", "Wrong oil", "after the last service somebody filled in an oil that is far too thick", "a groan at every start", { current: 0.3, cycle: 0.18, particles: 0.8, temperature: 0.12 }, [30, 44], 55, "Drain the oil, flush, and fill in the right one"),
  like("cylinder", "X-HOSE", "Leaking air hose", "an air hose rubs on the frame and hisses, the clamp gets too little air", "a hiss of air", { pressure: -0.5, cycle: 0.1, current: 0.05 }, [20, 32], 25, "Swap the hose and the cylinder port"),
  like("pump", "X-STRAIN", "Blocked suction strainer", "rags in the suction strainer, the pump starves", "a rattle like gravel", { flow: -0.5, pressure: -0.6, vibration: 0.3 }, [18, 30], 45, "Clean the strainer and refit the pump"),
  like("belt", "X-SENSOR", "Slipping encoder wheel", "the wheel that measures the belt speed slips, the drive hunts for the right speed", "a belt that speeds up and slows down", { cycle: 0.35, vibration: 0.1, current: -0.08 }, [20, 32], 20, "Swap the encoder wheel and the belt set"),
];
for (const s of STRANGERS) MODES[s.code] = s;
export const isStranger = (code: string | undefined) => !!code && code.startsWith("X-");
