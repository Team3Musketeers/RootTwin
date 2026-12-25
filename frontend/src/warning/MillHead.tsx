import { memo, useMemo, useRef, useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { CanvasTexture, Group } from "three";
import { cutters } from "./lineGeometry";

// A shallow, illustrative face-milling finish on top of the blank.
function Surface(){
  const finish=useMemo(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=1024;canvas.height=384;
    const g=canvas.getContext("2d")!;
    g.fillStyle="#999";g.fillRect(0,0,1024,384);
    for(let j=0;j<384;j++){
      const k=140+Math.floor(28*Math.sin(j*12.53));
      g.fillStyle="rgb("+k+","+k+","+k+")";g.fillRect(0,j,1024,1);
    }
    for(let i=-80;i<=444;i+=2){
      g.strokeStyle=i%8?"#a9a9a9":"#bababa";
      g.beginPath();g.arc(i,192,74,-Math.PI/2,Math.PI/2);g.stroke();
    }
    const t=new CanvasTexture(canvas);
    t.anisotropy=4;
    return t;
  },[]);
  useEffect(()=>()=>finish.dispose(),[finish]);
  return <mesh rotation-x={-Math.PI/2} position-y={.00004}>
    <planeGeometry args={[cutters.width-.0028,cutters.depth-.0028]}/>
    <meshStandardMaterial color="#b1bec3" roughness={.69} roughnessMap={finish} bumpMap={finish} bumpScale={.002} metalness={.64}/>
  </mesh>;
}

// Millimetres converted to metres, then magnified uniformly for the detail camera.
// The cut face is a stationary illustration, not a reconstruction of the recording.
function Spindle({turning}:{turning:boolean}){
  const tool=useRef<Group>(null);
  useFrame((_,dt)=>{
    if(turning && tool.current) tool.current.rotation.y-=Math.min(dt,.08)*2*Math.PI*cutters.rpm/60/40;
  });
  const r=cutters.diameter/2;
  return <group ref={tool}>
    {([
      [.116,.123,.058,.058,"#37434a"],[.083,.018,.062,.062,"#182129"],
      [.066,.022,.046,.035,"#adb8bd"],[.052,.011,.037,.037,"#25353b"],
      [.041,.014,.021,.021,"#c3cbd1"],[.034,.005,.028,.028,"#434950"],
      [.019,.027,r-.002,r-.002,"#778792"],[.026,.002,r-.001,r-.001,"#b4bec0"],
      [.004,.005,r-.007,r-.007,"#283543"]
    ] as const).map(([y,h,top,bot,c])=><mesh key={y} position-y={y}>
      <cylinderGeometry args={[top,bot,h,64]}/><meshStandardMaterial color={c} metalness={.78} roughness={.27}/>
    </mesh>)}
    {Array.from({length:cutters.inserts},(_,j)=><group key={j} rotation-y={j*2*Math.PI/cutters.inserts}>
      <mesh position={[0,.013,.032]} rotation-z={-.26}><boxGeometry args={[.017,.017,.004]}/><meshStandardMaterial color="#17222a"/></mesh>
      <group position={[-.002,.006,r-.001]} rotation-z={-.24}>
        <RoundedBox args={[.012,.012,.002]} radius={.0012} smoothness={2}><meshStandardMaterial color="#f4b62f" roughness={.31} metalness={.64}/></RoundedBox>
        <mesh rotation-x={Math.PI/2} position-z={.001}><cylinderGeometry args={[.0022,.002,.0012,16]}/><meshStandardMaterial color="#313638"/></mesh>
        <mesh rotation-x={Math.PI/2} position-z={.0017}><cylinderGeometry args={[.001,.001,.0004,6]}/><meshStandardMaterial color="#11171c"/></mesh>
      </group>
      <mesh rotation-x={Math.PI/2} position={[0,.065,.042]}><cylinderGeometry args={[.004,.004,.005,16]}/><meshStandardMaterial color="#252d32"/></mesh>
    </group>)}
  </group>;
}
export const MillHead=memo(function MillHead({turning}:{turning:boolean}){
  const {width:w,depth:d,height:h}=cutters;
  return <group scale={19} position-y={1.35}>
    <Spindle turning={turning}/>
    <Surface/>
    <mesh rotation-x={-Math.PI/2} position-y={.00009}>
      <circleGeometry args={[cutters.diameter/2,64]}/><meshBasicMaterial color="#18232a" transparent opacity={.45}/>
    </mesh>
    <RoundedBox args={[w,h,d]} position-y={-h/2} radius={.0014} smoothness={2}>
      <meshStandardMaterial color="#9eacb4" metalness={.61} roughness={.39}/>
    </RoundedBox>
    {[-1,1].map(sign=><group key={sign} position-x={sign*.15}>
      <RoundedBox args={[.051,.042,.028]} radius={.002} position={[0,-.031,.102]}>
        <meshStandardMaterial color="#324961" metalness={.49} roughness={.35}/>
      </RoundedBox>
      {[-1,1].map(k=><mesh key={k} position={[k*.013,-.029,.117]} rotation-x={Math.PI/2}>
        <cylinderGeometry args={[.005,.005,.005,6]}/><meshStandardMaterial color="#b2bec8" metalness={.72}/>
      </mesh>)}
    </group>)}
    {Array.from({length:15},(_,i)=><mesh key={i} position={[0,-.064,(i-7)*.042]}>
      <boxGeometry args={[.85,.026,.039]}/><meshStandardMaterial color="#535f69" metalness={.62} roughness={.34}/>
    </mesh>)}
    <mesh position-y={-.092}><boxGeometry args={[.85,.03,.64]}/><meshStandardMaterial color="#26333f"/></mesh>
    <mesh position={[0,.082,-.32]}><boxGeometry args={[1.4,.41,.07]}/><meshStandardMaterial color="#455962"/></mesh>
    {[-.18,.18].map(x=><mesh key={x} position={[x,.124,-.28]}>
      <boxGeometry args={[.04,.36,.02]}/><meshStandardMaterial color="#91a6b4" metalness={.73}/>
    </mesh>)}
  </group>;
});
