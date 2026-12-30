// The trouble a shift can bring. Each scenario teaches one thing; `anything()` mixes them for the comparison runs.
import { LIBRARY, type PartType } from "./library";
import type { Plant } from "./pack";
import type { Happening, Scenario } from "./session";
import { Rng } from "./world";

export const SCENARIOS: Scenario[] = [
  { id: "quiet-bearing", title: "The quiet bearing", plant: "roottwin-line", hours: 48, seed: 11,
    story: "The press runs fine. Somewhere inside, a flake has just broken out of a bearing race. There is no spare on the shelf.",
    lesson: "Hours of warning are only worth something if the spare, the person and the stop fit together.",
    happenings: [{ at: 200, do: "wear", comp: "PRS.bearing", mode: "BRG-SPALL", hours: 30 }] },
  { id: "two-at-once", title: "Two at once", plant: "roottwin-line", hours: 48, seed: 23,
    story: "A torn coupling on the press and a slipping belt on the conveyor, in the same shift. One mechanic is on duty.",
    lesson: "The loudest problem is not always the most expensive one. Compare the price of waiting.",
    happenings: [{ at: 150, do: "wear", comp: "PRS.coupling", mode: "CPL-SPIDER", hours: 20 }, { at: 190, do: "wear", comp: "CNV.belt", mode: "BLT-SLIP", hours: 17 }, { at: 700, do: "wear", comp: "WLD.clamp", mode: "CYL-LEAK", hours: 24 }] },
  { id: "late-truck", title: "The late truck", plant: "roottwin-line", hours: 60, seed: 37,
    story: "A motor winding ages while the supplier falls ten hours behind, and a customer calls with a rush order.",
    lesson: "Slowing down is also a decision. It buys the hours that the supplier lost.",
    happenings: [{ at: 160, do: "wear", comp: "CNC.motor", mode: "MOT-WIND", hours: 27 }, { at: 420, do: "supplier", hours: 10 }, { at: 560, do: "rush", order: { id: "RUSH-7", customer: "Racing team", units: 90, dueHour: 20, latePerHour: 3000 } }] },
  { id: "lying-sensor", title: "The lying sensor", plant: "roottwin-line", hours: 36, seed: 41,
    story: "A temperature climbs hour after hour. Everything else says that the machine is fine.",
    lesson: "Stopping a healthy machine is also a loss. One minute with a thermal camera can save it.",
    happenings: [{ at: 180, do: "creep", tag: "PRS_BEARING_TEMPERATURE", perHour: 0.035 }, { at: 900, do: "wear", comp: "CNC.filter", mode: "FLT-CLOG", hours: 14 }] },
  { id: "empty-night", title: "The empty night", plant: "roottwin-line", hours: 48, seed: 53,
    story: "The night mechanic is ill. A cylinder seal gives up slowly, and the gearbox loses oil.",
    lesson: "A plan needs a person. Look at the shifts before you look at the clock.",
    happenings: [{ at: 300, do: "away", who: "yanis", hours: 30 }, { at: 330, do: "wear", comp: "PRS.gearbox", mode: "GBX-OIL", hours: 22 }, { at: 520, do: "wear", comp: "PRS.cylinder", mode: "CYL-LEAK", hours: 25 }] },
  { id: "filler", title: "The filler decides", plant: "bottling-plant", hours: 48, seed: 61,
    story: "Same agents, another company: a bottling line with French tag names, small buffers and thin margins.",
    lesson: "The components are the same everywhere. Only the numbers around them change.",
    happenings: [{ at: 170, do: "wear", comp: "FIL.bearing", mode: "BRG-LUBE", hours: 20 }, { at: 600, do: "wear", comp: "CAP.valve", mode: "VLV-STICK", hours: 18 }, { at: 1300, do: "wear", comp: "PKR.cylinder", mode: "CYL-LEAK", hours: 22 }] },
  { id: "stranger", title: "The stranger", plant: "bottling-plant", hours: 60, seed: 2,
    story: "The rinser draws a little more current than yesterday. It is a failure that nobody ever put into the library of the agents.",
    lesson: "An honest agent says what it does not know. Then a person teaches it, once.",
    happenings: [{ at: 170, do: "wear", comp: "RIN.motor", mode: "X-BRAKE", hours: 30 }, { at: 1500, do: "wear", comp: "FIL.motor", mode: "X-BRAKE", hours: 28 }] },
  { id: "city-water", title: "A city drinks", plant: "water-station", hours: 60, seed: 71,
    story: "Three big pumps, two are enough. Nobody works at night. A seal starts to leak on one of them.",
    lesson: "A machine with a twin can stop in daylight. A single one cannot.",
    happenings: [{ at: 200, do: "wear", comp: "PMP.seal", mode: "SEA-LEAK", hours: 24 }, { at: 500, do: "wear", comp: "BST.bearing", mode: "BRG-SPALL", hours: 34 }] },
  { id: "lights-out", title: "Lights out", plant: "moulding-plant", hours: 48, seed: 14,
    story: "Medicine caps, one shot every twelve seconds. At ten in the evening the last person goes home and the machines go on. Dust settles in the oil cooler.",
    lesson: "At night nobody can notice anything. What will break at night has to be found before the last person leaves.",
    happenings: [{ at: 180, do: "wear", comp: "IMM.cooler", mode: "CLR-FOUL", hours: 15 }, { at: 960, do: "wear", comp: "ROB.gripper", mode: "GRP-PAD", hours: 22 }] },
];

