// A box for questions to the agents. The answers come from their state and from new runs of the twin (ask.ts), with the name of
// the agent that stands behind them and where the numbers come from.
import { useEffect, useRef, useState } from "react";
import type { Case } from "../agents";
import { answer, chips, understand, type Answer, type Question } from "../ask";
import type { Shift } from "../game";
import { plain, Section } from "./bits";

interface Said { id: number; text: string; a: Answer | null; lost: boolean }
export function Ask({ g, c }: { g: Shift; c: Case | undefined }) {
  const [said, setSaid] = useState<Said[]>([]), [text, setText] = useState(""), n = useRef(0), raf = useRef(0), open = c && c.state !== "closed" ? c : undefined;
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const put = (label: string, q: Question | null) => {
    const id = ++n.current, work = q && answer(g, open, q);
    cancelAnimationFrame(raf.current); setText("");
    setSaid((x) => [{ id, text: label, a: null, lost: !q }, ...x.filter((k) => k.a || k.lost)].slice(0, 3));
    if (!work) return;
    raf.current = requestAnimationFrame(function go() { const until = performance.now() + 8; let r = work.next(); while (!r.done && performance.now() < until) r = work.next(); if (r.done) { const a = r.value; setSaid((x) => x.map((k) => (k.id === id ? { ...k, a } : k))); } else raf.current = requestAnimationFrame(go); });
  };
  return (
    <Section title="Ask the agents" right="numbers from the twin, no language model">
      <div className="flex flex-wrap gap-1.5">{chips(g, open).map((k) => <button key={k.text} onClick={() => put(k.text, k.q)} className="rounded-full border border-hmi-line px-2.5 py-1 text-left text-meta text-hmi-muted hover:border-white/25 hover:text-hmi-text">{k.text}</button>)}</div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) put(text.trim(), understand(text)); }}><input value={text} maxLength={160} onChange={(e) => setText(e.target.value)} aria-label="Your question" placeholder="Or type a question, in English or French" className="min-w-0 flex-1 rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1.5 text-body text-hmi-text" /><button className={plain} disabled={!text.trim()}>Ask</button></form>
      <ul className="space-y-3" aria-live="polite">{said.map((k) => <li key={k.id} className="mt-3 border-t border-hmi-line pt-2.5"><p className="text-meta text-hmi-dim">{k.text}</p>
        {k.lost ? <p className="mt-0.5 text-body text-hmi-text">That is not something the agents can work out. They know the cause, the time left, people, spares, prices, and what happens if you wait, slow down, or lose a person or a delivery.</p> : !k.a ? <p className="mt-0.5 text-body text-hmi-muted">Trying it in the twin</p> : <>
          <p className="mt-0.5 text-body text-hmi-text"><span className="cond mr-1.5 font-semibold text-[#9dbdf5]">{k.a.by}</span>{k.a.text}</p>
          {k.a.rows.length > 0 && <table className="mt-1 w-full text-meta"><tbody>{k.a.rows.slice(0, 6).map(([a, b]) => <tr key={a}><td className="py-0.5 pr-3 align-top text-hmi-muted">{a}</td><td className="num py-0.5 text-right text-hmi-text">{b}</td></tr>)}</tbody></table>}
          {k.a.from && <p className="mt-0.5 text-cap text-hmi-dim">From: {k.a.from}.</p>}</>}</li>)}</ul>
    </Section>
  );
}
