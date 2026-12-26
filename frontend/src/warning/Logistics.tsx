import { memo, Suspense, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useNormalizedModel } from "../scene3d/assetLoader";
import { guard, lanes, pallet, roller } from "./lineGeometry";
import { asset } from "../web";

const steel="#687886", graphite="#24323a", yellow="#efb320", orange="#db641b";
const timber="#b88a59", ivory="#d6d6c7";
type Point=[number,number,number];
function batches(){
  const byFinish=new Map<string,T.BufferGeometry[]>();
  function box(color:string,x:number,y:number,z:number,w:number,h:number,d:number,angle=0,tilt=0){
    const g=new T.BoxGeometry(w,h,d).rotateZ(angle).rotateX(tilt).translate(x,y,z);
    if(!byFinish.has(color))byFinish.set(color,[]);
    byFinish.get(color)!.push(g);
  }
  function skid(x:number,y:number,z:number){
    // Three bottom runners, nine blocks, three crossboards and five deck boards.
    for(const dz of [-.35,0,.35]){
      box(timber,x,y+.011,z+dz,pallet.width,.022,dz?.10:.145);
      for(const dx of [-.525,0,.525])box("#9a704d",x+dx,y+.061,z+dz,.145,.078,dz?.10:.145);
    }
    for(const dx of [-.525,0,.525])box(timber,x+dx,y+.111,z,.145,.022,pallet.depth);
    for(const dz of [-.3275,-.165,0,.165,.3275])
      box("#c9a579",x,y+pallet.height-.011,z+dz,pallet.width,.022,Math.abs(dz)===.165?.1:.145);
  }
  skid(21.2,0,-2.6);
  // Goods staging and returnable crates. Leave the tow aisle and intersections clear.
  for(const [x,z,n] of [[-24,-2,6],[-22,-2,3],[-24,2,2],[24,1,4],[25.4,1,4],[24,-2,1]]){
    for(let j=0;j<n;j++)skid(x,pallet.height*j,z);
  }
  for(const x0 of [-25,-11,5,19]){
    for(let bay=0;bay<=3;bay++){
      const x=x0+bay*2.85;
      for(const z of [9.48,10.42]){
        box("#295779",x,2.57,z,.102,5.14,.10);
        box(yellow,x,.27,z,.18,.54,.16);
        box(graphite,x,.027,z,.28,.054,.25);
      }
      for(let j=0;j<5;j++)box(steel,x,.53+j*.99,9.95,.046,.05,1.34,0,(j%2?1:-1)*.8);
      if(bay===3)continue;
      for(let level=0;level<3;level++){
        const y=.15+level*1.63;
        for(const z of [9.53,10.37])box(orange,x+1.425,y,z,2.82,.126,.07);
        box(steel,x+1.425,y+.074,9.95,2.74,.022,.99);
        box(ivory,x+.28,y,9.485,.28,.075,.021);
        for(let j=0;j<2;j++){
          if((x0+bay*3+level*2+j)%5===0)continue;
          const u=x+.75+j*1.34;
          skid(u,y+.085,9.95);
          const h=.36+.13*((bay+level+j)%3);
          for(let row=0;row<2;row++){
            const cy=y+.085+pallet.height+h*(row+.5);
            box((bay+j)%2?"#b1916b":"#c3a680",u,cy,9.95,1.12,h-.008,.77);
            for(const dx of [-.38,.38])box("#574f3e",u+dx,cy,9.95,.032,h,.775);
            box(ivory,u+.20,cy,9.56,.19,.12,.008);
          }
        }
      }
    }
  }
  // Transfer points, drive covers and photoeyes.
  for(const l of lanes){
    for(const p of [l.start+.25,l.end-.25]){
      box(graphite,p,.76,.52,.16,.32,.105);
      box(steel,p,.976,.52,.09,.11,.068);
      box("#73d6c0",p,.995,.557,.052,.025,.008);
    }
    const x=l.start+.65;
    box("#305273",x,.575,0,.46,.26,.6);
    box(yellow,x,.61,.471,.56,.25,.06);
    for(let j=-3;j<=3;j++)box(graphite,x+.055*j,.61,.506,.02,.13,.016);
  }
  for(const x of [-25,-17,-9,-1,7,15,23]){
    for(let j=0;j<7;j++)box(ivory,x,.018,6.03+j*.42,1.2,.004,.17);
  }
  // Longitudinal roof trusses support a parked bridge crane over the infeed.
  for(const z of [-4.9,5.95]){
    for(let x=-24;x<=24;x+=8){
      box("#385063",x,3.26,z,.16,6.52,.33);
      for(const dz of [-.17,.17])box(steel,x,3.26,z+dz,.34,6.52,.03);
      box(yellow,x,.58,z,.39,1.16,.41);
      box(graphite,x,.06,z,.51,.12,.54);
    }
  }
  return [...byFinish].map(([color,parts])=>({color,geo:mergeGeometries(parts)}));
}

