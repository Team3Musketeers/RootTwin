// Turns an English sentence of the page into another language. The page itself stays English: sentences are looked up as a whole, then
// against patterns with holes ("{} left its normal at {}"), and what stands in a hole is translated the same way.
export type Form = "le" | "Le" | "du" | "au" | "un" | "de" | "low";
interface Name { text: string; gender: "" | "m" | "f" | "mp" | "fp" }
interface Pattern { one: RegExp; any: RegExp; key: string; out: string; weight: number }

const NB = "\u00a0", NARROW = "\u202f", CUT = "\u0001";
const lower = (s: string) => (/^[A-ZÀ-Þ][a-zà-ÿ'’]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s), upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const silent = (s: string) => /^[aeiouyàâäéèêëîïôöùûüh]/i.test(s);
/** "presse" as "la presse", "de la presse", "à la presse"... */
export function article(n: Name, form: Form): string {
  const w = lower(n.text), many = n.gender.endsWith("p"), f = n.gender[0] === "f", cut = silent(w) && !many;
  if (!n.gender) return w;
  if (form === "le" || form === "Le") { const s = (many ? "les " : cut ? "l'" : f ? "la " : "le ") + w; return form === "Le" ? upper(s) : s; }
  if (form === "du") return (many ? "des " : cut ? "de l'" : f ? "de la " : "du ") + w;
  if (form === "au") return (many ? "aux " : cut ? "à l'" : f ? "à la " : "au ") + w;
  if (form === "un") return (many ? "des " : f ? "une " : "un ") + w;
  return (silent(w) ? "d'" : "de ") + w;
}
/** Numbers and signs as French prints them. */
export const typeset = (s: string) => s
  .replace(/€(\d+(?:,\d{3})*(?:\.\d+)?)/g, `$1${NB}€`).replace(/(\d),(?=\d{3}\b)/g, `$1${NARROW}`).replace(/(?<!\d\.\d*)(\d)\.(?=\d)(?!\d+\.\d)/g, "$1,")          // 2.46, not 192.168.1.20
  .replace(/ ([:;?!%€»])/g, `${NB}$1`).replace(/« /g, `«${NB}`);

const BOX = "\\((?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*\\)", SENTENCE = /(?<=[.?!]) (?=[A-Z0-9"])/;
/** Somebody's name, or what a plant calls its own things ("Jean Dupont", "Amal B.", "Presse 1"): it stands in the sentence as it is. */
const NAME = /^\p{Lu}[\p{L}\p{N}_.'’-]*(?: [\p{Lu}\p{N}][\p{L}\p{N}_.'’-]*)*$/u;
/** What may stand in a hole: brackets always whole; `one`: no more than a part of one sentence. {#} begins with a digit. */
const hole = (one: boolean, digit: boolean) => `(${digit ? "(?=\\d)" : ""}(?:${one ? '(?![.?!] [A-Z0-9"])' : ""}[^()]|${BOX})+?)`;
/** Cuts at `sep`, but not inside brackets. */
function cut(s: string, sep: string): string[] {
  const out: string[] = []; let deep = 0, from = 0;
  for (let i = 0; i < s.length; i++) { if (s[i] === "(") deep++; else if (s[i] === ")") deep--; else if (!deep && s.startsWith(sep, i)) { out.push(s.slice(from, i)); from = i + sep.length; i = from - 1; } }
  return [...out, s.slice(from)];
}

export class Translator {
  private words = new Map<string, Name>(); private patterns: Pattern[] = []; private known = new Map<string, string>();
  /** English texts without a translation, for the people who write them. */
  readonly missing = new Set<string>();
  constructor(source: string) {
    for (const line of source.split("\n")) {
      const at = line.indexOf(" => "); if (at < 0 || line.startsWith("#")) continue;
      const en = line.slice(0, at).trim(), m = /^(?:\((mp|fp|m|f)\) )?(.*)$/.exec(line.slice(at + 4).trim())!, name: Name = { gender: (m[1] ?? "") as Name["gender"], text: m[2] };
      if (!/\{#?\}/.test(en)) { if (!this.words.has(en)) this.words.set(en, name); continue; }
      const parts = en.split(/(\{#?\})/), fixed = parts.filter((_, i) => i % 2 === 0), key = fixed.reduce((a, b) => (b.length > a.length ? b : a), "").trim();
      const re = (one: boolean) => new RegExp(`^${parts.map((p, i) => (i % 2 ? hole(one, p === "{#}") : p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`);
      this.patterns.push({ one: re(true), any: re(false), key, out: name.text, weight: fixed.join("").replace(/\s/g, "").length });
    }
    this.patterns.sort((a, b) => b.weight - a.weight);          // the most particular sentence first
  }
  private name(s: string): Name | null {
    const hit = this.words.get(s); if (hit) return hit;
    const big = upper(s); if (big !== s) { const h = this.words.get(big); if (h) return { ...h, text: lower(h.text) }; }
    const small = lower(s); if (small !== s) { const h = this.words.get(small); if (h) return { ...h, text: upper(h.text) }; }
    return null;
  }
  /** A name and what follows it in the same hole: a full stop, or a clause (", while the machine runs."). In French that goes to the end. */
  private named(raw: string, deep: number): [Name, string] | null {
    const w = this.name(raw), dot = w ? null : raw.endsWith(".") ? this.name(raw.slice(0, -1)) : null; if (w) return [w, ""]; if (dot) return [dot, "."];
    const i = raw.indexOf(", "), n = i > 0 ? this.name(raw.slice(0, i)) : null, t = n && this.fill(CUT + raw.slice(i), deep + 1, "one");
    return n && t?.startsWith(CUT) ? [n, t.slice(1)] : null;
  }
  private fill(s: string, deep: number, how: "one" | "any"): string | null {
    for (const p of this.patterns) {
      if (p.key && !s.includes(p.key)) continue;
      const m = p[how].exec(s); if (!m) continue;
      let lost = false, stop = ""; const raws: string[] = [];
      const out = p.out.replace(/\{(\d)(?::(\w+))?\}/g, (_, n: string, form?: Form) => {
        const raw = m[+n]; if (form && form !== "low") { const w = this.named(raw, deep); if (w) { stop ||= w[1]; return article(w[0], form); } }
        const t = this.find(raw, deep + 1); if (t === null && !NAME.test(raw)) { raws.push(raw); if (p.weight < 9) lost = true; }
        return form === "low" ? lower(t ?? raw) : t ?? raw;
      });
      if (!lost) { raws.forEach((x) => this.missing.add(x)); return stop === "." && /[.?!]$/.test(out) ? out : out + stop; }             // a thin pattern ("{} to {}") does not count when its holes stay English
    }
    return null;
  }
  private whole(s: string, deep: number) { return this.name(s)?.text ?? this.fill(s, deep, "one"); }
  /** null: nobody has translated this. A text without words needs no translation. */
  private find(s: string, deep = 0): string | null {
    if (!/[A-Za-z]{2}/.test(s) || /^(https?:\/\/\S+|"[^"]+")$/.test(s) || /^[\w-]+[_/.][\w/.-]*\w$/.test(s) || /^[\d\s.,:%+−-]*(min|h|s|ms|Hz|kHz|rpm|mm|mm\/s|kW|A|mA|V|bar|mbar|kPa|MPa|psi|°C|°F|dB|ppm|gpm|EUR)$/.test(s) || /^\d+ h \d+ min$/.test(s)) return s;
    const hit = this.whole(s, deep); if (hit !== null) return hit;
    if (deep > 7) return null;
    const said = s.split(SENTENCE);
    if (said.length > 1) {                                       // as many sentences at once as one entry has, then the rest
      const out: string[] = []; let lost = 0;
      for (let i = 0; i < said.length;) {
        let n = said.length - i, t: string | null = null;
        for (; n > 0 && t === null; n--) { const x = said.slice(i, i + n).join(" "); t = n > 1 ? this.whole(x, deep + 1) : this.find(x, deep + 1); if (t !== null) break; }
        if (t === null) { lost++; if (!deep) this.missing.add(said[i]); out.push(said[i]); i++; } else { out.push(t); i += n; }
      }
      if (!lost || (!deep && lost < said.length)) return out.join(" ");
    }
    const loose = this.fill(s, deep, "any"); if (loose !== null) return loose;
    if (s.endsWith(":")) { const t = this.find(s.slice(0, -1), deep + 1); if (t) return `${t} :`; }
    if (said.length === 1) { const dot = s.endsWith("."), t = dot ? this.find(s.slice(0, -1), deep + 1) : this.words.get(`${s}.`)?.text.slice(0, -1); if (t) return dot ? `${t}.` : t; }
    for (const [sep, join] of [[", ", ", "], [": ", " : "], [" and ", " et "]]) {
      const parts = cut(s, sep); if (parts.length < 2) continue;
      const done = parts.map((x) => this.find(x, deep + 1) ?? (NAME.test(x) ? x : null)); if (done.every((x) => x !== null)) return done.join(join);
    }
    const change = /^(.+) ([+−-]\d[\d.,]* %)$/.exec(s); if (change) { const t = this.find(change[1], deep + 1); if (t) return `${t} ${change[2]}`; }
    const count = /^(\d[\d,.]*(?: %)?) (.+)$/.exec(s); if (count) { const t = this.find(count[2], deep + 1); if (t) return `${count[1]} ${lower(t)}${/^[2-9]$|^\d\d+$/.test(count[1]) && /^[a-zà-ÿ]+$/i.test(t) && !/[sx]$/.test(t) ? "s" : ""}`; }
    return null;
  }
  write(s: string) { return typeset(s); }
  /** The sentence in the other language, or null. Spaces around it stay. */
  text(raw: string): string | null {
    const seen = this.known.get(raw); if (seen !== undefined) return seen === CUT ? null : seen;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw)!, core = m[2].replace(/\s+/g, " "), t = core && this.find(core);
    if (this.known.size > 6000) this.known.clear();
    const out = t === null ? null : m[1] + typeset(t) + m[3];
    if (this.missing.size > 2000) this.missing.clear();
    if (out === null) this.missing.add(core);
    this.known.set(raw, out ?? CUT); return out;
  }
}
