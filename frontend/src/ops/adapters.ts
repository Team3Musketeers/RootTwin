// From the list a company already has to a plant that runs. A tag export of a PLC, SCADA or historian (CSV in any of the
// usual shapes, or JSON) is read word by word: which station, which standard component, which measure, which unit. What the
// list does not say is filled with what is usual for such a machine, and marked as a guess until a person confirms it.
// Nothing here is a black box: every guess carries its reason, and the page lets people change it.
import { LIBRARY, MEASURE, type Measure, type PartType } from "./library";
import type { DriveSpec, MachineKind, Plant, PlantPack, SignalSpec } from "./pack";

// ------------------------------------------------------------------ files
/** Lower case, no accents, German umlauts and their two-letter spelling alike. */
export const plainWord = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ß/g, "ss").replace(/([aou])e(?=[bcdfghjklmnpqrstvwxz])/g, "$1");
export function readCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, ""), head = body.slice(0, body.search(/\r?\n|$/)), sep = [";", "\t", ",", "|"].map((c) => [c, head.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [[]]; let cell = "", quoted = false;
  const end = () => { rows[rows.length - 1].push(cell.trim()); cell = ""; };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) { if (ch === '"' && body[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"' && !cell.trim()) { quoted = true; cell = ""; } else if (ch === sep) end(); else if (ch === "\n") { end(); rows.push([]); } else if (ch !== "\r") cell += ch;
  }
  end();
  return rows.filter((r) => r.some((c) => c) && !r[0].startsWith("#"));
}
/** 1.234,5 and 1,234.5 and 12,5 */
export function readNumber(s: string): number | null {
  const t = s.replace(/[^\d.,eE+-]/g, ""), comma = t.lastIndexOf(","), dot = t.lastIndexOf("."), n = Number(comma > dot ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, ""));
  return t && Number.isFinite(n) ? n : null;
}
export interface Tag { tag: string; text: string; unit: string; normal: number | null }
const COLUMN: [keyof Tag, RegExp][] = [
  ["unit", /^(eng(ineering)? ?units?|eu|units?|unites?|einheit(en)?|uom)$/], ["normal", /(normal|nominal|typical|nennwert|usual|average|mittel|moyenne|valeur|current value|value|wert)/],
  ["text", /(desc|comment|kommentar|libelle|designation|beschreib|bedeutung|remark|bemerk)/], ["tag", /(tag|name|symbol|variable|repere|signal|node|item|point|^id$|bezeichn)/],
];
/** The rows of a table, whatever its columns are called. */
export function readTags(table: string[][]): Tag[] {
  if (!table.length) return [];
  const head = table[0].map((c) => plainWord(c).replace(/[_-]/g, " ").trim()), col: Partial<Record<keyof Tag, number>> = {};
  for (const [key, re] of COLUMN) { const i = head.findIndex((h, k) => re.test(h) && !Object.values(col).includes(k)); if (i >= 0) col[key] = i; }
  const titled = col.tag !== undefined, rows = titled ? table.slice(1) : table;
  if (!titled) { col.tag = 0; col.text = 1; col.unit = 2; col.normal = 3; }
  const at = (r: string[], k: keyof Tag) => (col[k] === undefined ? "" : r[col[k]!] ?? "");
  return rows.map((r) => ({ tag: at(r, "tag"), text: at(r, "text"), unit: at(r, "unit"), normal: readNumber(at(r, "normal")) })).filter((t) => t.tag);
}
/** A file or a pasted text: a finished plant pack, or a table (a list of tags, or readings: see recorded.ts). */
export function open(text: string): { pack: unknown } | { tags: Tag[]; table: string[][] } {
  const t = text.trim();
  if (/^[[{]/.test(t)) {
    const json = JSON.parse(t) as unknown;
    if (json && typeof json === "object" && !Array.isArray(json) && "stations" in json) return { pack: json };
    const list = (Array.isArray(json) ? json : Object.values(json as object).find(Array.isArray) ?? []) as Record<string, unknown>[], keys = [...new Set(list.flatMap((r) => Object.keys(r)))];
    const table = [keys, ...list.map((r) => keys.map((k) => String(r[k] ?? "")))];
    return { tags: readTags(table), table };
  }
  const table = readCsv(text);
  return { tags: readTags(table), table };
}

// ------------------------------------------------------------------ words: English, French, German, and the ISA-5.1 letters
type Words = string[];                                    // five letters or more: anywhere in a word (Spindellager); shorter, or with $: only as a whole word
const MEASURES: [Measure, Words][] = [
  ["flow", ["flow", "debit", "durchfluss", "volumenstrom", "forderstrom"]], ["vibration", ["vibra", "vib", "schwing", "accelero", "beschleun"]],
  ["temperature", ["temperat", "temp", "tmp", "chaleur"]], ["current", ["current", "courant", "strom", "stromaufnahme", "intensite", "amps", "amp", "cur"]],
  ["pressure", ["pressure", "pression", "druck", "dp"]], ["particles", ["particle", "partikel", "particul", "reinheit", "proprete"]], ["cycle", ["cycle", "zyklus", "takt", "taktzeit", "cyc"]],
];
const PARTS: [PartType, Words][] = [
  ["screw", ["ballscrew", "ball screw", "vis a bille", "kugelgewinde", "kugelrollspindel"]], ["gearbox", ["gearbox", "getriebe", "reducteur", "reducer", "gbx", "gear"]],
  ["bearing", ["bearing", "brg", "palier", "roulement", "lager"]], ["coupling", ["coupling", "accouplement", "kupplung", "cpl"]], ["belt", ["belt", "courroie", "riemen"]],
  ["seal", ["seal", "garniture", "dichtung", "joint"]], ["cylinder", ["cylinder", "verin", "zylinder", "cyl"]], ["valve", ["valve", "vanne", "ventil", "distributeur", "electrovanne", "vlv"]],
  ["filter", ["filter", "filtre", "flt"]], ["pump", ["pump", "pumpe", "pompe", "pmp"]], ["shaft", ["shaft", "arbre", "welle"]], ["motor", ["motor", "moteur", "antrieb", "mtr", "mot"]],
  ["fan", ["fan", "ventilator", "ventilateur", "lufter", "geblase", "blower", "soufflante"]], ["brake", ["brake", "brems", "frein"]],
  // a French "chaine" is also a whole production line, "flexible" also a kind of coupling, "Schlauchbeutel" a bag: only the words that leave no doubt
  ["chain", ["chain$", "chains$", "chaine a rouleaux", "chaine de transmission", "chaine d entrainement", "kette$", "kettentrieb", "rollenkette", "antriebskette", "transportkette", "forderkette", "hubkette"]],
  ["gripper", ["gripper", "greifer", "prehenseur", "pince de prehension"]], ["heater", ["heater", "heating element", "heizung", "heizelement", "heizregister", "heizstab", "heizpatrone", "heizkorper", "thermoplongeur", "resistance chauff", "element chauff"]],
  ["hose", ["hose", "hoses$", "schlauch$", "schlauchleitung", "hydraulikschlauch", "pneumatikschlauch", "druckschlauch", "luftschlauch", "olschlauch", "flexible hydraul", "flexible pneumat", "tuyau flexible", "tuyau souple"]],
  // "cooler" alone is a machine here (a cooling tunnel), "guide rail" is what leads bottles along a conveyor
  ["guide", ["linear guide", "linear rail", "profile rail guide", "linearfuhrung", "schienenfuhrung", "profilschiene", "fuhrungswagen", "laufwagen", "guidage lineaire", "rail de guidage", "patin a billes"]], ["cooler", ["oil cooler", "aftercooler", "intercooler", "heat exchanger", "olkuhler", "wasserkuhler", "ruckkuhler", "plattenkuhler", "warmetauscher", "warmeubertrager", "echangeur", "refroidisseur d huile", "aerorefrigerant"]],
];
const MACHINES: [MachineKind, Words][] = [
  ["pumpset", ["homogen", "compressor", "compresseur", "kompressor", "ventilat", "geblase", "blower", "pump station", "pumpwerk", "booster", "surpress"]],
  ["press", ["press$", "presse$", "stamping", "stanz", "emboutis", "umform", "forge", "extrud"]], ["robot", ["robot", "weld", "soudure", "soudage", "schweiss", "manipul"]],
  ["mill", ["cnc", "mill", "machining", "fras", "usinage", "lathe", "drehmasch", "grind", "schleif", "rectif", "saw", "sagewerk", "spindle", "spindel"]],
  ["packer", ["pack", "packer", "packaging", "emball", "verpack", "palett", "pallet", "encaiss", "carton", "wrapp"]],
  ["tank", ["tank", "cuve", "behalter", "silo", "pasteur", "reactor", "kessel", "boiler", "separat", "ecremeuse"]],
  ["carousel", ["filler", "filling", "soutir", "remplis", "abfull", "fuller", "capper", "visseuse", "bouchon", "verschliess", "rinser", "rinceuse", "mixer", "petrin", "kneter", "malax", "blender", "divider", "diviseu"]],
  ["conveyor", ["convey", "convoy", "forderband", "forder", "transport", "label", "etiquet", "etikett", "oven", "ofen", "cooler", "cooling", "kuhl", "refroid", "slicer", "trancheu"]],
];
const NOT_WEAR: [Words, string][] = [
  [["count", "counter", "compteur", "zahler", "stuckzahl", "total", "pieces", "quantite"], "Counts products, not wear"],
  [["status", "state", "zustand", "etat", "running", "run", "marche", "betrieb", "ready", "bereit", "mode", "auto"], "Says on or off, not how worn"],
  [["door", "porte", "schutztur", "tur", "guard", "estop", "notaus", "arret", "safety", "sicherheit"], "Belongs to the safety circuit: the agents never touch it"],
  [["alarm", "fault", "defaut", "storung", "warn"], "An alarm that already exists comes too late to learn from"],
  [["speed", "vitesse", "drehzahl", "geschwind", "rpm"], "Speed is a condition, not a symptom: used to compare like with like"],
  [["level", "niveau", "fullstand"], "Fill level follows the product, not the wear"], [["setpoint", "consigne", "sollwert", "sp"], "A setpoint is what should be, not what is"],
];
/** What a unit says about the measure, and how it becomes the unit of the library: value * scale + offset. */
const UNITS: Record<string, { m: Measure; to: string; scale?: number; offset?: number }> = {
  "mm/s": { m: "vibration", to: "mm/s" }, "in/s": { m: "vibration", to: "mm/s", scale: 25.4 }, ips: { m: "vibration", to: "mm/s", scale: 25.4 }, "m/s2": { m: "vibration", to: "m/s2" }, g: { m: "vibration", to: "g" },
  c: { m: "temperature", to: "°C" }, f: { m: "temperature", to: "°C", scale: 5 / 9, offset: -160 / 9 }, k: { m: "temperature", to: "°C", offset: -273.15 },
  a: { m: "current", to: "A" }, amp: { m: "current", to: "A" }, amps: { m: "current", to: "A" }, ma: { m: "current", to: "A", scale: 0.001 },
  bar: { m: "pressure", to: "bar" }, mbar: { m: "pressure", to: "bar", scale: 0.001 }, kpa: { m: "pressure", to: "bar", scale: 0.01 }, mpa: { m: "pressure", to: "bar", scale: 10 }, psi: { m: "pressure", to: "bar", scale: 0.0689476 },
  "m3/h": { m: "flow", to: "m3/h" }, "l/min": { m: "flow", to: "m3/h", scale: 0.06 }, "l/s": { m: "flow", to: "m3/h", scale: 3.6 }, "l/h": { m: "flow", to: "m3/h", scale: 0.001 }, gpm: { m: "flow", to: "m3/h", scale: 0.2271247 },
  s: { m: "cycle", to: "s" }, sec: { m: "cycle", to: "s" }, ms: { m: "cycle", to: "s", scale: 0.001 }, ppm: { m: "particles", to: "ppm" },
};
const unitOf = (u: string) => UNITS[plainWord(u).replace(/[°\s]|deg(ree)?s?|grad/g, "").replace("³", "3").replace("²", "2").replace("m^", "m")];
const ISA: Record<string, Measure> = { P: "pressure", T: "temperature", F: "flow", V: "vibration", I: "current" };       // first letter of PT-201, TT-202, PDT-203...
const isa = (tag: string) => /^(?:[A-Z0-9]+[-_.])?([PTFVI])D?[TIEYR][A-Z]?[-_ ]?(\d{2,5})[A-Z]?$/.exec(tag);

/** A press brake bends sheet metal: a machine, no brake. */
const bends = (s: string) => s.replace(/(press)[ _-]?brake/gi, "$1");
const split = (s: string) => plainWord(bends(s).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")).replace(/[^a-z0-9]+/g, " ").replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2").trim();
const at = (text: string, w: string) => (w.endsWith("$") || (w.length < 5 && !w.includes(" ")) ? ` ${text} `.indexOf(` ${w.replace("$", "")} `) : ` ${text}`.indexOf(w)), has = (text: string, words: Words) => words.find((w) => at(text, w) >= 0);
/** The part a phrase is about. English and German put it last (pump seal, Motorlager), French puts it first (palier de pompe). */
/** In a list of materials the thing comes first, its size and its place after it: "Rillenkugellager 6310", "Pump seal 40 mm", "Joint de
 *  pompe". So the first run of part words decides, in it the last word (German, English) or the first one (French). */
export function partOf(text: string): PartType | null {
  const t = split(text), all = PARTS.flatMap(([is, words]) => words.map((word) => ({ is, word, at: at(t, word) }))).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at || b.word.length - a.word.length);
  if (!all.length || /\b(roulement|palier|joint|garniture|courroie|moteur|pompe|verin|vanne|filtre|reducteur|accouplement|arbre|electrovanne|distributeur|ventilateur|soufflante|frein|chaine|prehenseur|pince de|thermoplongeur|resistance chauff|flexible hydraul|flexible pneumat|tuyau|guidage|rail de guidage|patin a billes|echangeur|refroidisseur|aerorefrigerant)/.test(t)) return all[0]?.is ?? null;
  let last = all[0];
  for (const x of all) if (x.at <= last.at + last.word.length + 1 && x.at >= last.at) last = x.at > last.at ? x : last;           // the next word, or the next part of the same German word
  return last.is;
}
function partIn(text: string, first: boolean) {
  const all = PARTS.flatMap(([is, words]) => words.map((word) => ({ is, word, at: at(text, word) }))).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at || b.word.length - a.word.length);
  if (!all.length) return null;
  const end = first ? all[0].at : all[all.length - 1].at;
  return all.find((x) => x.at === end)!;
}
const FRENCH = ["debit", "pression", "courant", "moteur", "palier", "roulement", "verin", "vanne", "courroie", "pompe", "reducteur"], SMALL = /^(de|du|des|la|le|les|au|aux|and|the|for|von|der|die|das|und|an|am|im|en|sur|pour)$/;
const find = <T,>(text: string, dict: [T, Words][]): { is: T; word: string } | null => { for (const [is, words] of dict) { const word = has(text, words); if (word) return { is, word }; } return null; };

// ------------------------------------------------------------------ guesses
export interface Match { tag: Tag; use: boolean; station: string; part: string | null; measure: Measure | null; scale?: number; offset?: number; unit: string; sure: "sure" | "check" | "no"; why: string }
export interface DraftPart { id: string; type: PartType; from: "named" | "usual"; use: boolean }
export interface DraftStation { id: string; name: string; machine: MachineKind; parts: DraftPart[]; guessed: boolean }
export interface Draft { stations: DraftStation[]; matches: Match[]; cycleSec: number | null }          // cycleSec: the beat of the line, when the list knows it

/** What such a machine nearly always has inside, when the list does not say so. */
const USUAL: Record<MachineKind, PartType[]> = {
  press: ["motor", "coupling", "gearbox", "bearing", "cylinder"], mill: ["motor", "belt", "bearing", "screw", "filter"], carousel: ["motor", "gearbox", "bearing", "seal"], conveyor: ["motor", "gearbox", "belt", "bearing"],
  tank: ["pump", "valve", "filter"], pumpset: ["motor", "coupling", "bearing", "seal", "pump"], robot: ["motor", "gearbox", "cylinder", "valve"], packer: ["motor", "belt", "cylinder", "valve"],
};
const ORDER: PartType[] = ["motor", "brake", "coupling", "belt", "chain", "gearbox", "shaft", "bearing", "seal", "pump", "fan", "cylinder", "hose", "valve", "filter", "cooler", "screw", "guide", "gripper", "heater"];      // along the drive, then what stands beside it
export const KINDS = Object.keys(USUAL) as MachineKind[];
const title = (s: string) => { const t = s.replace(/[_-]+/g, " ").replace(/([a-zà-ÿ])(\d)/gi, "$1 $2").trim(); return t.charAt(0).toUpperCase() + (t === t.toUpperCase() && t.length > 3 ? t.slice(1).toLowerCase() : t.slice(1)); };
const safe = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 24) || "X";

