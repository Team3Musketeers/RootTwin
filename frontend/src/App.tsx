// RootTwin - production-line digital twin (3D) + Play mode. Viewport-first industrial HUD, with the maintenance game:
// shifts, work orders from AI early warnings, diagnosis tools, the repair bench, the find-the-part quiz, intrusions.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useLive } from "./api";
import Play from "./Play";
import { CAMERA_PRESETS, cameraApi, FreeCentre, TwinCanvas, type CameraPreset } from "./scene3d/TwinCanvas";
import { bench, benchClick, closeBench, openBench } from "./scene3d/bench";
import { hovered, type ViewMode, type ViewState } from "./scene3d/context";
import { glow } from "./scene3d/fx";
import { probes } from "./scene3d/Probes";
import { gfx, GFX_LABEL, perfStats, TIER_LABEL, useGfx, useGfxSetting, type GfxSetting } from "./scene3d/perf";
import { FloorClient, type Action } from "./services/floor";
import { pushFault, useBackendSync } from "./services/productionBridge";
import { HAT, player } from "./scene3d/Worker";
import { partTemp, probe } from "./twin/diagnostics";
import { ESCALATE_AFTER, PRICE, money, schedule, type Job } from "./twin/game";
import { MACHINE, MACHINES, allParts, machineOfPart, partById, unitOf } from "./twin/registry";
import { TwinSim } from "./twin/sim";
import type { Fault } from "./twin/types";
import { Companion, companion } from "./ui/Companion";
import { IntrusionBanner, JobsPanel, ShiftHud, ShiftSummary } from "./ui/Game";
import { Hierarchy } from "./ui/Hierarchy";
import { Loading } from "./ui/Loading";
import { MachineBar, QuizCard, newQuiz, quizAnswer, type Quiz, type ToolMode } from "./ui/MachineBar";
import { RepairPanel } from "./ui/RepairPanel";
import { Annunciator, unacked } from "./ui/Annunciator";
import { Btn, Dot, Segmented, type Level } from "./ui/common";
import { RightPanel, type Tab } from "./ui/RightPanel";
import { setSound, sfx, sound } from "./ui/sfx";


const CENTRED = <FreeCentre />;                                 // one element for good: the memoised canvas compares its children

