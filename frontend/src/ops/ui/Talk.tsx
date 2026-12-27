// What the agents say, one line each, with their name: the reasoning in the open.
import { useEffect, useRef, useState } from "react";
import type { Shift } from "../game";
import { when } from "./bits";

export function Talk({ g, few }: { g: Shift; few: boolean }) {
  const [all, setAll] = useState(false), log = g.agents.log, rows = all ? log : log.slice(few ? -2 : -4), end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (all) end.current?.scrollIntoView({ block: "end" }); }, [all, log.length]);
  if (!log.length) return null;
  return (
    <section aria-label="What the agents say" className={`absolute bottom-3 left-3 z-10 w-[min(560px,58%)] rounded-[6px] bg-hmi-bg/85 ${all ? "border border-hmi-line" : ""}`}>
      <div className={`space-y-1 px-3 py-2 ${all ? "max-h-[46vh] overflow-y-auto" : ""}`} aria-live="polite">
        {rows.map((l, i) => <p key={log.length - rows.length + i} className={`text-meta leading-[17px] ${!all && i < rows.length - 2 && !few ? "opacity-60" : ""}`}><span className="num mr-2 text-hmi-dim">{when(g, l.t)}</span><span className={`cond mr-1.5 font-semibold ${l.agent === "Person" ? "text-brand" : "text-[#9dbdf5]"}`}>{l.agent}</span><span className="text-hmi-text">{l.text}</span></p>)}
        <div ref={end} />
      </div>
      <button onClick={() => setAll(!all)} className="absolute -top-6 left-0 rounded-t-[4px] bg-hmi-bg/85 px-3 py-1 text-meta text-hmi-muted hover:text-hmi-text">{all ? "Show less" : `Everything the agents said (${log.length})`}</button>
    </section>
  );
}