/** Which part of a tag name says where it is: the first place in the name that has a few different values, all of them
 *  machines rather than measures. ISA loop numbers are grouped by their hundreds. */
function stationKeys(tags: Tag[]): string[] {
  const loops = tags.map((t) => isa(t.tag));
  if (loops.filter(Boolean).length > tags.length * 0.6) return tags.map((t, i) => { const n = Number((loops[i]?.[2] ?? /\d{2,5}/.exec(t.tag)?.[0]) || 0); return String(n >= 100 ? Math.floor(n / 100) * 100 : Math.floor(n / 10) * 10); });
  const parts = tags.map((t) => t.tag.split(/[._/\\\-:\s|]+/).filter(Boolean));
  for (let p = 0; p < 4; p++) {
    const here = parts.map((x) => x[p] ?? ""), values = [...new Set(here.filter(Boolean))], words = values.filter((v) => find(split(v), MEASURES) || find(split(v), PARTS) && !find(split(v), MACHINES));
    if (values.length >= 2 && values.length <= 14 && words.length < values.length / 2) return here.map((v) => v || values[0]);
  }
  return tags.map(() => "Line");
}

export function propose(tags: Tag[]): Draft {
  const french = tags.filter((t) => has(split(`${t.tag} ${t.text}`), FRENCH)).length > tags.length * 0.3;
  const keys = stationKeys(tags), order = [...new Set(keys)].slice(0, 12), stations: DraftStation[] = [], matches: Match[] = [];
  for (const key of order) {
    const mine = tags.filter((_, i) => keys[i] === key), said = mine.map((t) => split(t.text)).join(" "), numeric = /^\d+$/.test(key), kind = find(split(key), MACHINES) ?? find(said, MACHINES);
    // a numbered area gets the name of the machine that its descriptions talk about, or of the word they share
    const words = numeric ? mine.flatMap((t) => [...new Set(t.text.split(/[\s,;:()/]+/))]) : [], own = words.filter((w) => w.length > 3 && !SMALL.test(w.toLowerCase()) && !find(split(w), MEASURES) && !find(split(w), PARTS)), often = own.map((w) => [w, own.filter((x) => x === w).length] as const).sort((a, b) => b[1] - a[1])[0];
    const word = kind ? words.find((w) => has(split(w), [kind.word])) : often?.[1] > 1 ? often[0] : null, pumps = mine.filter((t) => has(split(`${t.tag} ${t.text}`), ["pump", "pompe"])).length;
    stations.push({ id: safe(numeric ? `A${key}` : key), name: word ? title(word) : numeric ? `Area ${key}` : title(key), machine: kind?.is ?? (pumps * 2 > mine.length ? "pumpset" : "conveyor"), parts: [], guessed: !kind });
  }
  tags.forEach((t, i) => {
    const s = stations[order.indexOf(keys[i])] ?? stations[0], key = keys[i], name = split(bends(t.tag).replace(key, " ")), text = split(t.text), both = `${name} ${text}`, u = unitOf(t.unit), code = isa(t.tag);
    const m = find(name, MEASURES) ?? find(text, MEASURES), measure = u?.m ?? m?.is ?? (code ? ISA[code[1]] : null), p = partIn(name, false) ?? partIn(text.replace(split(s.name), " "), french), rate = /\/(min|h|hour|std)$/i.test(t.unit) && !u;
    const other = NOT_WEAR.find(([w], k) => has(!u && !m && !code ? both : name, w) && (k !== 1 || (!u && !m)));
    if (!measure || other || rate) { matches.push({ tag: t, use: false, station: s.id, part: null, measure: null, unit: t.unit, sure: "no", why: other?.[1] ?? (rate ? "A rate. The controller can time each cycle instead" : null) ?? "No measure recognised. Choose one if it follows wear" }); return; }
    let part: string | null = null;
    if (p && measure !== "cycle") {
      const n = new RegExp(`${p.word} ?(\\d)(?!\\d)`).exec(name)?.[1], id = p.is + (n && n !== "1" ? n : "");
      if (!s.parts.some((x) => x.id === id)) s.parts.push({ id, type: p.is, from: "named", use: true });
      part = id;
    }
    const clash = !!u && !!m && u.m !== m.is, sure = clash || (!part && measure !== "cycle") ? "check" : "sure";
    matches.push({ tag: t, use: true, station: s.id, part, measure, scale: u?.scale, offset: u?.offset, unit: u?.to ?? t.unit, sure,
      why: clash ? `The unit says ${MEASURE[u!.m].name.toLowerCase()}, the name says ${MEASURE[m!.is].name.toLowerCase()}` : !part && measure !== "cycle" ? "No part named: counted for the whole station" : [p && measure !== "cycle" ? `"${p.word}"` : "", m ? `"${m.word}"` : code ? `letter ${code[1]}` : "", u ? `unit ${t.unit}` : ""].filter(Boolean).join(", ") });
  });
  for (const s of stations) {
    for (const type of USUAL[s.machine]) if (!s.parts.some((p) => p.type === type) && (s.parts.length < 3 || type === "motor")) s.parts.push({ id: type, type, from: "usual", use: true });
    s.parts.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  }
  const beat = matches.filter((m) => m.measure === "cycle" && m.tag.normal).map((m) => m.tag.normal! * (m.scale ?? 1)).sort((a, b) => a - b);
  return { stations, matches, cycleSec: beat.length ? beat[Math.floor(beat.length / 2)] : null };
}
/** Another kind of machine was chosen: other parts are usual then. Parts that the list names stay. */
export function retool(s: DraftStation, machine: MachineKind): DraftStation {
  const parts = s.parts.filter((p) => p.from === "named");
  for (const type of USUAL[machine]) if (!parts.some((p) => p.type === type) && (parts.length < 3 || type === "motor")) parts.push({ id: type, type, from: "usual", use: true });
  return { ...s, machine, guessed: false, parts: parts.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type)) };
}