export default function App() {
  const [page, setPage] = useState<"twin" | "play">("twin");
  const simRef = useRef<TwinSim>(null as unknown as TwinSim);
  if (!simRef.current) simRef.current = new TwinSim().warmUp();
  const [, setTick] = useState(0);
  const eco = useGfx().tier === "eco";
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) setTick((x) => x + 1); }, eco ? 500 : 200); return () => clearInterval(t); }, [eco]);   // HUD refresh 5 Hz (Eco 2); 3D reads the sim every frame
  const sim = simRef.current;
  if (import.meta.env.DEV) (window as unknown as { __twin: TwinSim }).__twin = sim;     // dev-only handle for debugging / tests
  const live = useLive();
  useBackendSync(sim, live.snapshot, live.events);

  const [mode, setMode] = useState<ViewMode>("factory");
  const [machine, setMachine] = useState<string | null>(null);
  const [part, setPart] = useState<string | null>(null);
  const [explode, setExplode] = useState(0.6);
  const [guides, setGuides] = useState(true);
  const [labels, setLabels] = useState(false);    // "All labels"; hovered / selected / faulted parts are always labelled
  const [xray, setXray] = useState(false);
  const [walk, setWalk] = useState(false);
  const [fp, setFp] = useState(false);
  const [floorV, setFloorV] = useState(0);
  const floorRef = useRef<FloorClient | null>(null);
  if (!floorRef.current) floorRef.current = new FloorClient(() => simRef.current, () => setFloorV((x) => x + 1));
  const floor = floorRef.current;
  const act = useCallback((a: Action) => floor.act(a), [floor]);
  const [who, setWho] = useState({ name: "", role: "technician" });
  const [help, setHelp] = useState(false);
  // big transient banner for what matters on the floor: faults, line stops, repairs (checked at the 5 Hz HUD refresh)
  const seenEvent = useRef<unknown>(null);
  const [toast, setToast] = useState<{ text: string; level: string; t: number } | null>(null);
  const top = sim.events[0];
  if (top && top !== seenEvent.current) {
    seenEvent.current = top;
    if (top.level === "fault" || (top.level === "success" && /cleared|reset/.test(top.text))) setTimeout(() => setToast({ text: top.text, level: top.level, t: Date.now() }), 0);
  }
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 4000); return () => clearTimeout(t); }, [toast]);
  const gfxSetting = useGfxSetting(), gfxNow = useGfx();
  const [stats, setStats] = useState(false);
  const [tab, setTab] = useState<Tab>("controls");
  const [left, setLeft] = useState(() => window.innerWidth > 1440);      // keep 75-80 % of the screen for the 3D view
  const [right, setRight] = useState(() => window.innerWidth > 1000);
  const [preset, setPreset] = useState<CameraPreset>("overview");
  const anim = useRef<number | null>(null);
  // maintenance game: diagnosis tool, find-the-part quiz, repair bench, sound
  const [tool, setToolState] = useState<ToolMode>("select");
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [benchJob, setBenchJob] = useState<string | null>(null);
  const [seenSummary, setSeenSummary] = useState<unknown>(null);
  const [soundOn, setSoundOn] = useState(sound.on);
  const [, bump] = useState(0);                                  // immediate HUD refresh after a click in the 3D view
  const refresh = () => bump((x) => x + 1);

  const selectMachine = useCallback((id: string | null) => {
    setMachine(id); setPart(null);
    if (id) cameraApi.fit(id, 1.1); else { setMode("factory"); cameraApi.preset(preset); }
  }, [preset]);
  const isolate = useCallback((id: string) => { setMachine(id); setMode("isolate"); setTimeout(() => cameraApi.fit(id, 1), 30); }, []);
  const selectPart = useCallback((id: string | null) => {
    setPart(id);
    if (id) { const m = machineOfPart(id); if (m && m.id !== machine) setMachine(m.id); if (mode === "factory") setMode("isolate"); setTab((t) => t); }
  }, [machine, mode]);
  const framePart = () => part && cameraApi.fit(part, 2.2);
  const locate = useCallback((f: Fault) => {                  // fly to the machine, isolate, auto-explode, highlight the red part
    if (!simRef.current.game.revealed(f)) {                    // shift: the part is not known yet, only the machine
      setMachine(f.machineId); setPart(null); setMode("isolate"); setExplode(0); setTab("jobs");
      setTimeout(() => cameraApi.view(f.machineId, "34"), 30);
      return;
    }
    setMachine(f.machineId); setPart(f.partId); setMode("exploded"); setExplode(1); setTab("diagnostics");
    setTimeout(() => cameraApi.fit(f.machineId, 1.25), 30);
    setTimeout(() => cameraApi.focus(f.partId, unitOf(f.partId)), 1300);
  }, []);
  const animateAssembly = () => {                              // explode fully, then reassemble part by part
    if (anim.current) cancelAnimationFrame(anim.current);
    setMode("exploded");
    const t0 = performance.now();
    const step = (now: number) => {
      const t = (now - t0) / 1000;
      setExplode(t < 1.5 ? Math.min(1, t / 1.2) : Math.max(0, 1 - (t - 1.5) / 3.5));
      anim.current = t < 5 ? requestAnimationFrame(step) : null;
    };
    anim.current = requestAnimationFrame(step);
  };
  const inject = (mid: string, code: string) => { act({ m: "fault", id: mid, code }); pushFault(mid, code, live.connected).catch(() => {}); };
  const clear = (f: Fault) => { act({ m: "clear", id: f.machineId, code: f.code }); pushFault(f.machineId, f.code, live.connected, true).catch(() => {}); };
  const jobOfFault = (f: Fault) => sim.game.jobs.find((j) => j.faultId === f.id && j.state !== "done" && j.state !== "closed");
  /** Repair: through the repair bench when the fault has a work order, else the quick timed repair. */
  const repair = (f: Fault) => { const j = jobOfFault(f); if (j) openRepair(j); else act({ m: "repair", id: f.machineId, code: f.code, by: floor.myName }); };
  const setTool = (t: ToolMode) => {
    if (t === "thermal" && !sim.game.has("thermal")) { companion.say("The thermal camera is in the shop (Jobs tab).", "warn"); return; }
    setToolState(t); setQuiz(null); if (t !== "select") sfx.click();
    if (t === "select") probes.clear();
  };
  /** Work order: accept it, fly to the machine and take the vibration pen. */
  const goJob = (j: Job) => {
    const g = sim.game;
    if (j.state === "open" && g.on) act({ m: "job", op: "accept", id: j.machineId, code: j.code });
    setQuiz(null); setMachine(j.machineId); setPart(null); setMode("isolate"); setExplode(0); setXray(false);
    setTimeout(() => cameraApi.view(j.machineId, "34"), 30);
    if (g.on && (j.state === "open" || j.state === "accepted")) {
      if (tool === "select") setToolState("pen");
      companion.say(`Measure the ${MACHINE[j.machineId].name}: vibration pen on the housing of what turns, multimeter on electrics and sensors. The faulty part reads far outside the normal zone: tag it.`);
    }
  };
  /** Repair bench: lockout, teardown onto the cart, refit, test run (the job must be diagnosed during a shift). */
  const openRepair = (j: Job) => {
    const g = sim.game;
    if (g.on && (j.state === "open" || j.state === "accepted")) { companion.say("Find the faulty part first: measure, then tag it. Then the repair.", "warn"); goJob(j); return; }
    if (j.state === "repairing" && j.by && j.by !== floor.myName) { companion.say(`${j.by} is already repairing it.`); return; }
    if (!g.on && (j.state === "open" || j.state === "accepted")) act({ m: "job", op: "diagnose", id: j.machineId, code: j.code, part: j.partId });   // free play: nothing to find
    if (touring) stopTour();
    setQuiz(null); setToolState("select"); probes.clear(); setXray(false); setExplode(0); cameraApi.spin = false;
    setMachine(j.machineId); setPart(null); setMode("isolate"); setLeft(false);
    setTimeout(() => {                                         // after the isolate render, with the machine assembled
      const b = openBench(j.machineId, j.code, j.partId, false);
      if (!b) return;
      const c = b.cart, q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.yaw), extra = new THREE.Box3();
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 1.3]) extra.expandByPoint(new THREE.Vector3(sx * (c.w / 2 + 1.1), y, sz * (c.d / 2 + 0.2)).applyQuaternion(q).add(c.pos));
      cameraApi.view(j.machineId, "bench", extra);
      setBenchJob(j.id);
      sfx.click();
    }, 40);
  };
  /** Tag a part as the faulty one for the open work order on its machine. */
  const tagPart = (partId: string) => {
    const m = machineOfPart(partId);
    const open = m ? sim.game.active().filter((j) => j.machineId === m.id && (j.state === "open" || j.state === "accepted")) : [];
    const j = open.find((x) => x.partId === partId) ?? open[0];
    if (!j) return;
    if (j.state === "open") act({ m: "job", op: "accept", id: j.machineId, code: j.code });
    act({ m: "job", op: "diagnose", id: j.machineId, code: j.code, part: partId });
    const name = partById(partId)?.name;
    if (j.partId === partId) {
      glow(partId, "#22c55e", 1.6); sfx.ok(); probes.clear();
      companion.say(`Right: the ${name} is the cause. Lock the machine out and swap it on the repair bench.`, "good");
    } else {
      glow(partId, "#f0a020", 0.9, true); sfx.error();
      companion.say(`Not the ${name} (−${money(PRICE.wrong)}). The faulty part reads far outside the normal zone; its neighbours are only a bit raised.`, "bad");
    }
    refresh();
  };
  probes.canTag = (partId) => {
    const m = machineOfPart(partId);
    return !!m && sim.game.on && sim.game.active().some((j) => j.machineId === m.id && (j.state === "open" || j.state === "accepted"));
  };
  probes.onTag = tagPart;
  // clicks on parts go to the game first: repair bench > quiz > measuring tool
  const pickRef = useRef<(partId: string, machineId: string) => boolean>(() => false);
  pickRef.current = (partId, machineId) => {
    if (bench.s) { if (bench.s.machineId === machineId && benchClick(partId) !== "ignore") refresh(); return true; }
    if (quiz && !quiz.t1 && quiz.machineId === machineId) { quizAnswer(quiz, partId); refresh(); return true; }
    if (tool !== "select" && !walk) {
      probes.add(probe(sim, partId, tool)); sfx.beep();
      if (machineId !== machine) setMachine(machineId);
      refresh();
      return true;
    }
    return false;
  };
  const pick = useCallback((partId: string, machineId: string) => pickRef.current(partId, machineId), []);
  const startShift = () => {
    closeBench(); setBenchJob(null); probes.clear(); setQuiz(null); setToolState("select"); setSeenSummary(null);
    act({ m: "shift", op: "start", v: 1 + Math.floor(Math.random() * 999999) });
    setTab("jobs"); setRight(true); sfx.ok();
  };
  const startQuiz = () => {
    if (quiz) { setQuiz(null); return; }
    if (!machine) return;
    const q = newQuiz(machine);
    if (!q) { companion.say("Not enough visible parts on this machine for the quiz."); return; }
    setToolState("select"); probes.clear(); setXray(false); setMode("exploded"); setExplode(0.55); setQuiz(q);
    setTimeout(() => cameraApi.view(machine, "34"), 30);
    companion.say("Find the part: click the named part in 3D. Two misses and I show it to you.");
  };
  /** Machine whose footprint is closest to the worker (within 3 m), for E (open) and C (take control). */
  const nearest = () => {
    let best: string | null = null, bd = 3;
    for (const m of MACHINES) {
      if (m.type === "agv" || m.id === "CNV") continue;
      const dx = Math.max(0, Math.abs(player.x - m.position[0]) - m.size[0] / 2), dz = Math.max(0, Math.abs(player.z - m.position[2]) - m.size[2] / 2);
      const d = Math.hypot(dx, dz);
      if (d < bd) { bd = d; best = m.id; }
    }
    return best;
  };
  const toggleClaim = (id: string) => {
    const claiming = sim.owner[id] !== floor.myName;
    act({ m: "claim", id, who: claiming ? floor.myName : null });
    const m = MACHINE[id];
    if (claiming && m.type !== "agv") {                  // the worker goes and stands at the machine's control panel
      const spot = { x: m.position[0] + m.size[0] / 2 + 0.6, z: m.position[2] + m.size[2] / 2 + 0.75 };
      if (walk) player.goal = spot; else { player.x = spot.x; player.z = spot.z; player.yaw = Math.PI; }
    }
  };
  /** Factory I/O-like cameras: 1 orbit, 2 follow the worker, 3 first person. */
  const setCamera = (cam: "orbit" | "follow" | "fp") => {
    const c = cameraApi.controls;
    setWalk(cam !== "orbit"); setFp(cam === "fp");
    if (c) { c.minDistance = cam === "fp" ? 0.05 : 1.5; c.maxDistance = cam === "fp" ? 0.05 : 120; }
    if (cam === "orbit") { cameraApi.preset(preset); return; }
    setMode("factory"); setMachine(null); setPart(null);
    if (cam === "fp") c?.setLookAt(player.x - Math.sin(player.yaw) * 0.05, 1.7, player.z - Math.cos(player.yaw) * 0.05, player.x, 1.7, player.z, false);
    else c?.setLookAt(player.x - 3, 3.2, player.z + 5, player.x, 1.2, player.z, true);
  };
  const toggleWalk = () => setCamera(walk ? "orbit" : "follow");

  // Showcase tour: every station isolated, exploded, X-rayed, then a forced fault shown in red, then cleaned up.
  const tour = useRef(0);
  const [touring, setTouring] = useState<string | null>(null);
  const showcase = async (only?: string) => {
    const run = ++tour.current, live = () => tour.current === run;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    setCamera("orbit"); setTab("exploded"); setRight(true);
    for (const m of MACHINES.filter((x) => (only ? x.id === only : x.type !== "agv" || x.id === "AGV1"))) {
      if (!live()) break;
      setTouring(m.name);
      setMachine(m.id); setPart(null); setXray(false); setMode("isolate"); setExplode(0);
      setTimeout(() => cameraApi.fit(m.id, 1.05), 30); await wait(2200); if (!live()) break;
      setMode("exploded"); setExplode(0.75); await wait(3000); if (!live()) break;
      setXray(true); setExplode(0.25); await wait(2500); if (!live()) break;
      const spec = m.faults.find((f) => f.severity === "critical") ?? m.faults[0];
      if (spec) {
        act({ m: "fault", id: m.id, code: spec.code });
        setPart(spec.partId); setXray(false); setExplode(1);
        setTimeout(() => cameraApi.focus(spec.partId, unitOf(spec.partId)), 600); await wait(3500);
        act({ m: "clear", id: m.id, code: spec.code });
      }
      setExplode(0);
    }
    if (live()) { setTouring(null); setXray(false); changeMode("factory"); setMachine(null); setPart(null); }
  };
  const stopTour = () => { tour.current++; setTouring(null); setXray(false); setExplode(0); };
  const resetSim = () => { closeBench(); setBenchJob(null); setQuiz(null); probes.clear(); simRef.current = new TwinSim().warmUp(); setMachine(null); setPart(null); setMode("factory"); };
  const changeMode = (m: ViewMode) => {
    if (m !== "factory" && !machine) return;
    setMode(m);
    if (m === "factory") { setPart(null); cameraApi.preset(preset); } else cameraApi.fit(machine!, 1);
  };

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, select, textarea")) return;
      const k = e.key.toLowerCase();
      if (k === "p") { toggleWalk(); return; }
      if (k === "1" || k === "2" || k === "3") { setCamera(k === "1" ? "orbit" : k === "2" ? "follow" : "fp"); return; }
      if (walk && k === "e") { const id = nearest(); if (id) { setMachine(id); setTab("controls"); setRight(true); } return; }
      if (walk && k === "c") { const id = nearest(); if (id) toggleClaim(id); return; }
      if (k === " ") { e.preventDefault();
        if (machine) sim.setMachine(machine, sim.rt[machine].status === "RUN" ? "HOLD" : "RUN");
        else act({ m: "line", state: sim.line.state === "RUNNING" ? "PAUSED" : "RUNNING" }); }
      else if (k === "e" && machine) changeMode(mode === "exploded" ? "isolate" : "exploded");
      else if (k === "i" && machine) changeMode(mode === "factory" ? "isolate" : "factory");
      else if (k === "f") { const f = sim.faults[0]; if (f) locate(f); else if (part) framePart(); else if (machine) cameraApi.fit(machine); }
      else if (k === "r") cameraApi.preset(preset);
      else if (k === "x") setXray((x) => !x);
      else if (k === "v" && machine) setTool(tool === "pen" ? "select" : "pen");
      else if (k === "m" && machine) setTool(tool === "meter" ? "select" : "meter");
      else if (k === "h" && machine) setTool(tool === "thermal" ? "select" : "thermal");
      else if (k === "escape") {
        if (bench.s) return;                                   // the bench is closed from its panel (abort or test run)
        if (quiz) setQuiz(null); else if (tool !== "select") setTool("select");
        else if (mode !== "factory") changeMode("factory"); else selectMachine(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const thermal = tool === "thermal" && !!machine && sim.game.has("thermal");
  const view: ViewState = useMemo(() => ({
    sim, mode, machine, part, hoverPart: null, explode, guides, xray, labels,
    selectMachine, selectPart, hover: (id) => { hovered.part = id; }, isolate, walk, fp, floor, act, thermal, pick,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- floorV: re-render scene consumers when players join/leave/claim
  }), [sim, mode, machine, part, explode, guides, xray, labels, selectMachine, selectPart, isolate, walk, fp, floor, act, floorV, thermal, pick]);

  // shift director (only on the client that started the shift: AI warnings and the intrusion on schedule, ignored
  // warnings escalate) and the assistant's reactions to what happens
  const plan = useMemo(() => schedule(sim.game.seed), [sim.game.seed]);
  const seen = useRef({ jobs: new Set<string>(), esc: new Set<string>(), fired: new Set<string>(), sent: new Set<string>(), attack: null as unknown, on: false, red: false, summary: null as unknown });
  useEffect(() => {
    const g = sim.game, s = seen.current;
    if (g.on && g.host === floor.myName) {
      const el = g.elapsed(sim.t);
      plan.forEach((e, i) => {
        const key = `${g.t0}:${i}`;
        if (el < e.at || s.fired.has(key)) return;
        s.fired.add(key);
        act(e.kind === "warn" ? { m: "warn", id: e.id, code: e.code } : { m: "cyber", op: "attack", id: e.id, key: e.code });
      });
      for (const j of g.active()) {
        if (!j.early || j.escalated || j.state === "repairing" || sim.t - j.created < ESCALATE_AFTER || s.sent.has(j.id)) continue;
        s.sent.add(j.id); act({ m: "job", op: "escalate", id: j.machineId, code: j.code });
      }
    }
    if (g.on && !s.on) companion.say("Shift started. I watch every sensor: when one drifts you get an AI early warning. Fix it before it breaks down for +50 %.");
    s.on = g.on;
    for (const j of g.jobs) {
      if (s.jobs.has(j.id)) continue;
      s.jobs.add(j.id);
      if (!g.on || j.state !== "open") continue;
      companion.say(j.early ? `AI early warning on the ${MACHINE[j.machineId].name}: “${j.symptom}”. Accept ${j.id} and measure.`
        : `${MACHINE[j.machineId].name}: “${j.symptom}” (${j.id}).`, j.early ? "info" : "warn");
      sfx.beep();
    }
    for (const j of g.jobs) if (j.escalated && !s.esc.has(j.id)) {
      s.esc.add(j.id);
      companion.say(`Too late: the ${MACHINE[j.machineId].name} broke down. Downtime costs ${money(PRICE.downtime)} a minute.`, "bad"); sfx.alarm();
    }
    const att = g.cyber.attack;
    if (att && att !== s.attack) { companion.say("Someone is writing setpoints over OPC UA! Restore the value, then lock remote writes.", "bad"); sfx.alarm(); }
    s.attack = att;
    if (g.on && g.cash < 0 && !s.red) companion.say("We are in the red. Breakdowns cost the most: fix them first.", "warn");
    s.red = g.on && g.cash < 0;
    if (g.summary && g.summary !== s.summary) { s.summary = g.summary; companion.say(`Shift over: grade ${g.summary.grade}.`, g.summary.profit >= 0 ? "good" : "bad"); }
    const bj = benchJob ? g.jobs.find((j) => j.id === benchJob) : undefined;   // the job went away (cleared elsewhere): close the bench
    if (benchJob && bench.s && (!bj || bj.state === "closed")) { closeBench(); setBenchJob(null); }
    else if (benchJob && !bench.s) setBenchJob(null);           // bench gone (reset / hot reload): the job can reopen it
  });
  const near = walk ? nearest() : null;
  const jobOnBench = benchJob && bench.s ? sim.game.jobs.find((j) => j.id === benchJob) : undefined;
  const readyJob = machine && !bench.s ? sim.game.active().find((j) => j.machineId === machine && (j.state === "diagnosed" || (!sim.game.on && j.state !== "repairing"))) ?? null : null;
  const maxTemp = thermal && machine ? Math.max(...allParts(MACHINE[machine]).map((x) => partTemp(sim, x))) : null;
  const showBar = page === "twin" && !!machine && !walk && !touring;
  const summary = sim.game.summary && sim.game.summary !== seenSummary ? sim.game.summary : null;

  const health = sim.health(), k = sim.kpis(), crit = sim.faults.filter((f) => f.severity === "critical");
  const first = crit[0] ?? sim.faults[0];

  const fresh = unacked(sim).length, nA = crit.length, nW = sim.faults.length - crit.length;
  const status: { level: Level; t: string } = sim.line.state === "ESTOP" ? { level: "critical", t: "Emergency stop" }
    : health === "FAULT" ? { level: "critical", t: `${nA} alarm${nA > 1 ? "s" : ""}${nW ? `, ${nW} warning${nW > 1 ? "s" : ""}` : ""}` }
    : health === "WARNING" ? { level: "warning", t: `${nW} warning${nW > 1 ? "s" : ""}` }
    : health === "PAUSED" ? { level: "off", t: sim.line.state === "STOPPED" ? "Line stopped" : "Line paused" } : { level: "ok", t: "Line running" };
  const viewSeg = xray ? "xray" : mode;
  const camSeg = fp ? "fp" : walk ? "follow" : "orbit";
  const drawer = "glass absolute flex flex-col overflow-hidden transition-transform duration-200";

  return (
    <div className="flex h-screen flex-col bg-hmi-bg text-hmi-text">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-hmi-line bg-hmi-panel px-3">
        {/* left: brand and page */}
        <div className="flex shrink-0 items-center gap-3">
          <span className="flex items-center gap-2" aria-label="RootTwin">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>{/* floor-marking tile: safety yellow with hazard stripes */}
              <defs><clipPath id="brand-clip"><rect width="18" height="18" rx="3" /></clipPath></defs>
              <g clipPath="url(#brand-clip)"><rect width="18" height="18" className="fill-brand" />
                <path d="M-2 14 L4 20 M-2 6 L12 20 M4 0 L20 16 M12 0 L20 8" className="stroke-hmi-bg" strokeWidth="2.6" /></g>
            </svg>
            <span className="cond text-title font-semibold tracking-[0.01em]">Root<span className="text-hmi-muted">Twin</span></span>
          </span>
          <a href="?ops" title="Run a shift with the agents, open the parts, connect your own plant"
             className="cond hidden md:inline-block whitespace-nowrap rounded-[4px] bg-brand px-2.5 py-1 text-body font-semibold text-[#15181d] hover:bg-[#ffd21f]">Control room</a>
          <a href="?warning" title="The Last Warning · SimPy shift replay"
             className="cond hidden md:inline-block whitespace-nowrap rounded-[4px] border border-hmi-line px-2 py-1 text-body font-medium text-hmi-muted hover:border-white/25 hover:text-hmi-text">Last warning</a>
          <Segmented label="Page" value={page} onChange={setPage} options={[["twin", "Twin"], ["play", "Play"]]} />
        </div>
        {page === "twin" && <>
          <span className="h-6 w-px shrink-0 bg-hmi-line" />
          {/* plant state: line status (shape + text), then the station annunciator */}
          <div className="flex shrink-0 items-center gap-2 whitespace-nowrap" role="status" aria-live="polite">
            <Dot level={status.level} size={11} />
            <span className={`cond text-body font-semibold ${{ critical: "text-alarm", warning: "text-warn", advice: "text-sel", off: "text-hmi-muted", ok: "text-hmi-text" }[status.level]}`}>
              {status.t}</span>
            {fresh > 0 && <span className="cond rounded-full border border-current px-1.5 text-cap font-semibold text-alarm" title="Alarms nobody has acknowledged yet: click a lit tile">{fresh} new</span>}
            {first && <button onClick={() => locate(first)} className="hidden rounded-[4px] border min-[1360px]:inline-block border-hmi-line px-2 py-0.5 text-meta text-hmi-muted hover:border-white/25 hover:text-hmi-text" title={first.label}>
              Locate <kbd className="cond ml-0.5 rounded-[2px] bg-white/10 px-1 text-cap text-hmi-text">F</kbd></button>}
          </div>
          <div className="hidden min-w-0 lg:block"><Annunciator sim={sim} machine={machine} onLocate={locate} onSelect={(id) => { selectMachine(id); setTab("controls"); setRight(true); }} /></div>
          {/* right: production readouts, shift, operator, settings, drawers */}
          <div className="ml-auto flex shrink-0 items-center gap-3 text-meta">
            <div className={`hidden items-center gap-3 ${sim.game.on ? "2xl:flex" : "xl:flex"}`} title={`OEE = availability ${(k.availability * 100).toFixed(0)} % × performance ${(k.performance * 100).toFixed(0)} % × quality ${(k.quality * 100).toFixed(0)} %`}>
              <div className="leading-none"><div className="text-cap text-hmi-dim">OEE</div>
                <div className="cond num mt-0.5 text-readout font-semibold">{(k.oee * 100).toFixed(0)}<span className="text-meta font-medium text-hmi-muted"> %</span></div></div>
              <div className={`hidden leading-none ${sim.game.on ? "2xl:block" : "min-[1480px]:block"}`}><div className="text-cap text-hmi-dim">Good parts / h</div>
                <div className="cond num mt-0.5 text-readout font-semibold">{k.throughput.toFixed(0)}</div></div>
            </div>
            <ShiftHud sim={sim} onStart={startShift} onOpen={() => { setTab("jobs"); setRight(true); }} />
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-[4px] border border-hmi-line px-2 py-1 hover:border-white/25" title="Backend line link (faults, AI alarms, copilot) and your operator on the floor">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: HAT[floor.me?.role ?? who.role] }} />
                <span className="leading-tight">
                  <span className="block text-hmi-text">{floor.connected ? <>{floor.me?.name} <span className="text-hmi-muted">+{floor.players.size}</span></> : who.role[0].toUpperCase() + who.role.slice(1)}</span>
                  <span className={`block text-cap ${live.connected ? "text-ok" : "text-hmi-dim"}`}>{live.connected ? "Live link" : "Simulation only"}</span>
                </span>
              </summary>
              <div className="glass absolute right-0 top-11 z-30 w-64 space-y-2 p-3">
                <p className="text-hmi-muted">{live.connected ? "Connected to the line backend: faults, AI alarms and the copilot are live." : "Backend offline: the twin runs on its own simulation."}</p>
                {floor.connected ? <p className="text-hmi-muted">On the floor as <b className="text-hmi-text">{floor.me?.name}</b> ({floor.me?.role}), with {floor.players.size} other worker(s).</p>
                  : <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); floor.join(who.name || "Worker", who.role); }}>
                      <input value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} placeholder="Your name" maxLength={24} aria-label="Player name"
                             className="w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1 outline-none focus:border-sel" />
                      <select value={who.role} onChange={(e) => setWho({ ...who, role: e.target.value })} aria-label="Role" className="w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-1.5 py-1">
                        {Object.keys(HAT).map((r) => <option key={r}>{r}</option>)}
                      </select>
                      <Btn c="sky" className="w-full">Join the floor</Btn>
                    </form>}
              </div>
            </details>
            <details className="relative">
              <summary className="flex h-8 cursor-pointer list-none items-center gap-1 rounded-[4px] border border-hmi-line px-2 text-hmi-muted hover:border-white/25 hover:text-hmi-text" aria-label="View settings">
                View<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 3.5 L5 6.5 L8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg></summary>
              <div className="glass absolute right-0 top-10 z-30 w-64 space-y-2.5 p-3">
                <a href="?warning" className="block text-brand md:hidden">The Last Warning</a>
                <a href="?demo" className="block text-brand">One Fault, Two Futures</a>
                <label className="block label">Camera preset
                  <select value={preset} onChange={(e) => { const p = e.target.value as CameraPreset; setPreset(p); cameraApi.preset(p); }} className="mt-1 w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-1.5 py-1 font-sans text-meta text-hmi-text">
                    {Object.entries(CAMERA_PRESETS).map(([id, c]) => <option key={id} value={id}>{c.label}</option>)}
                  </select></label>
                <label className="block label">Inspect a station
                  <select value="" aria-label="Inspect station" onChange={(e) => e.target.value && showcase(e.target.value)} className="mt-1 w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-1.5 py-1 font-sans text-meta text-hmi-text">
                    <option value="">Choose a station</option>
                    {MACHINES.filter((m) => m.type !== "agv" || m.id === "AGV1").map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select></label>
                <Btn className="w-full" onClick={() => (touring ? stopTour() : showcase())}>{touring ? `Stop the tour (${touring.split(" ")[0]})` : "Tour all stations"}</Btn>
                <label className="block label">Graphics
                  <select value={gfxSetting} aria-label="Graphics quality" onChange={(e) => gfx.set(e.target.value as GfxSetting)} className="mt-1 w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-1.5 py-1 font-sans text-meta text-hmi-text">
                    {(Object.keys(GFX_LABEL) as GfxSetting[]).map((k) => <option key={k} value={k}>{k === "auto" ? `Auto (${TIER_LABEL[gfxNow.tier].toLowerCase()})` : GFX_LABEL[k]}</option>)}
                  </select></label>
                <label className="flex items-center gap-2 text-hmi-muted"><input type="checkbox" checked={stats} onChange={() => setStats(!stats)} className="accent-sel" /> Performance stats</label>
                <label className="flex items-center gap-2 text-hmi-muted"><input type="checkbox" checked={soundOn} onChange={() => { setSound(!soundOn); setSoundOn(!soundOn); if (!soundOn) sfx.ok(); }} className="accent-sel" /> Sound effects</label>
              </div>
            </details>
            <div className="flex" role="group" aria-label="Side panels">
              {([[left, setLeft, "Hierarchy", "M2.5 2.5h11v11h-11z M6.5 2.5v11"], [right, setRight, "Inspector", "M2.5 2.5h11v11h-11z M9.5 2.5v11"]] as const).map(([on, set, name, d], i) => (
                <button key={name} onClick={() => set(!on)} aria-pressed={on} aria-label={`${on ? "Hide" : "Show"} the ${name.toLowerCase()} panel`} title={`${name} panel`}
                        className={`grid h-8 w-8 place-items-center border border-hmi-line ${i ? "rounded-r-[4px] border-l-0" : "rounded-l-[4px]"} ${on ? "bg-white/[.06] text-hmi-text" : "text-hmi-dim hover:text-hmi-muted"}`}>
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d={d} fill="none" stroke="currentColor" strokeWidth="1.3" />
                    <rect x={i ? 9.5 : 2.5} y={2.5} width={4} height={11} className={on ? "fill-current opacity-40" : "fill-none"} /></svg>
                </button>))}
            </div>
          </div>
        </>}
      </header>

      {page === "play" ? <Play /> : (
        <main className="relative min-h-0 flex-1 overflow-hidden">
          <TwinCanvas view={view}>{CENTRED}</TwinCanvas>
          <Loading />
          {stats && (
            <div className="num pointer-events-none absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded-[4px] border border-hmi-line bg-hmi-bg/85 px-2 py-0.5 text-cap text-hmi-muted" title={gfx.gpu}>
              {perfStats.fps.toFixed(0)} fps · {perfStats.ms.toFixed(1)} ms CPU · {perfStats.calls} draws · {(perfStats.tris / 1e6).toFixed(2)} M tris · {TIER_LABEL[perfStats.tier]}{perfStats.stepped ? " (auto stepped down)" : ""}
            </div>)}
          {/* left drawer: zones -> machines -> components */}
          <aside className={`${drawer} bottom-16 left-3 top-3 w-[272px] ${left ? "" : "-translate-x-[292px]"}`} aria-label="Factory hierarchy">
            <div className="flex items-center justify-between px-3 pb-1.5 pt-2.5"><span className="cond text-title font-semibold">Plant</span>
              <button onClick={() => setLeft(false)} aria-label="Close hierarchy" className="text-hmi-dim hover:text-hmi-text">✕</button></div>
            {left && <Hierarchy sim={sim} machine={machine} part={part} onMachine={(id) => { selectMachine(id); setTab("controls"); }}
                                onPart={(mid, pid) => { setMachine(mid); setPart(pid); if (mode === "factory") setMode("isolate"); setTimeout(() => cameraApi.fit(pid, 2.5), 30); }} />}
          </aside>
          {/* right drawer: inspector */}
          <aside className={`${drawer} bottom-16 right-3 top-3 w-[312px] ${right ? "" : "translate-x-[332px]"}`} aria-label="Inspector">
            <div className="flex items-center gap-2 px-3 pt-2.5 text-body">
              <span className="cond truncate text-title font-semibold">{machine ? MACHINE[machine].name : "Production line"}</span>
              {machine && <button onClick={() => selectMachine(null)} className="ml-auto text-hmi-dim hover:text-hmi-text" aria-label="Deselect">✕</button>}
            </div>
            {right && <RightPanel sim={sim} tab={tab} setTab={setTab} machine={machine} part={part} explode={explode}
              setExplode={(e) => { setExplode(e); if (machine && mode !== "exploded") setMode("exploded"); }}
              guides={guides} xray={xray} toggleXray={() => setXray(!xray)} labels={labels} act={act} me={floor.myName} onRepair={repair}
              onClaim={toggleClaim} toggleGuides={() => setGuides(!guides)} toggleLabels={() => setLabels(!labels)}
              onIsolate={() => machine && isolate(machine)} onExploded={() => changeMode(mode === "exploded" ? "isolate" : "exploded")}
              onPart={(id) => { setPart(id); setTimeout(() => cameraApi.fit(id, 2.5), 30); }} onLocate={locate} onFramePart={framePart}
              onInject={inject} onClear={clear} animateAssembly={animateAssembly} reset={resetSim}
              alarms={live.events.filter((e) => e.event_type === "alarm")} onMachine={(id) => { selectMachine(id); setTab("controls"); }}
              jobCount={sim.game.active().length}
              jobs={<JobsPanel sim={sim} me={floor.myName} act={act} benchJob={benchJob} onStart={startShift} onGo={goJob} onRepair={openRepair} />} />}
          </aside>
          {/* top centre: intrusion alert, machine toolbar (views, tools, quiz), quiz card, alarm toast */}
          <div className="pointer-events-none absolute left-1/2 top-3 z-30 flex -translate-x-1/2 flex-col items-center gap-2"
               style={{ width: `calc(100% - ${2 * Math.max(left || jobOnBench ? 344 : 16, right ? 344 : 16)}px)`, minWidth: 480 }}>
            <IntrusionBanner sim={sim} act={act} />
            {showBar && <MachineBar tool={tool} setTool={setTool} thermalOk={sim.game.has("thermal")} spin={cameraApi.spin} onSpin={() => { cameraApi.spin = !cameraApi.spin; refresh(); }}
              onView={(v) => { cameraApi.spin = false; cameraApi.view(machine!, v); }} quizOn={!!quiz} onQuiz={startQuiz} repair={readyJob} onRepair={openRepair} maxTemp={maxTemp} />}
            {quiz && quiz.machineId === machine && <QuizCard q={quiz} onAgain={() => { setQuiz(null); setTimeout(startQuiz, 0); }} onClose={() => setQuiz(null)} />}
            {toast && !sim.game.cyber.attack && (
              <div key={toast.t} className="glass rt-drop flex items-center gap-2 px-3 py-1.5 text-body" style={{ boxShadow: `inset 3px 0 0 var(--color-${toast.level === "fault" ? "alarm" : "ok"}), 0 8px 24px rgb(0 0 0 / .35)` }}>
                <Dot level={toast.level === "fault" ? "critical" : "ok"} size={10} /><span className={`cond font-semibold ${toast.level === "fault" ? "text-alarm" : "text-ok"}`}>{toast.level === "fault" ? "Alarm" : "Back to normal"}</span><span className="text-hmi-text">{toast.text}</span>
              </div>)}
          </div>
          {jobOnBench && <RepairPanel job={jobOnBench} act={act} onClose={(done) => {
            setBenchJob(null);
            if (done) { companion.say(`${jobOnBench.id} done: the ${MACHINE[jobOnBench.machineId].name} is back in production.`, "good"); setTimeout(() => cameraApi.view(jobOnBench.machineId, "34"), 30); }
          }} />}
          <Companion left={left && !jobOnBench ? 296 : jobOnBench ? 324 : 12} />
          {summary && <ShiftSummary sim={sim} onClose={() => setSeenSummary(summary)} onAgain={() => { setSeenSummary(summary); startShift(); }} />}
          {walk && (
            <div className="glass pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 px-3 py-1 text-meta text-hmi-muted">
              {near ? <>At <span className="text-hmi-text">{MACHINE[near].name}</span>{sim.owner[near] ? ` · operated by ${sim.owner[near]}` : " · automatic"} · <kbd className="num text-hmi-text">E</kbd> controls · <kbd className="num text-hmi-text">C</kbd> {sim.owner[near] === floor.myName ? "release" : "take control"}</>
                : <><kbd className="num text-hmi-text">WASD</kbd> / click floor to walk · <kbd className="num text-hmi-text">Shift</kbd> run · walk to a panel to operate it</>}
              {floor.denied && <span className="ml-2 text-alarm">{floor.denied}</span>}
            </div>)}
          {/* bottom dock: how you look at the line (view, camera), then its clock (run, speed, step) */}
          <div className="glass absolute bottom-3 left-1/2 z-20 flex h-11 -translate-x-1/2 items-center gap-2 px-2 text-meta">
            <Segmented label="View" value={viewSeg} onChange={(v) => (v === "xray" ? setXray(!xray) : (setXray(false), changeMode(v)))}
              options={[["factory", "Overview"], ["isolate", "Isolate", !machine], ["exploded", "Exploded", !machine], ["xray", "X-ray"]]} />
            <Segmented label="Camera" value={camSeg} onChange={setCamera} options={[["orbit", "Orbit"], ["follow", "Worker"], ["fp", "First person"]]} />
            <span className="h-6 w-px bg-hmi-line" />
            <button onClick={() => act({ m: "line", state: sim.line.state === "RUNNING" ? "PAUSED" : "RUNNING" })} aria-label={sim.line.state === "RUNNING" ? "Pause the line" : "Run the line"}
                    className="cond flex h-7 w-[74px] items-center justify-center gap-1.5 rounded-[4px] border border-hmi-line bg-hmi-raised text-body font-medium text-hmi-text hover:border-white/25">
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>{sim.line.state === "RUNNING"
                ? <path d="M1.5 1h2.6v8H1.5zM5.9 1h2.6v8H5.9z" className="fill-current" /> : <path d="M2 1 L9 5 L2 9 Z" className="fill-current" />}</svg>
              {sim.line.state === "RUNNING" ? "Pause" : "Run"}</button>
            <Segmented label="Simulation speed" value={String(sim.line.timeScale)} onChange={(v) => act({ m: "speed", v: +v })}
              options={[["0.1", "0.1×"], ["0.25", "0.25×"], ["1", "1×"], ["2", "2×"]]} />
            {sim.line.timeScale === 0 && <span className="cond text-body font-medium text-warn">On hold</span>}
            <button onClick={() => sim.stepCycle()} disabled={sim.line.state === "RUNNING"} title="Advance one machine cycle (line paused)" className="cond rounded-[4px] px-2 py-1 text-body text-hmi-muted hover:bg-white/[.05] hover:text-hmi-text disabled:opacity-35">Step</button>
            <button onClick={resetSim} title="Restart the simulation from an empty line" className="cond rounded-[4px] px-2 py-1 text-body text-hmi-muted hover:bg-white/[.05] hover:text-hmi-text">Reset</button>
            <span className="h-6 w-px bg-hmi-line" />
            <button onClick={() => setHelp(!help)} aria-pressed={help} aria-label="Keyboard shortcuts" title="Keyboard shortcuts"
                    className={`cond grid h-7 w-7 place-items-center rounded-[4px] text-body font-semibold ${help ? "bg-sel/20 text-hmi-text" : "text-hmi-muted hover:bg-white/[.05] hover:text-hmi-text"}`}>?</button>
          </div>
          {help && (
            <div className="glass rt-drop absolute bottom-16 left-1/2 z-20 w-[460px] -translate-x-1/2 p-3.5 text-meta" role="dialog" aria-label="Keyboard shortcuts">
              <div className="mb-2 label">Keyboard shortcuts</div>
              <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 text-hmi-muted">
                {[["Click, double-click", "select, isolate"], ["Space", "run or pause"], ["E", "exploded view"], ["X", "X-ray"], ["I", "isolate"], ["F", "locate the fault"], ["R", "reset the camera"], ["Esc", "back"],
                  ["1  2  3", "orbit, worker, first person"], ["P", "worker mode"], ["WASD, Shift", "walk, run"], ["E, C as worker", "open machine, take control"],
                  ["V  M  H", "vibration pen, multimeter, thermal"], ["Esc with a tool", "back to select"]].map(([key, what]) => (
                  <div key={key} className="flex items-center justify-between gap-2">
                    <kbd className="cond whitespace-pre rounded-[3px] border border-hmi-line bg-hmi-raised px-1.5 text-cap text-hmi-text">{key}</kbd><span className="text-right">{what}</span></div>))}
              </div>
            </div>)}
        </main>
      )}
    </div>
  );
}
