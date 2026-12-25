import { channels, clock, mid, units, type Scan, type Reveal } from "./model";
export type Sample=Pick<Scan,"sensors"|"reference">;
export function Trace({source,scan,reveal,m,k,t,limit,seek}:{source?:Sample;scan?:Scan;reveal?:Reveal;m:number;k:number;t:number;limit:number;seek:(n:number)=>void}){
  const v=(reveal??source)?.sensors.slice(0,limit).map(row=>row[m][k])??[];
  const ref=source?.reference[m][k]??0;
  const low=Math.min(...v,ref), high=Math.max(...v,ref);
  const span=Math.max(high-low,1e-3);
  const y=(a:number)=>84-72*(a-low)/span;
  const x=(i:number)=>1000*(i-1)/479;
  const points=v.map((a,i)=>x(i+1).toFixed(2)+","+y(a).toFixed(2)).join(" ");
  const stop=reveal?.stop, warning=scan?.minute;
  return <footer className="lw-trace">
    <header><strong>{mid(m)}　{channels[k]} <span> / {units[k]}</span></strong>
      <span>··· Ref {ref.toFixed(2)}</span>
      {warning && <button onClick={()=>seek(warning)}>▲ Call {clock(warning)}</button>}
      {stop && <button onClick={()=>seek(stop)}>■ Stop {clock(stop)}</button>}
      <b>{clock(t)} / 08:00</b>
    </header>
    <div className="lw-graph">
      {limit<480&&<div style={{left:x(limit)/10+"%"}}>{limit<365 && <span>Unseen readings</span>}</div>}
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-label={channels[k]+" over shift"}>
        <path d={"M0 "+y(ref)+" H"+x(limit)} stroke="#a7b4bc" strokeDasharray="5 5"/>
        <polyline points={points} stroke="#76d6e0" strokeWidth="1.65" vectorEffect="non-scaling-stroke" fill="none"/>
        {warning&&<path d={"M"+x(warning)+" 0v100"} stroke="#ffc63b" strokeWidth="3"/>}
        {stop&&<path d={"M"+x(stop)+" 0v100"} stroke="#ff7569" strokeWidth="3"/>}
        <path d={"M"+x(t)+" 0v100"} stroke="white" strokeDasharray="3 3"/>
      </svg>
      {v[t-1]!=null&&<i style={{left:x(t)/10+"%",top:y(v[t-1])+"%"}}/>}
      <input aria-label="Shift minute" aria-valuetext={clock(t)} type="range" min={1} max={480} value={t} onChange={ev=>seek(Math.min(limit,+ev.target.value))}/>
    </div>
    <div className="lw-hours">{Array.from({length:9},(_,i)=><span key={i}>{clock(i*60)}</span>)}</div>
  </footer>;
}
