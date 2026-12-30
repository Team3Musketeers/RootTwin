// The component library: the reason why RootTwin fits any company. Machines differ, their components repeat. Each entry
// says how a standard component wears out, what the sensors show meanwhile, when a person on a round would notice, which
// quick check proves it, and how it is replaced. A plant pack (config/plants/*.json) only lists which ones it has.
// Adding a component = one entry here + one model in scene/models.ts. Nothing else knows the types by name.
//
// Honesty: the shapes of the curves follow maintenance practice (bearing faults show in vibration first, dirty filters in
// pressure...). The numbers are assumptions chosen for a demonstration, and hours stand for the weeks of a real machine.

export type Measure = "vibration" | "temperature" | "current" | "cycle" | "pressure" | "flow" | "particles";
export type Skill = "mechanical" | "electrical";
export type Tool = "pen" | "camera" | "meter" | "watch" | "oil" | "look" | "strobe";
export type PartType = "motor" | "coupling" | "gearbox" | "belt" | "shaft" | "bearing" | "pump" | "seal" | "cylinder" | "valve" | "filter" | "screw"
  | "fan" | "chain" | "brake" | "gripper" | "heater" | "hose" | "guide" | "cooler";

export interface Mode {
  code: string;
  name: string;                                   // what fails
  cause: string;                                  // the usual reason
  share: number;                                  // part of this component's failures (sums to 1)
  hours: [number, number];                        // demo hours from the first damage to the stop, at nominal speed
  stress: number;                                 // wear rate = speed ^ stress: how much slowing down helps
  gain: Partial<Record<Measure, number>>;         // relative change of each measure at the moment of failure
  notice: number;                                 // damage (0..1) from which a person on a round can notice
  sense: string;                                  // how that person notices
  scrap?: number;                                 // share of bad units just before the failure
  minutes: number;                                // planned replacement, lockout not included
  skill: Skill;
  tool: Tool;                                     // the quick check that proves it, machine running
  finding: string;                                // what that check shows
  steps: string[];                                // after the lockout
}
export interface Component { type: PartType; name: string; does: string; rate: number; modes: Mode[] }

export const MEASURE: Record<Measure, { name: string; unit: string; noise: number; near: number; normal: number }> = {
  // noise: relative scatter of one reading · near: share of the effect seen from a neighbour component · normal: default value
  vibration: { name: "Vibration", unit: "mm/s", noise: 0.05, near: 0.3, normal: 1.8 },
  temperature: { name: "Temperature", unit: "°C", noise: 0.012, near: 0.25, normal: 55 },
  current: { name: "Motor current", unit: "A", noise: 0.025, near: 0.9, normal: 12 },
  cycle: { name: "Cycle time", unit: "s", noise: 0.012, near: 1, normal: 57 },
  pressure: { name: "Pressure", unit: "bar", noise: 0.02, near: 0.5, normal: 6 },
  flow: { name: "Flow", unit: "m3/h", noise: 0.02, near: 0.5, normal: 40 },
  particles: { name: "Oil particles", unit: "ppm", noise: 0.08, near: 0, normal: 40 },
};
export const TOOL: Record<Tool, { name: string; minutes: number; asks: string }> = {
  pen: { name: "Vibration analyser", minutes: 4, asks: "Hold the vibration analyser on the housing at the" },
  camera: { name: "Thermal camera", minutes: 3, asks: "Point the thermal camera at the" },
  meter: { name: "Clamp meter", minutes: 6, asks: "In the cabinet, put the clamp meter on the supply lead of the" },
  watch: { name: "Stopwatch", minutes: 3, asks: "Time three cycles at the" },
  oil: { name: "Oil sample", minutes: 10, asks: "Take an oil sample at the sampling valve of the" },
  look: { name: "Flashlight", minutes: 3, asks: "Look through the guard at the" },
  strobe: { name: "Strobe lamp", minutes: 3, asks: "Shine the strobe lamp through the guard at the" },
};
/** Every check is done from outside the guard while the machine runs. Live leads in a cabinet are for electricians only. */
export const mayUse = (p: { readonly skills: readonly string[] }, tool: Tool) => tool !== "meter" || p.skills.includes("electrical");

