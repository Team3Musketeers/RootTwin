// Pictures of the Control room for the slides (img/ops_seen, ops_ask, ops_plan, ops_lock, ops_connect): node presentation/shots.mjs [address of the page] [folder]
// The page has to run (cd frontend; npm run dev), or give the online address. Same story and same moments as in the slides.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const at = process.argv[2] ?? "http://localhost:5173/", out = process.argv[3] ?? join(dirname(fileURLToPath(import.meta.url)), "img"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = process.env.CHROME ?? ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync), home = mkdtempSync(join(tmpdir(), "shots-"));
if (!chrome) throw new Error("Chrome not found: set CHROME to its path");
const run = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`, "--no-first-run", "--window-size=1366,768", "about:blank"], { stdio: "ignore" });
try {
  const note = join(home, "DevToolsActivePort"); while (!existsSync(note)) await sleep(100); await sleep(200);
  const page = (await (await fetch(`http://127.0.0.1:${readFileSync(note, "utf8").split("\n")[0]}/json/list`)).json()).find((t) => t.type === "page"), ws = new WebSocket(page.webSocketDebuggerUrl), wait = new Map(); let id = 0;
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result); wait.delete(m.id); });
  const send = (method, params = {}) => new Promise((ok) => { wait.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); }), js = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
  const click = async (text) => { for (let i = 0; i < 120; i++) { if (await js(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.innerText.trim().startsWith(${JSON.stringify(text)}) && !b.disabled); b?.click(); return !!b; })()`)) return; await sleep(250); } throw new Error("no such button: " + text); };
  const shoot = async (name, x, y, width, height) => { const p = await send("Page.captureScreenshot", { format: "jpeg", quality: 88, clip: { x, y, width, height, scale: 1 } }); writeFileSync(join(out, `${name}.jpg`), Buffer.from(p.data, "base64")); console.log(name); };
  await send("Page.enable"); await send("Emulation.setFocusEmulationEnabled", { enabled: true }); await send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 768, deviceScaleFactor: 1.5, mobile: false });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("roottwin.gfx", "balanced") } catch {}` });
  await send("Page.navigate", { url: at + "?ops&lang=fr" });
  await click("Commencer le poste"); await js(`document.head.insertAdjacentHTML("beforeend", "<style>* { scrollbar-width: none !important }</style>")`); await sleep(5000); await click("Suivant"); await sleep(2500); await click("Suivant"); await sleep(4500);
  await shoot("ops_seen", 0, 48, 962.7, 514.7); await shoot("ops_ask", 964, 48, 402, 170);
  await click("Y aller"); await sleep(1200); await click("Suivant"); await sleep(1500); await shoot("ops_plan", 964, 48, 402, 514.7); await click("Approuver ce plan"); await sleep(1000); await click("Suivant"); await sleep(2500);
  await click("Prévenir les personnes"); await sleep(800); await shoot("ops_lock", 964, 48, 402, 352);
  await send("Page.navigate", { url: at + "?ops=connect&lang=fr" }); await click("Atelier de presses"); await sleep(7000); await shoot("ops_connect", 0, 0, 1366, 768);
  ws.close();
} finally { run.kill(); await sleep(400); try { rmSync(home, { recursive: true, force: true }); } catch { /* Chrome still holds a file */ } }
