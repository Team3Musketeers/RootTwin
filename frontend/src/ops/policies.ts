// Three ways to run the same plant through the same trouble, to compare them fairly: same people, shelves, stops, prices.
//   rounds  a good crew without monitoring: two rounds a shift, they hear and feel a worn part once it is noticeable
//   limits  the same crew with a classic dashboard: an alarm when a value passes a fixed limit
//   agents  the agents of this project, with a person who answers their question and says yes when the Guard is content
// None is a straw man: all three crews repair well, order spares and prefer planned stops.
import { passes } from "./agents";
import { mayUse, MODES, type Measure } from "./library";
import type { Session } from "./session";
import { Rng } from "./world";

export type Policy = (s: Session) => void;                // called after every minute

/** What a skilled person does with a part known to be worn: get the spare fast, then swap it in the next stop that is not
 *  too far. How long it will last is not known, so the express fee is always paid when the normal way takes half a day. */
function react(s: Session, comp: number, mode: string, d: number) {
  const w = s.world, part = s.plant.comps[comp].spare;
  if (w.jobs.some((j) => j.comp === comp && j.state !== "done" && j.state !== "cancelled")) return;
  if (w.partAt(part) === Infinity) w.buy(part, s.plant.spares[part].leadHours > 12);
  const ready = Math.max(w.t + 15, w.partAt(part) + 20), stop = w.cal.nextStop(ready);
  w.schedule(comp, mode, d <= 0.8 && stop && stop.at - ready < 8 * 60 ? stop.at : ready, null);
}
const staffed = (s: Session) => s.plant.pack.crew.some((p) => s.world.cal.onDuty(p, s.t) && !s.world.isAway(p.id));
/** After an hour of breakdown everybody thinks of the other way to do the job. */
function bridge(s: Session, since: number[]) {
  s.world.down.forEach((c, i) => { since[i] = c >= 0 ? (since[i] || s.t) : 0; if (c >= 0 && s.t - since[i] >= 60) s.world.setBackup(i, true); });
}

/** `every`: days between two looks at the same part, in the day shift, the parts take turns. 0: every four hours. `heard`: whoever is there hears the last stage anyway. */
export function rounds(seed = 1, every = 0, heard = true): Policy {
  const rng = new Rng(seed * 31 + 7), since: number[] = [];
  return (s) => {
    const w = s.world, now = w.cal.minute(s.t), day = Math.floor((s.t + s.plant.start) / 1440);
    bridge(s, since);
    if (!staffed(s)) return;
    w.wear.forEach((x, c) => {
      if (!x || x.d >= 1) return;
      const look = every ? now === 620 && (day + c) % every === 0 : now % 240 === 140;                    // twenty minutes after the start of the shift
      const m = MODES[x.mode], seen = (heard && x.d > 0.9) || (look && rng.next() < (x.d - m.notice) / 0.2);
      if (seen) react(s, c, x.mode, x.d);
    });
  };
}

/** Usual alarm limits, relative to the normal value. */
export const LIMIT: Record<Measure, [number, number]> = { vibration: [1.8, 0], temperature: [1.3, 0], current: [1.25, 0], cycle: [1.12, 0], pressure: [1.8, 0.75], flow: [9, 0.8], particles: [3, 0] };
export function limits(seed = 1, every = 0, heard = true): Policy {
  const base = rounds(seed, every, heard), hot = new Map<number, number>(), rng = new Rng(seed * 17 + 3), quiet = new Map<number, number>();
  return (s) => {
    base(s);
    if (s.t % 5) return;
    const o = s.observe(), last = o.times.length - 1;
    s.plant.signals.forEach((x, j) => {
      const k = Math.exp(o.r[j][last]);
      hot.set(j, k > LIMIT[x.measure][0] || k < LIMIT[x.measure][1] ? (hot.get(j) ?? 0) + 1 : 0);
      if (hot.get(j)! < 3 || !staffed(s) || s.t < (quiet.get(j) ?? 0)) return;
      quiet.set(j, s.t + 240); s.checks++;
      s.world.money.labour += 0.5 * s.plant.pack.money.labourPerHour;         // somebody looks for the cause: half an hour
      const guilty = s.plant.stations[x.station].comps.filter((c) => s.world.wear[c]);
      if (guilty.length && rng.next() < 0.9) react(s, guilty[0], s.world.wear[guilty[0]]!.mode, Math.max(0.5, s.world.wear[guilty[0]]!.d));
      else if (!guilty.length) s.sensors.replace(j);
    });
  };
}

export function agents(delay = 15): Policy {
  const ready = new Map<string, number>(), since: number[] = [];
  return (s) => {
    const a = s.agents!, w = s.world;
    bridge(s, since);
    if (!staffed(s)) return;                              // nobody there to say yes
    const wait = (key: string) => { if (!ready.has(key)) ready.set(key, s.t + delay); return s.t >= ready.get(key)!; };
    const free = s.plant.pack.crew.filter((p) => w.cal.onDuty(p, s.t) && !w.isAway(p.id) && !s.tasks.some((k) => k.who === p.id) && !w.jobs.some((j) => j.who === p.id && /ing$/.test(j.state)));
    for (const c of a.open()) {
      const top = c.suspects[0];
      const able = c.ask ? free.findIndex((p) => mayUse(p, c.ask!.tool)) : -1;
      if (c.ask && able >= 0 && wait(`${c.id}ask${c.ask.comp}${c.ask.tool}`)) s.send(free.splice(able, 1)[0].id, c.ask.comp, c.ask.tool, c.id);
      else if (top?.kind === "sensor" && top.p > 0.75 && !c.ask && free.length && s.t - c.opened > 60) s.changeSensor(c, top.signal, free[0].id);
      else if (c.state === "proposed" && c.options.length && passes(c.checks) && wait(`${c.id}plan${c.options[0].id}`)) s.approve(c, c.options[0], "The lead");
    }
  };
}
