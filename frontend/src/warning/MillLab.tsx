import { useState } from "react";
import records from "./milling.json";
import { cutters } from "./lineGeometry";

const signals=["AC motor current","Spindle vibration","Spindle acoustic emission","Table vibration"];
const source="https://data.nasa.gov/dataset/milling-wear";
export function MillLab(){
  const [series,pick]=useState(5),[index,setRun]=useState(5),[channel,choose]=useState(0),[bin,seek]=useState(180);
  const runs=records.filter(r=>r.case===series), row=runs[index];
  const v=row.peaks[channel], ref=runs[0].peaks[channel];
  const max=Math.max(...runs.map(r=>Math.max(...r.peaks[channel])));
  const path=(a:number[])=>a.map((val,i)=>i*1000/(v.length-1)+","+(98-val*94/max)).join(" ");
  return <>
    <aside className="lw-side mill-panel">
      <article><small>UC Berkeley · Milling wear</small>
        <h2>Inside the cut</h2>
        <p>Compare recorded sensor peaks with the first run under the same cutting conditions.</p>
      </article>
      <div className="mill-choice">
        {[5,1].map(c=><button key={c} aria-pressed={series===c} onClick={()=>{pick(c);setRun(0)}}>{c===5?"Steel":"Cast iron"} · Case {c}</button>)}
      </div>
      <div className="mill-params"><span>{cutters.rpm} rpm</span><span>{row.depth} mm depth</span><span>{row.feed} mm/rev</span></div>
      <div className="mill-wear">
        <header><span>Measured flank wear</span><b>{row.wear==null?"Unmeasured":row.wear.toFixed(2)+" mm"}</b></header>
        <nav>{runs.map((r,i)=><button aria-label={"Run "+r.run} key={r.run} aria-pressed={i===index} onClick={()=>setRun(i)}
          title={"Run "+r.run+" · "+(r.wear==null?"unmeasured":r.wear+" mm")}>
          <i style={{height:r.wear==null?0:2+r.wear*75+"px"}}/>{r.wear==null?"–":r.run}
        </button>)}</nav>
        <header><span>Run {row.run} of {runs.length}</span>{runs.some(r=>r.wear==null)?<span>Dash = unmeasured wear</span>:<span>All runs measured</span>}</header>
      </div>
      <section className="lw-meter"><header><small>Signal peaks</small><span>{(bin/10).toFixed(1)} – {((bin+1)/10).toFixed(1)} s</span></header>
        {signals.map((s,j)=><button key={s} aria-pressed={channel===j} onClick={()=>choose(j)}><span>{s}</span><b>{row.peaks[j][bin].toFixed(3)}</b></button>)}
      </section>
      <p>Lab recordings from a Matsuura MC-510V. These runs are separate from the simulated shifts and their scores.</p>
      <a href={source} target="_blank" rel="noreferrer">Source · NASA Open Data ↗</a>
    </aside>
    <footer className="lw-trace mill-trace">
      <header><strong>{signals[channel]}</strong><span>Absolute peak per 0.1 s · source units</span>
        {index>0&&<b>Run 1　{ref[bin].toFixed(3)}</b>}<b>Run {row.run}　{v[bin].toFixed(3)}</b></header>
      <div className="lw-graph">
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-label="Recorded peak signals">
          <polyline points={path(ref)} stroke="#a1b4be" fill="none" vectorEffect="non-scaling-stroke" strokeWidth="1.5"/>
          <polyline points={path(v)} stroke="#ffca39" fill="none" vectorEffect="non-scaling-stroke" strokeWidth="1.8"/>
          <path d={"M"+(bin*1000/359)+" 0v100"} stroke="white" strokeDasharray="3 3"/>
        </svg>
        <input aria-label="Signal window" aria-valuetext={(bin/10).toFixed(1)+" seconds"} type="range" min={0} max={359} value={bin} onChange={ev=>seek(+ev.target.value)}/>
      </div>
      <div className="lw-hours">{[0,6,12,18,24,30,36].map(n=><span key={n}>{n} s</span>)}</div>
    </footer>
  </>;
}
