// Feeds the ear with an invented fan in a room where somebody talks, through the same arithmetic that a browser does.
import { expect, it } from "vitest";
import { Ear, Listener, meaning, NAMES, peaks, turning } from "./ear";

/** What an AnalyserNode does: Blackman window, Fourier transform, magnitude in dB, no smoothing. */
function analyser(size: number) {
  const win = Float64Array.from({ length: size }, (_, i) => 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / size) + 0.08 * Math.cos((4 * Math.PI * i) / size)), bits = Math.log2(size), rev = Uint32Array.from({ length: size }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r; });
  const cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((-2 * Math.PI * i) / size)), sin = Float64Array.from({ length: size / 2 }, (_, i) => Math.sin((-2 * Math.PI * i) / size)), re = new Float64Array(size), im = new Float64Array(size), out = new Float32Array(size / 2);
  return (x: Float64Array, end: number) => {
    for (let i = 0; i < size; i++) { const k = end - size + i; re[rev[i]] = (k >= 0 ? x[k] : 0) * win[i]; im[rev[i]] = 0; }
    for (let len = 2; len <= size; len <<= 1) { const h = len >> 1, st = size / len; for (let i = 0; i < size; i += len) for (let j = 0; j < h; j++) { const c = cos[j * st], s = sin[j * st], a = i + j, b = a + h, xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; } }
    for (let i = 0; i < size / 2; i++) out[i] = 20 * Math.log10(Math.hypot(re[i], im[i]) / size + 1e-12);
    return out;
  };
}
const R = 32000; let seed = 1; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }, gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
/** Five blades, 24 turns a second. After `change` seconds a piece of tape on one blade, or 6 % slower. */
function fan(sec: number, talk: number, change: number, kind: "tape" | "slow") {
  const n = sec * R, x = new Float64Array(n); let b = 0, voice = 0, v1 = 0, syll = 0, on = 0, turn = 0;
  for (let i = 0; i < n; i++) {
    const t = i / R, late = t >= change, f = 24 * (kind === "slow" && late ? 0.94 : 1) * (1 + 0.002 * Math.sin(2 * Math.PI * 0.07 * t)); turn += f / R;
    b = 0.985 * b + 0.12 * gauss();
    let y = b * 0.25 + 0.03 * gauss() + 0.05 * Math.sin(2 * Math.PI * turn) + 0.22 * Math.sin(2 * Math.PI * 5 * turn) + 0.09 * Math.sin(2 * Math.PI * 10 * turn + 1) + 0.04 * Math.sin(2 * Math.PI * 15 * turn);
    if (late && kind === "tape") y += 0.28 * Math.sin(2 * Math.PI * turn + 0.4) + 0.06 * Math.sin(2 * Math.PI * 4 * turn);
    if (talk) { if (i % 3200 === 0) { syll = rnd() < 0.72 ? 0.35 + rnd() : 0; if (rnd() < 0.12) on = on ? 0 : 1; } voice += (syll * on - voice) * 0.003; v1 = 0.9 * v1 + gauss() * 0.4; y += talk * voice * (v1 * 0.6 + 0.7 * Math.sin(2 * Math.PI * 130 * t) + 0.4 * Math.sin(2 * Math.PI * 260 * t)); }
    x[i] = y * 0.1;
  }
  return x;
}
function listen(x: Float64Array, change: number) {
  const an = analyser(4096), ear = new Ear(R, 4096), l = new Listener(25); let early = 0, late: { t: number; bands: string[] } | null = null;
  for (let end = 4096; end <= x.length; end += R / 20) { const r = ear.add(an(x, end), end / R), h = r && l.hear(r); if (h && h.state === "changed") { if (end / R < change) early++; else late ??= { t: end / R - change, bands: h.changes.map((c) => NAMES[c.band]) }; } }
  return { early, late };
}
const spectrum = (x: Float64Array, at: number) => peaks(Float32Array.from(analyser(16384)(x, at * R)), R / 16384);

it.each([[0], [0.5]])("a piece of tape on a blade is heard within ten seconds, a voice (%f) is not", (talk) => {
  seed = 777; const x = fan(44, talk, 34, "tape"), { early, late } = listen(x, 34);
  expect(early).toBe(0); expect(late?.t).toBeLessThan(10); expect(late?.bands).toContain("25 to 60 Hz");
  const now = spectrum(x, 43), f = turning(now, 5)!; expect(f).toBeCloseTo(24, 0); expect(meaning(24, f, 5)).toEqual({ is: "once per turn", grown: "out of balance" }); expect(meaning(240, f, 5).is).toBe("2 times per blade");
}, 30_000);
it("a fan that turns slower is seen in its lines", () => { seed = 5; const x = fan(12, 0, 6, "slow"); expect(turning(spectrum(x, 5), 5)! / 24).toBeCloseTo(1, 1); expect(turning(spectrum(x, 11), 5)! / 24).toBeCloseTo(0.94, 1); expect(turning(spectrum(x, 11), 5)!).toBeLessThan(23.2); });
