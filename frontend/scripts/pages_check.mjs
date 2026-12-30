// Opens every page of the built site in a real browser and plays its first minute. A page that throws an error, misses a file or
// does not get where it should is not published (.github/workflows/online-demo.yml). Needs Node 22 and Chrome, no packages.
//   npm run build:web && node scripts/pages_check.mjs dist [folder for pictures] [only pages with this in their name]        (CHROME=... for another browser)
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

const [site = "dist", pictures, only = ""] = process.argv.slice(2), CI = !!process.env.CI, PATIENCE = CI ? 90_000 : 45_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!existsSync(join(site, "index.html"))) throw new Error(`no site in ${site}`);

// ------------------------------------------------------------ the site, in a subfolder as on GitHub Pages
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json" };
const server = createServer((q, a) => {
  const path = decodeURIComponent(new URL(q.url, "http://x").pathname), file = path.startsWith("/site/") ? join(site, normalize(path.slice(6) || "index.html")) : "";
  if (!file || path.includes("..") || !existsSync(file) || !statSync(file).isFile()) { a.writeHead(404).end(); return; }
  a.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/site/`;

// ------------------------------------------------------------ the browser
const home = mkdtempSync(join(tmpdir(), "pages-")), exe = process.env.CHROME ?? (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const chrome = spawn(exe, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`, "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required", ...(CI ? ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : []), "about:blank"], { stdio: "ignore" });
let failed = 0;
try {
  const note = join(home, "DevToolsActivePort"); for (let i = 0; !existsSync(note); i++) { if (i > 100) throw new Error("the browser does not start"); await sleep(200); }
  await sleep(300);
  const port = readFileSync(note, "utf8").split("\n")[0], target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"), ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0, wrong = []; const waiting = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data), p = m.params;
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") wrong.push(p.exceptionDetails.exception?.description?.split("\n").slice(0, 3).join(" ") ?? p.exceptionDetails.text);
    else if (m.method === "Runtime.consoleAPICalled" && p.type === "error") wrong.push(p.args.map((a) => a.value ?? a.description).join(" ").slice(0, 400));
    else if (m.method === "Network.responseReceived" && p.response.status >= 400 && p.response.url.startsWith(base)) wrong.push(`${p.response.status} ${p.response.url.slice(base.length)}`);
  });
  const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  const ask = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  /** Waits until `look` is true. A page that has already failed is not waited for. */
  const until = async (what, look) => { const end = Date.now() + PATIENCE; while (!(await ask(look).catch(() => false))) { if (wrong.length) throw new Error(`before "${what}"`); if (Date.now() > end) throw new Error(`"${what}" does not come`); await sleep(250); } };
  const see = (text) => until(text, `document.body.innerText.includes(${JSON.stringify(text)})`);
  const click = (text) => until(`button ${text}`, `(() => { const b = [...document.querySelectorAll("button,summary,a")].find((b) => b.innerText.trim().startsWith(${JSON.stringify(text)}) && !b.disabled); b?.click(); return !!b; })()`);
  /** The largest 3D picture shows more than an empty room. (On the light setting a page keeps its last picture, so it can be read.) */
  const drawn = () => until("the 3D picture", `(() => { const c = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0]; if (!c?.width) return false; const k = document.createElement("canvas"); k.width = 64; k.height = 40; const x = k.getContext("2d"); x.drawImage(c, 0, 0, 64, 40); const d = x.getImageData(0, 0, 64, 40).data, seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); return seen.size > 12; })()`);
  const gone = (text) => until(`end of "${text}"`, `!document.body.innerText.includes(${JSON.stringify(text)}) && !!document.querySelector("canvas")`);
  const screen = (width, height, mobile) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  const fits = async () => { const w = await ask("document.documentElement.scrollWidth - innerWidth"); if (w > 1) throw new Error(`${w} pixels wider than the phone`); };

  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("roottwin.gfx", "eco") } catch {}` });
  const story = (name, more) => async () => { if (more) await click(more); await click(name); await click("Start the shift"); await click("Next event"); await see("Open cases"); await drawn(); };
  const pages = [
    ["3D factory", "", async () => { await see("Preparing the view"); await gone("Preparing the view"); await sleep(1000); }],
    ["control room", "?ops", story("The quiet bearing")],
    ["a night without people", "?ops", story("Lights out", "More situations")],
    ["control room in French", "?ops&lang=fr", async () => { await click("Commencer le poste"); await click("Suivant"); await see("Dossiers ouverts"); await click("EN"); await see("Open cases"); }],
    ["the show", "?ops=show", async () => { await see("The agents at work"); await drawn(); }],
    ["live plant", "?ops=live", async () => { await click("Start it in this page"); await click("Break something"); await see("signals watched"); await drawn(); }],
    ["listen", "?ops=listen", async () => { await click("No machine here"); await click("Stop"); }],
    ["component lab", "?ops=lab", async () => { await until("the list of parts", `!!document.querySelector('nav[aria-label="Components"] button')`); const names = await ask(`[...document.querySelectorAll('nav[aria-label="Components"] button')].map((b) => b.innerText)`) ?? []; if (names.length < 20) throw new Error(`only ${names.length} parts`); for (const n of names) { await click(n); await until(n, `document.querySelector("h1")?.innerText === ${JSON.stringify(n)}`); await sleep(250); } await drawn(); }],
    ["connect a plant", "?ops=connect", async () => { await click("Dairy"); await drawn(); await click("Run this plant"); await see("Start the shift"); }],
    ["the last warning", "?warning", async () => { await see("Which station stops first"); await gone("Loading 3D view"); }],
    ["one fault, two futures", "?demo", async () => { await see("One fault"); await gone("Preparing the view"); }],
    ...["?ops", "?ops=live", "?ops=lab", "?ops=connect"].map((q) => [`phone ${q}`, q, async () => { await until("the page", "!!document.querySelector('header') && document.body.innerText.length > 60"); await sleep(1500); await fits(); }, true]),
  ];
  for (const [name, query, play, phone] of pages.filter(([n]) => n.includes(only))) {
    const t0 = Date.now(); wrong = []; let why = "";
    await screen(...(phone ? [390, 844, true] : [1100, 700, false])); await send("Page.navigate", { url: "about:blank" }); await send("Page.navigate", { url: base + query });
    try { await play(); } catch (e) { why = e.message; }
    if (why || wrong.length) failed++;
    console.log(`${why || wrong.length ? "WRONG" : "ok   "} ${name.padEnd(24)} ${((Date.now() - t0) / 1000).toFixed(0).padStart(3)} s  ${[why, ...new Set(wrong)].filter(Boolean).slice(0, 4).join(" | ")}`);
    if (pictures) { mkdirSync(pictures, { recursive: true }); const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 75 }).catch(() => null); if (shot) writeFileSync(join(pictures, `${name.replace(/[^a-z0-9]+/gi, "-")}.jpg`), Buffer.from(shot.data, "base64")); }
  }
  ws.close();
} finally {
  chrome.kill(); server.close(); await sleep(500);
  try { rmSync(home, { recursive: true, force: true }); } catch { /* the browser still holds a file: the system clears its own temporary folder */ }
}
console.log(failed ? `${failed} pages are not right` : "every page opens");
process.exit(failed ? 1 : 0);
