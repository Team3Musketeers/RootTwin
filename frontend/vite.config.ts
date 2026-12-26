import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const api = "http://localhost:8000";
// the dev server proxies the API so the app behaves the same in dev (5173) and when served by the API (8000)
export default defineConfig({
  base: "./",                              // one build for every place: our API at /, a folder on GitHub Pages, any web host
  plugins: [react(), tailwindcss()],
  server: {
    fs: { allow: [".."] },                 // the plant packs live in ../config, Python reads them too
    proxy: {
      "/warning": api, "/futures": api, "/state": api, "/events": api, "/command": api, "/copilot": api, "/play": api, "/machines": api,
      "/ws": { target: "ws://localhost:8000", ws: true },
    },
  },
  build: { chunkSizeWarningLimit: 1500 },
});
