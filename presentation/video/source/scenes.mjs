// The demo video, shot in the Control room: node scenes.mjs <folder>. Writes demo_video.mp4 (no sound) and cues.json.
// DRY=1 SNAPDIR=<folder> plays everything without filming and takes a few pictures: a minute instead of ten.
import { readFileSync, writeFileSync } from "node:fs";
import { encoder, FPS, go, open, recorder } from "./rec.mjs";

const dir = process.argv[2], J = JSON.stringify, at = process.env.URL ?? "http://localhost:5199/";
const DUR = JSON.parse(readFileSync(dir + "/durations.json", "utf8")), LINE = Object.fromEntries(JSON.parse(readFileSync(dir + "/lines.json", "utf8")).map((l) => [l.id, l]));
const c = await open(dir, at + "?ops&lang=fr"), ev = (js) => c.evaluate(js);
const enc = process.env.DRY ? { write: async () => {}, end: async () => {} } : encoder(dir + "/demo_video.mp4"), rec = recorder(c, enc), t0 = Date.now();
const log = (m) => console.log(`[${rec.t.toFixed(1)}s in the film, ${((Date.now() - t0) / 1000).toFixed(0)}s of work] ${m}`);

// ---- captions and spoken lines
const cues = []; let off = null;
function say(id, chap) {
  if (process.env.DRY) rec.snapAt(rec.t + DUR[id] * 0.8, id);
  cues.push({ id, t: rec.t, dur: DUR[id], cap: LINE[id].cap, say: LINE[id].say, chap }); log("say " + id);
  if (LINE[id].cap && chap) { ev(`__ov.caption(${J(chap)}, ${J(LINE[id].cap)})`); off = rec.t + DUR[id] + 0.5; }
}
rec.hooks.add(async () => { if (off !== null && rec.t >= off) { off = null; await ev("__ov.caption(null)"); } });
const until = async (t) => { while (rec.t < t) await rec.frame(); };
const when = async (js, sec, what) => { const end = rec.t + sec; while (rec.t < end) { if (await ev(js)) return true; await rec.frame(); } log("still waiting for " + what); return false; };

// ---- the cursor
const cur = { x: 900, y: 600, shown: false }, ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2), mouse = (type, more = {}) => c.send("Input.dispatchMouseEvent", { type, x: cur.x, y: cur.y, ...more });
async function glide(x, y, sec, more) {
  if (!cur.shown) { await ev(`__ov.cursor(${cur.x}, ${cur.y}); __ov.cursorShow(true)`); cur.shown = true; }
  const x0 = cur.x, y0 = cur.y, n = Math.max(1, Math.round(sec * FPS));
  for (let i = 1; i <= n; i++) { const e = ease(i / n); cur.x = x0 + (x - x0) * e; cur.y = y0 + (y - y0) * e; await ev(`__ov.cursor(${cur.x}, ${cur.y})`); await mouse("mouseMoved", more); await rec.frame(); }
}
async function to(text, sec = 0.8) { const r = await ev(`__ov.rect(${J(text)}, false)`); if (!r) throw new Error("no such button: " + text); await glide(r[0], r[1], sec); }
async function click() { await ev(`__ov.ripple(${cur.x}, ${cur.y})`); await mouse("mousePressed", { button: "left", clickCount: 1 }); await mouse("mouseReleased", { button: "left", clickCount: 1 }); }
const hide = async () => { await ev("__ov.cursorShow(false)"); cur.shown = false; }, there = (text) => `!!__ov.rect(${J(text)}, false)`, reads = (text) => `document.body.innerText.includes(${J(text)})`;

