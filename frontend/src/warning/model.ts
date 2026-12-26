import { asset, WEB } from "../web";

export const cells = ["Feeder", "CNC mill", "Drill", "Welding", "Inspection", "Packaging"];
export const channels = ["Vibration", "Temperature", "Current", "Cadence"];
export const units = ["mm/s", "°C", "A", "pcs/min"];
export const mid = (m:number) => "M" + (m+1);
export const pad = (n:number, digits=2) => String(n).padStart(digits,"0");
export const clock = (n:number) => pad(Math.floor(n/60)) + ":" + pad(n%60);
export const results = {
  hit:"Timely warning", early:"Too early", miss:"Missed stop", wrong:"Wrong station",
  false:"False alarm", clear:"Quiet shift", multiple:"Simultaneous stops"
};
export type Result = keyof typeof results;
export type Run = { id:number; threshold:number; ticket:string; minute:number|null; station:number|null };
export type Frame = { t:number; state:string[]; buffers:number[] };
export type Scan = Run & { cut:number; sensors:number[][][]; votes:number[][]; reference:number[][]; projection:Frame[] };
type Route = { route:string[]; parts:number[]; firstGood:number; down:number };
export type Plan = { root:string; skill:string; horizon:number; routes:Record<string,Route> };
type Truth = { stop:number|null; roots:number[]; result:Result };
export type Reveal = Run & Truth & { sensors:number[][][]; codes:string[]; decision:Plan|null };
type Row = Truth & { id:number; alert:number|null; station:number|null };
export type Report = { rows:Row[]; counts:Partial<Record<Result,number>>; median:number|null };
export type Evaluation = { threshold:number; ratio:number; splits:Record<"model"|"vibration"|"loudest",Report>[] };
export function summary({counts:c}:Report){
  const total = (keys:Result[]) => keys.reduce((a,k)=>a+(c[k]??0),0);
  return { hits:c.hit??0, stops:total(["hit","miss","wrong","early"]), false:c.false??0, quiet:total(["false","clear"]) };
}
export function describe(r:Reveal) {
  if (r.result==="multiple") return "Two stations stopped together. Scored separately.";
  if (r.stop===null) return r.minute ? "A warning was issued. No stop followed in this shift." : "No warning issued. No stop recorded.";
  if (r.minute===null) return "The shift ended without a warning.";
  if (r.minute>=r.stop) return "First stop was " + (r.minute===r.stop?"at the warning.":(r.minute-r.stop)+" min before the warning.");
  if (r.result==="wrong") return "The first stop was on another station.";
  return r.result==="early" ? "Right station, outside the 45 min window." : "Correct station within the 45 min window.";
}
// Without our server the page reads what scripts/bake_replay.py recorded from it: same functions, same threshold.
type Recording={threshold:number;reference:unknown;scan:unknown;challenge:unknown[];reveal:unknown};
const files=new Map<string,Promise<unknown>>();
function file<T>(name:string):Promise<T>{
  if(!files.has(name))files.set(name,fetch(asset("replay/warning/"+name+".json")).then(r=>{
    if(!r.ok||!r.headers.get("content-type")?.includes("json"))throw Error("not recorded");
    return r.json();
  }));
  return files.get(name) as Promise<T>;
}
export async function recorded(path:string):Promise<unknown>{
  const [,kind,key="",rest=""]=/^(\w+)(?:\/([\w-]+))?(?:[/?](.*))?$/.exec(path)??[];
  if(kind==="evidence")return (await file<Record<string,unknown>>("evidence"))[rest.replace("threshold=","")];
  const id=key.replace("shift-",""), {shifts,threshold}=await file<{shifts:number[];threshold:number}>("index");
  if(!shifts.includes(+id))throw Error("This version has "+shifts.length+" recorded shifts: "+shifts.join(", ")+".");
  if(kind==="scan"&&rest!=="threshold="+threshold)throw Error("The recorded shifts were scanned with a score of "+threshold+".");
  const r=await file<Recording>(id);
  return kind==="challenge"?r.challenge[+rest]:r[kind as "reference"|"scan"|"reveal"];
}
export async function request<T>(path:string, method="GET",signal?:AbortSignal):Promise<T>{
  if(WEB)return recorded(path) as Promise<T>;
  const reply=await fetch("/warning/"+path,{method,signal,cache:"no-store"}).catch(e=>{if(signal?.aborted)throw e;return null});
  const json=!!reply?.headers.get("content-type")?.includes("application/json");
  if(reply?.ok&&json)return reply.json();
  const body=json?await reply!.json().catch(()=>null):null;
  if(typeof body?.detail==="string")throw Error(body.detail);
  return recorded(path).catch(()=>{throw Error("Local replay unavailable. Start the Last Warning server.")}) as Promise<T>;
}
