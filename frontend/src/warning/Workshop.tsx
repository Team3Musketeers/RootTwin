import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { cells, mid } from "./model";

export const X = [-20,-12,-4,4,12,20];
const steel="#80909a", iron="#273641", paint="#ecb525", light="#c6ccd0";
type Pos = [number,number,number];

// Combine repeated sections by finish, so each finish takes one draw call.
function workshop(){
  let overhead=false;
  const pieces = new Map<string,T.BufferGeometry[]>();
  function add(c:string, g:T.BufferGeometry,x:number,y:number,z:number){
    if(overhead)c="roof/"+c;
    if(!pieces.has(c))pieces.set(c,[]);
    pieces.get(c)!.push((g.index?g.toNonIndexed():g).translate(x,y,z));
  }
  const box=(c:string,x:number,y:number,z:number,w:number,h:number,d:number,r=0)=>
    add(c,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d),x,y,z);
  const rod=(c:string,x:number,y:number,z:number,r:number,h:number,axis="y",top=r)=>{
    const g=new T.CylinderGeometry(top,r,h,24);
    if(axis==="x")g.rotateZ(Math.PI/2);
    if(axis==="z")g.rotateX(Math.PI/2);
    add(c,g,x,y,z);
  };
  // Ribbed cladding, daylight panels, service pipes and overhead lighting.
  // End walls, delivery doors, dock bumpers and structural bracing.
  for(const side of [-1,1]){
    const end=side*31;
    box("#576675",end,4,4,.3,8,25);
    for(let z=-6;z<17;z+=4)box(iron,end-side*.22,4,z,.29,8,.3);
    for(const z of [-3,5,13]){
      box(iron,end-side*.36,2.42,z,.22,4.84,5.3);
      for(let j=0;j<22;j++)box("#788994",end-side*.5,.13+j*.21,z,.1,.195,4.85);
      for(const dz of [-2.85,2.85]){
        rod(paint,end-side*.8,.6,z+dz,.14,1.2);
        for(const y of [.34,.82])rod(iron,end-side*.8,y,z+dz,.143,.18);
      }
      for(let j=-1;j<=1;j++)box("glass",end-side*.57,1.86,z+j*1.45,.025,.51,1.19);
      box("glass",end-side*.48,5.17,z,.18,.125,3.4);
    }
  }
  box("#677985",0,4,-8.2,82,8,.25);
  overhead=true;
  for(let x=-29;x<30;x+=4){
    box(iron,x,7.95,-.2,.12,.22,15);
    box(steel,x,7.2,-.2,.092,.13,15);
    for(let z=-7;z<7;z+=1.4)add(steel,new T.BoxGeometry(.06,1.56,.06).rotateX((Math.round(z/1.4)%2?1:-1)*1.08),x,7.57,z);
  }
  overhead=false;
  for(let x=-40;x<40;x+=.32)box("#657580",x,4,-8,.06,8,.09);
  for(let x=-36;x<=36;x+=4){
    box(iron,x,5.35,-7.85,4,1.95,.1);
    for(let j=0;j<4;j++)box("glass",x-1.5+j,5.36,-7.78,.94,1.78,.05);
    box(iron,x,5.28,-7.7,4,.045,.04);
    box(iron,x,3.5,-7.76,.28,7,.32);
    box(paint,x,.6,-7.75,.32,1.2,.36);
    overhead=true;
    for(const z of [-4,2]){
      box(iron,x,6.7,z,3.3,.2,.45);
      box("glass",x,6.58,z,3.18,.04,.32);
      for(const dx of [-1,1])rod(steel,x+dx,7.35,z,.012,1.1);
    }
    overhead=false;
    for(const y of [.5,1.1])rod(paint,x,y,-5.45,.042,4,"x");
    rod(paint,x, .57,-5.45,.052,1.14);
    box(iron,x,.045,-5.45,.26,.09,.26);
    box("#47525b",x, .004,0,.015,.005,32);
    box("#efbf42",x,.006,4.1,3.5,.01,.095);
  }
  for(let z=-8;z<20;z+=4)box("#47525b",0,.004,z,80,.004,.013);
  for(const z of [3.7,5.8,-3.7])box(paint,0,.008,z,70,.01,.075);
  overhead=true;
  for(const z of [-4,2])box(steel,0,7.85,z,76,.32,.2);
  overhead=false;
  for(const [i,c] of [steel,"#a44431",steel,iron].entries()){
    rod(c,0,3.18+i*.26,-7.18,.088,76,"x");
    for(let x=-36;x<38;x+=4)rod(iron,x,3.18+i*.26,-7.18,.114,.06,"x");
  }
  rod(steel,4,5.2,-5.2,.22,4.42,"z");
  for(let i=0;i<6;i++){
    const x=X[i];
    for(const dx of [-3,3]){
      for(const z of [-3.2,3.2]){
        box("#ede9cf",x+dx,.011,z,.08,.01,.62);
        box("#ede9cf",x+dx-Math.sign(dx)*.29,.011,z+Math.sign(z)*.27,.62,.01,.08);
      }
    }
    // Power cabinets along rear aisle.
    for(const dx of [-.52,.52]){
      const u=x+dx+1.6;
      box(iron,u,1.07,-6.55,1.04,2.14,.8);
      box("#a4adb2",u,1.13,-6.12,1.025,2,.08,.012);
      box(iron,u+.37,1.15,-6.05,.032,.22,.05);
      for(let j=0;j<9;j++)box("#43515c",u,.4+.035*j,-6.073,.46,.012,.02);
      box(paint,u,1.74,-6.07,.13,.08,.012);
    }
    if(i===5)break;
    const a=x+[1.25,1.24,1,1.29,-1.3][i], b=x+8-[1.24,1,1.29,1.3,1.95][i];
    for(const z of [-.48,.48]){
      box(iron,(a+b)/2,.8,z,b-a,.17,.075);
      box(steel,(a+b)/2,.875,z,b-a,.023,.08);
      for(let k=a+.15;k<b;k+=1.3){
        box(steel,k,.39,z,.06,.78,.06);
        box(iron,k,.04,z,.12,.08,.12);
        rod(light,k,.8,z+.04,.018,.04,"z");
      }
    }
    for(let k=a+.07;k<b;k+=.135)rod(steel,k,.847,0,.053,.92,"z");
  }
  // Magazine ledges, lift columns, CNC plinth and packaging pallet.
  for(const dx of [-.48,.48]){
    box(iron,-20+dx,1.989,0,.19,.069,1.72);
    box(steel,-20+dx,.43,0,.1,.83,.12);
  }
  for(const z of [-.69,.69])box(iron,-20,1.98,z,2.34,.09,.12);
  box(iron,-12,.1,0,2.16,.2,1.71,.02);
  for(const z of [-2.94,-2.6,-2.26])box("#94714b",21.2,.059,z,1.16,.118,.14);
  for(let i=0;i<7;i++)box("#bb956c",20.69+i*.17,.132,-2.6,.157,.028,.91);
  // Drill column, two linear guides, ball screw, chuck, tool, table and operator pendant.
  const x=X[2];
  box(iron,x,.125,0,2.07,.25,1.65,.04);
  box("#376284",x,1.63,-.6,1.28,3,.54,.055);
  box(steel,x,.5,0,1.64,.5,1.32,.05);
  box(iron,x,.79,0,2,.12,1.42,.02);
  for(let i=-4;i<=4;i++)box(steel,x,.88,.14*i,1.95,.065,.118,.008);
  for(const dx of [-.445,.445]){
    box(light,x+dx,1.97,-.295,.103,2.05,.084);
    for(let j=0;j<17;j++)rod(iron,x+dx,1.03+j*.12,-.244,.015,.02,"z");
    box(iron,x+dx,1.055,.14,.19,.29,.54,.016);
    box(steel,x+dx,1.19,.14,.21,.065,.54);
  }
  box(light,x,1.04,.14,.69,.22,.49,.016);
  rod(steel,x,1.98,-.24,.05,1.94);
  for(let j=0;j<49;j++)rod(iron,x,1+j*.04,-.24,.054,.012);
  box("#e2e4df",x,2.35,.01,1.17,.74,.73,.06);
  box("#1c3647",x,2.34,.383,1.11,.28,.02);
  for(let j=-4;j<=4;j++)box(iron,x+.086*j,2.58,.38,.044,.096,.014);
  for(const [y,r,h,c] of [[3,.195,.62,iron],[2.94,.22,.33,steel],[1.85,.197,.27,iron],[1.68,.134,.14,steel],[1.58,.092,.08,iron],[1.38,.025,.32,steel]] as const)rod(c,x,y,.14,r,h);
  for(let j=0;j<10;j++)rod(iron,x,2.82+.032*j,.14,.23,.011);
  rod(steel,x,1.56,.14,.048,.105,"y",.104);
  rod(iron,x+1.14,1.02,.7,.044,2);
  box(light,x+1.14,1.72,.77,.45,.8,.28,.03);
  box(iron,x+1.14,1.84,.919,.38,.41,.025);
  box("#528d9c",x+1.14,1.84,.935,.31,.31,.012);
  for(const [i,c] of [paint,"#227d61","#c53418"].entries())rod(c,x+1+i*.14,1.47,.931,.05,.07,"z");
  // Machined guide collars, hold-downs, pendant keys and actuator cabling.
  for(const dx of [-.82,.82])for(const dz of [-.54,.54]){
    rod(iron,x+dx,.92,dz,.049,.024);rod(light,x+dx,.948,dz,.029,.03);
  }
  for(const dx of [-.48,.48]){
    rod(light,x+dx,1.28,.14,.051,.12);
    for(const y of [2.26,2.39])rod(steel,x+dx,y,.409,.018,.027,"z");
  }
  for(let j=0;j<4;j++)box(light,x+1.02+.081*j,1.635,.936,.056,.023,.02);
  for(const dx of [-.22,.22]){
    const path=new T.CatmullRomCurve3([new T.Vector3(x+dx,2.72,0),new T.Vector3(x+dx*2.3,3.24,-.21),new T.Vector3(x+dx*3.2,2.65,-.4),new T.Vector3(x+dx*2.8,2.12,-.61)]);
    add(iron,new T.TubeGeometry(path,24,.018,8,false),0,0,0);
  }
  // Workpieces at the fixture and on the outfeed.
  box(steel,4,1.02,0,.62,.2,.59,.035);
  for(let k=0;k<3;k++)for(let j=0;j<2;j++){
    box("#b78b58",21.2,.34+k*.39,-2.82+j*.44,1.02,.38,.42,.009);
    box("#d1af75",21.2,.34+k*.39,-2.82+j*.44,.12,.383,.423);
  }
  return [...pieces].map(([c,g])=>({c,geo:mergeGeometries(g)}));
}

