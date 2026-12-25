import { useEffect, useState } from "react";
import { cells, clock, mid, pad, request, results, summary, type Evaluation, type Plan, type Report, type Result } from "./model";

const keys=Object.keys(results) as Result[];
function Wall({report,offset,open}:{report:Report;offset:number;open:(id:number)=>void}){
  return <section className="lw-wall">
    <header><h3>{offset?"Held out":"Training"}</h3><span>{pad(offset,3)} – {pad(offset+99,3)}</span></header>
    <div>{report.rows.map(r=>{
      const id=offset+r.id;
      const label="Shift "+id+" · "+results[r.result]+" · "+(r.alert?"warned "+mid(r.station!)+" at "+clock(r.alert):"no call")+" · "+(r.stop?r.roots.map(mid).join(" + ")+" at "+clock(r.stop):"no stop");
      return <button key={id} title={label} aria-label={label} data-res={r.result} onClick={()=>open(id)}>
        {pad(id,3)}<i>{r.alert && <b style={{left:r.alert/4.8+"%"}}/>}{r.stop && <em style={{left:r.stop/4.8+"%"}}/>}</i>
      </button>;
    })}</div>
  </section>;
}
export function Evidence({threshold,setThreshold,open}:{threshold:number;setThreshold:(n:number)=>void;open:(id:number)=>void}){
  const [e,set]=useState<Evaluation>();
  const [error,fail]=useState("");
  useEffect(()=>{
    const ctrl=new AbortController();
    fail("");
    const timer=setTimeout(()=>request<Evaluation>("evidence?threshold="+threshold,"GET",ctrl.signal)
      .then(set).catch(err=>{if(!ctrl.signal.aborted)fail(err.message)}),100);
    return ()=>{clearTimeout(timer);ctrl.abort()};
  },[threshold]);
  const test=e?.splits[1], train=e?.splits[0];
  const stats=test && summary(test.model);
  return <div className="lw-proof">
    <header><div><small>Retrospective evaluation · SimPy v1</small><h2>Every shift on record</h2></div>
      <label>Score threshold <strong>{threshold}</strong>
        <input aria-label="Score threshold" type="range" min="5" max="95" step="5" value={threshold} onChange={ev=>setThreshold(+ev.target.value)}/>
        <button onClick={()=>setThreshold(65)}>Reset to 65</button>
      </label>
    </header>
    {error?<p role="alert">{error}</p>:e && test && train && stats?<div className="lw-audit" aria-busy={e.threshold!==threshold}>
      <aside><small>Held out · {test.model.rows.length} shifts · score ≥ {e.threshold}</small>
        <h2>{stats.hits} / {stats.stops}</h2><p>Correct station, 1–45 min before the first stop</p>
        <div className="lw-pair"><div><strong>{test.model.median===null?"—":test.model.median+" min"}</strong>Median lead on hits</div>
          <div><strong>{stats.false} / {stats.quiet}</strong>False alarms on quiet shifts</div></div>
        <h4>Same test shifts</h4>
        {([["model","RootTwin"],["vibration","Vibration ≥ "+e.ratio+"× ref."],["loudest","Loudest at our alert"]] as const).map(([k,name])=>{
          const s=summary(test[k]);
          return <p key={k} className="lw-method">{name}<b>{s.hits} hits · {s.false} false</b></p>;
        })}
        <p className="lw-note">The score runs from 0 to 100 and is uncalibrated. Extra Trees uses five-minute averages and their change over ten minutes. Three consecutive scores must qualify on one station. One call per shift.</p>
        <p className="lw-note">The vibration rule uses the same persistence. Its ratio maximizes hits plus quiet successes on training shifts. Loudest picks the highest vibration at our call.</p>
      </aside>
      <article>
        <div className="lw-legend">{keys.map(k=><span data-res={k} key={k}>{results[k]} <b>{test.model.counts[k]??0}</b></span>)}</div>
        <div className="lw-walls"><Wall report={test.model} offset={100} open={open}/><Wall report={train.model} offset={0} open={open}/></div>
        <p className="lw-note">Open any shift to replay it. Each trace spans eight hours. <b style={{color:"#ffd155"}}>┃</b> Warning　<b style={{color:"white"}}>┃</b> First stop. Counts above use held-out shifts only.</p>
        <p className="lw-note">A late call counts as a miss. Simultaneous first stops are separate. All data are simulated. Changing the threshold after seeing these results is exploratory.</p>
      </article>
    </div>:<p>Evaluating the archive locally…</p>}
  </div>;
}

export function Compare({plan,initial,close}:{plan:Plan;initial:number|null;close:()=>void}){
  const [station,pick]=useState(initial);
  const [minute,seek]=useState(plan.horizon);
  const a=station===null?null:plan.routes[mid(station)], b=plan.routes[plan.root];
  const diff=a?b.parts[minute]-a.parts[minute]:0;
  useEffect(()=>{
    function esc(e:KeyboardEvent){if(e.key==="Escape")close()}
    window.addEventListener("keydown",esc);
    return ()=>window.removeEventListener("keydown",esc);
  },[close]);
  return <div className="lw-scrim"><section className="lw-plan" role="dialog" aria-modal="true" aria-label="Compare dispatch">
    <header><small>What if · Separate line simulation</small><button autoFocus onClick={close}>Close ×</button></header>
    <h2>Where does the {plan.skill} go first?</h2>
    <p>One worker starts at M1. Same fault and station, same starting buffers. After an unnecessary inspection, the worker goes straight to {plan.root}.</p>
    <nav>{cells.map((c,i)=><button key={c} aria-pressed={i===station} onClick={()=>pick(i)}>{mid(i)} · {c}</button>)}</nav>
    {a && <>
      <h3>{a===b?"Same decision · 0 parts difference":diff===0?"Level at this minute":Math.abs(diff)+" more good parts via "+(diff>0?plan.root:mid(station!))+" first"}</h3>
      {[a,b].map((r,i)=><div className="lw-bar" key={i}>
        <div><b>{i?"Direct":"Chosen"}　{r.route.join(" → ")}</b><span>{minute>=r.firstGood?"First good part +"+r.firstGood+" min":"Awaiting first good part"}</span><strong>{r.parts[minute]} pcs</strong></div>
        <i style={{width:100*r.parts[minute]/Math.max(1,b.parts[plan.horizon],a.parts[plan.horizon])+"%"}}/>
      </div>)}
      <label>Elapsed +{minute} min <input type="range" aria-label="Response minute" value={minute} onChange={ev=>seek(+ev.target.value)} min={0} max={plan.horizon}/></label>
    </>}
    <p>Outputs are modeled for {plan.horizon} minutes after dispatch on a simplified line. No avoided downtime or savings are assumed.</p>
  </section></div>;
}