// ================= the film
let s;
await ev("__ov.fade(1, 0); __ov.layer('title', true)"); await rec.skip(1.5, 33);
await ev("__ov.fade(0, 1)");
// 1 the question
s = rec.t; await until(s + 0.8); say("intro");
await until(s + 0.8 + 5.4); await ev("__ov.late('title')");
await until(s + 0.8 + DUR.intro + 0.7); await ev("__ov.layer('title', false)");
// 2 the agents notice
await rec.hold(0.7); await to("Commencer le poste", 0.9); await click(); await rec.hold(1.2);
s = rec.t; say("seen", "Voir");
await to("Suivant", 1.0); await click(); log("next");
await until(s + 4.6); await click(); log("next");
await when(there("Y aller"), 6, "the question"); await hide();
await until(s + DUR.seen + 0.8);
// 3 one question to a person
s = rec.t; say("ask", "Vérifier"); await until(s + 3.2);
await to("Y aller", 1.0); await until(s + 5.6); await click(); log("sent");
await until(s + DUR.ask + 0.4);
if (!(await when(there("Approuver"), 3, "the plan"))) { await to("Suivant", 0.6); await click(); await when(there("Approuver"), 6, "the plan"); }
await rec.hold(0.8);
// 4 the future of the part
s = rec.t; say("future", "Prévoir");
const marks = await ev(`(() => { const i = document.querySelector('input.cursor-ew-resize'), r = i.getBoundingClientRect(), L = [...i.parentElement.querySelectorAll('svg line')].map((l) => l.getBoundingClientRect().x); return { y: r.y + r.height * .6, now: L[L.length - 1], marks: L.slice(0, -1).sort((a, b) => a - b) }; })()`); log(J(marks));
await glide(marks.now + 1, marks.y, 1.0); await mouse("mousePressed", { button: "left", clickCount: 1 });
const held = { button: "left", buttons: 1 }, person = marks.marks[marks.marks.length - 2], end = marks.marks[marks.marks.length - 1];
await until(s + 4.2); await glide(person, marks.y, 2.2, held); await until(s + 7.4); await glide(end, marks.y, 1.0, held);
await until(s + DUR.future + 0.5); await glide(marks.now + 5, marks.y, 0.8, held); await mouse("mouseReleased", { button: "left", clickCount: 1 });
// 5 the plan, its price, a yes
if (!(await ev(there("Approuver")))) { await to("Responsable", 0.6); await click(); await rec.hold(0.4); }
s = rec.t; say("plan", "Décider");
await until(s + 1.6); await to("si rien n'est fait", 1.0); await until(s + 5.4); await to("entretien de nuit", 0.9);
await until(s + 9.8); await to("Approuver", 0.9); await until(s + 11.4); await click(); log("approved");
await until(s + DUR.plan + 0.8);
// 6 the night: lockout and swap
await to("Suivant", 0.7); await click();
for (let i = 0; i < 4 && !(await when(there("Prévenir les personnes"), 4, "the lockout")); i++) { await to("Suivant", 0.3); await click(); }
await rec.hold(0.4); s = rec.t; say("lock", "Réparer");
for (const step of ["Prévenir les personnes", "Arrêter la machine", "Couper l'alimentation", "Poser votre cadenas", "Libérer ce qui reste", "Essayer de démarrer"]) { await to(step, 0.65); await click(); await rec.hold(0.25); }
log("locked"); await when(there("Commencer le remplacement"), 2, "the swap"); await to("Commencer le remplacement", 0.6); await click(); await hide(); await rec.hold(5.5); await until(s + DUR.lock + 0.6); log("swapped");
// 7 what it was worth
s = rec.t; await ev("__ov.layer('stats', true)"); await until(s + 0.6); say("results");
await until(s + 0.6 + 5.0); await ev("__ov.late('stats')");
await until(s + 0.6 + DUR.results + 0.7); await ev("__ov.fade(1, .5)"); await rec.hold(0.6);
// 8 another plant
await go(c, dir, at + "?ops=connect&lang=fr"); await ev("__ov.fade(1, 0)"); await rec.skip(1, 33); await ev("__ov.fade(0, .6)"); cur.shown = false;
s = rec.t; await until(s + 0.4); say("plant", "Connecter");
await to("Atelier de presses", 1.3); await until(s + 2.6); await click(); await rec.hold(0.4); await hide();
await until(s + 0.4 + DUR.plant + 1.2);
// 9 the end
s = rec.t; await ev("__ov.layer('outro', true)"); await until(s + 0.8); say("outro"); await until(s + 0.8 + DUR.outro + 2.2); await ev("__ov.fade(1, .9)"); await rec.hold(1.1);

await enc.end();
writeFileSync(dir + "/cues.json", J({ total: rec.t, cues }, null, 1)); log("done, " + rec.n + " pictures"); c.close();
