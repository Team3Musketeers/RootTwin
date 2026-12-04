// Repair bench (assembly-kit style): after the lockout the machine is taken apart onto a parts cart (every part flies
// to its tray slot), the worn part drops into the scrap bin, a new one pops out of the spare-parts crate, and the
// technician refits everything in order: click the highlighted part, it flies home and snaps in. Wrong order = shake.
// Plain module state read by the 3D director every frame and by the HUD at its 5 Hz refresh.
import * as THREE from "three";
import { MACHINE, allParts, partById } from "../twin/registry";
import { fitOrder, repairPlan, type RepairPlan } from "../twin/repair";
import { sfx } from "../ui/sfx";
import { objects } from "./context";
import { flash, fx, glow, now, partBox } from "./fx";

export type Where = "machine" | "tray" | "scrap" | "crate";
interface Flight { from: THREE.Vector3 | null; to: THREE.Vector3; t0: number; dur: number; then: Where; sink?: boolean }
export interface Cart {
  pos: THREE.Vector3; yaw: number; w: number; d: number;
  slots: Record<string, THREE.Vector3>; size: Record<string, [number, number]>;   // slot centre (world) and footprint (cart frame)
  scrap: THREE.Vector3; crate: THREE.Vector3;
}
export interface Bench {
  machineId: string; code: string; partId: string; plan: RepairPlan; order: string[];
  phase: "loto" | "teardown" | "assemble" | "test";
  step: number;                         // index into order (0 = fit the new part)
  where: Record<string, Where>;
  flights: Record<string, Flight>;
  opened: number; asmStart: number; finished: number; pop: number;
  challenge: boolean; hint: boolean; autos: number; mistakes: number; last: string | null;
  cart: Cart; land: Record<string, THREE.Vector3>; home0: Record<string, THREE.Vector3>; shown: string[];
}
export const TRAY_Y = 0.9;
export const bench = { s: null as Bench | null };
if (import.meta.env.DEV && typeof window !== "undefined") Object.assign(window, { __bench: bench });   // dev-only: inspect the bench from the console

const yawOf = (o: THREE.Object3D) => new THREE.Euler().setFromQuaternion(o.getWorldQuaternion(new THREE.Quaternion()), "YXZ").y;

/** Where a part sits when mounted (world): its parent's frame + its rest position. */
export function homeWorld(id: string) {
  const o = objects.get(id), r = fx.rest.get(id);
  if (!o) return new THREE.Vector3();
  if (!o.parent || !r) return o.getWorldPosition(new THREE.Vector3());
  o.parent.updateWorldMatrix(true, false);
  return o.parent.localToWorld(r.clone());
}
const current = (id: string) => fx.pose.get(id)?.pos.clone() ?? objects.get(id)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();

