// Frame-exact recorder for the twin: drives the page's virtual clock and pipes each frame to ffmpeg.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { connect, sleep } from "./cdplib.mjs";

// the page is laid out for 1360 x 765 and drawn at 1920 x 1080: its texts are large enough for a projector
export const FPS = 30, DT = 1000 / FPS, W = 1360, H = 765, SHARP = 24 / 17;

export async function open(dir, url) {
  const c = await connect();
  await c.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: SHARP, mobile: false });
  await c.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  c.on("Runtime.exceptionThrown", (p) => console.log("PAGE EXC", p.exceptionDetails?.exception?.description?.slice(0, 300)));
  c.on("Runtime.consoleAPICalled", (p) => { if (p.type === "error") console.log("PAGE ERR", JSON.stringify(p.args.map((a) => a.value ?? a.description)).slice(0, 300)); });
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: readFileSync(dir + "/vt.js", "utf8") });
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("roottwin.gfx", "high") } catch {}` });
  await go(c, dir, url);
  return c;
}

export async function go(c, dir, url) {
  await c.send("Page.navigate", { url });
  await freeRun(c, 3);
  for (let i = 0; i < 120; i++) { if (!(await c.evaluate("!!document.querySelector('[role=progressbar]')"))) break; await freeRun(c, 1); }
  await freeRun(c, 4);
  await c.evaluate(readFileSync(dir + "/overlay.js", "utf8"));
}

/** Step the clock at roughly real pace without capturing (loading, waiting for the network). */
export async function freeRun(c, sec, dt = 50) {
  const end = Date.now() + sec * 1000;
  while (Date.now() < end) { const t = Date.now(); await c.evaluate(`document.body ? __rec.step(${dt}) : 0`).catch(() => 0); await sleep(Math.max(0, dt - (Date.now() - t))); }
}

export function encoder(out) {
  const ff = process.env.FFMPEG || "ffmpeg";
  const p = spawn(ff, ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-s", "1920x1080", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", "-r", String(FPS), out], { stdio: ["pipe", "inherit", "inherit"] });
  return {
    write: (buf) => new Promise((r) => (p.stdin.write(buf) ? r() : p.stdin.once("drain", r))),
    end: () => new Promise((r) => { p.on("close", r); p.stdin.end(); }),
  };
}

/** Recorder: frame() advances the clock one frame (running per-frame hooks first) and captures it. */
export function recorder(c, enc) {
  const hooks = new Set(), snaps = new Map();
  let n = 0;
  const snap = async (name) => { const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 70 }); (await import("node:fs")).writeFileSync(`${process.env.SNAPDIR}/${name}.jpg`, Buffer.from(r.data, "base64")); };
  const frame = async () => {
    for (const h of [...hooks]) await h(n);
    await c.evaluate(`__rec.step(${DT})`);
    if (process.env.DRY) { if (snaps.has(n)) await snap(snaps.get(n)); n++; return; }
    const r = await c.send("Page.captureScreenshot", { format: "jpeg", quality: 92, optimizeForSpeed: true });
    await enc.write(Buffer.from(r.data, "base64"));
    n++;
  };
  const hold = async (sec) => { const k = Math.round(sec * FPS); for (let i = 0; i < k; i++) await frame(); };
  /** advance the clock without capturing (fast-forward off camera) */
  const skip = async (sec, dt = 100) => { const k = Math.round((sec * 1000) / dt); for (let i = 0; i < k; i++) await c.evaluate(`__rec.step(${dt})`); };
  return { frame, hold, skip, hooks, snap, snapAt: (sec, name) => snaps.set(Math.round(sec * FPS), name), get n() { return n; }, get t() { return n / FPS; } };
}
