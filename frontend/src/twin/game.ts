// Maintenance game layer (ServiceIT-style): every fault becomes a work order, a shift brings breakdowns that the AI
// warns about early, and a budget keeps score (good parts earn, downtime / mistakes / skipped lockouts cost, tools
// and the AI assistant are bought in the shop). Diagnosis is by measurement: during a shift the faulty part stays
// hidden until the technician tags the right one.
// Pure TypeScript and deterministic: every client applies the same actions, so work orders and budget match.
import { MACHINE, partById } from "./registry";
import type { Fault, Severity } from "./types";

export type JobState = "open" | "accepted" | "diagnosed" | "repairing" | "done" | "closed";
export interface Job {
  id: string;               // WO-0001
  faultId: string;
  machineId: string;
  partId: string;           // the faulty part (hidden from the player during a shift until diagnosed)
  code: string;
  severity: Severity;
  symptom: string;          // what the operator reports (never names the part)
  created: number;          // sim time
  due: number;              // response deadline (sim time)
  reward: number;           // base reward
  state: JobState;
  by?: string;              // technician who accepted it
  wrong: number;            // wrong diagnoses
  hints: number;            // hints bought (1 = sub-assembly, 2 = part)
  early: boolean;           // raised by the AI early warning (predictive maintenance)
  escalated: boolean;       // the early warning was ignored and turned into a breakdown
  loto?: boolean;           // lockout / tagout done before the repair
  paid?: number;            // what the job paid on completion
}

export const SHIFT_LEN = 480;                           // sim seconds; the clock runs 06:00 -> 14:00 (1 s = 1 min)
export const START_CASH = 1000;
export const ESCALATE_AFTER = 75;                       // an ignored AI early warning breaks down after this (sim s)
export const CYBER_GRACE = 25;                          // an intrusion's overload damages the machine after this (sim s)
export const PRICE = { part: 15, hint: 60, wrong: 120, lotoSkip: 500, downtime: 4, blocked: 250, challenge: 150 };
export const SHOP: { id: string; name: string; price: number; text: string }[] = [
  { id: "thermal", name: "Thermal camera", price: 600, text: "Infrared view: see hot bearings, motors and drives through the housings." },
  { id: "ai", name: "AI diagnosis assistant", price: 400, text: "The twin's Bayesian network suggests the faulty part for each new work order." },
];
export const GRADES: [string, number][] = [["S", 5000], ["A", 3500], ["B", 2000], ["C", 500], ["D", -Infinity]];

/** What the operator sees and reports for a fault code - never the part itself. */
export function symptomOf(code: string): string {
  const rules: [RegExp, string][] = [
    [/BRG/, "Grinding noise and rising temperature at a rotating shaft"],
    [/GEAR/, "Knocking noise under load, vibration rises with speed"],
    [/COOL/, "The tool runs hot and chips stick: not enough cooling at the cut"],
    [/SEAL|LEAK/, "Pressure drops during the stroke, oil or air leaking"],
    [/VAC/, "Parts slip and drop during the transfer"],
    [/MOTOR|SPMOT|DRIVE|-OC/, "Overcurrent trips after a few cycles, the motion stalls"],
    [/PSU/, "Random resets: the control voltage dips"],
    [/VFD/, "Several conveyor sections stop together with a fault code"],
    [/-IO$/, "Some signals freeze: the PLC reports an I/O error"],
    [/FAN/, "Cabinet temperature keeps climbing"],
    [/BATT/, "The AGV runs out of charge long before the end of its route"],
    [/LIDAR|SCAN|CURTAIN/, "The protective field trips with nothing in the way"],
    [/LENS|LASER/, "False rejects at inspection"],
    [/TENS|PSENS|-PE-/, "A signal on the PLC jumps around while nothing changes"],
    [/DIVERT|PUSH|CLAMP/, "An actuator is slow or misses its end position"],
    [/TOOL|TIP/, "Surface finish getting worse, burrs on the parts"],
    [/DOOR/, "Door interlock not confirmed: the cycle will not start"],
    [/J\d/, "The robot reports following errors on one axis"],
  ];
  return rules.find(([re]) => re.test(code))?.[1] ?? "Abnormal behaviour reported by the operator";
}