/** Open the bench for a diagnosed work order: plan the teardown and lay out the cart next to the machine. */
export function openBench(machineId: string, code: string, partId: string, challenge = false) {
  closeBench();
  const plan = repairPlan(machineId, partId), mg = objects.get(machineId), def = MACHINE[machineId];
  if (!mg || !def) return null;
  mg.updateWorldMatrix(true, true);
  // parts hidden inside a real model (and what hangs under them) become visible while they are handled
  const handled = [partId, ...plan.remove];
  const shown = allParts(def).filter((p) => handled.some((h) => h === p.id || under(p.id, h))).map((p) => p.id);
  for (const id of shown) fx.show.add(id);
  // cart: in front of the machine (operator side, +z in the machine frame), level with the faulty part. Every part gets
  // a slot of its own footprint (rows filled left to right), so the cart is only as big as what it carries.
  const boxes = Object.fromEntries(handled.map((id) => [id, objects.get(id) ? partBox(objects.get(id)!) : new THREE.Box3()]));
  const yaw = yawOf(mg), swap = Math.abs(Math.sin(yaw)) > 0.7, q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const foot = (id: string): [number, number] => {
    const sz = boxes[id].isEmpty() ? new THREE.Vector3(0.2, 0.2, 0.2) : boxes[id].getSize(new THREE.Vector3());
    return [Math.max(0.26, (swap ? sz.z : sz.x) + 0.12), Math.max(0.26, (swap ? sz.x : sz.z) + 0.12)];
  };
  const size = Object.fromEntries(plan.remove.map((id) => [id, foot(id)])) as Record<string, [number, number]>;
  const ids = [...plan.remove].sort((x, y) => size[y][1] - size[x][1]);       // deepest first: the shelves pack tighter
  const shelves = (limit: number) => {
    const out: { ids: string[]; w: number; d: number }[] = [];
    for (const id of ids) {
      let r = out[out.length - 1];
      if (!r || r.w + size[id][0] > limit + 1e-6) out.push(r = { ids: [], w: 0, d: 0 });
      r.ids.push(id); r.w += size[id][0]; r.d = Math.max(r.d, size[id][1]);
    }
    return out;
  };
  const dims = (rs: { w: number; d: number }[]) =>
    [Math.max(1.1, ...rs.map((r) => r.w)) + 0.16, Math.max(0.7, rs.reduce((a, r) => a + r.d, 0) + 0.16)] as const;
  // every shelf width from the widest part up to all in one row: keep the squarest cart (a bit wider than deep)
  let rows = shelves(Infinity), best = Infinity;
  for (let lim = Math.max(0, ...ids.map((id) => size[id][0])); ; lim += 0.1) {
    const rs = shelves(lim), [cw, cd] = dims(rs), score = Math.max(cw / 1.4, cd) + 0.05 * cw * cd;
    if (score < best) { best = score; rows = rs; }
    if (rs.length <= 1) break;
  }
  const [w, d] = dims(rows);
  const fLocal = mg.worldToLocal(homeWorld(partId));
  const half = def.size[0] / 2, cx = half > w / 2 ? Math.max(-half + w / 2, Math.min(half - w / 2, fLocal.x)) : 0;
  const pos = mg.localToWorld(new THREE.Vector3(cx, 0, def.size[2] / 2 + 0.8 + d / 2));
  pos.y = 0;
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(pos);
  const slots: Record<string, THREE.Vector3> = {}, land: Record<string, THREE.Vector3> = {};
  let z0 = -d / 2 + 0.08;
  for (const r of rows) {
    let x0 = -r.w / 2;
    for (const id of r.ids) { slots[id] = at(x0 + size[id][0] / 2, TRAY_Y, z0 + r.d / 2); x0 += size[id][0]; }
    z0 += r.d;
  }
  const scrap = at(w / 2 + 0.55, 0, 0), crate = at(-(w / 2 + 0.55), 0, 0);
  // landing position of each part's origin so that its visual centre sits on the target
  const restOn = (id: string, target: THREE.Vector3) => {
    const o = objects.get(id), b = boxes[id];
    if (!o || b.isEmpty()) return target.clone();
    const sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
    return target.clone().add(o.getWorldPosition(new THREE.Vector3()).sub(c)).add(new THREE.Vector3(0, sz.y / 2 + 0.01, 0));
  };
  for (const id of plan.remove) land[id] = restOn(id, slots[id]);
  land.__scrap = restOn(partId, scrap.clone().setY(0.62));
  land.__crate = restOn(partId, crate.clone().setY(0.46));
  const b: Bench = {
    machineId, code, partId, plan, order: fitOrder(plan), phase: "loto", step: 0,
    where: Object.fromEntries(handled.map((id) => [id, "machine" as Where])), flights: {},
    opened: now(), asmStart: 0, finished: 0, pop: 0, challenge, hint: false, autos: 0, mistakes: 0, last: null,
    cart: { pos, yaw, w, d, slots, size, scrap, crate }, land, home0: Object.fromEntries(handled.map((id) => [id, homeWorld(id)])), shown,
  };
  bench.s = b;
  return b;
}
function under(id: string, root: string) {
  for (let p = partById(id)?.parent; p; p = partById(p)?.parent) if (p === root) return true;
  return false;
}

/** After the lockout: every covering part flies to the cart, then the worn part drops into the scrap bin. */
export function startTeardown() {
  const b = bench.s;
  if (!b || b.phase !== "loto") return;
  const t = now();
  b.phase = "teardown";
  b.plan.remove.forEach((id, i) => { b.flights[id] = { from: null, to: b.land[id], t0: t + 0.5 + i * 0.5, dur: 0.95, then: "tray" }; });
  b.flights[b.partId] = { from: null, to: b.land.__scrap, t0: t + 0.6 + b.plan.remove.length * 0.5, dur: 1.05, then: "scrap", sink: true };
}

