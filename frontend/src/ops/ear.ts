// A real machine in the room: the microphone (or the motion sensor) becomes the sensor, and the watcher of the control room
// listens. It learns the normal of this machine in half a minute and says when the sound leaves it. Everything stays on the
// device: no recording, no upload. This file only does arithmetic on the bins of an AnalyserNode, so tests can feed it.
import { Watcher } from "./agents/watcher";
import { normalOf, type Observation } from "./sensors";

export const EDGES = [25, 60, 120, 250, 500, 1000, 2000, 4000, 8000, 16000];                 // Hz: nine bands, about an octave each
export const NAMES = ["25 to 60 Hz", "60 to 120 Hz", "120 to 250 Hz", "250 to 500 Hz", "0.5 to 1 kHz", "1 to 2 kHz", "2 to 4 kHz", "4 to 8 kHz", "8 to 16 kHz"];
const OVERLAP = 0.5;                                                                          // two readings in a row share one of their two seconds
const DB = Math.LN10 / 20;                                                                    // one decibel as a natural logarithm: the watcher works with ln(reading / normal)

/** Turns the frames of an AnalyserNode (about 20 a second, dB per bin) into one reading a second and band. A machine never
 *  stops, a voice does between two syllables: the quiet tenth of the last two seconds is the machine. */
export class Ear {
  private readonly of: Int8Array; private readonly lines: number[]; private frames: Float32Array[] = []; private due = -1;
  /** `lively`: a band that jumps by more than this many decibels within two seconds is a voice or a clap, not a machine: no reading. */
  constructor(readonly rate: number, readonly size: number, readonly every = 1, readonly keep = 2, readonly lively = 4) {
    this.of = Int8Array.from({ length: size / 2 }, (_, i) => { const hz = (i * rate) / size; return EDGES.findIndex((e, k) => hz >= e && hz < (EDGES[k + 1] ?? 0)); });
    this.lines = EDGES.slice(1).map((_, k) => this.of.filter((x) => x === k).length);
  }
  /** `t`: seconds. A reading (dB per band, NaN where the device hears nothing) once per `every` seconds, else null. */
  add(bins: Float32Array, t: number): number[] | null {
    const e = new Float32Array(this.lines.length);
    for (let i = 1; i < this.of.length; i++) if (this.of[i] >= 0) e[this.of[i]] += 10 ** (bins[i] / 10);
    this.frames.push(Float32Array.from([t, ...e]));
    while (this.frames[0][0] < t - this.keep) this.frames.shift();
    if (this.due < 0) this.due = t + this.keep;
    if (t < this.due) return null;
    this.due = t + this.every;
    return this.lines.map((n, k) => { if (!n) return NaN; const a = this.frames.map((f) => f[k + 1]).sort((p, q) => p - q), v = a[Math.floor(a.length * 0.1)], half = a[Math.floor(a.length * 0.5)]; return v > 0 && 10 * Math.log10(half / v) < this.lively ? 10 * Math.log10(v) : NaN; });
  }
}

