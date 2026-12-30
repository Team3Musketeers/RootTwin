// Page "?ops=listen": a real machine in the room. The microphone becomes the sensor and the watcher of the control room listens:
// the same agent, no simulation. Half a minute to learn the normal of this machine, then it says when the sound leaves it.
// Nothing is recorded and nothing leaves the device.
import { useCallback, useEffect, useRef, useState } from "react";
import { tones } from "./library";
import { EDGES, Ear, Listener, meaning, NAMES, peaks, turning, type Heard } from "./ear";
import { plain, primary } from "./ui/bits";
import { useNarrow } from "./ui/Together";

const FAST = 4096, FINE = 32768, LEARN = 25, FRAME = 50;                 // samples per picture: quick for the bands, long for exact frequencies
type From = "microphone" | "example";
interface Line { at: number; text: string }
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`, dB = (x: number) => `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(1)} dB`;

/** A motor that exists only as a sound: hum, air, and a bearing that can be damaged. For rooms without a machine. */
function example(ctx: AudioContext): { node: AudioNode; damage: (x: number) => void } {
  const turns = 24.5, hits = tones({ type: "bearing", bearing: "6205" }, turns * 60).find(([n]) => n === "Damaged outer race")![1], R = ctx.sampleRate, long = 4 * R, out = ctx.createGain();
  const loop = (fill: (x: Float32Array) => void) => { const b = ctx.createBuffer(1, long, R), s = ctx.createBufferSource(); fill(b.getChannelData(0)); s.buffer = b; s.loop = true; const g = ctx.createGain(); s.connect(g).connect(out); s.start(); return g; };
  loop((x) => { let air = 0; for (let i = 0; i < long; i++) { const t = i / R; air = 0.97 * air + 0.03 * (Math.random() * 2 - 1); x[i] = 0.05 * Math.sin(2 * Math.PI * turns * t) + 0.12 * Math.sin(2 * Math.PI * 4 * turns * t) + 0.05 * Math.sin(2 * Math.PI * 8 * turns * t + 1) + 0.5 * air + 0.012 * (Math.random() * 2 - 1); } });
  const bad = loop((x) => { for (let at = 0; at < 4; at += (1 + 0.01 * (Math.random() - 0.5)) / hits) { const from = Math.floor(at * R); for (let i = 0; i < R * 0.006 && from + i < long; i++) x[from + i] += 0.5 * Math.exp(-i / (R * 0.0012)) * Math.sin((2 * Math.PI * 3100 * i) / R); } });
  bad.gain.value = 0;
  return { node: out, damage: (x) => bad.gain.setTargetAtTime(x * x, ctx.currentTime, 0.1) };
}

export default function Listen() {
  const [on, setOn] = useState<From | null>(null), [why, setWhy] = useState(""), [heard, setHeard] = useState<Heard | null>(null), [lines, setLines] = useState<Line[]>([]), [blades, setBlades] = useState(0), [turns, setTurns] = useState<{ normal: number | null; now: number | null }>({ normal: null, now: null }), [strong, setStrong] = useState<{ hz: number; more: number }[]>([]), [hurt, setHurt] = useState(0), [loud, setLoud] = useState(false);
  const stop = useRef<() => void>(() => undefined), run = useRef(0), canvas = useRef<HTMLCanvasElement>(null), again = useRef(false), count = useRef(blades), damage = useRef<(x: number) => void>(() => undefined), volume = useRef<GainNode | null>(null);
  count.current = blades;
  // The browser may take its time to ask for the microphone. Whoever leaves the page meanwhile, or taps twice, must not have it switched on later: only the
  // last start counts, and what an older one still gets is given back at once.
  const quiet = useCallback(() => { run.current++; stop.current(); stop.current = () => undefined; }, []), end = useCallback(() => { quiet(); setOn(null); }, [quiet]);
  useEffect(() => quiet, [quiet]);
  const start = async (from: From) => {
    quiet(); const me = run.current; setWhy(""); setHeard(null); setLines([]); setTurns({ normal: null, now: null }); setStrong([]); setHurt(0); setLoud(false);
    let stream: MediaStream | null = null;
    const ctx = new AudioContext(), quit: (() => void)[] = [() => void ctx.close()], away = () => run.current !== me; stop.current = () => quit.splice(0).forEach((f) => f());
    try {
      void ctx.resume();
      if (from === "microphone") {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser gives a page the microphone only over https.");
        // everything that makes a voice clearer takes the machine away
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        if (away()) { stream.getTracks().forEach((t) => t.stop()); return; }
        quit.push(() => stream!.getTracks().forEach((t) => t.stop()));
      }
    } catch (e) { if (away()) return; quiet(); setWhy((e as Error).name === "NotAllowedError" ? "The browser did not allow the microphone. Allow it for this page and try again." : (e as Error).name === "NotFoundError" ? "There is no microphone on this device." : (e as Error).message); return; }
    const fast = ctx.createAnalyser(), fine = ctx.createAnalyser(); fast.fftSize = FAST; fine.fftSize = FINE; fast.smoothingTimeConstant = fine.smoothingTimeConstant = 0;
    if (stream) { const s = ctx.createMediaStreamSource(stream); s.connect(fast); s.connect(fine); }
    else { const m = example(ctx), g = ctx.createGain(); g.gain.value = 0; m.node.connect(fast); m.node.connect(fine); m.node.connect(g).connect(ctx.destination); damage.current = m.damage; volume.current = g; }
    const bins = new Float32Array(fast.frequencyBinCount), exact = new Float32Array(fine.frequencyBinCount), hz = ctx.sampleRate / FINE, usual = new Float64Array(fast.frequencyBinCount), before = new Float64Array(fine.frequencyBinCount);
    let ear = new Ear(ctx.sampleRate, FAST), listener = new Listener(LEARN), t0 = ctx.currentTime, n = 0, was = new Set<number>(), spins: number[] = [], normal: number | null = null;
    const tick = () => {
      const t = ctx.currentTime - t0;
      if (again.current) { again.current = false; ear = new Ear(ctx.sampleRate, FAST); listener = new Listener(LEARN); t0 = ctx.currentTime; n = 0; usual.fill(0); before.fill(0); was = new Set(); spins = []; normal = null; setLines([]); setTurns({ normal: null, now: null }); return; }
      fast.getFloatFrequencyData(bins);
      if (!Number.isFinite(bins[20])) return;                                                           // digital silence: nothing connected yet
      const db = ear.add(bins, t);
      if (!db) return;
      const h = listener.hear(db); setHeard({ ...h, changes: h.changes.map((c) => ({ ...c })) });
      fine.getFloatFrequencyData(exact);
      if (h.state === "learning") { n++; bins.forEach((v, i) => { usual[i] += (v - usual[i]) / n; }); exact.forEach((v, i) => { before[i] += (Math.max(-160, v) - before[i]) / n; }); }
      for (const c of h.changes) if (!was.has(c.band)) { was.add(c.band); setLines((x) => [...x.slice(-7), { at: t, text: `${NAMES[c.band]} left its normal: ${dB(c.db)}` }]); }
      for (const b of [...was]) if (!h.changes.some((c) => c.band === b)) { was.delete(b); setLines((x) => [...x.slice(-7), { at: t, text: `${NAMES[b]} is back to normal` }]); }
      const list = peaks(exact, hz), grew = (p: { hz: number }) => { const i = Math.round(p.hz / hz), top = (a: ArrayLike<number>) => Math.max(a[i - 1], a[i], a[i + 1]); return h.state === "changed" ? top(exact) - top(before) : 0; };
      setStrong(list.slice(0, 5).map((p) => ({ hz: p.hz, more: grew(p) })));
      const f = count.current > 1 ? turning(list, count.current) : null;
      if (f) spins = [...spins.slice(-4), f];
      const mid = spins.length > 2 ? [...spins].sort((a, b) => a - b)[Math.floor(spins.length / 2)] : null;
      if (mid && normal === null && h.state !== "learning") normal = mid;
      setTurns({ normal, now: mid });
      if (canvas.current) paint(canvas.current, bins, usual, ctx.sampleRate, h);
    };
    const timer = window.setInterval(tick, FRAME); quit.push(() => clearInterval(timer));
    setOn(from);
    const lock = await navigator.wakeLock?.request("screen").catch(() => null); if (away()) void lock?.release(); else quit.push(() => void lock?.release());
    if (import.meta.env.DEV) (window as unknown as { __ear: unknown }).__ear = { damage: (x: number) => damage.current(x) };
  };
  const state = heard?.state, left = heard ? Math.max(0, heard.learn - heard.n) : LEARN, slower = turns.normal && turns.now ? turns.now / turns.normal - 1 : 0;
  return (
    <main className="relative z-10 min-h-0 flex-1 overflow-y-auto bg-hmi-bg"><div className="mx-auto w-[min(860px,100%)] px-5 py-6">
      <h1 className="cond text-[26px] font-semibold leading-8">Listen to a real machine</h1>
      <p className="mt-1.5 max-w-[62ch] text-title text-hmi-muted">Put the phone or the laptop next to something that runs: a fan, a pump, a coffee grinder. The watcher learns its normal in {LEARN} seconds. Then change something. It is the same agent as in the control room, on a machine that nobody simulated.</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">{on ? <><button className={`${plain} h-11`} onClick={() => { again.current = true; setHeard(null); }}>Learn again</button><button className={`${plain} h-11`} onClick={end}>Stop</button></> : <><button className={`${primary} h-11 px-5 text-title`} onClick={() => void start("microphone")}>Listen</button><button className={`${plain} h-11`} onClick={() => void start("example")}>No machine here: use an example</button></>}<span className="text-body text-hmi-dim">The sound stays on this device. Nothing is recorded or sent.</span></div>
      {why && <p role="alert" className="mt-3 text-body text-warn">{why}</p>}
      {on === "example" && <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[4px] border border-hmi-line px-4 py-3 text-body text-hmi-muted"><span>An invented motor at 1,470 turns a minute.</span><label className="flex min-w-[240px] flex-1 items-center gap-3">Damage its bearing<input type="range" className="hmi flex-1" min="0" max="100" value={hurt} disabled={state === "learning" || !state} onChange={(e) => { setHurt(+e.target.value); damage.current(+e.target.value / 100); }} /></label><label className="flex items-center gap-2"><input type="checkbox" className="accent-sel" checked={loud} onChange={(e) => { setLoud(e.target.checked); if (volume.current) volume.current.gain.value = e.target.checked ? 0.6 : 0; }} />Let me hear it</label></div>}
      {on && <>
        <section aria-live="polite" className={`mt-5 border-l-4 py-1 pl-4 ${state === "changed" ? "border-warn" : state === "normal" ? "border-hmi-muted" : "border-sel"}`}>
          <h2 className="cond text-[23px] font-semibold leading-7">{!state ? "Waiting for the first sound" : state === "learning" ? `Learning what is normal here, ${left} s` : state === "normal" ? "Normal" : "This is not its normal any more"}</h2>
          <p className="mt-0.5 text-title text-hmi-muted">{!state || state === "learning" ? "Leave the machine alone, and speak little." : state === "normal" ? "Now change something: hold a sheet of paper into the air stream, or slow it down. Keep away from the blades." : heard!.changes.map((c) => `${NAMES[c.band]}: ${dB(c.db)}`).join(", ")}</p></section>
        <Bands h={heard} />
        <figure className="mt-5"><canvas ref={canvas} className="block h-[150px] w-full" role="img" aria-label="Spectrum of the sound, 25 Hz to 16 kHz" /><figcaption className="mt-1 text-meta text-hmi-dim">The sound from low to high. Grey: learned as normal. White: now.</figcaption></figure>
        <div className="mt-5 grid gap-6 min-[720px]:grid-cols-2">
          <section><h3 className="cond text-title font-semibold">What the watcher said</h3>{lines.length ? <ol className="mt-1.5 space-y-1 text-body">{lines.slice().reverse().map((l, i) => <li key={`${l.at}${l.text}`} className={i ? "text-hmi-muted" : "text-hmi-text"}><span className="num mr-2 text-hmi-dim">{clock(l.at)}</span>{l.text}</li>)}</ol> : <p className="mt-1.5 text-body text-hmi-muted">Nothing yet. It speaks when a band leaves its own normal, not at a fixed limit.</p>}</section>
          <section><h3 className="cond text-title font-semibold">Does it turn?</h3><label className="mt-1.5 flex items-center gap-2 text-body text-hmi-muted">Blades or vanes<select className="rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1 text-hmi-text" value={blades} onChange={(e) => setBlades(+e.target.value)}><option value={0}>I do not know</option>{[2, 3, 4, 5, 6, 7, 8, 9, 11].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
            {turns.now ? <p className="mt-1.5 text-body text-hmi-text">About {Math.round(turns.now * 60).toLocaleString("en-US")} turns a minute{Math.abs(slower) > 0.02 ? <span className="text-warn">, {Math.abs(slower * 100).toFixed(0)} % {slower < 0 ? "slower" : "faster"} than before</span> : ""}.</p> : blades > 1 ? <p className="mt-1.5 text-body text-hmi-muted">No clear turning speed in the sound yet.</p> : null}
            {strong.length > 0 && <ul className="mt-1.5 space-y-0.5 text-meta text-hmi-muted">{strong.map((p) => <li key={p.hz.toFixed(1)}><span className="num text-hmi-text">{p.hz.toFixed(1)} Hz</span>{turns.now ? `: ${meaning(p.hz, turns.now, blades).is}` : ""}{p.more > 9 ? <span className="text-warn">, {dB(p.more)}{turns.now ? `: ${meaning(p.hz, turns.now, blades).grown}?` : ""}</span> : ""}</li>)}</ul>}</section>
        </div>
        <p className="mt-6 max-w-[70ch] text-meta text-hmi-dim">What it cannot do: say which part it is, hear a machine through a crowd, or replace a sensor that is screwed on. A phone hears what the room hears. On measured vibration of bearings with a pit of 0.18 mm (Case Western Reserve University) the same code noticed the change after 4 seconds.</p>
      </>}
    </div></main>
  );
}

const SHORT = ["25 Hz", "60", "120", "250", "500", "1k", "2k", "4k", "8k"];
/** How far each band is from its normal: up is louder, down is quieter. */
function Bands({ h }: { h: Heard | null }) {
  const narrow = useNarrow(), W = narrow ? 370 : 860, H = 170, mid = 74, k = 4.2, w = W / NAMES.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-5 block w-full" role="img" aria-label={h && h.state !== "learning" ? NAMES.map((n, i) => `${n}: ${Number.isNaN(h.now[i]) ? "not heard" : dB(h.now[i])}`).join(", ") : "Difference from normal per band of the sound"}>
      {[-12, -6, 6, 12].map((v) => <line key={v} x1="0" x2={W} y1={mid - v * k} y2={mid - v * k} stroke="rgb(255 255 255 / .07)" />)}<line x1="0" x2={W} y1={mid} y2={mid} stroke="rgb(255 255 255 / .28)" />
      <text x="2" y={mid - 12 * k + 11} fontSize="11" fill="#808999">12 dB louder</text><text x="2" y={mid + 12 * k - 4} fontSize="11" fill="#808999">12 dB quieter</text>
      {NAMES.map((n, i) => { const v = h && h.state !== "learning" && Number.isFinite(h.now[i]) ? Math.max(-15, Math.min(15, h.now[i])) : 0, bad = !!h?.changes.some((c) => c.band === i), x = i * w + w * 0.2; return <g key={n}><rect x={x} width={w * 0.6} y={v > 0 ? mid - v * k : mid} height={Math.max(1.5, Math.abs(v) * k)} rx="2" fill={bad ? "var(--color-warn)" : "#6d7786"} />{bad && <text x={i * w + w / 2} y={v > 0 ? mid - v * k - 6 : mid - v * k + 15} textAnchor="middle" fontSize="13" fontWeight="600" fill="#e9ecef">{dB(h!.now[i])}</text>}<text x={i * w + w / 2} y={H - 8} textAnchor="middle" fontSize="11.5" fill={bad ? "#e9ecef" : "#a0a8b5"}>{narrow ? SHORT[i] : n}</text></g>; })}
    </svg>
  );
}
const COLOR = { usual: "#6d7786", now: "#e9ecef", grid: "rgba(255,255,255,.08)", text: "#808999", bad: "rgba(240,160,32,.16)" };
function paint(c: HTMLCanvasElement, bins: Float32Array, usual: Float64Array, rate: number, h: Heard) {
  const dpr = Math.min(2, devicePixelRatio), W = c.clientWidth, H = c.clientHeight, g = c.getContext("2d")!, lo = Math.log(EDGES[0]), hi = Math.log(EDGES[EDGES.length - 1]), X = (hz: number) => ((Math.log(hz) - lo) / (hi - lo)) * W, per = rate / 2 / bins.length;
  if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  // the loudest line in each pixel: there are more of them than pixels at the high end
  const at = (a: ArrayLike<number>) => { const y = new Float32Array(Math.ceil(W)).fill(NaN); for (let i = 1; i < a.length; i++) { const x = Math.round(X(i * per)); if (x >= 0 && x < y.length && !(y[x] >= a[i])) y[x] = a[i]; } return y; }, now = at(bins), was = at(usual), all = [...now, ...was].filter(Number.isFinite), top = Math.max(...all) + 4, bottom = Math.max(top - 90, Math.min(...all) - 2), Y = (v: number) => ((top - v) / (top - bottom)) * (H - 16);
  for (const k of h.changes) { g.fillStyle = COLOR.bad; g.fillRect(X(EDGES[k.band]), 0, X(EDGES[k.band + 1]) - X(EDGES[k.band]), H - 16); }
  g.font = "11px Barlow, sans-serif"; g.fillStyle = COLOR.text; g.strokeStyle = COLOR.grid;
  for (const hz of [50, 100, 250, 500, 1000, 2000, 4000, 8000]) { g.beginPath(); g.moveTo(X(hz), 0); g.lineTo(X(hz), H - 16); g.stroke(); g.fillText(hz < 1000 ? `${hz} Hz` : `${hz / 1000} kHz`, X(hz) + 3, H - 4); }
  for (const [y, color, width] of [[was, COLOR.usual, 2], [now, COLOR.now, 1.2]] as const) { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); let pen = false; y.forEach((v, x) => { if (!Number.isFinite(v)) return; if (pen) g.lineTo(x, Y(v)); else g.moveTo(x, Y(v)); pen = true; }); g.stroke(); }
}