// ------------------------------------------------------------------ the pack
/** What no tag list can say. Defaults are assumptions and are marked as such in the pack (`illustrative`). */
export interface Facts { name: string; sector: string; product: string; currency: string; marginPerUnit: number; labourPerHour: number; cycleSec: number; shifts: 1 | 2 | 3; people: number; leadHours: number }
export const FACTS: Facts = { name: "My plant", sector: "Manufacturing", product: "unit", currency: "EUR", marginPerUnit: 40, labourPerHour: 50, cycleSec: 30, shifts: 3, people: 1, leadHours: 20 };
const PRICE: Record<PartType, number> = { motor: 1400, coupling: 160, gearbox: 3200, belt: 45, shaft: 900, bearing: 220, pump: 1100, seal: 150, cylinder: 380, valve: 210, filter: 40, screw: 2600, fan: 680, chain: 240, brake: 420, gripper: 640, heater: 260, hose: 70, guide: 540, cooler: 610 }, CHEAP: PartType[] = ["belt", "filter", "seal", "valve", "hose"];
const SHIFTS = [["Morning", "06:00", "14:00"], ["Afternoon", "14:00", "22:00"], ["Night", "22:00", "06:00"]];

export function toPack(d: Draft, f: Facts, source: string): PlantPack {
  const used = d.matches.filter((m) => m.use && m.measure), stations = d.stations.filter((s) => s.parts.some((p) => p.use)), ids = new Set(stations.map((s) => s.id)), shifts = SHIFTS.slice(0, f.shifts), perHour = 3600 / f.cycleSec;
  const value = (m: Match) => (m.tag.normal === null || !m.tag.normal ? null : m.tag.normal * (m.scale ?? 1) + (m.offset ?? 0)), r = (x: number) => Number(x.toPrecision(4));
  const signals: SignalSpec[] = used.filter((m) => ids.has(m.station)).map((m) => {
    const s = stations.find((x) => x.id === m.station)!, part = m.part && s.parts.some((p) => p.id === m.part && p.use) ? m.part : null, v = value(m);
    return { tag: m.tag.tag, on: part ? `${s.id}.${part}` : s.id, measures: m.measure!, unit: m.unit || MEASURE[m.measure!].unit, ...(v !== null && v > 0 ? { normal: r(v) } : {}), ...(m.scale ? { scale: Number(m.scale.toPrecision(7)) } : {}), ...(m.offset ? { offset: Number(m.offset.toPrecision(7)) } : {}) };
  });
  const types = [...new Set(stations.flatMap((s) => s.parts.filter((p) => p.use).map((p) => p.type)))], day = perHour * f.shifts * 7.2, night = f.shifts === 3;
  return {
    schema: "roottwin/plant@1", id: safe(f.name).toLowerCase(), name: f.name, sector: f.sector, illustrative: true, product: f.product,
    about: `Built from ${source}: ${used.length} of ${d.matches.length} tags used. Prices, people, spares and orders are assumptions until the company fills them in.`,
    money: { currency: f.currency, marginPerUnit: f.marginPerUnit, labourPerHour: f.labourPerHour, callOut: f.labourPerHour * 3 },
    calendar: { startsAt: "06:00", shifts: shifts.map(([name, from, to]) => ({ name, from, to })), stops: [{ name: "Break", at: "10:00", minutes: 20 }, { name: "Changeover", at: "14:00", minutes: 45 }, ...(f.shifts > 1 ? [{ name: "Break", at: "18:00", minutes: 20 }] : []), night ? { name: "Night service", at: "02:00", minutes: 90 } : { name: "Night, closed", at: f.shifts === 1 ? "14:45" : "22:00", minutes: f.shifts === 1 ? 720 : 480 }] },
    stations: stations.map((s, i) => { const c = used.find((m) => m.station === s.id && m.measure === "cycle"), own = c ? value(c) : null; return { id: s.id, name: s.name, cycleSec: own && own > 0 ? r(own) : f.cycleSec, buffer: i === stations.length - 1 ? 0 : Math.max(2, Math.round((8 * 60) / f.cycleSec)), machine: s.machine, drive: s.parts.filter((p) => p.use).map((p): DriveSpec => ({ id: p.id, type: p.type })) }; }),
    signals,
    crew: shifts.flatMap(([name], i) => Array.from({ length: f.people }, (_, k) => ({ id: `${name.toLowerCase()}${k + 1}`, name: `${name} ${["mechanic", "electrician", "helper"][k % 3]}`, skills: k % 3 === 1 ? ["electrical" as const] : f.people === 1 ? ["mechanical" as const, "electrical" as const] : ["mechanical" as const], shift: SHIFTS[i][0], authorised: k < 2 }))),
    spares: types.map((part) => ({ part, stock: CHEAP.includes(part) ? 1 : 0, price: PRICE[part], leadHours: f.leadHours, expressHours: Math.max(3, Math.round(f.leadHours * 0.4)), expressFee: Math.max(80, Math.round(PRICE[part] * 0.3)) })),
    orders: [1, 2, 3].map((n) => ({ id: `ORDER-${n}`, customer: `Customer ${n}`, units: Math.max(1, Math.round(day * 0.82)), dueHour: 20 * n + 2 * (n - 1), latePerHour: Math.round(f.marginPerUnit * perHour * 0.2) })),
  };
}

// ------------------------------------------------------------------ what is worth measuring next
/** How far a measure moves above its own noise when such a part fails, each failure as often as it comes. */
export const shows = (type: PartType, m: Measure) => LIBRARY[type].modes.reduce((a, x) => a + x.share * Math.min(20, Math.abs(x.gain[m] ?? 0) / MEASURE[m].noise), 0);
/** The one extra sensor that would help the agents most: how often such a part fails, times what a breakdown costs there,
 *  times how well this measure shows it, for parts that nobody can see well today. */
export function nextSensor(plant: Plant): { comp: number; measure: Measure } | null {
  let best: { comp: number; measure: Measure; worth: number } | null = null;
  for (const c of plant.comps) {
    if (c.coverage === "direct") continue;
    for (const m of ["vibration", "temperature", "current", "pressure", "flow"] as Measure[]) {
      const clear = shows(c.type, m), worth = LIBRARY[c.type].rate * LIBRARY[c.type].modes.reduce((a, x) => a + x.share * x.minutes, 0) * clear * (c.coverage === "rounds" ? 1 : 0.5);
      if (clear > 4 && (!best || worth > best.worth)) best = { comp: c.index, measure: m, worth };
    }
  }
  return best;
}
