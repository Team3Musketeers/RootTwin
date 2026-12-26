// A QR code (ISO/IEC 18004: byte mode, error correction M, versions 1 to 10, up to 213 characters), so that a phone joins a
// shift or opens the online version without typing. No package, nothing is sent anywhere.
const BLOCKS: [ec: number, ...data: number[]][] = [                      // per version: error correction words per block, data words of each block
  [10, 16], [16, 28], [26, 44], [18, 32, 32], [24, 43, 43], [16, 27, 27, 27, 27], [18, 31, 31, 31, 31], [22, 38, 38, 39, 39], [22, 36, 36, 36, 37, 37], [26, 43, 43, 43, 43, 44],
];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// ------------------------------------------------------------ Reed-Solomon over GF(256), polynomial 0x11d
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x & 128 ? (x << 1) ^ 0x11d : x << 1; }
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
export function parity(data: number[], n: number): number[] {
  let g = [1];
  for (let i = 0; i < n; i++) { const h = Array(g.length + 1).fill(0) as number[]; g.forEach((c, k) => { h[k] ^= c; h[k + 1] ^= mul(c, EXP[i]); }); g = h; }
  const r = [...data, ...(Array(n).fill(0) as number[])];
  for (let i = 0; i < data.length; i++) { const c = r[i]; if (c) for (let k = 1; k <= n; k++) r[i + k] ^= mul(g[k], c); }
  return r.slice(data.length);
}
/** `value` followed by the remainder of its division by the BCH polynomial. */
const bch = (value: number, poly: number, bits: number) => { let r = value << bits; const top = 32 - Math.clz32(poly); while (32 - Math.clz32(r) >= top) r ^= poly << (32 - Math.clz32(r) - top); return (value << bits) | r; };

const MASK: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** Rows of the code, true = dark. The quiet zone of four modules around it is up to the caller. */
export function qr(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)], words = (v: number) => BLOCKS[v].slice(1).reduce((a, b) => a + b, 0), v = BLOCKS.findIndex((_, i) => bytes.length + (i < 9 ? 2 : 3) <= words(i));
  if (v < 0) throw new Error("too long for a QR code");
  // ---- data: mode, length, bytes, end, padding
  const bits: number[] = [], put = (x: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((x >> i) & 1); }, room = words(v) * 8;
  put(4, 4); put(bytes.length, v < 9 ? 8 : 16); bytes.forEach((b) => put(b, 8)); put(0, Math.min(4, room - bits.length)); put(0, (8 - (bits.length % 8)) % 8);
  const data: number[] = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let i = 0; data.length < words(v); i++) data.push(i % 2 ? 0x11 : 0xec);
  // ---- blocks, taken in turns
  const [ec, ...sizes] = BLOCKS[v], blocks: number[][] = []; let at = 0;
  for (const s of sizes) { blocks.push(data.slice(at, at + s)); at += s; }
  const checks = blocks.map((b) => parity(b, ec)), stream: number[] = [];
  for (let i = 0; i < Math.max(...sizes); i++) for (const b of blocks) if (i < b.length) stream.push(b[i]);
  for (let i = 0; i < ec; i++) for (const c of checks) stream.push(c[i]);
  // ---- fixed patterns
  const n = 21 + v * 4, m: (boolean | null)[][] = Array.from({ length: n }, () => Array(n).fill(null)), set = (r: number, c: number, x: boolean) => { if (r >= 0 && c >= 0 && r < n && c < n) m[r][c] = x; };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) { const e = Math.max(Math.abs(r - 3), Math.abs(c - 3)); set(r0 + r, c0 + c, e !== 2 && e < 4); }
  for (const r of ALIGN[v]) for (const c of ALIGN[v]) if (m[r][c] === null) for (let i = -2; i < 3; i++) for (let k = -2; k < 3; k++) set(r + i, c + k, Math.max(Math.abs(i), Math.abs(k)) !== 1);
  for (let i = 8; i < n - 8; i++) { m[6][i] ??= i % 2 === 0; m[i][6] ??= i % 2 === 0; }
  const info = (mask: number, x: boolean[][] | (boolean | null)[][]) => {
    const f = bch(mask, 0x537, 10) ^ 0x5412, bit = (i: number) => ((f >> i) & 1) === 1;                     // error correction M is 00
    for (let i = 0; i < 6; i++) { x[i][8] = bit(i); x[8][5 - i] = bit(9 + i); }
    x[7][8] = bit(6); x[8][8] = bit(7); x[8][7] = bit(8);
    for (let i = 0; i < 8; i++) x[8][n - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) x[n - 15 + i][8] = bit(i);
    x[n - 8][8] = true;
  };
  info(0, m);                                                                 // keeps the places free
  if (v >= 6) { const f = bch(v + 1, 0x1f25, 12); for (let i = 0; i < 18; i++) { const x = ((f >> i) & 1) === 1, a = Math.floor(i / 3), b = n - 11 + (i % 3); m[a][b] = x; m[b][a] = x; } }
  // ---- data in pairs of columns, from the right, up and down
  const free = m.map((r) => r.map((x) => x === null)); let k = 0, up = true;
  for (let c = n - 1; c > 0; c -= 2) { if (c === 6) c--; for (let i = 0; i < n; i++) { const r = up ? n - 1 - i : i; for (const d of [c, c - 1]) if (free[r][d]) { m[r][d] = k < stream.length * 8 && ((stream[k >> 3] >> (7 - (k & 7))) & 1) === 1; k++; } } up = !up; }
  // ---- the mask that gives the calmest picture
  let best: boolean[][] | null = null, least = Infinity;
  MASK.forEach((f, id) => { const x = m.map((row, r) => row.map((b, c) => !!b !== (free[r][c] && f(r, c)))); info(id, x); const p = penalty(x); if (p < least) { least = p; best = x; } });
  return best!;
}
/** The four rules of the standard for a code that is easy to read. */
function penalty(m: boolean[][]) {
  const n = m.length; let p = 0, dark = 0;
  for (const get of [(a: number, b: number) => m[a][b], (a: number, b: number) => m[b][a]]) for (let a = 0; a < n; a++) {
    let run = 0, line = "";
    for (let b = 0; b < n; b++) { const x = get(a, b); line += x ? "1" : "0"; run = b && x === get(a, b - 1) ? run + 1 : 1; if (run === 5) p += 3; else if (run > 5) p++; }
    for (const f of ["10111010000", "00001011101"]) for (let i = line.indexOf(f); i >= 0; i = line.indexOf(f, i + 1)) p += 40;
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (m[r][c]) dark++; if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3; }
  return p + 10 * Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5);
}
/** One path for an SVG of size n x n: dark modules as squares. */
export const qrPath = (m: boolean[][]) => m.map((row, r) => row.map((x, c) => (x ? `M${c} ${r}h1v1h-1z` : "")).join("")).join("");
