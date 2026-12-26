// The 2-minute jury demo, shot in the live twin: node scenes.mjs <dir>. Writes demo_video.mp4 (no audio) + cues.json.
import { readFileSync, writeFileSync } from "node:fs";
import { open, recorder, encoder, FPS } from "./rec.mjs";

const dir = process.argv[2];
const DUR = JSON.parse(readFileSync(dir + "/durations.json", "utf8"));
const LINE = Object.fromEntries(JSON.parse(readFileSync(dir + "/lines.json", "utf8")).map((l) => [l.id, l]));
const J = JSON.stringify;

const c = await open(dir);
const ev = (js) => c.evaluate(js);
await ev("__gfx.set('high'); 1");
console.log(await ev(readFileSync(dir + "/overlay.js", "utf8")));
const enc = process.env.DRY ? { write: async () => {}, end: async () => {} } : encoder(dir + "/demo_video.mp4");
const rec = recorder(c, enc);
const t0 = Date.now();
const log = (m) => console.log(`[${rec.t.toFixed(1)}s v / ${((Date.now() - t0) / 1000).toFixed(0)}s real] ${m}`);

// ---- camera tween (per-frame hook) ----
const easeIO = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const easeSine = (u) => -(Math.cos(Math.PI * u) - 1) / 2;
let tween = null;
const camNow = async () => J(await ev(`(() => { const C = __camera.controls, V = C.camera.position.constructor, p = C.getPosition(new V()), t = C.getTarget(new V()); return [p.x, p.y, p.z, t.x, t.y, t.z]; })()`));
async function cam(from, to, sec, ease = easeSine) {
  const a = from ?? JSON.parse(await camNow());
  if (from) await ev(`__camera.controls.setLookAt(${a.join(",")}, false); 1`);
  tween = { a, b: to, n: Math.max(1, Math.round(sec * FPS)), i: 0, ease };
}
rec.hooks.add(async () => {
  if (!tween) return;
  const u = Math.min(1, ++tween.i / tween.n), e = tween.ease(u);
  const v = tween.a.map((x, k) => x + (tween.b[k] - x) * e);
  await ev(`__camera.controls.setLookAt(${v.join(",")}, false); 1`);
  if (u >= 1) tween = null;
});

// ---- captions + narration cues ----
const cues = [];
let capOff = null;
function say(id, chap) {
  if (process.env.DRY) rec.snapAt(rec.t + 2.5, "dry_" + id);
  cues.push({ id, t: rec.t, dur: DUR[id], cap: LINE[id].cap, chap });
  log("say " + id);
  if (chap !== false) { ev(`__ov.caption(${J(chap)}, ${J(LINE[id].cap)})`); capOff = rec.t + DUR[id] + 0.5; }
}
rec.hooks.add(async () => { if (capOff !== null && rec.t >= capOff) { capOff = null; await ev("__ov.caption(null)"); } });
const until = async (tEnd) => { while (rec.t < tEnd) await rec.frame(); };

// ---- cursor ----
const cur = { x: 1280, y: 820, shown: false };
async function moveTo(text, sec = 0.8, exact = false) {
  const r = await ev(`__ov.rect(${J(text)}, ${exact})`);
  if (!r) throw new Error("no element: " + text);
  if (!cur.shown) { await ev(`__ov.cursor(${cur.x}, ${cur.y}); __ov.cursorShow(true)`); cur.shown = true; }
  const [x0, y0] = [cur.x, cur.y], n = Math.max(1, Math.round(sec * FPS));
  for (let i = 1; i <= n; i++) {
    const e = easeIO(i / n);
    cur.x = x0 + (r[0] - x0) * e; cur.y = y0 + (r[1] - y0) * e;
    await ev(`__ov.cursor(${cur.x}, ${cur.y})`);
    await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cur.x, y: cur.y });
    await rec.frame();
  }
}
async function click() {
  await ev(`__ov.ripple(${cur.x}, ${cur.y})`);
  for (const type of ["mousePressed", "mouseReleased"]) await c.send("Input.dispatchMouseEvent", { type, x: cur.x, y: cur.y, button: "left", clickCount: 1 });
}
const hideCursor = async () => { await ev("__ov.cursorShow(false)"); cur.shown = false; };
const park = async () => { await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1919, y: 600 }); };

// ================= off camera: set the stage =================
await ev("__btn('Hide the hierarchy panel'); __btn('Hide the inspector panel'); 1");
await park();
await ev("__ov.fade(1, 0)");
await ev("__camera.controls.setLookAt(-36, 16, 31, 2, 0.5, -1, false); 1");
await rec.skip(2, 33);

// S1 intro: title card over a slow push-in
let s = rec.t;
await ev("__ov.layer('title', true)");
await cam([-36, 16, 31, 2, 0.5, -1], [-22, 10, 20, 2, 0.5, -1], 9.2);
await ev("__ov.fade(0, 1.4)");
await until(s + 0.9); say("intro", false);
await until(s + 7.9); await ev("__ov.layer('title', false)");
await until(s + 8.8);

