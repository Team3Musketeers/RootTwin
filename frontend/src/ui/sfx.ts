// Tiny synthesized sound effects (WebAudio, no files): click, whoosh, snap, success, error, cash, alarm.
// Off by default for nobody's ears: the user turns it on in the View menu (remembered in this browser).
let ctx: AudioContext | null = null;
const read = () => { try { return localStorage.getItem("rt-sound") === "1"; } catch { return false; } };
export const sound = { on: read() };
export function setSound(on: boolean) {
  sound.on = on;
  try { localStorage.setItem("rt-sound", on ? "1" : "0"); } catch { /* private mode */ }
}
function ac() {
  if (!sound.on) return null;
  try { ctx ??= new AudioContext(); } catch { return null; }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
function tone(freq: number, dur: number, type: OscillatorType = "sine", gain = 0.05, when = 0, slide?: number) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + when, o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur: number, gain: number, freq: number, when = 0, sweep?: number) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + when, n = Math.ceil(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = buf; f.type = "bandpass"; f.Q.value = 1.2; f.frequency.setValueAtTime(freq, t);
  if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(a.destination); src.start(t);
}

export const sfx = {
  click: () => noise(0.035, 0.12, 3200),
  whoosh: () => noise(0.32, 0.05, 500, 0, 2600),
  snap: () => { noise(0.03, 0.18, 2400); tone(880, 0.06, "square", 0.025, 0.01); tone(1320, 0.1, "sine", 0.04, 0.05); },
  clunk: () => { tone(110, 0.16, "triangle", 0.08, 0, 70); noise(0.06, 0.1, 900); },
  pop: () => tone(520, 0.12, "sine", 0.05, 0, 1040),
  ok: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.16, "sine", 0.045, i * 0.07)),
  error: () => { tone(196, 0.14, "square", 0.03); tone(155, 0.18, "square", 0.03, 0.1); },
  cash: () => { tone(1568, 0.07, "sine", 0.045); tone(2093, 0.16, "sine", 0.045, 0.07); },
  beep: () => tone(1250, 0.06, "sine", 0.035),
  alarm: () => { tone(740, 0.16, "sawtooth", 0.025); tone(554, 0.16, "sawtooth", 0.025, 0.18); },
};
