// Pictures of all slides: node presentation/render.mjs [folder]. Opens RootTwin_presentation.html in headless Chrome, 1920 x 1080.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), out = process.argv[2] ?? join(here, "render"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = process.env.CHROME ?? ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
if (!chrome) throw new Error("Chrome not found: set CHROME to its path");
mkdirSync(out, { recursive: true });
const home = mkdtempSync(join(tmpdir(), "slides-")), run = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`, "--no-first-run", "--window-size=1920,1080", "about:blank"], { stdio: "ignore" });
try {
  const note = join(home, "DevToolsActivePort");
  while (!existsSync(note)) await sleep(100);
  await sleep(200);
  const page = (await (await fetch(`http://127.0.0.1:${readFileSync(note, "utf8").split("\n")[0]}/json/list`)).json()).find((t) => t.type === "page"), ws = new WebSocket(page.webSocketDebuggerUrl), wait = new Map();
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result); wait.delete(m.id); });
  const send = (method, params = {}) => new Promise((ok) => { wait.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); }), js = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: pathToFileURL(join(here, "RootTwin_presentation.html")).href });
  await sleep(1200);
  await js(`document.getElementById("hint").remove(); document.fonts.ready.then(() => 1)`);
  const n = await js("document.querySelectorAll('section').length");
  for (let i = 1; i <= n; i++) {
    // text that needs more room than its frame has would run into its neighbour in PowerPoint
    const over = await js(`show(${i - 1}); [...document.querySelectorAll("section.on .t")].filter((t) => t.scrollHeight > t.offsetHeight + 3).map((t) => t.innerText.slice(0, 40) + ": " + t.scrollHeight + " of " + t.offsetHeight)`);
    for (const o of over) console.log(`slide ${i}, taller than its frame: ${o}`);
    const p = await send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    writeFileSync(join(out, `slide${String(i).padStart(2, "0")}.jpg`), Buffer.from(p.data, "base64"));
  }
  console.log(n, "slides in", out);
  ws.close();
} finally { run.kill(); await sleep(300); try { rmSync(home, { recursive: true, force: true }); } catch { /* Chrome still holds a file */ } }
