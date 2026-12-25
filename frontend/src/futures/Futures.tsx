import { useEffect, useState } from "react";
import { partById } from "../twin/registry";
import { perfStats } from "../scene3d/perf";
import { cases, loadIncident, names, stations, type Incident, type CaseId, type Phase } from "./model";
import { Stage } from "./Stage";
import { Comparison } from "./Comparison";
import replay from "./replay.json";
import "./futures.css";

function Stats() {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(n => n+1), 500); return () => clearInterval(t); }, []);
  return <span className="ft-stats">{perfStats.fps.toFixed(0)} fps · {perfStats.calls} draws · {perfStats.tier}</span>;
}

function Diagram({data, reveal, pick, sensors, choose}: {
  data: Incident; reveal: boolean; pick: string; sensors: boolean; choose: (id: string) => void;
}) {
  const {root, path} = data.diagnosis;
  return <div className="ft-stations" aria-label="Production line">
    {stations.map((id,i) => {
      const isRoot = id === root, r = data.readings[id];
      const direction = path.some(([from,to]) => from === id && to === stations[i-1]) ? "←" : "→";
      const state = isRoot ? "Root cause" : data.status[id] === "blocked" ? "Blocked" : "No input";
      return <div key={id} className="ft-node">
        {reveal && i > 0 && <span aria-hidden className="ft-arrow">{direction}</span>}
        <button className={reveal ? (isRoot ? "root" : "effect") : ""} onClick={() => choose(id)}
          disabled={reveal} aria-label={id + " " + names[id] + (reveal ? " " + state : "")}>
          <strong>{id}</strong> <span>{names[id]}</span>
          {reveal && <div>{state}{id === pick ? " · Your pick" : ""}</div>}
          {sensors && <div className="num">{r.vibration.toFixed(2)} mm/s<br/>{r.temperature.toFixed(1)} °C</div>}
        </button>
      </div>;
    })}
  </div>;
}

const steps = ["Incident", "Dispatch", "Diagnosis", "Component", "Outcomes"];
export default function Futures() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [id, setId] = useState<CaseId>("A");
  const [pick, setPick] = useState("");
  const [sensors, setSensors] = useState(false);
  const [run, setRun] = useState<{data: Incident; source: string} | null>(null);
  const [stats, setStats] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const data: Incident = run?.data ?? replay[id];
  const {root} = data.diagnosis, sensor = data.readings[root];
  const stage = ["ready","choose","diagnosis","part","compare"].indexOf(phase);
  function restart(next: CaseId = id) {
    setPhase("ready"); setId(next); setSensors(false); setPick(""); setRun(null); setAttempt(n => n+1);
  }
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const t = setTimeout(() => controller.abort(), 2000);
    loadIncident(id, controller.signal).then(result => {
      clearTimeout(t);
      if (active) setRun(result);
    });
    return () => { active = false; clearTimeout(t); controller.abort(); };
  }, [id, attempt]);
  const choose = (station: string) => { setPick(station); setPhase("diagnosis"); };
  const back = () => { setPick(""); setPhase("choose"); };
  const reveal = phase === "diagnosis";
  return <div className="ft num">
    <header className="ft-head">
      <a href="./" title="Return to Twin"><i/>RootTwin</a>
      <nav>{steps.map((s,i) => <span key={s} aria-current={stage === i ? "step" : undefined}>{i+1} {s}</span>)}</nav>
      <button className="ft-source" title="Toggle graphics statistics" onClick={() => setStats(!stats)}>
        {run?.source ?? "Checking engine…"} · {id}</button>
      <button onClick={() => restart()}>↻ Restart</button>
      <a className="ft-exit" href="?warning">Last Warning</a>
      <a className="ft-exit" href="./">Exit</a>
    </header>
    <main className="ft-main">
      <div className={"ft-scene " + (phase === "compare" ? "ft-covered" : phase === "part" ? "" : "ft-fixed")} aria-hidden>
        {/* Settle the first fetch before WebGL compilation can stall its timeout.
            On subsequent runs keep the existing canvas and its GPU resources. */}
        {(run || attempt > 0) && <Stage phase={phase} data={data}/>}
        {stats && <Stats/>}
        {phase !== "compare" && <div className="ft-badge"><i className={phase === "ready" ? "running" : ""}/>
          {phase === "ready" ? "Line 01  /  Running" : "Line 01  /  Stopped  ·  T+" + data.minute + " min"}</div>}
      </div>
      {phase === "compare" ? <Comparison data={data} pick={pick} back={back}
        reset={() => restart(cases[(cases.indexOf(id)+1)%cases.length])}/> :
      <section key={phase} className="ft-panel rt-in">
        {phase === "ready" && <div className="ft-row">
          <div><small>RootTwin &nbsp; / &nbsp; Maintenance simulation</small>
            <h1>One fault, <em>two futures</em></h1>
            <p>Six stations. One mechanic. Where would you send them first?</p></div>
          <div className="ft-actions">
            <label>Case <select aria-label="Incident case" value={id} onChange={e => restart(e.target.value as CaseId)}>
              {cases.map(key => <option key={key}>{key}</option>)}</select></label>
            <button className="ft-primary" disabled={!run} onClick={() => setPhase("choose")}>Start incident →</button>
          </div>
        </div>}
        {(phase === "choose" || reveal) && <>
          <div className="ft-row">
            <div>
              <small>{reveal ? (pick === root ? "You found the cause" : "Your pick · " + pick + " " + names[pick]) : "All six stations report zero output"}</small>
              <h1>{reveal ? root + " " + names[root] + " stopped the line" : "Where do you send the mechanic?"}</h1>
              {reveal ? <p>Vibration reached <b>{sensor.vibration.toFixed(2)} mm/s</b> at {root} against {data.nominal.vibration} nominal. Upstream buffers filled. Downstream stations ran out of parts.</p> :
                <p>Choose a first stop. {sensors ? "Nominal vibration is " + data.nominal.vibration + " mm/s at " + data.nominal.temperature + " °C." : "You can check the sensor readings before dispatch."}</p>}
            </div>
            {reveal ? <div className="ft-actions"><button onClick={back}>Choose again</button>
              <button className="ft-primary" onClick={() => setPhase("part")}>Locate part →</button></div> :
              <button aria-pressed={sensors} onClick={() => setSensors(!sensors)}>{sensors ? "Hide readings" : "Show readings"}</button>}
          </div>
          <Diagram data={data} reveal={reveal} pick={pick} sensors={sensors || reveal} choose={choose}/>
          {reveal && <div className="ft-note">Sensor rules + propagation graph · Buffers from M1 to M6 &nbsp; {data.buffers.map((n,i) => n+"/"+data.capacity[i]).join("  ·  ")}</div>}
        </>}
        {phase === "part" && <div className="ft-row">
          <div><small>{root} {names[root]} &nbsp; / &nbsp; Simulated bearing wear</small>
            <h1>{partById(data.component)?.name ?? data.component}</h1>
            <p>The graph identified {root}. The fault catalogue links bearing wear to the highlighted assembly.</p></div>
          <div className="ft-actions"><button onClick={() => setPhase("diagnosis")}>Back</button>
            <button className="ft-primary" onClick={() => setPhase("compare")}>Compare futures →</button></div>
        </div>}
      </section>}
    </main>
  </div>;
}
