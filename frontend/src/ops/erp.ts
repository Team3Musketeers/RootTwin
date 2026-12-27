// From the exports that every company can make (stock list, open orders, shift plan) to the parts of a plant pack that no
// tag list can say: spares, orders, crew. A file is recognised by its column titles: technical names of SAP (LABST, PLIFZ,
// KWMENG), the titles of a list in English, German or French, or their usual abbreviations. Nothing is guessed in
// silence: every row that is left out has a reason, and what an export cannot know (penalties, who may lock out) stays open.
//
// Times are wall clock times of the plant, in milliseconds as if they were UTC. `anchor` is the start of the first day.
import { partOf, plainWord, readCsv } from "./adapters";
import type { PartType, Skill } from "./library";
import { clock, type Comp, type Order, type Person, type PlantPack, type Spare } from "./pack";

export type Cell = string | number;                       // a number comes from a spreadsheet, a text still has to be read
export type Kind = "stock" | "orders" | "shifts" | "roster";
type Mark = "," | ".";
export interface Left { row: number; why: string }        // row: as the person sees it in the file, 1 = first line
export interface Got<T> { kind: Kind; rows: T[]; left: Left[]; notes: string[] }

// ------------------------------------------------------------------ titles
type Field = "material" | "text" | "store" | "stock" | "unit" | "price" | "per" | "value" | "lead" | "receipt" | "order" | "item" | "customer" | "party" | "quantity" | "delivered" | "open" | "due" | "rejected"
  | "person" | "name" | "day" | "from" | "to" | "until" | "code" | "skill";