/** `rate`: how often this type fails compared with the others (bearings lead every published motor study). */
export const LIBRARY: Record<PartType, Component> = {
  bearing: { type: "bearing", name: "Rolling bearing", does: "Carries a turning shaft with almost no friction.", rate: 5, modes: [
    { code: "BRG-SPALL", name: "Outer race spalling", cause: "Metal fatigue under load: a flake breaks out of the raceway and every ball hits the hole.", share: 0.65, hours: [30, 46], stress: 2,
      gain: { vibration: 2.6, temperature: 0.4, current: 0.1, cycle: 0.03 }, notice: 0.55, sense: "a grinding noise", minutes: 45, skill: "mechanical", tool: "pen", finding: "a peak at the outer race frequency",
      steps: ["Open the guard and pull the cover", "Draw the worn bearing off the shaft", "Check the shaft seat for marks", "Warm the new bearing to 80 °C and slide it on", "Grease it, refit the cover, spin by hand"] },
    { code: "BRG-LUBE", name: "Dry running", cause: "The grease is used up or washed out, metal touches metal.", share: 0.35, hours: [16, 26], stress: 2.5,
      gain: { temperature: 0.75, vibration: 0.8, current: 0.16 }, notice: 0.5, sense: "heat on the back of the hand", minutes: 40, skill: "mechanical", tool: "camera", finding: "a hot ring around the shaft",
      steps: ["Let it cool, open the guard, pull the cover", "Draw the overheated bearing off the shaft", "Clean out the old grease", "Fit and grease the new bearing", "Refit the cover and spin by hand"] }] },
  motor: { type: "motor", name: "Electric motor", does: "Turns electricity into rotation.", rate: 2, modes: [
    { code: "MOT-WIND", name: "Winding insulation ageing", cause: "Heat makes the varnish brittle. Every 10 °C more halves its life.", share: 0.6, hours: [22, 34], stress: 4,
      gain: { temperature: 0.7, current: 0.5, vibration: 0.2 }, notice: 0.6, sense: "a smell of hot varnish", minutes: 75, skill: "electrical", tool: "meter", finding: "a leakage current to earth",
      steps: ["Prove that the terminals are dead", "Mark and disconnect the cables", "Unbolt the motor and take it out with a hoist", "Set the new motor on its marks and align it", "Reconnect and check the direction of rotation"] },
    { code: "MOT-ROTOR", name: "Broken rotor bar", cause: "Many heavy starts crack a bar of the rotor cage.", share: 0.4, hours: [30, 44], stress: 3,
      gain: { vibration: 1.5, current: 0.32, temperature: 0.2 }, notice: 0.6, sense: "a slow beat in the hum", minutes: 75, skill: "electrical", tool: "meter", finding: "a current that swings with the slip",
      steps: ["Prove that the terminals are dead", "Mark and disconnect the cables", "Unbolt the motor and take it out with a hoist", "Set the new motor on its marks and align it", "Reconnect and check the direction of rotation"] }] },
  coupling: { type: "coupling", name: "Jaw coupling", does: "Joins two shafts and forgives small errors between them.", rate: 2, modes: [
    { code: "CPL-SPIDER", name: "Torn spider", cause: "The rubber star between the jaws hardens and tears.", share: 0.6, hours: [24, 36], stress: 2,
      gain: { vibration: 1.7, cycle: 0.05, temperature: 0.1 }, notice: 0.6, sense: "a knock at every start", minutes: 30, skill: "mechanical", tool: "look", finding: "rubber dust under the coupling",
      steps: ["Remove the coupling guard", "Slide the hubs apart", "Replace the spider", "Close the hubs to the marked gap", "Check the alignment with a ruler and refit the guard"] },
    { code: "CPL-ALIGN", name: "Misaligned shafts", cause: "A foot bolt came loose and the motor moved.", share: 0.4, hours: [28, 42], stress: 2,
      gain: { vibration: 1.9, temperature: 0.22, current: 0.1 }, notice: 0.6, sense: "a shaking frame", minutes: 40, skill: "mechanical", tool: "pen", finding: "a strong peak at twice the shaft speed",
      steps: ["Remove the coupling guard", "Loosen the motor feet", "Align with the laser tool", "Tighten the feet crosswise", "Check the alignment again and refit the guard"] }] },
  gearbox: { type: "gearbox", name: "Gearbox", does: "Trades speed for force.", rate: 1.5, modes: [
    { code: "GBX-PIT", name: "Tooth pitting", cause: "Contact fatigue: small craters grow on the flanks of the teeth.", share: 0.65, hours: [40, 58], stress: 3,
      gain: { vibration: 1.8, particles: 4, temperature: 0.25 }, notice: 0.6, sense: "a whine that follows the speed", minutes: 90, skill: "mechanical", tool: "oil", finding: "bright steel flakes in the oil",
      steps: ["Let it cool, drain the oil into a clean tray", "Lift the upper housing", "Swap the damaged wheel and its pinion", "Check the tooth contact with marking paste", "Flush, close, fill with fresh oil, turn by hand"] },
    { code: "GBX-OIL", name: "Oil loss", cause: "A shaft seal leaks and the teeth run dry.", share: 0.35, hours: [18, 28], stress: 2,
      gain: { temperature: 0.85, vibration: 0.6, particles: 1.5 }, notice: 0.45, sense: "oil on the floor", minutes: 50, skill: "mechanical", tool: "camera", finding: "a hot housing with a cold sump",
      steps: ["Let it cool, drain what is left of the oil", "Replace the shaft seal", "Clean the breather, look at the teeth", "Fill to the middle of the sight glass", "Turn by hand and check for drops"] }] },
  belt: { type: "belt", name: "Belt drive", does: "Carries power between two pulleys.", rate: 3, modes: [
    { code: "BLT-SLIP", name: "Slipping belt", cause: "The belt stretches, glazes and cracks until it slips.", share: 1, hours: [18, 30], stress: 2,
      gain: { cycle: 0.22, temperature: 0.3, vibration: 0.5 }, notice: 0.5, sense: "a squeal at start", minutes: 25, skill: "mechanical", tool: "look", finding: "a slack side that whips and black dust below",
      steps: ["Remove the belt guard", "Slack the tension slide", "Swap the full set of belts", "Set the tension with the gauge", "Refit the guard"] }] },
  shaft: { type: "shaft", name: "Shaft", does: "Carries the torque from one component to the next.", rate: 0.5, modes: [
    { code: "SHF-CRACK", name: "Fatigue crack", cause: "A crack starts at the keyway and grows with every turn.", share: 1, hours: [34, 50], stress: 4,
      gain: { vibration: 1.6, temperature: 0.05 }, notice: 0.75, sense: "a wobble you can see", minutes: 110, skill: "mechanical", tool: "pen", finding: "once and twice per turn peaks that grow together",
      steps: ["Support the load", "Pull the bearings and the hub", "Take the shaft out", "Fit the new shaft with its key", "Refit, align and turn by hand"] }] },
  pump: { type: "pump", name: "Pump", does: "Moves a liquid or pulls a vacuum.", rate: 2.5, modes: [
    { code: "PMP-CAV", name: "Cavitation", cause: "Too little pressure at the inlet: vapour bubbles collapse on the vanes and eat the metal.", share: 1, hours: [24, 38], stress: 5,
      gain: { flow: -0.4, vibration: 1.5, pressure: -0.35, current: -0.1, cycle: 0.08 }, notice: 0.45, sense: "a sound like gravel in the pipe", minutes: 80, skill: "mechanical", tool: "pen", finding: "a broad crackling noise without a peak",
      steps: ["Close the valves on both sides", "Drain and open the casing", "Swap the impeller or rotor, check its clearance", "Check the suction side, or it comes back", "Close, prime and vent"] }] },
  seal: { type: "seal", name: "Shaft seal", does: "Keeps the liquid in and the dirt out.", rate: 3, modes: [
    { code: "SEA-LEAK", name: "Leaking seal", cause: "The sealing faces wear or run dry once.", share: 1, hours: [18, 30], stress: 1.5,
      gain: { pressure: -0.4, temperature: 0.2 }, notice: 0.4, sense: "drops under the shaft", minutes: 45, skill: "mechanical", tool: "look", finding: "a wet trace that grows",
      steps: ["Close the valves, release the pressure, drain it", "Pull the coupling half", "Swap the seal, never touch the faces", "Refit the coupling", "Fill, vent and look for drops"] }] },
  cylinder: { type: "cylinder", name: "Cylinder", does: "Pushes and pulls with air or oil.", rate: 2.5, modes: [
    { code: "CYL-LEAK", name: "Worn piston seal", cause: "The pressure slips past the piston and the stroke gets slow.", share: 1, hours: [22, 36], stress: 1.5,
      gain: { cycle: 0.3, pressure: -0.28, temperature: 0.12 }, notice: 0.55, sense: "a slow, soft stroke", scrap: 0.08, minutes: 50, skill: "mechanical", tool: "watch", finding: "strokes that take a third longer",
      steps: ["Lower the load, release the pressure, check for zero", "Undo the rod end and the ports", "Swap the cylinder", "Tighten the ports, check the hoses", "Vent it, cycle slowly, look for leaks"] }] },
  valve: { type: "valve", name: "Control valve", does: "Opens and closes the way for air, oil or water.", rate: 3, modes: [
    { code: "VLV-STICK", name: "Sticking spool", cause: "Varnish and dirt make the spool hesitate.", share: 1, hours: [14, 24], stress: 1,
      gain: { cycle: 0.28, current: 0.12, pressure: -0.1 }, notice: 0.6, sense: "a stutter in the movement", scrap: 0.05, minutes: 20, skill: "electrical", tool: "watch", finding: "strokes that hesitate at the start",
      steps: ["Lower the load, release the pressure, check for zero", "Unplug the coil", "Lift the valve off, renew the small seals", "Bolt the new valve on its base plate", "Plug in and test by hand"] }] },
  filter: { type: "filter", name: "Filter", does: "Keeps particles out of the circuit.", rate: 4, modes: [
    { code: "FLT-CLOG", name: "Clogged filter", cause: "It did its job and is full.", share: 1, hours: [12, 22], stress: 1,
      gain: { pressure: 1.6, flow: -0.35, temperature: 0.12, cycle: 0.06 }, notice: 0.6, sense: "a red mark on the gauge", scrap: 0.04, minutes: 15, skill: "mechanical", tool: "look", finding: "the clogging gauge in the red",
      steps: ["Release the pressure, check for zero", "Unscrew the bowl", "Swap the cartridge", "Oil the seal and close", "Vent and reset the gauge"] }] },
  screw: { type: "screw", name: "Ball screw", does: "Turns rotation into an exact straight movement.", rate: 1.5, modes: [
    { code: "SCR-WEAR", name: "Worn ball nut", cause: "The balls and the thread wear, play appears.", share: 1, hours: [34, 50], stress: 2,
      gain: { current: 0.4, vibration: 0.9, cycle: 0.08 }, notice: 0.65, sense: "marks on the finished parts", scrap: 0.1, minutes: 95, skill: "mechanical", tool: "meter", finding: "a motor current that jumps at every reversal",
      steps: ["Support the axis", "Undo the nut housing", "Swap the screw with its nut", "Set the preload", "Measure the backlash and set the zero point"] }] },
  fan: { type: "fan", name: "Radial fan", does: "Moves air to cool, dry or extract.", rate: 2.5, modes: [
    { code: "FAN-DUST", name: "Dust on the blades", cause: "Dust sticks to the wheel. Then a lump breaks off and the wheel is out of balance.", share: 0.75, hours: [26, 40], stress: 2,
      gain: { vibration: 2.2, flow: -0.3, temperature: 0.18 }, notice: 0.55, sense: "a hum that shakes the duct", minutes: 40, skill: "mechanical", tool: "pen", finding: "one strong peak at once per turn",
      steps: ["Open the inspection door", "Block the wheel: a draught can turn it", "Scrape and brush every blade", "Look for cracks at the blade roots", "Take the block out, turn by hand: it must stop anywhere", "Close the door"] },
    { code: "FAN-BLADE", name: "Cracked blade", cause: "Rust and vibration start a crack at the root of a blade.", share: 0.25, hours: [14, 24], stress: 3,
      gain: { vibration: 3, flow: -0.08 }, notice: 0.65, sense: "a tick with every turn", minutes: 90, skill: "mechanical", tool: "strobe", finding: "a dark line at the root of one blade: stop it at once",
      steps: ["Take off the inlet guard and the inlet cone", "Block the wheel", "Draw the wheel off the shaft", "Fit the new wheel and its key", "Refit the cone, check its gap all around", "Take the block out, close, test run and balance"] }] },
  chain: { type: "chain", name: "Chain drive", does: "Carries force without slip, also when it is hot or dirty.", rate: 2, modes: [
    { code: "CHN-WEAR", name: "Worn chain", cause: "Pins and bushes wear, the chain gets longer and climbs up the teeth.", share: 0.75, hours: [30, 46], stress: 1.5,
      gain: { vibration: 1.2, cycle: 0.14, current: 0.1 }, notice: 0.6, sense: "a rattle and a slack side that whips", scrap: 0.03, minutes: 50, skill: "mechanical", tool: "strobe", finding: "links that lift off the sprocket",
      steps: ["Slack the tensioner", "Open the connecting link", "Swap the chain, and the sprockets if their teeth are hooked", "Close the link, closed end of the clip leading", "Set the slack", "Oil it between the plates"] },
    { code: "CHN-DRY", name: "Dry chain", cause: "The drip oiler is empty and the joints seize.", share: 0.25, hours: [16, 28], stress: 2,
      gain: { vibration: 0.5, temperature: 0.45, current: 0.28, cycle: 0.04 }, notice: 0.5, sense: "a squeak and red dust", minutes: 40, skill: "mechanical", tool: "camera", finding: "a chain that is warmer than its sprockets",
      steps: ["Let it cool, slack the tensioner", "Brush off the red dust", "Free stiff links with oil, or swap the whole chain", "Set the slack", "Fill the oiler and count the drops"] }] },
  brake: { type: "brake", name: "Disc brake", does: "Stops the shaft and holds the load, also without current.", rate: 1.5, modes: [
    { code: "BRK-WEAR", name: "Worn pads", cause: "Every stop takes some lining off the pads. The gap grows until the magnet can hardly pull them open.", share: 0.7, hours: [28, 42], stress: 1,
      gain: { temperature: 0.4, current: 0.22, cycle: 0.2 }, notice: 0.6, sense: "a late start and a burnt smell", minutes: 60, skill: "mechanical", tool: "watch", finding: "starts and stops that come late",
      steps: ["Support the load: the brake no longer holds it", "Pull the calliper open and pin it", "Swap both pads", "Set the gap on both sides with a feeler gauge", "Open and close it ten times by hand", "Time one stop"] },
    { code: "BRK-DRAG", name: "Dragging brake", cause: "The rectifier gives the magnet too little voltage, the calliper stays half closed and the pads rub all the time.", share: 0.3, hours: [12, 20], stress: 2,
      gain: { temperature: 0.8, current: 0.35, cycle: 0.05 }, notice: 0.5, sense: "a hot disc", minutes: 35, skill: "electrical", tool: "meter", finding: "a coil current that is too low",
      steps: ["Prove that the terminals are dead", "Support the load", "Swap the rectifier", "Measure the coil, check the pads for burns", "Test release and stop"] }] },
  gripper: { type: "gripper", name: "Parallel gripper", does: "Takes parts between two jaws, holds them and sets them down.", rate: 3, modes: [
    { code: "GRP-PAD", name: "Worn jaw pads", cause: "The pads wear smooth and tear. Parts slip and have to be gripped twice.", share: 0.7, hours: [16, 28], stress: 1,
      gain: { cycle: 0.24, flow: 0.2 }, notice: 0.55, sense: "parts that sit askew", scrap: 0.07, minutes: 15, skill: "mechanical", tool: "look", finding: "torn pads without their ribs",
      steps: ["Switch off the air and let the rest out", "Open the jaws by hand and take the part out", "Undo the pads and clean their seats", "Fit the new pair", "Grip one part over a mat"] },
    { code: "GRP-DUST", name: "Dust in the jaw guide", cause: "Chips and dust get under the jaws and grind the guide. They tilt, jam and close late.", share: 0.3, hours: [14, 24], stress: 1,
      gain: { vibration: 0.35, cycle: 0.2 }, notice: 0.6, sense: "a scraping and jaws that jerk", scrap: 0.05, minutes: 40, skill: "mechanical", tool: "watch", finding: "jaws that close late and in jerks",
      steps: ["Switch off the air and let the rest out", "Pull both jaws off the guide", "Clean the guide and swap its worn strips", "Grease it and move the jaws by hand", "Check the play and time one grip"] }] },
  heater: { type: "heater", name: "Flow heater", does: "Turns electricity into heat for water, oil or air.", rate: 2.5, modes: [
    { code: "HTR-OPEN", name: "Burnt-out element", cause: "Scale or dust makes one spot too hot, and one element after the other burns through.", share: 0.6, hours: [12, 22], stress: 0,
      gain: { current: -0.36, cycle: 0.14, temperature: -0.1 }, notice: 0.65, sense: "goods that stay cold", scrap: 0.12, minutes: 65, skill: "electrical", tool: "meter", finding: "one phase with less current",
      steps: ["Prove that the terminals are dead", "Wait until it is below 40 °C, drain it if it holds liquid", "Mark and disconnect the element", "Clean off scale or dust, swap it and its seal", "Measure resistance and insulation", "Refill and vent if drained, heat up slowly"] },
    { code: "HTR-LOOSE", name: "Loose terminal", cause: "Heat and cold work the screw loose, the joint gets hot and burns.", share: 0.4, hours: [10, 18], stress: 0,
      gain: { temperature: 0.6, current: -0.12 }, notice: 0.6, sense: "a smell from the terminal box", minutes: 25, skill: "electrical", tool: "camera", finding: "a hot spot on the closed terminal box",
      steps: ["Prove that the terminals are dead", "Cut off the burnt end", "Fit a new terminal", "Tighten it with the torque screwdriver", "Look again with the camera under load"] }] },
  hose: { type: "hose", name: "Hose", does: "Carries oil, air or water to a part that moves.", rate: 3, modes: [
    { code: "HSE-CHAFE", name: "Chafed hose", cause: "It rubs on an edge until the cover and the wire below are through.", share: 1, hours: [22, 36], stress: 1,
      gain: { pressure: -0.32, cycle: 0.12, flow: 0.18 }, notice: 0.45, sense: "a wet film under the machine", minutes: 35, skill: "mechanical", tool: "look", finding: "a rubbed spot on the cover. Bare wire: stop at once",
      steps: ["Lower the load, empty the accumulator, check for zero pressure", "Undo both ends and plug the ports", "Fit the new hose without a twist", "Clamp it clear of the edge", "Fill, vent, and look for leaks with a card, never with the hand"] }] },
  guide: { type: "guide", name: "Linear guide", does: "Carries a slide on an exact straight line.", rate: 1.5, modes: [
    { code: "GDE-DRY", name: "Dry carriage", cause: "The grease line is blocked, dirt gets in and the balls wear the rail.", share: 1, hours: [30, 46], stress: 2,
      gain: { vibration: 1.1, current: 0.35, temperature: 0.15, cycle: 0.05 }, notice: 0.65, sense: "a scraping along the travel", scrap: 0.08, minutes: 80, skill: "mechanical", tool: "look", finding: "dull stripes and rust on the rail",
      steps: ["Support the slide", "Unbolt the carriage, push it off the end of the rail", "Slide the new one on, swap the rail too if it is marked", "Tighten along the reference edge", "Open the grease line and pump until it shows", "Measure play and travel"] }] },
  cooler: { type: "cooler", name: "Oil cooler", does: "Takes the heat out of oil or water.", rate: 2, modes: [
    { code: "CLR-FOUL", name: "Fouled cooler", cause: "Dust between the fins or sludge in the tubes keeps the heat in.", share: 1, hours: [20, 34], stress: 1,
      gain: { temperature: 0.45, pressure: 0.35, flow: -0.25 }, notice: 0.55, sense: "oil too hot to touch", minutes: 45, skill: "mechanical", tool: "camera", finding: "inlet and outlet with nearly the same colour",
      steps: ["Let it cool, close the valves, release the pressure", "Blow the fins out against the air flow", "Swap or flush the core", "Check the seals", "Fill, vent, compare inlet and outlet"] }] },
};
export const MODES: Record<string, Mode & { type: PartType }> = Object.fromEntries(Object.values(LIBRARY).flatMap((c) => c.modes.map((m) => [m.code, { ...m, type: c.type }])));