/** Small seeded PRNG (mulberry32): the shift schedule is the same on every client for the same seed. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ShiftEvent { at: number; kind: "warn" | "cyber"; id: string; code: string }
/** Breakdowns (as AI early warnings) and one intrusion over the shift, from the seed. */
export function schedule(seed: number): ShiftEvent[] {
  const r = rng(seed);
  const pool = ["DSP", "VIS", "CNV", "CNC", "PRS", "WLD", "PAL", "PLC", "AGV1"];
  const out: ShiftEvent[] = [];
  let at = 12;
  for (let i = 0; i < 5; i++) {
    const id = pool[Math.floor(r() * pool.length)];
    const specs = MACHINE[id].faults.filter((f) => f.severity === "critical");
    const spec = specs[Math.floor(r() * specs.length)] ?? MACHINE[id].faults[0];
    if (!out.some((e) => e.id === id && e.code === spec.code)) out.push({ at: Math.round(at), kind: "warn", id, code: spec.code });
    at += 70 + r() * 35;
  }
  const targets: [string, string][] = [["CNC", "rpm"], ["CNV", "speed"], ["PRS", "force"]];
  const [id, key] = targets[Math.floor(r() * targets.length)];
  out.push({ at: Math.round(SHIFT_LEN * (0.42 + r() * 0.15)), kind: "cyber", id, code: key });
  return out.sort((a, b) => a.at - b.at);
}

const fmt = (n: number) => `€${Math.round(n).toLocaleString("en-US")}`;

export class Game {
  on = false;
  t0 = 0;
  seed = 1;
  host = "";                                          // client that drives the shift schedule
  cash = START_CASH;
  jobs: Job[] = [];
  owned = new Set<string>();
  stats = { revenue: 0, repairs: 0, costs: 0, downtime: 0, wrong: 0, lotoSkips: 0, early: 0, blocked: 0, hints: 0 };
  ledger: { t: number; amount: number; text: string }[] = [];
  cyber = { locked: false, attack: null as null | { id: string; key: string; t: number } };
  summary: null | { ended: string; profit: number; grade: string; jobs: number; done: number; early: number; revenue: number; downtime: number; costs: number; lotoSkips: number; blocked: number } = null;
  private seq = 1;

  // ------------------------------------------------------------ shift
  start(t: number, seed: number, host: string) {
    this.on = true; this.t0 = t; this.seed = seed; this.host = host; this.cash = START_CASH;
    this.owned = new Set(); this.ledger = []; this.summary = null;
    this.stats = { revenue: 0, repairs: 0, costs: 0, downtime: 0, wrong: 0, lotoSkips: 0, early: 0, blocked: 0, hints: 0 };
    this.cyber = { locked: false, attack: null };
  }
  end(t = this.t0 + SHIFT_LEN) {
    if (!this.on) return;
    const profit = this.cash - START_CASH, inShift = this.jobs.filter((j) => j.created >= this.t0);
    this.summary = { ended: this.clock(Math.min(t, this.t0 + SHIFT_LEN)), profit, grade: GRADES.find(([, min]) => profit >= min)![0], jobs: inShift.length, done: inShift.filter((j) => j.state === "done").length,
      early: this.stats.early, revenue: this.stats.revenue, downtime: this.stats.downtime, costs: this.stats.costs, lotoSkips: this.stats.lotoSkips, blocked: this.stats.blocked };
    this.on = false;
  }
  elapsed(t: number) { return this.on ? t - this.t0 : 0; }
  /** Shift clock: 06:00 + elapsed minutes. */
  clock(t: number) { const m = 360 + Math.floor(this.elapsed(t)); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }

  pay(amount: number, text: string, t: number) {
    if (!this.on || !amount) return;
    this.cash += amount;
    if (amount < 0) this.stats.costs += -amount;
    this.ledger.unshift({ t, amount, text });
    if (this.ledger.length > 40) this.ledger.pop();
  }
  /** Continuous money: downtime while a critical fault stops production. Called every sim step. */
  tick(dt: number, t: number, breakdown: boolean) {
    if (!this.on) return;
    if (breakdown) { this.cash -= PRICE.downtime * dt; this.stats.downtime += PRICE.downtime * dt; }
    if (this.elapsed(t) >= SHIFT_LEN) this.end(t);
  }
  produced() { if (this.on) { this.cash += PRICE.part; this.stats.revenue += PRICE.part; } }
  buy(item: string, t: number) {
    const it = SHOP.find((s) => s.id === item);
    if (!this.on || !it || this.owned.has(item) || this.cash < it.price) return false;
    this.owned.add(item);
    this.pay(-it.price, `Bought: ${it.name}`, t);
    return true;
  }
  has(item: string) { return !this.on || this.owned.has(item); }   // outside a shift every tool is available