export interface Change { band: number; since: number; seen: number; db: number }             // readings since the start, decibels against normal
export interface Heard { state: "learning" | "normal" | "changed"; n: number; learn: number; now: number[]; changes: Change[] }       // now: dB against normal per band
/** The same watcher as in the control room, on the bands of a sound. `learn` readings are normal by definition. */
export class Listener {
  private level: number[][] = []; private mean: number[] = []; private sd: number[] = []; private o: { t: number; times: number[]; r: number[][]; mean: number[]; sd: number[]; phi: number[] } | null = null; private watcher: Watcher | null = null; private changes: Change[] = [];
  /** `floor`: scatter (dB) below which a band is not believed to be: half a minute is short to learn how much a room varies. */
  constructor(readonly learn = 25, readonly floor = 0.8) {}
  hear(db: number[]): Heard {
    this.level.push(db);
    const n = this.level.length;
    if (n <= this.learn) {
      if (n === this.learn) {
        this.mean = db.map((_, k) => mid(this.level.map((x) => x[k])));
        this.sd = db.map((_, k) => Math.max(this.floor, 1.4826 * mid(this.level.map((x) => Math.abs(x[k] - this.mean[k])))));           // robust: one cough does not count
        this.o = { t: 0, times: [], r: db.map(() => []), mean: db.map(() => 0), sd: this.sd.map((s) => s * DB), phi: db.map((_, k) => Math.max(OVERLAP, normalOf(this.level.map((x) => x[k] - this.mean[k])).phi)) }; this.watcher = new Watcher(db.length);
      }
      return { state: "learning", n, learn: this.learn, now: db.map(() => 0), changes: [] };
    }
    const o = this.o!, now = db.map((x, k) => x - this.mean[k]);
    o.t = n; o.times.push(n); now.forEach((x, k) => o.r[k].push(Number.isFinite(x) ? x * DB : NaN));
    for (const d of this.watcher!.look(o as unknown as Observation)) this.changes.push({ band: d.signal, since: d.since, seen: n, db: d.size });
    this.changes = this.changes.filter((c) => this.watcher!.drifts.has(c.band));                // back to normal: the case closes by itself
    this.changes.forEach((c) => { const a = o.r[c.band].slice(-4).filter((x) => !Number.isNaN(x)); c.db = a.reduce((p, x) => p + x, 0) / Math.max(1, a.length) / DB; });
    return { state: this.changes.length ? "changed" : "normal", n, learn: this.learn, now, changes: this.changes };
  }
}
const mid = (a: number[]) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : NaN; };

/** Peaks that stand clearly out of their neighbourhood: frequency (Hz, between two bins) and height over it (dB). */
export function peaks(bins: ArrayLike<number>, hzPerBin: number, from = 15, to = 1500, over = 9): { hz: number; db: number }[] {
  const out: { hz: number; db: number }[] = [], a = Math.max(3, Math.ceil(from / hzPerBin)), b = Math.min(bins.length - 4, Math.floor(to / hzPerBin)), w = Math.max(6, Math.round(25 / hzPerBin));
  for (let i = a; i <= b; i++) {
    if (!(bins[i] > bins[i - 1] && bins[i] >= bins[i + 1])) continue;
    const near: number[] = []; for (let k = Math.max(1, i - w); k <= Math.min(bins.length - 1, i + w); k++) if (Math.abs(k - i) > 3) near.push(bins[k]);
    const db = bins[i] - mid(near);
    if (db < over) continue;
    const l = bins[i - 1], c = bins[i], r = bins[i + 1], d = l - 2 * c + r;                     // parabola through three points
    out.push({ hz: (i + (d ? (0.5 * (l - r)) / d : 0)) * hzPerBin, db });
  }
  return out.sort((x, y) => y.db - x.db).slice(0, 12);
}
/** What a line of a fan or a shaft is, from its speed and the number of blades, and what it points to when it has grown. */
export function meaning(hz: number, shaft: number, blades: number): { is: string; grown: string } {
  const near = (x: number) => Math.abs(hz - x) < Math.max(0.6, x * 0.02), k = Math.round(hz / shaft);
  if (near(shaft)) return { is: "once per turn", grown: "out of balance" };
  if (blades > 1 && k % blades === 0 && near(k * shaft)) return { is: k === blades ? "once per blade" : `${k / blades} times per blade`, grown: "something touches or disturbs the blades" };
  if (k >= 2 && k <= 12 && near(k * shaft)) return { is: `${k} times per turn`, grown: "loose or misaligned" };
  return { is: "not tied to the turning", grown: "a bearing, a loose sheet, or another source" };
}
/** The turning speed (Hz): the shaft for which the strong peaks are whole numbers of turns, looked for near `guess` or in the range of small machines. */
export function turning(list: { hz: number; db: number }[], blades: number, lo = 8, hi = 65): number | null {
  let best = 0, at: number | null = null;
  for (let f = lo; f <= hi; f += 0.02) {
    let s = 0;
    for (const p of list) { const k = Math.round(p.hz / f); if (!k || k > 60) continue; const miss = Math.abs(p.hz - k * f) / Math.max(0.5, p.hz * 0.004); if (miss < 1) s += (p.db * (1 - miss) * (k % blades === 0 ? 1.5 : k === 1 ? 1.2 : 0.35)) / Math.sqrt(k % blades === 0 ? k / blades : k); }
    if (s > best + 1e-9) { best = s; at = f; }
  }
  return best > 12 ? at : null;
}
