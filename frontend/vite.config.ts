// @ts-expect-error -- the project has no Node types
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
// @ts-expect-error -- same
import { createHash } from "node:crypto";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const inside = (dir: URL) => (readdirSync(dir, { recursive: true, withFileTypes: true }) as { name: string; parentPath: string; isFile(): boolean }[]).filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => `${e.parentPath}/${e.name}`.replace(/[\\/]+/g, "/"));
/** `virtual:files`: which optional files of public/ are part of this build. The page then never asks the server for a file that
 *  is not there, and nothing waits for the answer (assetLoader.ts, materials.ts). */
const files = (): Plugin => ({
  name: "files",
  resolveId: (id) => (id === "virtual:files" ? "\0files" : null),
  load(id) {
    if (id !== "\0files") return null;
    const list = ["models", "textures"].flatMap((d) => inside(new URL(`public/${d}`, import.meta.url)).map((f) => f.replace(/^.*\/public\//, "")));
    return `export default ${JSON.stringify(list.sort())}`;
  },
});

/** The online version works offline: writes dist/sw.js with the list of all files and a hash of each (src/offline/sw.js). */
const offline = (): Plugin => ({
  name: "offline", apply: (_, { mode }) => mode === "web",
  closeBundle() {
    const dist = new URL("dist/", import.meta.url), list = Object.fromEntries(inside(dist).filter((f) => !f.endsWith("/sw.js")).sort().map((f) => [f.replace(/^.*\/dist\//, ""), createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 10)]));
    writeFileSync(new URL("sw.js", dist), readFileSync(new URL("src/offline/sw.js", import.meta.url), "utf8").replace("__FILES__", JSON.stringify(list)));
  },
});

const api = "http://localhost:8000";
// the dev server proxies the API so the app behaves the same in dev (5173) and when served by the API (8000)
export default defineConfig({
  base: "./",                              // one build for every place: our API at /, a folder on GitHub Pages, any web host
  plugins: [react(), tailwindcss(), files(), offline()],
  server: {
    fs: { allow: [".."] },                 // the plant packs live in ../config, Python reads them too
    proxy: {
      "/warning": api, "/futures": api, "/state": api, "/events": api, "/command": api, "/copilot": api, "/play": api, "/machines": api, "/rooms": api, "/voice": api,
      "/ws": { target: "ws://localhost:8000", ws: true },
    },
  },
  build: { chunkSizeWarningLimit: 1500 },
});
