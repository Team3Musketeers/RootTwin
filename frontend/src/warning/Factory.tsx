import { Component, memo, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { CameraControls, Environment, Html } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { NeutralToneMapping } from "three";
import { ViewContext, type ViewState } from "../scene3d/context";
import { ENVIRONMENT, SoftLight } from "../scene3d/light";
import { FrameDriver, DetailCull, markActive, pixelRatio, stayAwake, useCanvasKey, useGfx } from "../scene3d/perf";
import { DrawChanges } from "../scene3d/still";
import { asset } from "../web";
import { MachineView } from "../scene3d/MachineView";
import { usePhase } from "../scene3d/startup";
import { FloorClient } from "../services/floor";
import { MACHINE } from "../twin/registry";
import { TwinSim } from "../twin/sim";
import { mid, type Frame } from "./model";
import Workshop from "./Workshop";
import { X } from "./lineGeometry";
import { MillHead } from "./MillHead";
import { Logistics } from "./Logistics";

const noop=()=>{};
const models=["DSP","CNC",null,"WLD","VIS","PAL"];
// The extraction duct in this room joins the building services and cuts away with the roof.
const weldCell={...MACHINE.WLD,subAssemblies:MACHINE.WLD.subAssemblies.map(a=>({
  ...a,parts:a.parts.filter(p=>p.id!=="WLD.hood"&&p.id!=="WLD.filter")
}))};
const angles=[
  [2.8,2.9,6,1.55], [3.1,2.45,4.9,1.15], [-2.25,2.52,5.2,1.65],
  [5.65,2.65,2.55,1.45], [-3,2.41,5.2,1.31], [3.6,3.1,5.2,1.44]
];
const range:[number,number]=[4,1];
type Props={ focus:number; frame?:Frame; animate:boolean; reset:number };
function Rig({focus,frame,animate,reset,sim}:Props & {sim:TwinSim}){
  const ref=useRef<CameraControls>(null);
  const aspect=useThree(s=>s.size.width/s.size.height);
  const first=useRef(true);
  const wide=focus===-1 || !!frame;
  useEffect(()=>{
    const c=ref.current;
    if(!c)return;
    const smooth=!first.current&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
    first.current=false;
    const d=Math.max(18,65/aspect);
    if(focus===-3)void c.setLookAt(1.72,2.32,3.52,0,1.51,0,false);
    else if(focus===-2&&!frame)void c.setLookAt(16.35,1.77,5.12,5,1.78,2.3,smooth);
    else if(wide)void c.setLookAt(.01,1+d*.72,d*.7,0,1,0,smooth);
    else{
      const [dx,h,z,y]=angles[focus], scale=Math.max(1,1.44/aspect), dz=focus===5?-1:0;
      void c.setLookAt(X[focus]+dx*scale,y+(h-y)*scale,dz+z*scale,X[focus],y,dz,smooth);
    }
    markActive();
  },[focus,wide,aspect,reset]);
  useEffect(stayAwake,[frame]);                 // a replay that runs is no idle screen
  useFrame((_,dt)=>{if(animate&&focus!==-3)sim.tick(Math.min(.06,dt))},-2);
  return <>
    <CameraControls ref={ref} makeDefault smoothTime={.42} maxPolarAngle={1.53} minDistance={1.3} maxDistance={120}/>
    {wide && X.map((x,i)=><Html position={[x,4,0]} key={x} zIndexRange={range} center pointerEvents="none">
      <span className="lw-pin" data-state={frame?.state[i]}>{mid(i)}{frame && <b>{frame.state[i]}</b>}</span>
    </Html>)}
  </>;
}
function BufferProjection({frame}:{frame:Frame}){
  return <>
    {frame.buffers.map((count,i)=><group key={i} position={[X[i]+4,0,0]}>
      {Array.from({length:count},(_,j)=><mesh key={j} position={[1.52-j*.76,1.09,0]}>
        <boxGeometry args={[.64,.38,.75]}/><meshStandardMaterial color="#ffc440" emissive="#a55800" emissiveIntensity={.55}/>
      </mesh>)}
    </group>)}
    {frame.state.map((s,i)=>s!=="working"&&<mesh key={i} position={[X[i],.035,0]} rotation-x={-Math.PI/2}>
      <ringGeometry args={[2.76,3.02,56]}/><meshBasicMaterial color={s==="stopped"?"#ff4637":"#ffbf27"} transparent opacity={.92} toneMapped={false}/>
    </mesh>)}
  </>;
}
const Starting=()=>usePhase()==="ready"?null:<div className="lw-fallback" role="status">Loading 3D view</div>;
class Guard extends Component<{children:ReactNode},{failed:boolean}>{
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<div className="lw-fallback">3D unavailable · Sensor replay remains active</div>:this.props.children}
}
const Plant=memo(function Plant(){
  return <>
    <Workshop/>
    {models.map((id,i)=>id&&<group key={id} position={[X[i]-MACHINE[id].position[0],0,0]}>
      <MachineView def={id==="WLD"?weldCell:MACHINE[id]} exteriorOnly/>
    </group>)}
  </>;
});
export const Factory=memo(function Factory(props:Props){
  const gfx=useGfx(),key=useCanvasKey();
  const view=useMemo<ViewState>(()=>{
    const sim=new TwinSim();
    sim.tick(35);
    return {sim,mode:"factory",machine:null,part:null,hoverPart:null,explode:0,guides:false,xray:false,labels:false,
      selectMachine:noop,selectPart:noop,hover:noop,isolate:noop,walk:false,fp:false,
      floor:new FloorClient(()=>sim,noop),act:noop,thermal:false,pick:()=>true};
  },[]);
  return <Guard><Canvas key={key} shadows dpr={pixelRatio(gfx,1.5)} frameloop="never" camera={{position:[10,3,2.5],fov:40,near:.05,far:200}}
    gl={{antialias:true,preserveDrawingBuffer:gfx.light,toneMapping:NeutralToneMapping,powerPreference:"high-performance"}}>
    <ViewContext.Provider value={view}>
      <color attach="background" args={["#526574"]}/><fog attach="fog" args={["#63747f",18,100]}/>
      <hemisphereLight args={["#edf6ff","#69707a",.84]}/>
      <SoftLight/>
      <directionalLight position={[12,23,12]} intensity={2.05} color="#fff0d9" castShadow
        shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-normalBias={.018} shadow-bias={-.00014}
        shadow-camera-left={-23} shadow-camera-right={23} shadow-camera-top={23} shadow-camera-bottom={-23} shadow-camera-far={64}/>
      <Suspense fallback={null}><Environment files={asset("hdri/industrial_pipe_and_valve_01_1k.hdr")} environmentIntensity={ENVIRONMENT}/></Suspense>
      <group visible={props.focus!==-3}><Plant/><Logistics inspect={props.focus>=0&&!props.frame} moving={props.animate&&props.focus!==-3} projected={!!props.frame}/></group>
      {props.focus===-3&&<MillHead turning={props.animate}/>}
      {props.frame&&<BufferProjection frame={props.frame}/>}
      <Rig {...props} sim={view.sim}/><DetailCull/>{gfx.light&&<DrawChanges/>}<FrameDriver/>
    </ViewContext.Provider>
  </Canvas><Starting/></Guard>;
});
