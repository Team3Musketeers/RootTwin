import { Component, memo, useRef, useEffect, useMemo, type ReactNode } from "react";
import { Html, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import { hostedBy } from "../scene3d/robotMeshes";
import { cameraApi, TwinCanvas } from "../scene3d/TwinCanvas";
import { type ViewState } from "../scene3d/context";
import { stayAwake } from "../scene3d/perf";
import { FloorClient } from "../services/floor";
import { BACKEND_TO_MACHINE, MACHINE } from "../twin/registry";
import { TwinSim } from "../twin/sim";
import { Loading } from "../ui/Loading";
import { stations, type Incident, type Phase } from "./model";

const noop = () => {};
const markers = stations.map(mid => {
  const [x] = MACHINE[BACKEND_TO_MACHINE[mid]].position;
  // M6 spans the entire line. Offset its label below the final belt segment.
  return { mid, position: (mid === "M6" ? [19, 1, 4] : [x, 6, 0]) as [number, number, number] };
});
const range: [number, number] = [10, 1];

// Stable world coordinates, one moving arrow per diagnosed edge. No per-frame React state.
const anchors = Object.fromEntries(markers.map(m => [m.mid, new Vector3(...m.position)]));
const propagationColor = getComputedStyle(document.documentElement).getPropertyValue("--color-warn").trim();
function FlowArrow({ from, to }: { from: string; to: string }) {
  const arrow = useRef<Group>(null);
  const a = anchors[from], b = anchors[to];
  const points = useMemo(() => [a, b], [a, b]);
  const reduce = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  useFrame(({clock}) => {
    if (!arrow.current) return;
    arrow.current.position.lerpVectors(a, b, reduce ? .5 : .2 + .6 * ((clock.elapsedTime * .65) % 1));
    arrow.current.lookAt(b);
  });
  return <>
    <Line points={points} color={propagationColor} transparent opacity={.85} lineWidth={2} depthTest={false} renderOrder={24}/>
    <group ref={arrow}>
      <mesh rotation-x={Math.PI / 2} renderOrder={25}>
        <coneGeometry args={[.26, .72, 8]}/>
        <meshBasicMaterial color={propagationColor} depthTest={false} transparent toneMapped={false}/>
      </mesh>
    </group>
  </>;
}

function Rig({ phase, data }: Props) {
  const aspect = useThree(s => s.size.width / s.size.height);
  const { root } = data.diagnosis;
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const c = cameraApi.controls;
    if (!c) return;
    // CameraControls must stay enabled to process programmatic moves. CSS blocks orbit in overview.
    if (phase === "part") {
      cameraApi.fit(BACKEND_TO_MACHINE[root], 1.1);
      const host = [...hostedBy].find(([,ids]) => ids.includes(data.component))?.[0];
      const t = setTimeout(() => cameraApi.fit(host ?? data.component, host ? 1.1 : 1.7), 1450);
      return () => clearTimeout(t);
    }
    const d = Math.max(23, 71 / aspect);
    const frame = requestAnimationFrame(() => {
      void c.setLookAt(4, 1 + d * .56, d * .83, 4, 1, 0, !reduce && phase !== "ready");
    });
    return () => cancelAnimationFrame(frame);
  }, [aspect, phase, data, root]);
  if (phase !== "choose" && phase !== "diagnosis") return null;
  return <>
    {phase === "diagnosis" && data.diagnosis.path.map(([from,to]) => <FlowArrow key={to} from={from} to={to}/>)}
    {markers.map(({mid, position}) =>
    <Html key={mid} center position={position} zIndexRange={range} pointerEvents="none">
      <div className={"ft-pin " + (phase === "choose" ? "" : mid === root ? "root" : "effect")}>{mid}</div>
    </Html>)}</>;
}

type Props = { phase: Phase; data: Incident };
class SceneGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <div className="ft-fallback">3D unavailable · Continue with the line diagram below</div>
      : this.props.children;
  }
}

export const Stage = memo(function Stage({ phase, data }: Props) {
  // The canvas only illustrates the incident. It never supplies a sensor, KPI or command.
  const sim = useMemo(() => {
    const s = new TwinSim();
    s.tick(35);
    return s;
  }, []);
  const view = useMemo<ViewState>(() => {
    const machine = phase === "part" ? BACKEND_TO_MACHINE[data.diagnosis.root] : null;
    return { sim, mode: machine ? "exploded" : "factory", machine, part: machine ? data.component : null,
      hoverPart: null, explode: machine ? 1 : 0, guides: false, xray: false, labels: false,
      selectMachine: noop, selectPart: noop, hover: noop, isolate: noop, walk: false, fp: false,
      floor: new FloorClient(() => sim, noop), act: noop, thermal: false, pick: () => true };
  }, [sim, phase, data]);
  useEffect(() => { stayAwake(); }, [phase]);
  useEffect(() => {
    sim.line.timeScale = phase === "ready" ? 1 : 0;
    sim.setLine(phase === "ready" ? "RUNNING" : "PAUSED");
    if (phase !== "part" && phase !== "diagnosis") return;
    const id = BACKEND_TO_MACHINE[data.diagnosis.root];
    const spec = MACHINE[id].faults.find(f => f.partId === data.component);
    const fault = spec && sim.injectFault(id, spec.code, "local", "Simulated bearing wear");
    return () => { if (fault) sim.clearFault(fault.id); };
  }, [sim, phase, data]);
  return <SceneGuard>
    <TwinCanvas view={view}><Rig phase={phase} data={data} /></TwinCanvas>
    <Loading />
  </SceneGuard>;
});
