// Annunciator strip (ISA-18.2 style), the plant overview in the header: one tile per station, in line order.
// Dark while normal. A fault lights its tile (amber warning, red alarm); a new alarm flashes until someone
// acknowledges it, then stays lit until it clears. An AI early warning outlines the tile in blue (advisory, not an
// alarm yet). Click a tile: acknowledge, then fly to the fault, or select the station when it is healthy.
import { MACHINE, MACHINES } from "../twin/registry";
import type { TwinSim } from "../twin/sim";
import type { Fault } from "../twin/types";
import { Dot, type Level } from "./common";

/** Stations in line order; the AGV fleet shares one tile. */
const TILES: { tag: string; ids: string[] }[] = [];
for (const m of MACHINES) {
  if (m.type === "agv") { const t = TILES.find((x) => x.tag === "AGV"); if (t) { t.ids.push(m.id); continue; } TILES.push({ tag: "AGV", ids: [m.id] }); }
  else TILES.push({ tag: m.id, ids: [m.id] });
}

/** Faults nobody has acknowledged yet (the sim keeps the flag; the inspector's Ack button sets the same one). */
export const unacked = (sim: TwinSim) => sim.faults.filter((f) => !f.acknowledged);

export function tileState(sim: TwinSim, ids: string[]): { level: Level; faults: Fault[] } {
  const faults = sim.faults.filter((f) => ids.includes(f.machineId));
  const early = new Set(sim.game.active().filter((j) => j.early && !j.escalated && ids.includes(j.machineId)).map((j) => j.faultId));
  if (faults.some((f) => f.severity === "critical")) return { level: "critical", faults };
  if (faults.some((f) => !early.has(f.id))) return { level: "warning", faults };
  if (faults.length) return { level: "advice", faults };
  return { level: ids.every((id) => sim.rt[id].status !== "RUN") ? "off" : "ok", faults };
}

const LIT: Partial<Record<Level, string>> = { critical: "var(--color-alarm)", warning: "var(--color-warn)" };

export function Annunciator({ sim, machine, onLocate, onSelect }: {
  sim: TwinSim; machine: string | null; onLocate: (f: Fault) => void; onSelect: (id: string) => void;
}) {
  const open = new Set(unacked(sim).map((f) => f.id));
  return (
    <div role="group" aria-label="Station annunciator" className="flex items-center gap-1">
      {TILES.map(({ tag, ids }) => {
        const { level, faults } = tileState(sim, ids);
        const flashing = faults.some((f) => open.has(f.id) && LIT[level]);
        const names = ids.map((id) => MACHINE[id].name).join(", ");
        const what = faults.length ? faults.map((f) => f.label).join("; ") : level === "off" ? "stopped" : "running, no alarm";
        const look = LIT[level]
          ? `border-transparent ${flashing ? "ann-flash" : ""}`
          : level === "advice" ? "border-sel/80 text-sel hover:bg-sel/10"
          : level === "off" ? "border-dashed border-white/15 text-hmi-dim hover:text-hmi-muted"
          : "border-hmi-line text-hmi-muted hover:border-white/25 hover:text-hmi-text";
        const click = () => {
          faults.forEach((f) => sim.acknowledge(f.id));
          const first = faults.find((f) => f.severity === "critical") ?? faults[0];
          if (first) onLocate(first); else onSelect(ids[0]);
        };
        return (
          <button key={tag} onClick={click} title={`${names}: ${what}${flashing ? " (click to acknowledge)" : ""}`}
                  aria-label={`${names}: ${level === "critical" ? "alarm" : level === "advice" ? "AI early warning" : level === "ok" ? "normal" : level}${flashing ? ", not acknowledged" : ""}`}
                  style={LIT[level] ? ({ "--ann-on": LIT[level], background: LIT[level], color: "var(--color-hmi-bg)" } as React.CSSProperties) : undefined}
                  className={`cond relative flex h-7 min-w-[35px] items-center justify-center gap-1 rounded-[3px] border px-1 text-meta min-[1440px]:min-w-[42px] min-[1440px]:px-1.5 font-semibold tracking-[0.04em] transition-colors ${look}
                              ${ids.includes(machine ?? "") ? "shadow-[inset_0_-2px_0_var(--color-sel)]" : ""}`}>
            {level === "advice" && <Dot level="advice" size={8} />}
            {tag}{flashing && <span aria-hidden>!</span>}
          </button>
        );
      })}
    </div>
  );
}