export const expected = (b: Bench) => (b.phase === "assemble" ? b.order[b.step] ?? null : null);
const busy = (b: Bench) => Object.keys(b.flights).length > 0;

/** Click on a part while the bench is open: "ok" (it flies home), "wrong" (shakes), or "ignore". */
export function benchClick(clicked: string): "ok" | "wrong" | "busy" | "ignore" {
  const b = bench.s;
  let id: string | undefined = clicked;                  // a small part riding on a removed cover counts as the cover
  while (id && b && !b.order.includes(id)) id = partById(id)?.parent;
  if (!b || !id || b.phase !== "assemble") return "ignore";
  if (busy(b)) return "busy";
  const exp = expected(b);
  if (id !== exp) {
    if (b.where[id] === "machine") return "ignore";
    b.mistakes++; glow(id, "#f59e0b", 0.7, true); sfx.error();
    return "wrong";
  }
  b.flights[id] = { from: current(id), to: homeWorld(id), t0: now(), dur: 0.85, then: "machine" };
  b.last = id;
  sfx.whoosh();
  return "ok";
}
export function autoNext() {
  const b = bench.s;
  if (!b) return;
  const exp = expected(b);
  if (exp && !busy(b)) { b.autos++; benchClick(exp); }
}

/** Put everything back where it was (abort) and forget the bench. */
export function closeBench() {
  const b = bench.s;
  if (!b) return;
  for (const id of [b.partId, ...b.plan.remove]) { fx.pose.delete(id); fx.glow.delete(id); fx.fresh.delete(id); }
  for (const id of b.shown) fx.show.delete(id);
  bench.s = null;
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const back = (x: number) => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2;
const P = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
function arc(from: THREE.Vector3, to: THREE.Vector3, s: number, out: THREE.Vector3) {
  const lift = 0.45 + from.distanceTo(to) * 0.22;
  P[0].copy(from); P[1].copy(from).setY(Math.max(from.y, to.y) + lift); P[2].copy(to).setY(Math.max(from.y, to.y) + lift); P[3].copy(to);
  const u = 1 - s;
  return out.set(0, 0, 0).addScaledVector(P[0], u * u * u).addScaledVector(P[1], 3 * u * u * s).addScaledVector(P[2], 3 * u * s * s).addScaledVector(P[3], s * s * s);
}

/** Advance flights and phases; called every frame by the 3D director. Returns true when the HUD should refresh. */
export function updateBench(): boolean {
  const b = bench.s;
  if (!b) return false;
  const t = now();
  let changed = false;
  for (const [id, fl] of Object.entries(b.flights)) {
    if (t < fl.t0) continue;
    if (!fl.from) { fl.from = current(id); if (b.phase === "teardown") sfx.whoosh(); }
    const u = Math.min(1, (t - fl.t0) / fl.dur);
    const pose = fx.pose.get(id) ?? { pos: new THREE.Vector3(), scale: 1 };
    arc(fl.from, fl.to, ease(u), pose.pos);
    pose.scale = fl.sink && u > 0.7 ? Math.max(0.001, 1 - (u - 0.7) / 0.3) : 1;     // dropped into the bin
    fx.pose.set(id, pose);
    if (u < 1) continue;
    delete b.flights[id];
    b.where[id] = fl.then;
    changed = true;
    if (fl.then === "machine") {
      fx.pose.delete(id); flash(fl.to); sfx.snap();
      b.step++;
      if (b.step >= b.order.length) { b.phase = "test"; b.finished = t; sfx.ok(); }
    } else if (fl.then === "scrap") sfx.clunk();
    else sfx.click();
  }
  if (b.phase === "teardown" && !busy(b)) {              // everything is off: the new part comes out of the crate
    b.phase = "assemble"; b.where[b.partId] = "crate"; b.pop = t; b.asmStart = t;
    fx.fresh.add(b.partId); sfx.pop(); changed = true;
  }
  if (b.where[b.partId] === "crate") {
    const k = Math.min(1, (t - b.pop) / 0.45);
    fx.pose.set(b.partId, { pos: b.land.__crate.clone(), scale: Math.max(0.001, back(k)) });
  }
  const exp = expected(b);                               // the next part to fit glows (not in challenge mode)
  if (exp && !busy(b) && (!b.challenge || b.hint)) glow(exp, "#ff8a1f", 0.12);
  return changed;
}
