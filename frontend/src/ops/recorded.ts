// The watcher on real recordings: a table of readings from any machine, no plant and no simulation behind it. It learns
// the normal from the first part and then reads on, one reading after the other, exactly as in the control room.
import { Watcher } from "./agents/watcher";
import { plainWord, propose, readNumber } from "./adapters";
import type { Measure } from "./library";
import { LIMIT } from "./policies";
import type { Observation } from "./sensors";

export interface Series { tag: string; values: number[]; measure: Measure | null }
export interface Recording { name: string; time: string[]; series: Series[]; step: string; truth?: { at: number; text: string }; note?: string }
export interface Finding { tag: string; since: number; seen: number; up: boolean; size: number }
export interface Watched { learned: number; ratio: number[][]; findings: (Finding | null)[]; limit: (number | null)[] }

/** A table with many rows and columns of numbers is a recording: first column the time, one column per signal. */
export function readRecording(table: string[][], name: string): Recording | null {
  if (table.length < 41) return null;
  const head = table[0], rows = table.slice(1), numeric = head.map((_, c) => rows.filter((r) => readNumber(r[c] ?? "") !== null && /\d/.test(r[c] ?? "")).length > rows.length * 0.9);
  if (numeric.every((x) => !x) || head.some((h) => /unit|einheit|unite|desc|kommentar|designation/.test(plainWord(h)))) return null;
  const time = /time|zeit|date|heure|temps|stamp|minute|hour|index|run|cycle ?n/.test(plainWord(head[0])) || !numeric[0] ? 0 : -1, cols = head.map((_, c) => c).filter((c) => c !== time && numeric[c]).slice(0, 12), measures = propose(cols.map((c) => ({ tag: head[c], text: "", unit: "", normal: null }))).matches;
  if (!cols.length) return null;
  return { name, time: rows.map((r, i) => (time < 0 ? String(i + 1) : r[time])), step: time < 0 ? "reading" : head[0], series: cols.map((c, i) => ({ tag: head[c], values: rows.map((r) => readNumber(r[c] ?? "") ?? NaN), measure: measures[i]?.measure ?? null })) };
}

/** `learn`: how many readings at the start are normal by definition. */
export function watch(rec: Recording, learn = Math.max(12, Math.round(rec.time.length * 0.12))): Watched {
  const mid = (a: number[]) => { const b = a.filter((x) => !Number.isNaN(x)).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : 0; };
  const r = rec.series.map((s) => { const m = mid(s.values.slice(0, learn)), low = Math.min(...s.values.filter((x) => !Number.isNaN(x))); return s.values.map((x) => (m > 0 && low > 0 ? Math.log(x / m) : (x - m) / (Math.abs(m) || 1))); });
  const first = r.map((a) => a.slice(0, learn).filter((x) => !Number.isNaN(x))), mean = first.map((a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length)), sd = first.map((a, j) => Math.max(1e-3, Math.sqrt(a.reduce((s, x) => s + (x - mean[j]) ** 2, 0) / Math.max(1, a.length - 1))));
  const o = { t: 0, times: [] as number[], r: r.map(() => [] as number[]), mean, sd }, watcher = new Watcher(r.length), findings: (Finding | null)[] = r.map(() => null), limit: (number | null)[] = r.map(() => null);
  for (let i = learn; i < rec.time.length; i++) {
    o.t = i; o.times.push(i); o.r.forEach((a, j) => a.push(r[j][i]));
    for (const d of watcher.look(o as unknown as Observation)) findings[d.signal] ??= { tag: rec.series[d.signal].tag, since: d.since, seen: i, up: d.up, size: d.size };
    rec.series.forEach((s, j) => { const [hi, lo] = LIMIT[s.measure ?? "vibration"], x = Math.exp(r[j][i] - mean[j]); if (limit[j] === null && (x > hi || x < lo)) limit[j] = i; });
  }
  return { learned: learn, ratio: r.map((a, j) => a.map((x) => Math.exp(x - mean[j]) - 1)), findings, limit };
}

/** Measured, not simulated: a milling tool that wears from run to run (UC Berkeley, NASA prognostics repository). Ten readings
 *  from the steady part of each run; the wear of the cutting edge was measured under a microscope between the runs. */
export async function milling(which: 1 | 5 = 1): Promise<Recording> {
  const all = ((await import("../warning/milling.json")).default as { case: number; run: number; wear: number | null; peaks: number[][] }[]).filter((r) => r.case === which);
  const names: [string, Measure | null][] = [["Spindle motor current", "current"], ["Spindle vibration", "vibration"], ["Acoustic emission", null], ["Table vibration", "vibration"]], PER = 10;
  const worn = all.findIndex((r) => (r.wear ?? 0) > 0.3), series = names.map(([tag, measure], k) => ({ tag, measure, values: all.flatMap((r) => Array.from({ length: PER }, (_, i) => { const a = r.peaks[k].slice(100 + i * 18, 118 + i * 18); return a.reduce((s, x) => s + x, 0) / a.length; })) }));
  return { name: `Milling tool, ${all.length} runs`, step: "run", time: all.flatMap((r) => Array(PER).fill(String(r.run)) as string[]), series, truth: { at: worn * PER, text: "edge was worn by more than 0.3 mm" },
    note: `Real measurements of the University of California, Berkeley: feed 0.5 mm, depth 1.5 mm, ${which === 1 ? "cast iron" : "steel"}. The wear was measured under a microscope between the runs.` };
}
