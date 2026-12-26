// Two devices, one shift: whatever arrives in the same order gives the same plant on both, however slowly one of them works.
import { describe, expect, it } from "vitest";
import { Game, LOCKOUT, type Act } from "./game";
import { complete, PACKS } from "./pack";
import { SCENARIOS } from "./scenarios";

/** What the server does: everything in one order, to everybody. */
function table(n: number, id: string) {
  const sc = SCENARIOS.find((s) => s.id === id)!, plant = PACKS.find((p) => p.id === sc.plant)!, games = Array.from({ length: n }, () => new Game(complete(structuredClone(plant)), structuredClone(sc)));
  games.forEach((g, i) => { g.link = { clock: i === 0, send: (a: Act) => { const wire = JSON.stringify(a); games.forEach((x) => x.take(JSON.parse(wire) as Act, `P${i}`)); } }; });
  return games;
}
const print = (g: Game) => JSON.stringify([g.t, g.pace, g.skipping, g.work && { ...g.work, job: g.work.job.id }, g.session.world.wear, g.session.world.buf, g.session.world.money, g.session.world.jobs, g.agents.log, g.agents.cases.map((c) => [c.id, c.state, c.options.map((o) => [o.id, o.cost, o.risk])]), g.alerts, g.session.safety]);

/** Until nothing is left to work out. */
const settle = (g: Game) => { while (g.behind || g.agents.busy) g.advance(0, 50); };

describe("a shared shift", () => {
  it("stays the same on every device, to the last digit", () => {
    const [lead, phone] = table(2, "quiet-bearing");
    lead.act({ do: "pace", value: 60 });
    let turns = 0, asked = 0, approved = 0;
    while (!lead.over && turns++ < 60000) {
      lead.advance(0.05, 40); phone.advance(0.05, turns % 3 ? 2 : 25);                              // the phone is much slower
      if (phone.behind || lead.behind || lead.version % 7) { if (!phone.behind && !lead.behind) lead.version++; else continue; }
      const c = phone.agents.open()[0], w = phone.work;
      if (w?.stage === "lock") phone.act({ do: "lock", step: w.done });
      else if (w?.stage === "swap") phone.act({ do: "swapped" });
      else if (w?.stage === "report") phone.act({ do: "report", worn: phone.bench() });
      else if (c?.ask && phone.hands()[0] && !phone.session.tasks.length) { asked++; phone.act({ do: "check", who: phone.hands()[0].id, comp: c.ask.comp, tool: c.ask.tool, case: c.id }); }
      else if (c?.state === "proposed" && lead.agents.open()[0]?.options.length) { approved++; lead.act({ do: "approve", case: c.id, option: lead.agents.open()[0].options[0].id }); }
      if (!lead.running && !lead.work && !lead.over && !lead.behind) lead.act({ do: "pace", value: 60 });
    }
    settle(phone);
    expect(lead.over).toBe(true); expect(asked).toBeGreaterThan(0); expect(approved).toBe(1); expect(LOCKOUT.length).toBe(6);
    expect(lead.agents.ledger.right).toBe(1); expect(lead.session.world.failures).toBe(0);
    expect(print(phone) === print(lead)).toBe(true);
  }, 60000);
  it("somebody who comes later plays the past again and is in step", () => {
    const [a] = table(1, "two-at-once"), past: Act[] = [], send = a.link!.send;
    a.link!.send = (x) => { past.push(x); send(x); };
    a.act({ do: "pace", value: 60 });
    for (let i = 0; i < 4000 && a.t < 900; i++) { a.advance(0.05, 60); if (!a.running && !a.work && !a.behind) a.act({ do: "next" }); }
    a.link!.clock = false; settle(a);
    const late = new Game(a.plant, a.scenario); late.link = { clock: false, send: () => undefined };
    past.forEach((x) => late.take(x, "P0", false));
    settle(late);
    expect(a.t).toBeGreaterThan(300); expect(print(late) === print(a)).toBe(true);
  }, 60000);
});