/** First the technical name, then titles in English, German, French. Sources: SAP Help Portal in both languages, see docs. */
const TITLES: Record<Field, string> = {
  material: "matnr|material|material number|materialnummer|artikel|article|numero article|no article|item number|itemnum|part number|part no",
  text: "maktx|material description|materialkurztext|materialbezeichnung|kurztext|designation article|designation|description|short text|bezeichnung|libelle",
  store: "lgort|storage location|lagerort|magasin|sloc",
  stock: "labst|unrestricted|unrestricted use|unrestricted use stock|frei verwendbar|frei verwendbarer bestand|utilisation libre|a utilisation libre|stock a utilisation libre|stock on hand|curbal|current balance|bestand|stock",
  unit: "meins|vrkme|base unit of measure|base unit|bun|basismengeneinheit|bme|unite de quantite de base|uqb|sales unit|verkaufsmengeneinheit|unite de vente|einheit|unit|unite",
  price: "verpr|stprs|moving price|moving average price|standard price|gleitender durchschnittspreis|gleitpreis|standardpreis|prix moyen pondere|prix standard|price|preis|prix|unit price",
  per: "peinh|price unit|preiseinheit|unite de prix|base de prix",
  value: "labstw|value unrestricted|wert frei verwendbar|valeur utilisation libre|total value|gesamtwert|valeur totale",
  lead: "plifz|planned delivery time|planned delivery time in days|planlieferzeit|planlieferzeit in tagen|delai previsionnel de livraison|delai de livraison|lead time|deliverytime|lieferzeit",
  receipt: "webaz|gr processing time|goods receipt processing time|wareneingangsbearbeitungszeit|we bearbeitungszeit|temps de reception",
  order: "vbeln|sales document|sales order|sd document|verkaufsbeleg|vertriebsbeleg|kundenauftrag|auftrag|document de vente|commande client|commande|order",
  item: "posnr|item|sales document item|position|verkaufsbelegposition|poste",
  customer: "name1|name 1|sold to party name|customer name|kundenname|customer|kunde|auftraggeber|donneur d ordre|client",
  party: "kunnr|kunag|sold to party|customer number|kundennummer|numero client",
  quantity: "kwmeng|wmeng|order quantity|cumulative order quantity|auftragsmenge|kumulierte auftragsmenge|quantite commandee|quantite commandee cumulee|quantity|menge|quantite",
  delivered: "delivered quantity|gelieferte menge|quantite livree|already delivered",
  open: "open quantity|open order quantity|offene menge|quantite ouverte|quantite restante|remaining quantity",
  due: "vdatu|edatu|lfdat|requested delivery date|req dlv dt|delivery date|schedule line date|wunschlieferdatum|einteilungsdatum|lieferdatum|liefertermin|date de livraison souhaitee|date de livraison|echeance|due date",
  rejected: "abgru|reason for rejection|rejection reason|absagegrund|motif de refus|motif de rejet",
  person: "pernr|personnel number|personalnummer|pers nr|matricule|employee id|work email|mitarbeiternummer",
  name: "member|name|employee|employee name|mitarbeiter|nachname vorname|nom|nom prenom|collaborateur|salarie",
  day: "start date|date|datum|begda|jour|tag|date de debut|startdatum",
  from: "start time|start|from|beginn|beginnzeit|beguz|von|debut|heure de debut|startzeit",
  to: "end time|end|to|ende|endzeit|enduz|bis|fin|heure de fin",
  until: "end date|enddatum|date de fin|endda",
  code: "shift|shift code|schicht|schichtkurzel|dienst|poste de travail|equipe|custom label|tprog",
  skill: "group|qualification|skill|qualifikation|beruf|funktion|metier|competence|team|gruppe",
};
const norm = (s: Cell) => plainWord(String(s)).replace(/[^a-z0-9]+/g, " ").trim();
const NAMES = Object.entries(TITLES).flatMap(([field, all]) => all.split("|").map((t, i) => ({ field: field as Field, words: norm(t).split(" "), exact: norm(t), rank: i })));
/** 3: the technical name, 2: the title, 1: the title cut short by a narrow column ("Pl. deliv. time", "A util. libre"). */
function reads(title: string, n: (typeof NAMES)[number]) {
  if (title === n.exact) return n.rank === 0 ? 3 : 2;
  const a = title.split(" ");
  return title.length >= 4 && a.length === n.words.length && a.every((w, i) => n.words[i].startsWith(w)) ? 1 : 0;
}
function columnsOf(head: Cell[]) {
  const col: Partial<Record<Field, number>> = {}, sure: Partial<Record<Field, number>> = {};
  head.forEach((h, i) => { const t = norm(h); if (!t) return; for (const n of NAMES) { const s = reads(t, n); if (s > (sure[n.field] ?? 0)) { sure[n.field] = s; col[n.field] = i; } } });
  return col;
}
/** The row with the titles: exports write a heading, a date and empty lines above it. */
function headOf(table: Cell[][]) {
  let best = { at: 0, hits: 0 };
  table.slice(0, 20).forEach((r, at) => { const hits = Object.values(columnsOf(r)).length; if (hits > best.hits) best = { at, hits }; });
  return best.hits >= 2 ? best.at : -1;
}
/** Any text table, also the unconverted list of SAP: | between the cells, dashes between the rows. */
export function readTable(text: string): string[][] {
  const every = text.replace(/^\uFEFF/, "").split(/\r?\n/), lines = every.filter((l) => l.trim()), ruled = (l: string) => /^\s*\|.*\|\s*$/.test(l), n = lines.filter(ruled).length;
  if (n > 1 && n >= lines.length * 0.4) return every.map((l) => (ruled(l) ? l.trim().slice(1, -1).split("|").map((c) => c.trim()) : []));       // the other lines stay as empty rows: the numbers of the rows are those of the file
  const many = lines.slice(0, 20), sep = [";", "\t", ","].map((c) => [c, many.map((l) => l.split(c).length).sort((a, b) => a - b)[Math.floor(many.length * 0.6)] ?? 0] as const).sort((a, b) => b[1] - a[1])[0][0];
  // readCsv chooses its separator from the first line: give it one that has all of them
  const wide = Math.max(...many.map((l) => l.split(sep).length)), rows = readCsv(`${Array(wide).fill("x").join(sep)}\n${lines.join("\n")}`);
  return rows.slice(1);
}

