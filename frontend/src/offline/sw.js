// Service worker of the online version: the page opens without internet after the first visit, and nothing is downloaded twice.
// The build (vite.config.ts, plugin `offline`) puts in the list of files with a short hash of what is in them: a file that did
// not change stays in the cache through every update, one that changed is fetched again.
const FILES = __FILES__;                                   // path -> hash
const CACHE = "roottwin", scope = new URL(self.registration.scope);
const key = (path) => `${scope.href}${path}?v=${FILES[path]}`;
const open = () => caches.open(CACHE);

/** From the cache, else from the network and kept. */
async function file(path) {
  const cache = await open(), hit = await cache.match(key(path));
  if (hit) return hit;
  const r = await fetch(new URL(path, scope), { cache: "no-cache" });
  if (r.ok) await cache.put(key(path), r.clone());
  return r;
}
/** The page itself: newest first, the kept one when there is no network or it takes too long. */
async function page(request) {
  const cache = await open(), kept = await cache.match(key("index.html")), fresh = fetch(request);
  if (!kept) return fresh;
  const slow = new Promise((ok) => setTimeout(ok, 2500, kept.clone()));
  return Promise.race([fresh.then((r) => (r.ok ? r : kept)).catch(() => kept), slow]);
}
/** Fonts of Google Fonts: kept as they came. */
async function outside(request) {
  const cache = await open(), hit = await cache.match(request);
  if (hit) return hit;
  const r = await fetch(request);
  if (r.ok) await cache.put(request, r.clone());
  return r;
}

self.addEventListener("install", (e) => e.waitUntil(Promise.all(Object.keys(FILES).filter((p) => p === "index.html" || p.startsWith("assets/")).map(file))));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const cache = await open(), keep = new Set(Object.keys(FILES).map(key));
  for (const r of await cache.keys()) if (r.url.startsWith(scope.href) && !keep.has(r.url)) await cache.delete(r);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url), path = decodeURIComponent(u.pathname.slice(scope.pathname.length));
  if (e.request.method !== "GET") return;
  if (e.request.mode === "navigate" && u.href.startsWith(scope.href)) e.respondWith(page(e.request));
  else if (u.href.startsWith(scope.href) && path in FILES) e.respondWith(file(path));
  else if (u.host === "fonts.googleapis.com" || u.host === "fonts.gstatic.com") e.respondWith(outside(e.request));
});
// The page asks: {keep: [paths]} what it had loaded before this worker was there, {all: true} everything. The answer says how much is kept.
self.addEventListener("message", (e) => e.waitUntil((async () => {
  const want = e.data.all ? Object.keys(FILES) : e.data.keep.filter((p) => p in FILES);
  let done = 0;
  for (let i = 0; i < want.length; i += 6) { await Promise.all(want.slice(i, i + 6).map((p) => file(p).then(() => done++).catch(() => 0))); e.source?.postMessage({ done, of: want.length }); }
  e.source?.postMessage({ done, of: want.length, ready: done === want.length });
})()));
