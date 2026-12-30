// Shows the page in French without the page knowing it: texts are translated after React has written them and before the browser paints
// them. Neighbouring pieces of text are one sentence. The English original of every piece is kept, so one can go back at any time.
import type { Translator } from "./translate";

export type Lang = "en" | "fr";
const KEY = "roottwin.lang", ATTRS = ["title", "aria-label", "placeholder"], SKIP = "script, style, code, textarea, [data-as-is]";
let lang: Lang = "en", wanted: Lang = "en", tr: Translator | null = null, watch: MutationObserver | null = null;
const original = new WeakMap<Text, { en: string; shown: string }>(), attributes = new WeakMap<Element, Record<string, { en: string; shown: string }>>(), listeners = new Set<() => void>();

const english = (n: Text) => { const o = original.get(n), v = n.nodeValue ?? ""; return o && o.shown === v ? o.en : v; };
const show = (n: Text, en: string, shown: string) => { original.set(n, { en, shown }); if (n.nodeValue !== shown) n.nodeValue = shown; };
/** All pieces of text that stand side by side around `n`, in order. */
function run(n: Text) { let a = n; while (a.previousSibling?.nodeType === 3) a = a.previousSibling as Text; const out: Text[] = []; for (let x: Node | null = a; x?.nodeType === 3; x = x.nextSibling) out.push(x as Text); return out; }
function piece(n: Text) {
  if (!tr || !n.parentElement || n.parentElement.closest(SKIP)) return;
  const all = run(n), en = all.map(english);
  if (all.length > 1) {
    const whole = tr.text(en.join(""));
    if (whole !== null) { all.forEach((x, i) => show(x, en[i], i ? "" : whole)); en.forEach((x) => tr!.missing.delete(x.trim())); return; }
  }
  all.forEach((x, i) => show(x, en[i], tr!.text(en[i]) ?? en[i]));
}
function marks(e: Element) {
  if (!tr || e.closest(SKIP)) return;
  for (const a of ATTRS) {
    const v = e.getAttribute(a); if (!v) continue;
    const kept = attributes.get(e) ?? {}, en = kept[a]?.shown === v ? kept[a].en : v, shown = tr.text(en) ?? en;
    kept[a] = { en, shown }; attributes.set(e, kept); if (shown !== v) e.setAttribute(a, shown);
  }
}
function each(root: Node, text: (n: Text) => void, element: (e: Element) => void) {
  if (root.nodeType === 3) return text(root as Text);
  if (root.nodeType !== 1) return;
  element(root as Element);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeType === 3) text(n as Text); else element(n as Element);
}
const start = () => {
  each(document.body, piece, marks);
  watch = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") { const n = m.target as Text; if (original.get(n)?.shown !== n.nodeValue) piece(n); }
      else if (m.type === "attributes") marks(m.target as Element);
      else { m.addedNodes.forEach((n) => n.isConnected && each(n, piece, marks)); if (m.removedNodes.length && m.target.firstChild?.nodeType === 3) piece(m.target.firstChild as Text); }
    }
  });
  watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
};
const stop = () => {
  watch?.disconnect(); watch = null;
  each(document.body, (n) => { const o = original.get(n); if (o && o.shown === n.nodeValue) n.nodeValue = o.en; original.delete(n); }, (e) => { const k = attributes.get(e); if (k) for (const a of ATTRS) if (k[a] && e.getAttribute(a) === k[a].shown) e.setAttribute(a, k[a].en); attributes.delete(e); });
};

export const language = {
  get current() { return lang; },
  /** Numbers and signs of a text that is in this language already, as it prints them. */
  write: (s: string) => (lang === "fr" && tr ? tr.write(s) : s),
  subscribe(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
  /** The French texts are fetched the first time somebody asks for them. */
  async set(to: Lang) {
    try { localStorage.setItem(KEY, to); } catch { /* a private window keeps nothing */ }
    wanted = to;
    if (to === "fr" && !tr) { const [{ Translator: T }, { default: fr }] = await Promise.all([import("./translate"), import("./fr")]); tr ??= new T(fr); if (import.meta.env.DEV) (window as unknown as { __missing: Set<string> }).__missing = tr.missing; }
    if (to === lang || to !== wanted) return;                    // asked twice, or for the other language, while the texts were on their way
    lang = to; document.documentElement.lang = to;
    if (to === "fr") start(); else stop();
    listeners.forEach((f) => f());
  },
  /** ?lang=fr, else what was chosen last time in this browser, else English. */
  begin() { let kept: string | null = null; try { kept = localStorage.getItem(KEY); } catch { /* same */ } const asked = new URLSearchParams(location.search).get("lang") ?? kept; if (asked === "fr") void language.set("fr"); },
};