  // ------------------------------------------------------------ work orders
  onFault(f: Fault, t: number, early = false) {
    const breakdown = MACHINE[f.machineId]?.faults.find((s) => s.code === f.code)?.severity ?? f.severity;   // what it is (or will become)
    const job: Job = { id: `WO-${String(this.seq++).padStart(4, "0")}`, faultId: f.id, machineId: f.machineId, partId: f.partId, code: f.code,
      severity: breakdown, symptom: symptomOf(f.code), created: t, due: t + (early ? 150 : 90), reward: breakdown === "critical" ? 900 : 500,
      state: "open", wrong: 0, hints: 0, early, escalated: false };
    this.jobs.unshift(job);
    if (this.jobs.length > 60) this.jobs.pop();
    return job;
  }
  /** The fault went away without a finished job (cleared by hand, backend recovered): close its work order. */
  onClear(faultId: string) {
    for (const j of this.jobs) if (j.faultId === faultId && j.state !== "done") j.state = "closed";
  }
  /** Open work order for a machine fault (actions refer to jobs by machine + code, the same on every client). */
  jobOf(machineId: string, code: string) { return this.jobs.find((j) => j.machineId === machineId && j.code === code && j.state !== "done" && j.state !== "closed"); }
  active() { return this.jobs.filter((j) => j.state !== "done" && j.state !== "closed"); }
  /** During a shift the faulty part is only shown once diagnosed (or a second hint bought). */
  revealed(f: Fault) {
    if (!this.on) return true;
    const j = this.jobs.find((x) => x.faultId === f.id);
    return !j || j.state === "diagnosed" || j.state === "repairing" || j.state === "done" || j.hints >= 2;
  }
  accept(j: Job, by: string) { if (j.state === "open") { j.state = "accepted"; j.by = by; } }
  /** Tag a part as the faulty one; a wrong tag costs technician time. */
  diagnose(j: Job, partId: string, t: number) {
    if (j.state !== "open" && j.state !== "accepted") return j.state === "diagnosed" && j.partId === partId;
    if (partId === j.partId) { j.state = "diagnosed"; return true; }
    j.wrong++; this.stats.wrong++;
    this.pay(-PRICE.wrong, `${j.id}: wrong diagnosis (${partById(partId)?.name ?? partId})`, t);
    return false;
  }
  hint(j: Job, t: number) {
    if (j.hints >= 2 || j.state === "done" || j.state === "closed") return;
    j.hints++; this.stats.hints++;
    this.pay(-PRICE.hint, `${j.id}: hint`, t);
    if (j.hints >= 2 && (j.state === "open" || j.state === "accepted")) j.state = "diagnosed";
  }
  startRepair(j: Job, loto: boolean, t: number) {
    if (j.state !== "diagnosed") return;
    j.state = "repairing"; j.loto = loto;
    if (!loto) { this.stats.lotoSkips++; this.pay(-PRICE.lotoSkip, `${j.id}: repair without lockout (safety violation)`, t); }
  }
  abort(j: Job) { if (j.state === "repairing") j.state = "diagnosed"; }
  /** Repair finished and tested: pay the job (predictive bonus, late penalty, challenge bonus). */
  complete(j: Job, t: number, challenge = false) {
    if (j.state !== "repairing") return 0;
    const predictive = j.early && !j.escalated;
    const amount = Math.round((j.reward * (predictive ? 1.5 : 1) * (t <= j.due ? 1 : 0.7) + (challenge ? PRICE.challenge : 0)) / 10) * 10;
    j.state = "done"; j.paid = this.on ? amount : 0;
    if (predictive) this.stats.early++;
    this.stats.repairs++;
    this.pay(amount, `${j.id} done${predictive ? " before breakdown (+50 %)" : ""}${t > j.due ? " (late)" : ""}`, t);
    return amount;
  }

  // ------------------------------------------------------------ intrusion (unauthorized remote setpoint writes)
  attack(id: string, key: string, t: number) {
    if (this.cyber.locked) { this.stats.blocked++; this.pay(PRICE.blocked, "Firewall blocked an intrusion", t); return false; }
    this.cyber.attack = { id, key, t };
    return true;
  }
  lock() { this.cyber.locked = true; }
  restore(t: number) {
    if (!this.cyber.attack) return;
    this.cyber.attack = null; this.stats.blocked++;
    this.pay(PRICE.blocked, "Intrusion contained, setpoint restored", t);
  }
}

export const money = fmt;