/** A name inside a sentence: "Input bearing" becomes "input bearing", "V-belt drive" and "CNC" stay. */
export const low = (s: string) => (/^[A-ZÀ-Þ][a-zà-ÿ]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

// ------------------------------------------------------------------ physics of standard parts: exact on any machine
/** ISO 15 boundary dimensions (mm) and the ball set of common deep groove bearings (makers' data, rounded). */
export const BEARINGS: Record<string, { d: number; D: number; B: number; balls: number; ball: number }> = {
  "6205": { d: 25, D: 52, B: 15, balls: 9, ball: 7.94 }, "6206": { d: 30, D: 62, B: 16, balls: 9, ball: 9.53 }, "6208": { d: 40, D: 80, B: 18, balls: 9, ball: 11.91 },
  "6210": { d: 50, D: 90, B: 20, balls: 10, ball: 12.7 }, "6308": { d: 40, D: 90, B: 23, balls: 8, ball: 15.08 }, "6310": { d: 50, D: 110, B: 27, balls: 8, ball: 19.05 },
  "6312": { d: 60, D: 130, B: 31, balls: 8, ball: 22.23 }, "6314": { d: 70, D: 150, B: 35, balls: 8, ball: 25.4 },
};
/** Frequencies (Hz) at which a damaged race, ball or cage knocks, for a given shaft speed. Contact angle 0. */
export function bearingTones(name: string, rpm: number, pitch?: number) {
  const b = BEARINGS[name] ?? BEARINGS["6310"], fr = rpm / 60, q = b.ball / (pitch ?? (b.d + b.D) / 2);
  return { shaft: fr, outer: (b.balls / 2) * fr * (1 - q), inner: (b.balls / 2) * fr * (1 + q), ball: (fr / q) * (1 - q * q), cage: (fr / 2) * (1 - q) };
}
/** Tooth mesh frequency (Hz) of the first stage. */
export const meshTone = (teeth: number, rpm: number) => (teeth * rpm) / 60;
/** What a vibration analyser looks for on this part: names and frequencies (Hz), from its size and the speed of its shaft. */
export function tones(s: { type: PartType; bearing?: string; teeth?: number[]; vanes?: number }, rpm: number): [string, number][] {
  const fr = rpm / 60;
  switch (s.type) {
    case "bearing": { const b = bearingTones(s.bearing ?? "6310", rpm); return [["Shaft", b.shaft], ["Damaged outer race", b.outer], ["Damaged inner race", b.inner], ["Damaged ball", b.ball], ["Cage", b.cage]]; }
    case "gearbox": { const [z1, z2] = s.teeth ?? [14, 36]; return [["Input shaft", fr], ["Output shaft", (fr * z1) / z2], ["Tooth mesh", meshTone(z1, rpm)]]; }
    case "pump": return [["Shaft", fr], ["Vanes", fr * (s.vanes ?? 7)]];
    case "fan": return [["Once per turn", fr], ["Blades", fr * (s.vanes ?? 11)]];
    case "chain": return [["Input shaft", fr], ["Chain links", meshTone(s.teeth?.[0] ?? 17, rpm)]];
    case "coupling": case "shaft": return [["Once per turn", fr], ["Twice per turn", 2 * fr]];
    default: return [];
  }
}
