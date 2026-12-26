// The online version: the same app on a plain web host without our server (GitHub Pages, Cloudflare Pages...), free of cost.
//   npm run build:web        -> dist/, works in any folder of any host (`base: "./"`)
// The simulation, the agents, the game and the 3D run in the browser anyway. What needs Python is either recorded before
// (scripts/bake_replay.py) or switched off with a clear sentence.
export const WEB = import.meta.env.VITE_WEB === "1";
/** Address of a file in public/, wherever the app is hosted. */
export const asset = (path: string) => import.meta.env.BASE_URL + path.replace(/^\//, "");
export const NEEDS_SERVER = "This needs the RootTwin server. The online version runs without one.";
