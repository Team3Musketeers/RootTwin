// Reads the first sheet of an Excel file, without a library: an .xlsx is a zip with XML in it, and browsers can unpack zips.
// Text, numbers and formulas with their last result; dates stay the numbers that Excel counts days with (erp.ts reads them).
import type { Cell } from "./erp";

const LARGEST = 20_000_000;                              // unpacked: a small file can hold a very large sheet
async function inflate(raw: Uint8Array): Promise<string> {
  const out = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), parts: Uint8Array[] = []; let n = 0;
  for (let r = await out.read(); !r.done; r = await out.read()) { n += r.value.length; if (n > LARGEST) throw new Error("This sheet is too large."); parts.push(r.value); }
  return new Blob(parts as Uint8Array[]).text();
}
/** The files in a zip, by name. Reads the directory at its end, as every unpacker does. */
function directory(buf: ArrayBuffer) {
  const v = new DataView(buf), bytes = new Uint8Array(buf), name = (at: number, n: number) => new TextDecoder().decode(bytes.subarray(at, at + n)), files = new Map<string, () => Promise<string>>();
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This is not an Excel file.");
  for (let i = v.getUint16(end + 10, true), at = v.getUint32(end + 16, true); i > 0; i--) {
    const how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), n = v.getUint16(at + 28, true), head = v.getUint32(at + 42, true);
    files.set(name(at + 46, n), () => { const from = head + 30 + v.getUint16(head + 26, true) + v.getUint16(head + 28, true), raw = bytes.slice(from, from + size); return how === 0 ? new Blob([raw]).text() : inflate(raw); });
    at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}
const SIGN: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex: string, dec: string, word: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : SIGN[word] ?? all)).replace(/_x000[dD]_/g, "");
/** All the pieces of text in a cell; the small print above Japanese words is not part of it. */
const words = (xml: string) => plain([...xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(""));
const column = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

export async function readXlsx(buf: ArrayBuffer): Promise<Cell[][]> {
  const files = directory(buf), text = async (f: string) => (files.has(f) ? files.get(f)!() : ""), book = await text("xl/workbook.xml"), rels = await text("xl/_rels/workbook.xml.rels");
  // the first sheet that is not hidden, by the way it is written down: workbook -> relation -> file
  const sheets = [...book.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)].map((m) => m[1]), first = sheets.find((s) => !/state="(hidden|veryHidden)"/.test(s)) ?? "", id = /r:id="([^"]+)"/.exec(first)?.[1], target = [...rels.matchAll(/<Relationship\s([^>]*)>/g)].map((m) => m[1]).find((r) => r.includes(`Id="${id}"`)), file = /Target="\/?(?:xl\/)?([^"]+)"/.exec(target ?? "")?.[1] ?? "worksheets/sheet1.xml";
  const shared = [...(await text("xl/sharedStrings.xml")).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) => words(m[1])), xml = await text(`xl/${file}`), rows: Cell[][] = [];
  if (!xml) throw new Error("There is no sheet in this file.");
  for (const r of xml.matchAll(/<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const row: Cell[] = [], at = Number(/\br="(\d+)"/.exec(r[1])?.[1] ?? rows.length + 1);
    for (const c of (r[2] ?? "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const ref = /\br="([A-Z]+\d+)"/.exec(c[1])?.[1], kind = /\bt="(\w+)"/.exec(c[1])?.[1], v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(c[2] ?? "")?.[1], i = ref ? column(ref) : row.length;
      if (i > 500) continue;
      while (row.length < i) row.push("");
      row[i] = kind === "s" ? shared[Number(v)] ?? "" : kind === "inlineStr" ? words(c[2] ?? "") : kind === "str" ? plain(v ?? "") : kind === "b" ? (v === "1" ? "yes" : "no") : kind === "e" || v === undefined ? "" : Number(v);
    }
    while (rows.length < Math.min(at - 1, 100_000)) rows.push([]);
    rows.push(row);
  }
  return rows;
}