function prop(id:string,position:Point,height:number,rotation=0){return {id,position,height,rotation}}
const props=[
  prop("hand_truck",[-22.4,0,1.36],1.23,-.28),
  prop("metal_tool_chest",[-14.04,0,1.68],1.05,.35),
  prop("industrial_storage_cart",[-5.84,0,1.8],.90,.23),
  prop("portable_welding_cart",[.42,0,2.25],1.21,1.42),
  prop("metal_tool_chest",[10.18,0,-2.1],.96,-.16),
  prop("hand_truck",[22.58,0,1.14],1.23,-1),
  ...[-16,0,16].map(x=>prop("korean_fire_extinguisher_01",[x+.38,.04,-4.8],.62))
];
function Asset({item}:{item:ReturnType<typeof prop>}){
  const obj=useNormalizedModel(asset("models/polyhaven/")+item.id+"/"+item.id+".gltf",{height:item.height});
  return <primitive object={obj} position={item.position} rotation-y={item.rotation}/>;
}

function screenMap(){
  const c=document.createElement("canvas");
  c.width=320;c.height=320;
  const g=c.getContext("2d")!;
  g.fillStyle="#27323a";g.fillRect(0,0,320,320);
  g.clearRect(5,5,54,310);g.clearRect(69,5,54,310);g.clearRect(133,5,54,310);
  g.clearRect(197,5,54,310);g.clearRect(261,5,54,310);
  const t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;
  t.repeat.set(1.46/(5*guard.pitchX),1.96/guard.pitchY);
  return t;
}
// Camera-facing walls are cut away for equipment inspection.
function GuardWall({x,z,angle,count,mesh,inspect}:{inspect:boolean;x:number;z:number;angle:number;count:number;mesh:T.Texture}){
  const group=useRef<T.Group>(null);
  useFrame(({camera})=>{
    if(group.current)group.current.visible=!inspect || camera.position.y>6.15 ||
      (camera.position.x-x)*Math.sin(angle)+(camera.position.z-z)*Math.cos(angle)<0;
  });
  return <group ref={group} position={[x,0,z]} rotation-y={angle}>
    {Array.from({length:count+1},(_,j)=><group key={j} position={[(j-count/2)*1.5,0,0]}>
      <mesh position-y={guard.height/2}><boxGeometry args={[.056,guard.height,.056]}/><meshStandardMaterial color={yellow}/></mesh>
      <mesh position-y={.045}><boxGeometry args={[.16,.09,.16]}/><meshStandardMaterial color={graphite}/></mesh>
      {j<count&&<>
        <mesh position={[.75,1.16,0]}><planeGeometry args={[1.46,1.96]}/><meshBasicMaterial transparent map={mesh} depthWrite={false} opacity={.77} side={T.DoubleSide}/></mesh>
        {[.18,2.14].map(y=><mesh key={y} position={[.75,y,0]}><boxGeometry args={[1.46,.04,.04]}/><meshStandardMaterial color={graphite}/></mesh>)}
      </>}
    </group>)}
  </group>;
}
function Enclosure({x,inspect}:{x:number;inspect:boolean}){
  const mesh=useMemo(screenMap,[]);
  useEffect(()=>()=>mesh.dispose(),[mesh]);
  return <>
    <GuardWall x={x} z={-3.25} angle={Math.PI} count={4} mesh={mesh} inspect={inspect}/>
    <GuardWall x={x} z={3.25} angle={0} count={4} mesh={mesh} inspect={inspect}/>
    {[-1,1].map(side=><group key={side}>
      {[-1,1].map(dir=><GuardWall key={dir} x={x+side*3} z={dir*2} angle={side*Math.PI/2} count={1} mesh={mesh} inspect={inspect}/>)}
    </group>)}
  </>;
}

function Flow({moving}:{moving:boolean}){
  const ref=useRef<T.InstancedMesh>(null);
  const matrix=useMemo(()=>new T.Matrix4(),[]);
  const elapsed=useRef(0);
  useFrame((_,dt)=>{
    if(!ref.current)return;
    if(moving)elapsed.current+=Math.min(dt,.08)*.35;
    lanes.forEach(({start,end},i)=>{
      const span=end-start;
      for(let j=0;j<2;j++){
        const u=(elapsed.current+span*(j*.5+.21))%span;
        const extent=.26;
        matrix.makeScale(extent*2,.09,.43);
        matrix.setPosition(start+extent+u*(span-2*extent)/span,roller.top+.045,0);
        ref.current!.setMatrixAt(i*2+j,matrix);
      }
    });
    ref.current.instanceMatrix.needsUpdate=true;
  });
  return <instancedMesh ref={ref} args={[undefined,undefined,10]} frustumCulled={false} castShadow>
    <boxGeometry/><meshStandardMaterial color="#9eafb8" metalness={.76} roughness={.32}/>
  </instancedMesh>;
}

const Fixtures=memo(function Fixtures(){
  const parts=useMemo(batches,[]);
  return <>
    {parts.map(({color,geo})=><mesh key={color} geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={.53} metalness={color===steel?.65:.18}/>
    </mesh>)}
    {props.map((item,i)=><Suspense key={i} fallback={null}><Asset item={item}/></Suspense>)}
  </>;
});
export function Logistics({moving,projected,inspect}:{moving:boolean;projected:boolean;inspect:boolean}){
  return <><Fixtures/><Enclosure x={4} inspect={inspect}/><Enclosure x={20} inspect={inspect}/>{!projected && <Flow moving={moving}/>}</>;
}