function texture(w:number,h:number,paint:(ctx:CanvasRenderingContext2D)=>void){
  const canvas=document.createElement("canvas");
  canvas.width=w;canvas.height=h;paint(canvas.getContext("2d")!);
  const image=new T.CanvasTexture(canvas);
  image.colorSpace=T.SRGBColorSpace;
  image.anisotropy=4;
  return image;
}
function Sign({i}:{i:number}){
  const image=useMemo(()=>texture(768,192,g=>{
    g.fillStyle="#14232d";g.fillRect(0,0,768,192);
    g.fillStyle="#ffc036";g.fillRect(0,0,218,192);
    g.fillStyle="#14232d";g.font="bold 114px Arial";g.fillText(mid(i),20,138);
    g.fillStyle="white";g.font="bold 62px Arial";g.fillText(cells[i].toUpperCase(),255,119,484);
  }),[i]);
  return <mesh position={[X[i]-1.32,2.51,-6.98]}><planeGeometry args={[3.6,.9]}/><meshBasicMaterial map={image}/></mesh>;
}
function pad(position:Pos,w:number,d:number,map:T.Texture){
  return <mesh key={position.join()} rotation-x={-Math.PI/2} position={position}><planeGeometry args={[w,d]}/>
    <meshBasicMaterial map={map} transparent depthWrite={false}/></mesh>;
}
export default function Workshop(){
  const roof=useRef<T.Group>(null);
  useFrame(({camera})=>{if(roof.current)roof.current.visible=camera.position.y<6.15});
  const [ground,ceiling]=useMemo(()=>{
    const pieces=workshop();
    return [false,true].map(high=>pieces.filter(p=>p.c.startsWith("roof/")===high).map(({c,geo})=>{
      const color=c.replace("roof/","");
      return <mesh key={c} geometry={geo} receiveShadow castShadow={color!=="glass"}>
        {color==="glass"?<meshBasicMaterial color="#d0efff"/>:<meshStandardMaterial color={color} metalness={color===steel?.77:.27} roughness={color===steel?.32:.53}/>}
      </mesh>;
    }));
  },[]);
  const shade=useMemo(()=>texture(128,128,g=>{
    const fill=g.createRadialGradient(64,64,4,64,64,64);
    fill.addColorStop(0,"#060e16e6");fill.addColorStop(.5,"#08152191");fill.addColorStop(1,"#07121b00");
    g.fillStyle=fill;g.fillRect(0,0,128,128);
  }),[]);
  const floor=useMemo(()=>{
    const t=texture(512,512,g=>{
      let s=328;
      function random(){s=s*16807%2147483647;return s/2147483647}
      g.fillStyle="#7b8284";g.fillRect(0,0,512,512);
      for(let j=0;j<46000;j++){
        g.fillStyle=j%2?"#0619251a":"#e0e8ee16";
        g.fillRect(random()*512,random()*512,random()*2,random()*2);
      }
      for(let j=0;j<100;j++){
        g.fillStyle="#29384709";g.fillRect(random()*512,random()*512,random()*29,random()*2);
      }
    });
    t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(16,8);return t;
  },[]);
  return <>
    <mesh rotation-x={-Math.PI/2} receiveShadow><planeGeometry args={[80,40]}/><meshStandardMaterial map={floor} roughness={.64} metalness={.17}/></mesh>
    {ground}<group ref={roof}>{ceiling}</group>
    {X.map((x,i)=><group key={i}>
      <Sign i={i}/>{pad([x,.016,0],5.4,4.8,shade)}{pad([x+1.6,.016,-6.4],4,2,shade)}
      {i<5&&pad([x+4,.014,0],11,1.8,shade)}
    </group>)}
    {[-1.9,1.9].map(z=>pad([4,.017,z],2.25,2.15,shade))}
    {pad([19.4,.017,-1.4],3.1,3,shade)}
  </>;
}