/** A random but repeatable stretch of bad luck for any plant. Where parts last longer it is as many times longer, with as many faults. */
export function anything(plant: Plant, seed: number, stretch = 72): Scenario {
  const hours = stretch * plant.life;
  const r = new Rng(seed * 7919 + 13), happenings: Happening[] = [], used = new Set<number>(), total = plant.comps.reduce((a, c) => a + LIBRARY[c.type].rate, 0);
  const pick = () => { let x = r.next() * total; for (const c of plant.comps) if ((x -= LIBRARY[c.type].rate) <= 0) return c; return plant.comps[0]; };
  const faults = 1 + Math.floor(r.next() * 3);
  for (let i = 0; i < faults; i++) {
    const c = pick(), modes = LIBRARY[c.type].modes, m = modes[r.next() < modes[0].share ? 0 : modes.length - 1];
    if (used.has(c.station)) continue;
    used.add(c.station);
    happenings.push({ at: Math.round(r.between(120, (stretch - 40) * 60) * plant.life), do: "wear", comp: c.key, mode: m.code, hours: r.between(...m.hours) * plant.life });
  }
  const real = plant.signals.filter((s) => !s.virtual && !used.has(s.station));
  if (r.next() < 0.3 && real.length) { const s = real[Math.floor(r.next() * real.length)]; happenings.push({ at: Math.round(r.between(120, 1800) * plant.life), do: "creep", tag: s.tag, perHour: (r.between(0.02, 0.05) * (r.next() < 0.7 ? 1 : -1)) / plant.life }); }
  if (r.next() < 0.25) happenings.push({ at: Math.round(r.between(60, 1500) * plant.life), do: "supplier", hours: Math.round(r.between(4, 12)) });
  if (r.next() < 0.25) { const p = plant.pack.crew[Math.floor(r.next() * plant.pack.crew.length)]; happenings.push({ at: Math.round(r.between(60, 2000) * plant.life), do: "away", who: p.id, hours: 24 }); }
  return { id: `seed-${seed}`, title: `Shift ${seed}`, story: "", lesson: "", plant: plant.pack.id, hours, seed, happenings };
}
export const partsOf = (plant: Plant): PartType[] => [...new Set(plant.comps.map((c) => c.type))];