// ------------------------------------------------------------------ numbers and dates: a column is read as a whole
const COMMA = /(bestand|werk|lagerort|menge|datum|preis|auftrag|schicht|quantite|magasin|article|livraison|equipe|commande)/;
/** Which sign separates the decimals. 1.200 is twelve hundred in Munich and one and a fifth in Chicago: the neighbours tell. */
function decimalMark(cells: Cell[], hint: Mark): Mark {
  const n = cells.filter((c): c is string => typeof c === "string").map((c) => c.replace(/[^\d.,]/g, "")).filter((c) => /\d/.test(c));
  for (const c of n) { const p = c.lastIndexOf("."), k = c.lastIndexOf(","); if (p >= 0 && k >= 0) return p > k ? "." : ","; }
  for (const [mark, other] of [[",", "."], [".", ","]] as [Mark, Mark][]) {
    const has = n.filter((c) => c.includes(mark)); if (!has.length) continue;
    if (has.some((c) => c.split(mark).length > 2)) return other;                                     // 1.234.567
    if (has.some((c) => c.split(mark)[1].length !== 3 || /^0?$/.test(c.split(mark)[0]))) return mark;  // 12,5 and 0,000
    if (n.some((c) => !c.includes(mark) && c.length <= 3 && Number(c) > 0)) return other;             // 950 next to 1.200
  }
  return hint;
}
export function readAmount(c: Cell | undefined, mark: Mark): number | null {
  if (typeof c === "number") return c;
  const s = (c ?? "").trim(), t = s.replace(/[^\d.,]/g, ""); if (!/\d/.test(t)) return null;
  const v = Number(mark === "," ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, ""));
  return Number.isFinite(v) ? (/^\s*[-(\u2212]|-\s*$/.test(s) ? -v : v) : null;                        // SAP writes 5,000-
}
const DAY = 86_400_000;
/** Dates of one column as milliseconds (UTC used as wall clock). `sure` is false when day and month could be swapped. */
export function readDates(cells: Cell[], american = false): { at: (number | null)[]; sure: boolean } {
  const p = cells.map((c) => {
    if (typeof c === "number") return c > 20_000 && c < 80_000 ? { y: 0, a: 0, b: 0, ms: Math.round((c - 25_569) * DAY) } : null;           // a day counted by a spreadsheet
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(c.trim()) ?? /^(20\d{2})(\d{2})(\d{2})$/.exec(c.trim()); if (m) return { y: +m[1], a: +m[3], b: +m[2], ms: -1 };
    m = /(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/.exec(c); return m ? { y: +m[3] + (m[3].length === 2 ? 2000 : 0), a: +m[1], b: +m[2], ms: c.includes("/") ? -2 : -1 } : null;       // dots and dashes: day first
  });
  const slash = p.filter((x) => x?.ms === -2), dayFirst = slash.some((x) => x!.a > 12), monthFirst = slash.some((x) => x!.b > 12), swap = monthFirst || (!dayFirst && american);
  const make = (y: number, m: number, d: number) => { const t = Date.UTC(y, m - 1, d), x = new Date(t); return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? t : null; };
  return { at: p.map((x) => (!x ? null : x.ms >= 0 ? x.ms : x.ms === -2 && swap ? make(x.y, x.a, x.b) : make(x.y, x.b, x.a))), sure: !slash.length || dayFirst !== monthFirst };
}
/** 06:00, 6:00am, 0600, 6h30, or a share of a day from a spreadsheet: minutes after midnight. */
export function readClock(c: Cell | undefined): number | null {
  if (typeof c === "number") return c >= 0 && c <= 1 ? Math.round(c * 1440) : null;
  const m = /(\d{1,2})\s*(?:[:.h]\s*(\d{2})?)?\s*(am|pm)?/i.exec((c ?? "").replace(/^(\d{2})(\d{2})(\d{2})?$/, "$1:$2")); if (!m) return null;
  const h = (+m[1] % (m[3] ? 12 : 25)) + (m[3]?.toLowerCase() === "pm" ? 12 : 0);
  return h <= 24 ? h * 60 + +(m[2] ?? 0) : null;
}

// ------------------------------------------------------------------ what kind of file is it
export function kindOf(table: Cell[][]): { kind: Kind; head: number } | null {
  const h = headOf(table), c = h >= 0 ? columnsOf(table[h]) : {};
  if (c.stock !== undefined && (c.material ?? c.text) !== undefined) return { kind: "stock", head: h };
  if (c.order !== undefined && c.due !== undefined && (c.quantity ?? c.open) !== undefined) return { kind: "orders", head: h };
  if ((c.name ?? c.person) !== undefined && c.day !== undefined && (c.from ?? c.code) !== undefined) return { kind: "shifts", head: h };
  const days = table.slice(0, 12).findIndex((r) => readDates(r.slice(1).filter((x) => x !== "")).at.filter((x) => x !== null).length >= 3);       // one row per person, one column per day
  return days >= 0 ? { kind: "roster", head: days } : null;
}
interface Ctx { hint: Mark; american: boolean }
const context = (table: Cell[][]): Ctx => { const text = table.slice(0, 12).flat().map(norm).join(" "), comma = COMMA.test(text); return { hint: comma ? "," : ".", american: !comma && /\d{1,2}\/\d{1,2}\//.test(table.slice(0, 40).flat().join(" ")) }; };

// ------------------------------------------------------------------ spares
const many = (type: string) => (/x$/.test(type) ? `${type}es` : `${type}s`);
/** The size that a text names, and the size that a part of the plant has. null: the text names none. */
const SIZES: Partial<Record<PartType, [(text: string) => string | null, (c: Comp) => string]>> = {
  bearing: [(t) => /\b((?:6[0-4]|62|63|72|73|22|23|N[UJ])\d{2,3})\b/i.exec(t)?.[1].toUpperCase() ?? null, (c) => c.spec.bearing ?? "6310"],
  motor: [(t) => { const m = /(\d+(?:[.,]\d+)?)\s?kW/i.exec(t); return m ? `${+m[1].replace(",", ".")} kW` : null; }, (c) => `${c.spec.kW ?? 11} kW`],
  cylinder: [(t) => { const m = /\b(\d{2,3})\s?[-x/ ]\s?(\d{2,4})\b/i.exec(t); return m ? `${+m[1]}x${+m[2]}` : null; }, (c) => `${c.spec.bore ?? 80}x${c.spec.stroke ?? 250}`],
};
/** Stock list: MB52, MARD with MARC, or the inventory of any maintenance system. `comps`: the parts of this plant. An express
 *  delivery is not in any list: 40 % of the usual time and `fee` of the price are assumed. */
export function readStock(table: Cell[][], comps: Comp[], fee = 0.3): Got<Spare> {
  const { head } = kindOf(table)!, c = columnsOf(table[head]), cx = context(table), body = table.slice(head + 1), left: Left[] = [], notes: string[] = [], by = new Map<string, { part: PartType; size: string | null; fits: Comp[]; stock: number; price: number; lead: number | null }>();
  const at = (r: Cell[], f: Field) => (c[f] === undefined ? undefined : r[c[f]!]), mark = Object.fromEntries((["stock", "price", "value", "lead", "receipt", "per"] as Field[]).map((f) => [f, c[f] === undefined ? cx.hint : decimalMark(body.map((r) => r[c[f]!] ?? ""), cx.hint)])) as Record<Field, Mark>, num = (r: Cell[], f: Field) => readAmount(at(r, f), mark[f]);
  body.forEach((r, i) => {
    const row = head + i + 2, text = String(at(r, "text") ?? at(r, "material") ?? "").trim(), n = num(r, "stock"), skip = (why: string) => { left.push({ row, why }); };
    if (!text || r.every((x) => x === "") || /^(summe|total|somme|\*)/i.test(String(r.find((x) => x !== "") ?? ""))) return;
    if (n === null) return skip("no quantity");
    const type = partOf(text); if (!type) return skip(`"${text}" is no part that the library knows`);
    const mine = comps.filter((x) => x.type === type); if (!mine.length) return skip(`no ${type} in this plant`);
    const size = SIZES[type]?.[0](text) ?? null, fits = size === null ? mine : mine.filter((x) => SIZES[type]![1](x) === size);
    if (!fits.length) return skip(`"${text}": another size than ${mine.length > 1 ? `the ${mine.length} ${many(type)}` : `the ${type}`} here`);
    const key = String(at(r, "material") ?? text), old = by.get(key), days = num(r, "lead"), gr = num(r, "receipt") ?? 0, per = num(r, "per") || 1, value = num(r, "value"), price = num(r, "price"), stock = Math.max(0, Math.floor(n));
    if (old) { old.stock += stock; return; }                                                          // the same material in a second storage location
    by.set(key, { part: type, size, fits, stock, price: price !== null ? price / per : value !== null && n > 0 ? value / n : 0, lead: days === null ? null : (days + gr * 1.4) * 24 });       // planned delivery time counts calendar days, goods receipt working days
    if (days === null) notes.push(`Row ${row}: no delivery time, one day assumed`);
    if (size === null && mine.length > 1) notes.push(`"${text}" names no size: counted for all ${mine.length} ${many(type)}, please check`);
  });
  // for every part of the plant its best material: the right size, then one on the shelf, then the fastest
  const rows: Spare[] = [], all = [...by.values()];
  for (const type of new Set(all.map((x) => x.part))) {
    const mine = comps.filter((x) => x.type === type), pick = new Map(mine.map((x) => [x, all.filter((q) => q.fits.includes(x)).sort((p, q) => Number(q.size !== null) - Number(p.size !== null) || Number(q.stock > 0) - Number(p.stock > 0) || (p.lead ?? 24) - (q.lead ?? 24))[0]])), none = mine.filter((x) => !pick.get(x));
    if (none.length) notes.push(`No ${type} for ${none.map((x) => x.name.toLowerCase()).join(", ")} in the list: nothing on the shelf`);
    for (const x of new Set(pick.values())) if (x) {
      const lead = x.lead ?? 24, fits = mine.filter((k) => pick.get(k) === x);
      rows.push({ part: type, stock: x.stock, price: Math.round(x.price * 100) / 100, leadHours: Math.round(lead), ...(x.lead ? { expressHours: Math.max(4, Math.round(lead * 0.4)), expressFee: Math.max(80, Math.round(x.price * fee)) } : {}), ...(fits.length < mine.length ? { ...(x.size ? { size: x.size } : {}), fits: fits.map((k) => k.key) } : {}) });
    }
  }
  return { kind: "stock", rows, left, notes };
}

// ------------------------------------------------------------------ orders
/** Open customer orders: VA05, a schedule line list, or any list with a number, a quantity and a date. `cutoff`: at what hour of the day they have to be ready (a list has only the date). */
export function readOrders(table: Cell[][], anchor: number, cutoff = 17, days = 14): Got<Order> {
  const { head } = kindOf(table)!, c = columnsOf(table[head]), cx = context(table), body = table.slice(head + 1), left: Left[] = [], notes: string[] = [], at = (r: Cell[], f: Field) => (c[f] === undefined ? undefined : r[c[f]!]);
  const due = readDates(body.map((r) => r[c.due!] ?? ""), cx.american), mark = decimalMark(body.flatMap((r) => (["quantity", "open", "delivered"] as Field[]).map((f) => at(r, f) ?? "")), cx.hint), num = (r: Cell[], f: Field) => readAmount(at(r, f), mark), count = new Map<string, number>(), rows: Order[] = [];
  body.forEach((r) => { const k = String(at(r, "order") ?? "").trim(); if (k) count.set(k, (count.get(k) ?? 0) + 1); });
  let late = 0;
  body.forEach((r, i) => {
    const row = head + i + 2, no = String(at(r, "order") ?? "").trim(), skip = (why: string) => { left.push({ row, why }); }; if (!no || !/\d/.test(no)) return;
    if (String(at(r, "rejected") ?? "").trim()) return skip("rejected in the ERP");
    const q = num(r, "open") ?? (num(r, "quantity") === null ? null : num(r, "quantity")! - (num(r, "delivered") ?? 0)); if (q === null) return skip("no quantity"); if (q <= 0) return skip("already delivered");
    if (due.at[i] === null) return skip("no date");
    const hour = (due.at[i]! + cutoff * 3_600_000 - anchor) / 3_600_000; if (hour > days * 24) return skip(`due in more than ${days} days`);
    if (hour <= 0) late++;
    const item = String(at(r, "item") ?? "").replace(/^0+/, "");
    rows.push({ id: count.get(no)! > 1 ? `${no}-${item || i + 1}` : no, customer: String(at(r, "customer") ?? at(r, "party") ?? "").trim() || "Customer", units: q, dueHour: Math.max(0.5, Math.round(hour * 100) / 100) });
  });
  if (late) notes.push(`${late} order${late > 1 ? "s were" : " was"} already due: counted as due now`);
  if (!due.sure) notes.push("Day and month could be swapped in this file: check one date");
  notes.push(`A list has no time of day: ready by ${cutoff}:00 assumed`);
  return { kind: "orders", rows: rows.sort((a, b) => a.dueHour - b.dueHour), left, notes };
}

// ------------------------------------------------------------------ people
/** Codes that shift plans write into a cell. German, French, English. null: not at work. */
const CODES: Record<string, [number, number] | null> = Object.fromEntries([
  ...["f", "fr", "fruh", "fs", "m", "mat", "matin", "e", "early", "morning", "am"].map((k) => [k, [360, 840]]), ...["s", "sp", "spat", "ss", "a", "apm", "apres midi", "aprem", "late", "l", "afternoon", "pm", "soir"].map((k) => [k, [840, 1320]]),
  ...["n", "ns", "nacht", "nuit", "night"].map((k) => [k, [1320, 1800]]), ...["t", "tag", "d", "day", "j", "jour", "journee"].map((k) => [k, [480, 960]]),
  ...["", "u", "url", "urlaub", "k", "krank", "x", "frei", "off", "cp", "rtt", "r", "repos", "conge", "v", "vac", "vacation", "leave", "sick", "w", "we", "0"].map((k) => [k, null]),
]);
const SKILL: [Skill, RegExp][] = [["electrical", /elektr|electr|mechatron|mecatron|automat/], ["mechanical", /mechan|mecan|schloss|mechatron|mecatron|fitter|ajust|instandh|mainten/]];
function span(c: Cell): [number, number] | null | undefined {
  const t = String(c).trim(), m = /^(\d{1,2}(?:[:.h]\d{0,2})?)\s*[-\u2013]\s*(\d{1,2}(?:[:.h]\d{0,2})?)$/.exec(t);
  if (m) { const a = readClock(m[1])!, b = readClock(m[2])!; return [a, b <= a ? b + 1440 : b]; }
  return CODES[norm(t)];
}
export type Duty = Person & { duty: [number, number][] };
/** Shift plan, one row per person and shift or one row per person and one column per day. Names stay in the browser: the pack
 *  gets "Mechanic 1". Nobody is ever marked as authorised to lock out: an export does not know it, a person has to say it. */
export function readCrew(table: Cell[][], anchor: number, o: { names?: boolean; days?: number } = {}): Got<Duty> {
  const k = kindOf(table)!, h = table[k.head], body = table.slice(k.head + 1), left: Left[] = [], notes: string[] = [], hours = (o.days ?? 14) * 24, who = new Map<string, { skill: string; duty: [number, number][] }>(), cx = context(table), c = columnsOf(h);
  const put = (name: string, skill: string, day: number, s: [number, number]) => { const p = who.get(name) ?? { skill, duty: [] }, a = (day - anchor) / 3_600_000; who.set(name, p); if (a + s[1] / 60 > 0 && a + s[0] / 60 < hours) p.duty.push([a + s[0] / 60, a + s[1] / 60]); };
  if (k.kind === "shifts") {
    const days = readDates(body.map((r) => r[c.day!] ?? ""), cx.american); if (!days.sure) notes.push("Day and month could be swapped in this file: check one date");
    body.forEach((r, i) => {
      const name = String(r[c.name ?? c.person!] ?? "").trim(), row = k.head + i + 2; if (!name) return; if (days.at[i] === null) { left.push({ row, why: "no date" }); return; }
      const a = c.from === undefined ? null : readClock(r[c.from]), b = c.to === undefined ? null : readClock(r[c.to]), s = a !== null && b !== null ? ([a, b <= a ? b + 1440 : b] as [number, number]) : span(r[c.code ?? -1] ?? "");
      if (s === undefined) { left.push({ row, why: `unknown shift "${r[c.code ?? -1] ?? ""}"` }); return; } if (s) put(name, c.skill === undefined ? "" : String(r[c.skill] ?? ""), days.at[i]!, s);
    });
  } else {
    const days = readDates(h, cx.american).at, first = days.findIndex((x) => x !== null), job = h.findIndex((t, i) => i < first && i > 0 && /qual|funk|beruf|metier|skill|group|gruppe|compet/.test(norm(t))), strange = new Set<string>();
    body.forEach((r, i) => { const name = String(r.slice(0, first).find((x) => /\p{L}{2}/u.test(String(x))) ?? "").trim(); if (!name) return; days.forEach((d, j) => { if (d === null) return; const s = span(r[j] ?? ""); if (s === undefined) { if (!strange.has(String(r[j]))) left.push({ row: k.head + i + 2, why: `unknown shift "${r[j]}"` }); strange.add(String(r[j])); } else if (s) put(name, job >= 0 ? String(r[job] ?? "") : "", d, s); }); });
  }
  const names: Record<string, number> = {}, rows: Duty[] = [];
  for (const [name, p] of who) {
    if (!p.duty.length) continue;
    const skills = SKILL.filter(([, re]) => re.test(norm(p.skill))).map(([s]) => s), label = skills.length === 2 ? "Mechatronic" : skills[0] === "electrical" ? "Electrician" : skills[0] ? "Mechanic" : "Technician", n = (names[label] = (names[label] ?? 0) + 1); if (!skills.length) notes.push(`${o.names ? name : `${label} ${n}`}: no skill in the file, mechanical assumed`);
    rows.push({ id: `${label.toLowerCase()}${n}`, name: o.names ? name : `${label} ${n}`, skills: skills.length ? skills : ["mechanical"], shift: "", authorised: false, duty: p.duty.sort((a, b) => a[0] - b[0]) });
  }
  if (!o.names) notes.push("Names stay in this browser, the plant file gets roles only");
  return { kind: k.kind, rows, left, notes };
}
/** The shift of the plant in which a person works most: for the parts of the page that show one word. */
function mainShift(p: Duty, { shifts, startsAt }: PlantPack["calendar"]): string {
  const score = shifts.map((s) => p.duty.filter(([a, b]) => { const mid = (((((a + b) / 2) * 60 + clock(startsAt)) % 1440) + 1440) % 1440, x = clock(s.from), y = clock(s.to); return x < y ? mid >= x && mid < y : mid >= x || mid < y; }).length);
  return shifts[score.indexOf(Math.max(...score))].name;
}

/** What the lists of a company say about a plant. `late`: what an order costs per hour that it is late, no list knows it. */
export interface Lists { stock?: Got<Spare>; orders?: Got<Order>; crew?: Got<Duty> }
export function readList(table: Cell[][], plant: { comps: Comp[] }, anchor: number, o: { names?: boolean } = {}): Lists | null {
  const k = kindOf(table);
  if (!k) return null;
  return k.kind === "stock" ? { stock: readStock(table, plant.comps) } : k.kind === "orders" ? { orders: readOrders(table, anchor) } : { crew: readCrew(table, anchor, o) };
}
/** The first and the last day that a list talks about, as wall clock times. */
export function daysOf(table: Cell[][]): [number, number] | null {
  const k = kindOf(table), c = k ? columnsOf(table[k.head]) : {}, cx = context(table), col = c.due ?? c.day;
  const at = !k || k.kind === "stock" ? [] : k.kind === "roster" ? readDates(table[k.head], cx.american).at : readDates(table.slice(k.head + 1).map((r) => r[col!] ?? ""), cx.american).at, days = at.filter((x): x is number => x !== null);
  return days.length ? [Math.min(...days), Math.max(...days)] : null;
}
/** Puts what was read into the pack. What no list said stays as it was. A kind of part that is not in the stock list keeps its
 *  assumption, a size that is missing in it has nothing on the shelf. */
export function merge(pack: PlantPack, got: Lists, late = 0): PlantPack {
  const said = [got.stock && "spares", got.orders && "orders", got.crew && "people"].filter(Boolean), mine = got.stock?.rows ?? [], whole = new Set(mine.filter((x) => !x.fits).map((x) => x.part)), part = new Set(mine.filter((x) => x.fits).map((x) => x.part));
  return {
    ...pack,
    ...(mine.length ? { spares: [...mine, ...pack.spares.filter((x) => !x.fits && !whole.has(x.part)).map((x) => (part.has(x.part) ? { ...x, stock: 0 } : x))] } : {}),
    ...(got.orders?.rows.length ? { orders: got.orders.rows.map((o) => ({ ...o, latePerHour: o.latePerHour ?? late })) } : {}),
    ...(got.crew?.rows.length ? { crew: got.crew.rows.map((p) => ({ ...p, shift: mainShift(p, pack.calendar) })) } : {}),
    ...(said.length ? { about: `${(pack.about ?? "").replace(/ From the lists of the company: .*$/, "")} From the lists of the company: ${said.join(", ")}.`.trim() } : {}),
  };
}
