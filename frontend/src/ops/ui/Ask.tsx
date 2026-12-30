// A box for questions to the agents. The answers come from their state and from new runs of the twin (ask.ts), with the name of
// the agent that stands behind them and where the numbers come from. Where a language model is at hand (voice.ts) it chooses what
// was meant and says the answer in its own words: the numbers of tested code stay below it, to compare.
import { useEffect, useRef, useState } from "react";
import { language } from "../../lang/page";
import type { Case } from "../agents";
import { answer, chips, understand, type Answer, type Question } from "../ask";
import type { Shift } from "../game";
import { facts, hasVoice, listen, speak, told, type Turn } from "../voice";
import { plain, Section } from "./bits";

interface Said { id: number; text: string; a: Answer | null; state: "thinking" | "trying" | "lost" | "done"; words: string | null }
export function Ask({ g, c }: { g: Shift; c: Case | undefined }) {
  const [said, setSaid] = useState<Said[]>([]), [text, setText] = useState(""), [voice, setVoice] = useState(false), n = useRef(0), raf = useRef(0), before = useRef<Turn[]>([]), open = c && c.state !== "closed" ? c : undefined;
  useEffect(() => { let here = true; void hasVoice().then((v) => here && setVoice(v)); return () => { here = false; n.current++; cancelAnimationFrame(raf.current); }; }, []);
  /** Works in bites between the frames, so that the shift goes on. */
  const work = (q: Question) => new Promise<Answer>((ok) => { const w = answer(g, open, q); raf.current = requestAnimationFrame(function go() { const until = performance.now() + 8; let r = w.next(); while (!r.done && performance.now() < until) r = w.next(); if (r.done) ok(r.value); else raf.current = requestAnimationFrame(go); }); });
  const put = async (label: string, chip: Question | null) => {
    const id = ++n.current, change = (x: Partial<Said>) => setSaid((all) => all.map((k) => (k.id === id ? { ...k, ...x } : k))), late = () => id !== n.current, key = chip ?? understand(label);
    cancelAnimationFrame(raf.current); setText("");
    setSaid((x) => [{ id, text: label, a: null, state: voice && !chip ? "thinking" : key ? "trying" : "lost", words: null } as Said, ...x.filter((k) => k.state === "done" || k.state === "lost")].slice(0, 3));
    if (!voice && !key) return;
    const known = voice ? facts(g) : [], meant = chip ? [chip] : (voice ? await listen(label, before.current, known, !!key) : null) ?? (key ? [key] : []);
    if (late()) return;
    if (meant.length) change({ state: "trying" });
    const found: Answer[] = [];
    for (const q of meant) { found.push(await work(q)); if (late()) return; if (found.length === 1) change({ a: found[0], state: "done" }); }
    // the answer of the agents stands there already: the words come when they come, or not at all
    const words = voice ? await speak(label, language.current, before.current, [...found.flatMap(told), ...known]) : null;
    if (words) before.current = [...before.current, { question: label, answer: words }].slice(-3);
    if (late()) return;
    if (words) change({ words: language.write(words), state: "done" }); else if (!found.length) change({ state: "lost" });
  };
  return (
    <Section title="Ask the agents" right={voice ? "numbers from the twin, words from a language model" : "numbers from the twin, no language model"}>
      <div className="flex flex-wrap gap-1.5">{chips(g, open).map((k) => <button key={k.text} onClick={() => void put(k.text, k.q)} className="rounded-full border border-hmi-line px-2.5 py-1 text-left text-meta text-hmi-muted hover:border-white/25 hover:text-hmi-text">{k.text}</button>)}</div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void put(text.trim(), null); }}><input value={text} maxLength={160} onChange={(e) => setText(e.target.value)} aria-label="Your question" placeholder="Or type a question, in English or French" className="min-w-0 flex-1 rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1.5 text-body text-hmi-text" /><button className={plain} disabled={!text.trim()}>Ask</button></form>
      <ul className="space-y-3" aria-live="polite">{said.map((k) => <li key={k.id} className="mt-3 border-t border-hmi-line pt-2.5"><p className="text-meta text-hmi-dim">{k.text}</p>
        {k.state === "lost" ? <p className="mt-0.5 text-body text-hmi-text">That is not something the agents can work out. They know the cause, the time left, people, spares, prices, and what happens if you wait, slow down, or lose a person or a delivery.</p> : k.state === "thinking" ? <p className="mt-0.5 text-body text-hmi-muted">Thinking</p> : k.state === "trying" ? <p className="mt-0.5 text-body text-hmi-muted">Trying it in the twin</p> : <>
          {k.words && <p data-as-is className="mt-0.5 whitespace-pre-line text-body text-hmi-text">{k.words}</p>}
          {k.a && <><p className={k.words ? "mt-1.5 text-meta text-hmi-muted" : "mt-0.5 text-body text-hmi-text"}><span className="cond mr-1.5 font-semibold text-[#9dbdf5]">{k.a.by}</span>{k.a.text}</p>
          {k.a.rows.length > 0 && <table className="mt-1 w-full text-meta"><tbody>{k.a.rows.slice(0, 6).map(([a, b]) => <tr key={a}><td className="py-0.5 pr-3 align-top text-hmi-muted">{a}</td><td className="num py-0.5 text-right text-hmi-text">{b}</td></tr>)}</tbody></table>}
          {k.a.from && <p className="mt-0.5 text-cap text-hmi-dim">From: {k.a.from}.</p>}</>}</>}</li>)}</ul>
    </Section>
  );
}
