// Offline use of the online version (sw.js). Not used when our own server or the dev server brings the page.
import { useSyncExternalStore } from "react";
import { WEB } from "../web";

export interface Kept { done: number; of: number; ready: boolean; all: boolean }
let state: Kept | null = null;
const listeners = new Set<() => void>(), set = (s: Kept) => { state = s; listeners.forEach((l) => l()); };
/** What is kept on this device; null as long as offline use is not possible. */
export const useKept = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

const post = async (what: object) => (await navigator.serviceWorker.ready).active?.postMessage(what);
/** Keep the whole page on this device, every model included. */
export function keepAll() { set({ done: 0, of: 1, ready: false, all: true }); void post({ all: true }); }

export async function register() {
  if (!WEB || !("serviceWorker" in navigator)) return;
  try {
    navigator.serviceWorker.addEventListener("message", (e: MessageEvent<{ done: number; of: number; ready?: boolean }>) => set({ done: e.data.done, of: e.data.of, ready: !!e.data.ready, all: state?.all ?? false }));
    const { scope } = await navigator.serviceWorker.register("./sw.js");
    // what was loaded before the worker was there comes out of the browser's own cache
    setTimeout(() => void post({ keep: performance.getEntriesByType("resource").map((r) => r.name).filter((n) => n.startsWith(scope)).map((n) => decodeURIComponent(n.slice(scope.length).split("?")[0])) }), 8000);
  } catch { /* private window or an old browser: the page works, only not offline */ }
}
