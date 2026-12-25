import { useEffect, useState } from "react";
import { compare, names, type Incident, type Route } from "./model";

const tasks: Record<string, string> = { walk: "Travel", setup: "Setup", inspect: "Inspect", loto: "Lockout",
  repair: "Repair", restart: "Restart", running: "Producing" };

function Lane({ route, title, elapsed }: { route: Route; title: string; elapsed: number }) {
  const span = route.parts.length - 1;
  const current = route.phases.filter(p => p.at <= elapsed).at(-1)!;
  return <section className="ft-lane">
    <div className="ft-row"><div><small>{title}</small>
      <h2>{route.route.map(mid => mid + " " + names[mid]).join(" → ")}</h2></div>
      <b className="ft-task">{tasks[current.phase]} {current.phase !== "running" && current.station}</b></div>
    <div className="ft-track" aria-label={title + " timeline"}>
      {route.phases.map((p,i) => {
        const end = route.phases[i+1]?.at ?? span;
        const label = tasks[p.phase] + " · " + p.station + " · " + p.at + "–" + end + " min";
        return <div key={p.at} title={label} aria-label={label} className={"ft-segment " + p.phase}
          style={{width: (end-p.at)/span*100+"%"}}>{end-p.at > 13 && tasks[p.phase]}</div>;
      })}
      <i style={{left: elapsed/span*100+"%"}}/>
    </div>
    <div className="ft-metrics num">
      <span><b>{Math.min(elapsed, route.down)}</b> min down</span>
      <span><b>{elapsed >= route.firstGood ? route.firstGood : "—"}</b> min to first part</span>
      <span><b>{route.parts[elapsed]}</b> good parts</span>
    </div>
  </section>;
}
export function Comparison({ data, pick, back, reset }: {
  data: Incident; pick: string; back: () => void; reset: () => void;
}) {
  const { matched, alternate, direct, saved, extra } = compare(data, pick);
  const [elapsed, setElapsed] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches ? data.horizon : 0);
  const [paused, setPaused] = useState(false);
  const done = elapsed === data.horizon;
  useEffect(() => {
    if (paused || done) return;
    const start = performance.now(), offset = elapsed;
    const timer = setInterval(() => setElapsed(Math.min(data.horizon, offset + Math.floor((performance.now()-start)/100))), 100);
    return () => clearInterval(timer);
  }, [paused, done, data.horizon]);
  return <div className="ft-comparison rt-in">
    <div className="ft-summary">
      <small>Same checkpoint · One mechanic · {data.horizon} simulated minutes</small>
      <h1>{done ? <><em>{saved} fewer minutes down</em> · {extra} more good parts</> : "One fault, two futures"}</h1>
      <p>{matched ? "You found the cause. Compare your route with inspecting M1 first." :
        "Your first stop is " + pick + ". After that inspection, the same mechanic goes straight to the cause."}</p>
    </div>
    <div className="ft-playback">
      <button onClick={() => { if (done) { setElapsed(0); setPaused(false); } else setPaused(!paused); }}>{done ? "Replay" : paused ? "Play" : "Pause"}</button>
      <input aria-label="Simulated minutes" type="range" min={0} max={data.horizon} value={elapsed}
        onChange={e => { setPaused(true); setElapsed(+e.target.value); }} />
      <b className="num">{elapsed} / {data.horizon} min</b>
      <button onClick={() => setElapsed(data.horizon)} disabled={done}>Skip to end</button>
    </div>
    <Lane title={matched ? "Alternative · inspect M1 first" : "Your route · inspect first"} route={alternate} elapsed={elapsed} />
    <Lane title={matched ? "Your route · matches RootTwin" : "RootTwin · go directly"} route={direct} elapsed={elapsed} />
    <div className="ft-row ft-end">
      <p>Downtime follows the engine’s line-stop counter. A finished part takes longer to reach the exit.</p>
      <button onClick={back}>Change choice</button><button className="ft-primary" onClick={reset}>New incident →</button>
    </div>
  </div>;
}
