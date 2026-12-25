import { MillLab } from "./MillLab";
import { useEffect, useState } from "react";
import { Compare, Evidence } from "./Analysis";
import { Factory } from "./Factory";
import { Trace, type Sample } from "./Trace";
import { cells, channels, clock, describe, mid, pad, request, results, units, type Reveal, type Scan } from "./model";
import "./warning.css";

const defaultId=102;
type Challenge={before:number[];after:number[];still:boolean};
function Prove({scan,k}:{scan:Scan;k:number}){
  const [proof,set]=useState<Challenge>(),[working,busy]=useState(false),[error,fail]=useState(false);
  function challenge(){
    busy(true);fail(false);
    request<Challenge>("challenge/"+scan.ticket+"/"+k).then(set).catch(()=>fail(true)).finally(()=>busy(false));
  }
  const text=(values:number[])=>values.map(x=>x.toFixed(1)).join("  /  ");
  return <section className="lw-prove">
    {proof?<><button onClick={()=>set(undefined)} aria-label="Close sensor test">×</button>
      <b>{channels[k]} held at reference · {proof.still?"still triggers":"no trigger at call"}</b>
      <div>Original <span>{text(proof.before)}</span></div>
      <div>Retest <span>{text(proof.after)}</span></div><p>Last three scores · same model, one channel fixed</p>
    </>:<button disabled={working} onClick={challenge}>{error?"Retry":working?"Rechecking…":"Test with "+channels[k].toLowerCase()+" held at reference"}</button>}
  </section>;
}
function Signal({values}:{values:number[]}){
  const lo=Math.min(...values),range=Math.max(.001,Math.max(...values)-lo);
  return <svg viewBox="0 0 70 24" preserveAspectRatio="none" aria-hidden>
    <polyline points={values.map((a,i)=>i/Math.max(values.length-1,1)*70+","+ (21-(a-lo)/range*18)).join(" ")} fill="none" stroke="currentColor" strokeWidth="1.4"/>
  </svg>;
}
export default function Warning(){
  const [lab,setLab]=useState(false),[turning,spin]=useState(false);
  const [page,show]=useState(false), [threshold,setThreshold]=useState(65);
  const [id,setId]=useState(defaultId),[draft,edit]=useState(String(defaultId));
  const [sample,prime]=useState<Sample>(),[scan,record]=useState<Scan>(),[truth,reveal]=useState<Reveal>();
  const [focus,aim]=useState(3),[m,select]=useState(3),[k,signal]=useState(2),[reset,center]=useState(0);
  const [paused,pause]=useState(false),[head,setHead]=useState(15);
  const [t,seek]=useState(15),[playing,play]=useState(false),[rate,speed]=useState(60);
  const [project,advance]=useState(-1),[compare,modal]=useState(false),[busy,wait]=useState(false),[error,fail]=useState("");
  const [retry,reload]=useState(0);
  const frame=scan?.projection[project];
  const limit=truth?480:scan?.cut??15;
  const released=playing?head:limit;
  const locked=playing?undefined:scan;
  const data=truth??scan??sample;
  const target=locked?.station;
  const alarm=target!=null;
  const invalid=draft===""||!Number.isInteger(+draft)||+draft<0||+draft>199;
  const dirty=invalid||+draft!==id;
  const reading=data?.sensors[t-1]?.[m];
  const reference=scan?.reference??sample?.reference;
  function camera(i:number){
    aim(i);if(i>=0)select(i);center(n=>n+1);advance(-1);
  }
  function load(i:number){
    show(false);setLab(false);setId(i);edit(String(i));prime(undefined);record(undefined);reveal(undefined);
    fail("");play(false);pause(false);setHead(15);seek(15);advance(-1);reload(n=>n+1);modal(false);
  }
  useEffect(()=>{
    document.title="The Last Warning · RootTwin";
    const ctrl=new AbortController();
    request<Sample>("reference/"+id,"GET",ctrl.signal).then(prime).catch(err=>{if(!ctrl.signal.aborted)fail(err.message)});
    return ()=>ctrl.abort();
  },[id,retry]);
  useEffect(()=>{
    if(!playing||!scan||paused)return;
    const timer=setInterval(()=>setHead(n=>Math.min(n+rate/10,scan.cut)),100);
    return ()=>clearInterval(timer);
  },[playing,scan,rate,paused]);
  useEffect(()=>{if(playing&&!paused)seek(head)},[playing,head,paused]);
  useEffect(()=>{
    if(!playing||!scan||t<scan.cut)return;
    play(false);pause(false);
    if(scan.station!==null){
      camera(scan.station);
      const i=scan.station;
      // Select the channel showing the largest relative change in the five-minute mean.
      const ratios=scan.reference[i].map((a,j)=>Math.abs(scan.sensors.slice(-5).reduce((s,row)=>s+row[i][j],0)/5/Math.max(.01,a)-1));
      signal(ratios.indexOf(Math.max(...ratios)));
    }
  },[playing,scan,t]);
  useEffect(()=>{
    if(!scan||project<0||project>=scan.projection.length-1)return;
    const timer=setTimeout(()=>advance(n=>n+1),project===0?800:280);
    return ()=>clearTimeout(timer);
  },[scan,project]);
  async function run(){
    if(!sample||dirty||busy)return;
    wait(true);fail("");
    try{
      const s=await request<Scan>("scan/"+id+"?threshold="+threshold,"POST");
      record(s);setHead(15);seek(15);pause(false);play(true);
    }catch(err){fail(String(err))}finally{wait(false)}
  }
  async function unseal(){
    if(!locked||busy)return;
    wait(true);fail("");
    try{
      const r=await request<Reveal>("reveal/"+locked.ticket);
      if(r.ticket!==locked.ticket||r.id!==id||r.minute!==locked.minute||r.station!==locked.station||r.threshold!==locked.threshold)throw Error("Mismatched record. Run again.");
      reveal(r);seek(r.stop??480);camera(r.roots[0]??m);
    }catch(err){fail(String(err))}finally{wait(false)}
  }
  const lead=truth?.stop && truth.minute?truth.stop-truth.minute:null;
  function go(n:number){seek(n);advance(-1)}
  const label=frame?"What if · simplified line":truth?"Revealed shift":playing?paused?"Replay paused":"Scanning sensors":locked?"Forecast locked":"Reference interval";
  return <main className="lw">
    <header className="lw-head" ref={el=>{if(el)el.inert=compare}}>
      <div className="lw-logo"><i/>RootTwin</div><h1>The Last Warning</h1>
      <nav><button aria-pressed={!page&&!lab} onClick={()=>{show(false);setLab(false);spin(false)}}>Shift replay</button>
        <button aria-pressed={lab} disabled={busy||playing||!!frame} onClick={()=>{show(false);setLab(true)}}>CNC lab</button>
        <button aria-pressed={page} disabled={busy||playing} onClick={()=>{spin(false);setLab(false);show(true)}}>Evidence <span>200</span></button></nav>
      <small>{lab?"UC Berkeley · measured data":"SimPy v1 · simulated data"}</small><a href="?demo" title="Open One Fault, Two Futures">Two Futures ↗</a>
    </header>
    <div className={"lw-main"+(lab?" mill-mode":"")} hidden={page} aria-hidden={compare} ref={el=>{if(el)el.inert=compare}}>
      <section className="lw-left">
        <div className="lw-stage">
          <Factory focus={lab?-3:focus} frame={lab?undefined:frame} reset={reset} animate={lab?turning:playing&&!paused&&!frame&&!page}/>
          {lab?<><div className="lw-tag"><small>Ø 70 mm · Six inserts</small><span>Illustrative face mill · Drag to orbit</span></div>
            <div className="lw-view"><button onClick={()=>spin(!turning)}>{turning?"Pause tool":"Rotate · 1/40 speed"}</button><button onClick={()=>center(n=>n+1)}>Recenter</button></div>
            <div className="lw-banner">Workpiece　483 × 178 × 51 mm</div></>:<>
          <div className="lw-tag"><small>{frame?"Line model · +"+frame.t+" min":focus===-2?"Aisle · Line 01":focus<0?"Line 01 · Overview":mid(m)+" / "+cells[m]}</small>
            <span>{frame?"Assume "+mid(target!)+" stops": focus>=0?"3D illustration · Near guards cut away":"3D illustration · Drag to orbit"}</span></div>
          <div className="lw-view"><button onClick={()=>camera(-2)}>Aisle</button><button onClick={()=>camera(-1)}>Line view</button><button onClick={()=>camera(m)}>Recenter</button></div>
          {frame?<div className="lw-banner">Buffer levels　{frame.buffers.join("　/　")}　 ·　{frame.state.filter(v=>v==="working").length} working</div>
           :locked && <div className="lw-banner">{truth?truth.stop?"First stop　"+truth.roots.map(mid).join(" + ")+"　·　"+clock(truth.stop):"No recorded stop":alarm?"Warning　"+mid(target)+"　·　"+clock(locked.cut):"No warning by 08:00"}</div>}</>}
        </div>
        {!lab&&<><nav className="lw-machines" aria-label="Stations">{cells.map((c,i)=><button key={c}
          aria-pressed={m===i&&!frame} data-state={frame?.state[i]} onClick={()=>camera(i)}>
          <small>{mid(i)}{truth?.roots.includes(i)?" ■":target===i?" ▲":""}</small><strong>{frame?.state[i]??c}</strong>
        </button>)}</nav>
        <Trace m={m} k={k} t={t} source={scan??sample} scan={locked} reveal={truth} limit={released} seek={n=>{if(playing)pause(true);go(n)}}/></>}
      </section>
      {lab?<MillLab/>:<aside className="lw-side">
        <form onSubmit={ev=>{ev.preventDefault();if(!invalid&&!busy&&!playing)load(+draft)}}>
          <label htmlFor="lw-id">Shift <small>{dirty?"000 – 199":id<100?"Training":"Held out"}</small></label>
          <div><button type="button" aria-label="Previous shift" disabled={busy||playing} onClick={()=>load((id+199)%200)}>−</button>
            <input id="lw-id" type="number" min="0" max="199" required disabled={playing||busy} value={draft} onChange={ev=>edit(ev.target.value)}/>
            <button type="button" aria-label="Next shift" disabled={busy||playing} onClick={()=>load((id+1)%200)}>+</button></div>
          {dirty?<button disabled={invalid}>Load</button>:<button type="button" disabled={busy||playing} onClick={()=>load((id+1+Math.floor(Math.random()*199))%200)}>Random</button>}
        </form>
        <article aria-live="polite" data-res={truth?.result}>
          <small>{label}　/　{pad(id,3)}</small>
          <h2>{truth?truth.result==="hit"?lead+" min ahead":results[truth.result]:frame?"If "+mid(target!)+" stops":playing?clock(t):locked?alarm?mid(target)+" · "+cells[target]:"No warning":"Which station stops first?"}</h2>
          {truth?<><p>{describe(truth)}</p>
            <div className="lw-facts"><button onClick={()=>{go(locked!.cut);camera(target??m)}}>Call <b>{alarm?mid(target)+" · "+clock(locked!.cut):"None"}</b></button>
              <button onClick={()=>{go(truth.stop??480);camera(truth.roots[0]??m)}}>First stop <b>{truth.stop?truth.roots.map(mid).join("+")+" · "+clock(truth.stop):"None"}</b></button></div>
            {truth.codes.length>0&&<p className="lw-code">{truth.codes.map(c=>c.replaceAll("_"," ")).join(" + ")}</p>}</>
            :frame?<p>Gold blocks show queued parts. Watch the buffers fill or drain in this separate simulation.</p>
            :locked?<p>{alarm?"At "+clock(locked.cut)+", the model flagged "+mid(target)+" for a stop within 45 min.":"No station crossed the rule for three consecutive readings."} Outcome hidden.</p>
            :<p>{playing?"Reading four channels across six stations.":"Pick a shift. RootTwin gets one warning in eight hours. It must name the station 1–45 minutes before the first stop."}</p>}
        </article>
        {!locked && !playing && <div className="lw-guide">
          <small>One call per shift</small>
          <div><b>01</b> Learn the first 15 minutes as a reference.</div>
          <div><b>02</b> Record the first sustained warning.</div>
          <div><b>03</b> Reveal the archive and check the lead.</div>
        </div>}
        {truth && truth.stop && target!=null && locked && <section className="lw-guide lw-change">
          <small>{mid(target)} · {channels[k]} ({units[k]})</small>
          <div><span>At warning</span><strong>{locked.sensors[locked.cut-1][target][k].toFixed(2)}</strong></div>
          <div><span>At first stop</span><strong>{truth.sensors[truth.stop-1][target][k].toFixed(2)}</strong></div>
        </section>}
        <section className="lw-meter">
          <header><small>{mid(m)} · {cells[m]}　{clock(t)}</small><span>15 min ref.</span></header>
          {channels.map((name,i)=><button key={name} aria-pressed={i===k} onClick={()=>signal(i)}>
            <span>{name}</span>
            <Signal values={data?.sensors.slice(Math.max(0,t-40),t).map(row=>row[m][i])??[]}/><b>{reading?.[i].toFixed(2)??"—"} <em>{units[i]}</em></b><span>{reference?.[m][i].toFixed(2)??"—"}</span>
          </button>)}
          <div className="lw-rule">
            {scan && t<=scan.cut && t>15?<><span title="Weighted forest score, uncalibrated">Score {scan.votes[t-1][m].toFixed(1)}</span><i><b style={{width:scan.votes[t-1][m]+"%"}}/><em style={{left:scan.threshold+"%"}}/></i></>:<span>{truth?"Archive":"Score threshold"}</span>}
            <span>≥ {scan?.threshold??threshold} for 3 min</span>
          </div>
          {locked && alarm && !truth && !frame && target===m && t===locked.cut && <Prove key={locked.ticket+k} scan={locked} k={k}/>}
        </section>
        <div className="lw-actions">
          {error&&<p role="alert">{error} {locked&&<button onClick={()=>load(id)}>Reset</button>}</p>}
          {dirty?<button className="lw-go" disabled={invalid} onClick={()=>load(+draft)}>Load shift {draft}</button>
           :playing?<><div className="lw-clock"><button onClick={()=>pause(!paused)}>{paused?"Resume":"Pause"}</button>
             <button onClick={()=>speed(rate===60?10:60)}>{rate} min/s · Speed</button></div>
             <button className="lw-go" onClick={()=>{setHead(scan!.cut);seek(scan!.cut)}}>Skip to decision →</button></>
           :!locked?<button className="lw-go" disabled={busy||(!sample&&!error)} onClick={()=>sample?run():load(id)}>{error?"Retry":busy?"Scoring…":sample?"Run shift　→":"Preparing archive…"}</button>
           :truth?<>{truth.decision&&<button onClick={()=>modal(true)}>Compare first visits</button>}<button className="lw-go" onClick={()=>load(id)}>Reset shift　↺</button></>
           :<>{alarm&&<button onClick={()=>{if(!frame){select(target);aim(target);seek(locked.cut)}advance(frame?-1:0)}}>{frame?"Back to sensors":"Simulate a stop at "+mid(target)}</button>}
             <button className="lw-go" disabled={busy} onClick={unseal}>{busy?"Opening…":"Reveal the outcome　→"}</button></>}
          {locked&&!truth&&<span>Recorded locally · {locked.ticket.slice(0,8)} · threshold {locked.threshold}</span>}
        </div>
      </aside>}
    </div>
    {page&&<Evidence threshold={threshold} setThreshold={setThreshold} open={load}/>}
    {compare&&truth?.decision&&<Compare plan={truth.decision} initial={truth.station} close={()=>modal(false)}/>}
  </main>;
}