// S2 the line: glide from the infeed to the welding cell
s = rec.t;
await cam([-31, 6.2, 12.5, -20, 1.1, 0], [9, 4.6, 10.5, 17.5, 1.3, 0], 13.2);
await until(s + 0.5); say("line", "La ligne");
await until(s + 13.2);

// S3 alarm: wide view, inject the bearing wear, the press lights up
s = rec.t;
await cam([-2, 14, 24, 0, 0.5, -1.5], [-1, 12.6, 21.6, 1, 0.5, -1.5], 9.5);
await until(s + 0.4); say("alarm", "Détecter");
await until(s + 3.4); await ev("__S().injectFault('PRS','PRS-INBRG'); 1"); log("fault injected");
await until(s + 6.4);
await moveTo("Locate", 1.3);
await until(s + 8.3);

// S4 locate: one click isolates and explodes the press, the bearing in red
s = rec.t;
tween = null;
await click(); log("locate clicked");
await until(s + 0.3); say("locate", "Localiser");
await until(s + 2.0); await hideCursor(); await park();
await until(s + 7.8);

// S5 measure: thermal camera, part card, copilot from the manuals
s = rec.t;
await ev("__btn('Show the inspector panel'); 1");
await until(s + 0.4);
await moveTo("Thermal", 1.0);
await click(); log("thermal");
await until(s + 1.6); say("measure", "Diagnostiquer");
await until(s + 6.2);
await moveTo("Ask the maintenance copilot", 1.1);
await click(); log("copilot asked");
await until(s + 1.6 + DUR.measure + 1.0);

// S6 lockout: the repair starts with LOTO, four checks in order
s = rec.t;
await moveTo("Repair", 0.9, true);
await click(); log("repair");
await until(s + 1.3); say("loto", "Sécuriser");
for (const step of ["Stop the machine", "Lock and tag", "Release stored energy", "Verify zero energy"]) {
  await rec.hold(0.45);
  await moveTo(step, 0.65);
  await click(); log(step);
}
await rec.hold(0.6);
await moveTo("Locked out: take it apart", 0.7);
await until(Math.max(rec.t, s + 1.3 + DUR.loto + 0.3));
await click(); log("take apart");

// S7 bench: teardown to the cart, worn part to scrap, new part from the crate, refit in order, test run
s = rec.t;
await rec.hold(0.3);
await hideCursor(); await park();
await cam(null, [6.8, 5.2, 9.2, 3.6, 1.6, 2.6], 2.4, easeIO);
await until(s + 0.6); say("bench", "Réparer");
for (let i = 0; i < 600 && (await ev("__bench.s ? __bench.s.phase : 'none'")) === "teardown"; i++) await rec.frame();
log("phase " + (await ev("__bench.s ? __bench.s.phase : 'none'")));
await rec.hold(0.5);
let first = true;
for (let i = 0; i < 30 && (await ev("__bench.s ? __bench.s.phase : 'none'")) === "assemble"; i++) {
  await moveTo("Auto-place next", first ? 0.8 : 0.25); first = false;     // the button moves as the step text changes
  await click();
  await rec.hold(0.7);
}
log("phase " + (await ev("__bench.s ? __bench.s.phase : 'none'")));
await rec.hold(0.4);
await moveTo("Remove the lock and test run", 0.8);
await click(); log("test run");
await until(Math.max(rec.t + 1.6, s + 0.6 + DUR.bench + 0.6));
await hideCursor();

// S8 game: off camera reset + start a shift, fast-forward to the first AI early warnings
await ev("__ov.fade(1, .45)"); await rec.hold(0.5);
await c.key("Escape"); await c.key("Escape");
log(await ev("__btn('Reset', true)"));
await rec.skip(0.5, 33);
log(await ev("__btn('Start shift')"));
await rec.skip(14, 100);
await ev("__camera.controls.setLookAt(-12, 7.5, 13, -2, 1, -1, false); 1");
log(await ev("[__btn('Show the inspector panel'), __btn('Jobs')].join(' | ')"));
await park();
await rec.skip(0.6, 33);
s = rec.t;
await cam(null, [-10.5, 6.6, 11.2, -1.5, 1, -1], 5.2);
await ev("__ov.fade(0, .5)");
await until(s + 0.6); say("game", "S'entraîner");
await until(s + 4.2);
await moveTo("Accept & go", 1.1);
tween = null;                                                        // let the app fly the camera to the job's machine
await click(); log("job accepted");
await until(s + 6.6); await hideCursor(); await park();
await until(s + 0.6 + DUR.game + 0.8);

// S9 results: the numbers over the running line
s = rec.t;
await ev("__camera.spin = true; __ov.layer('stats', true); 1");
await until(s + 0.7); say("results", false);
await until(s + 0.7 + DUR.results + 1.0);

// S10 end card
s = rec.t;
await ev("__ov.layer('stats', false); __ov.layer('outro', true); 1");
await until(s + 0.8); say("outro", false);
await until(s + 0.8 + DUR.outro + 0.9);
await ev("__ov.fade(1, 1.1)");
await rec.hold(1.4);

await enc.end();
writeFileSync(dir + "/cues.json", J({ total: rec.t, cues }, null, 1));
log("done, frames " + rec.n);
c.close();
