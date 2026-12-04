// The twin's assistant (bottom left): short tips and reactions during the maintenance game, typed out like a chat
// message, one at a time. Anything can queue a line with companion.say(); the same line is never queued twice.
import { useEffect, useState } from "react";

export type Mood = "info" | "good" | "warn" | "bad";
interface Line { id: number; text: string; mood: Mood }

let seq = 1;
const queue: Line[] = [];
const listeners = new Set<() => void>();
let current = "";
export const companion = {
  muted: false,
  say(text: string, mood: Mood = "info") {
    if (this.muted || text === current || queue.some((l) => l.text === text)) return;
    queue.push({ id: seq++, text, mood });
    if (queue.length > 3) queue.shift();               // never lag far behind the game
    listeners.forEach((f) => f());
  },
};

const COLOR: Record<Mood, string> = { info: "#3b82f6", good: "#10b981", warn: "#f59e0b", bad: "#ef4444" };

function Avatar({ mood, talking }: { mood: Mood; talking: boolean }) {
  const c = COLOR[mood];
  return (
    <div className="relative grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border bg-[#0d1015] transition-colors duration-300"
         style={{ borderColor: c, boxShadow: `0 0 14px ${c}40, inset 0 0 10px ${c}22` }} aria-hidden>
      <div className="-mt-1 flex gap-[5px]">
        <span className="rt-eye block h-2.5 w-[6px] rounded-full" style={{ background: c }} />
        <span className="rt-eye block h-2.5 w-[6px] rounded-full" style={{ background: c }} />
      </div>
      <span className={`absolute bottom-[7px] block h-[2px] w-2.5 rounded-full ${talking ? "rt-talk" : ""}`} style={{ background: c }} />
    </div>
  );
}

export function Companion({ left }: { left: number }) {
  const [, force] = useState(0);
  const [cur, setCur] = useState<Line | null>(null);
  const [typed, setTyped] = useState(0);
  useEffect(() => { const f = () => force((x) => x + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  useEffect(() => {                                    // idle: take the next line
    if (cur || !queue.length) return;
    const next = queue.shift()!;
    current = next.text; setCur(next); setTyped(0);
  });
  useEffect(() => {                                    // type it out, then keep it up long enough to read
    if (!cur) return;
    if (typed < cur.text.length) { const t = setTimeout(() => setTyped((n) => Math.min(cur.text.length, n + 2)), 14); return () => clearTimeout(t); }
    const t = setTimeout(() => { current = ""; setCur(null); }, Math.max(4500, cur.text.length * 60));
    return () => clearTimeout(t);
  }, [cur, typed]);
  if (!cur) return null;
  return (
    <div key={cur.id} role="status" aria-live="polite" className="glass rt-slide absolute bottom-14 z-20 flex w-[300px] items-start gap-2.5 p-2.5 shadow-xl transition-[left] duration-200"
         style={{ left, boxShadow: `inset 3px 0 0 ${COLOR[cur.mood]}` }}>
      <Avatar mood={cur.mood} talking={typed < cur.text.length} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center text-[9.5px] uppercase tracking-wider text-hmi-dim">Twin assistant
          <button onClick={() => { current = ""; setCur(null); }} className="ml-auto px-1 text-hmi-dim hover:text-hmi-text" aria-label="Dismiss">✕</button></div>
        <p className="mt-0.5 text-[11.5px] leading-snug text-hmi-text">{cur.text.slice(0, typed)}
          {typed < cur.text.length && <span className="rt-blink ml-px inline-block h-3 w-[2px] translate-y-[2px] bg-hmi-muted" />}</p>
      </div>
    </div>
  );
}
