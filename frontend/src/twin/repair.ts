// Repair plan for the repair bench: which parts come off to reach the faulty one (outer first), and the refit order.
// Built from the CAD data: explode order (outer parts peel away first), sub-assemblies, kinematic parents and the
// part positions, so every machine gets a plausible teardown without hand-written procedures.
import { MACHINE, allParts, partById } from "./registry";
import { machinePos } from "./diagnostics";
import type { Part } from "./types";

export interface RepairPlan {
  machineId: string;
  partId: string;          // the faulty part (goes to the scrap bin, a new one comes from the crate)
  remove: string[];        // parts taken off to reach it, in removal order (outer first)
}

const DECAL = new Set(["warnLabel", "nameplate", "hazard"]);
const ancestors = (p: Part): Set<string> => {
  const out = new Set<string>();
  for (let q = p.parent ? partById(p.parent) : undefined; q; q = q.parent ? partById(q.parent) : undefined) out.add(q.id);
  return out;
};
const isUnder = (p: Part, rootId: string) => ancestors(p).has(rootId);
const d = (a: string, b: string) => { const p = machinePos(a), q = machinePos(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

export function repairPlan(machineId: string, partId: string, max = 5): RepairPlan {
  const def = MACHINE[machineId], f = partById(partId);
  if (!def || !f) return { machineId, partId, remove: [] };
  const sub = def.subAssemblies.find((s) => s.parts.some((p) => p.id === partId));
  const up = ancestors(f);
  const candidates = allParts(def).filter((p) => p.id !== f.id && !up.has(p.id) && !isUnder(p, f.id) && !DECAL.has(p.mat)
    && p.explodeVector.some((x) => x !== 0)                                     // fixed frames (posts, beds) never come off
    && p.explodeOrder < f.explodeOrder && (sub?.parts.includes(p) || (p.housing && d(p.id, f.id) < 1.6)));
  const covers = candidates.filter((p) => p.housing).sort((a, b) => d(a.id, f.id) - d(b.id, f.id)).slice(0, 1);
  const inner = candidates.filter((p) => !p.housing).sort((a, b) => d(a.id, f.id) - d(b.id, f.id));
  const picked: Part[] = [];
  for (const p of [...covers, ...inner]) {
    if (picked.length >= max) break;
    if (picked.some((q) => isUnder(p, q.id))) continue;                        // rides along with a part already taken off
    for (let i = picked.length - 1; i >= 0; i--) if (isUnder(picked[i], p.id)) picked.splice(i, 1);   // p carries it
    picked.push(p);
  }
  picked.sort((a, b) => a.explodeOrder - b.explodeOrder || d(b.id, f.id) - d(a.id, f.id));
  return { machineId, partId, remove: picked.map((p) => p.id) };
}

/** Refit order: the new part first, then the removed parts in reverse. */
export const fitOrder = (plan: RepairPlan) => [plan.partId, ...plan.remove.slice().reverse()];
