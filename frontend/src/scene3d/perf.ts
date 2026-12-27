// Graphics tiers and the frame governor. The 3D view is by far the heaviest thing the app does, so this decides how
// much of it to pay for on the machine it runs on (pixel ratio, frame rate, sun shadows, floor reflections,
// post-processing, dynamic lights) and drives the render loop itself: frames are capped, rendered faster only while the
// camera moves, and slowed right down when the window is in the background.
//   Eco        a cool and quiet laptop: 15 pictures a second at rest, 30 in motion, 4 when nobody touches anything
//   Balanced   shadows and glow, for an entry-level graphics card
//   Showcase   everything on, 60 pictures a second: for a projector and a strong machine
//   Auto       picks a tier from the GPU the browser reports (integrated / software -> low, entry discrete -> balanced),
//              then steps down at run time if the frame rate stays well under the target. Low is the last tier, so there
//              the governor eases the view instead: a steady 30 fps in motion, then fewer pixels.
// The choice is kept in localStorage. On the light tiers a resting camera only draws what changed (still.ts). A hidden tab
// draws nothing at all: the browser stops requestAnimationFrame, and the simulation runs on it.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { advance, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { paintDetail } from "./paint";
import { started, startUp } from "./startup";

export type Tier = "eco" | "low" | "balanced" | "high";
export type GfxSetting = "auto" | "eco" | "balanced" | "high";
export interface Gfx {
  tier: Tier;
  light: boolean;       // no sun shadows, no post-processing: one simple pass, and only the changes at rest
  dpr: number;          // max device pixel ratio
  fps: number;          // frame cap at rest (window focused)
  fpsActive: number;    // frame cap while the camera moves
  idle: number;         // frame cap when nobody has touched anything for `idleAfter` seconds
  idleAfter: number;
  shadows: boolean;     // real-time sun shadows (else the baked contact shadow only)
  shadowMap: number;    // shadow map size (texels)
  shadowEvery: number;  // shadow map refresh: every n rendered frames (robots / AGVs move)
  reflections: boolean; // mirror floor: one more scene render per frame
  post: boolean;        // bloom on HDR emissives + SMAA + tone mapping pass
  ao: boolean;          // N8AO ambient occlusion
  lights: number;       // dynamic point lights for alarm beacons (each one costs on every lit pixel)
}
export const TIERS: Record<Tier, Gfx> = {
  eco: { tier: "eco", light: true, dpr: 1, fps: 15, fpsActive: 30, idle: 4, idleAfter: 40, shadows: false, shadowMap: 1024, shadowEvery: 0, reflections: false, post: false, ao: false, lights: 0 },
  low: { tier: "low", light: true, dpr: 1, fps: 30, fpsActive: 60, idle: 10, idleAfter: 240, shadows: false, shadowMap: 1024, shadowEvery: 0, reflections: false, post: false, ao: false, lights: 0 },
  balanced: { tier: "balanced", light: false, dpr: 1.25, fps: 30, fpsActive: 60, idle: 10, idleAfter: 240, shadows: true, shadowMap: 2048, shadowEvery: 2, reflections: false, post: true, ao: false, lights: 2 },
  high: { tier: "high", light: false, dpr: 1.75, fps: 60, fpsActive: 60, idle: 20, idleAfter: 600, shadows: true, shadowMap: 2048, shadowEvery: 1, reflections: true, post: true, ao: true, lights: 2 },
};
export const GFX_LABEL: Record<GfxSetting, string> = { auto: "Auto", eco: "Eco", balanced: "Balanced", high: "Showcase" };
export const TIER_LABEL: Record<Tier, string> = { eco: "Eco", low: "Light", balanced: "Balanced", high: "Showcase" };
const IDLE_FPS = 8;          // window in the background (still visible on another screen)
const ORDER: Tier[] = ["low", "balanced", "high"];
const KEY = "roottwin.gfx";

/** GPU string -> tier. The browser exposes the renderer name (ANGLE on Windows); most laptops run the browser on the
 *  integrated GPU unless Windows is told otherwise. */
export function tierForGpu(renderer: string, cores = 8, memGb = 8): Tier {
  const r = renderer.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|software|basic render/.test(r)) return "low";
  if (/intel|uhd|iris|hd graphics|mali|adreno|powervr|radeon\(tm\) (vega|graphics)|radeon graphics/.test(r)) return "low";
  if (cores <= 4 || memGb <= 4) return "low";
  if (/\bmx ?\d{3}\b|gt ?\d{3,4}\b|gtx ?(9|10)\d{2}m?\b|quadro (p|t)\d{3,4}\b|rx ?(5[0-6]\d|6[0-4]\d)\b/.test(r)) return "balanced";
  return "high";
}

const store = {
  setting: ((): GfxSetting => { try { const s = localStorage.getItem(KEY); return s === "low" ? "eco" : s && s in GFX_LABEL ? (s as GfxSetting) : "auto"; } catch { return "auto"; } })(),
  auto: null as Tier | null,       // what auto picked (and stepped down to)
  gpu: "",
  listeners: new Set<() => void>(),
  motion: 60,                      // frame cap in motion and share of the pixels, lowered by the governor on Low
  scale: 1,
  current: TIERS.balanced,
  canvas: 0,                       // counts the canvases: see useCanvasKey
};
/** The tier must be known before the canvas exists (antialiasing, shader programs), so the GPU's name is read once from a
 *  throw-away context. FrameDriver asks the real one if this fails. */
function probeGpu() {
  if (typeof document === "undefined") return;
  try {
    const ctx = document.createElement("canvas").getContext("webgl2", { powerPreference: "high-performance" });
    if (!ctx) return;
    pickAuto(ctx);
    ctx.getExtension("WEBGL_lose_context")?.loseContext();
  } catch { /* no WebGL: the canvas reports it */ }
}
function pickAuto(ctx: WebGLRenderingContext | WebGL2RenderingContext) {
  const ext = ctx.getExtension("WEBGL_debug_renderer_info");
  store.gpu = String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER));
  const nav = navigator as Navigator & { deviceMemory?: number };
  const hand = nav.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820;                // a phone or a small tablet: cool and quiet, whatever it could do
  store.auto = hand ? "low" : tierForGpu(store.gpu, nav.hardwareConcurrency ?? 8, nav.deviceMemory ?? 8);
}
probeGpu();
const resolve = () => {
  const t = TIERS[store.setting === "auto" ? (store.auto ?? "balanced") : store.setting];
  store.current = t.light ? { ...t, fpsActive: Math.min(t.fpsActive, store.motion), dpr: t.dpr * store.scale } : t;
  paintDetail.value = store.current.light ? 0 : 1;            // no relief texture on integrated GPUs
};
resolve();
const emit = () => { resolve(); store.listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { store.listeners.add(l); return () => store.listeners.delete(l); };

export const gfx = {
  get setting() { return store.setting; },
  get current() { return store.current; },
  get gpu() { return store.gpu; },
  set(s: GfxSetting) {
    const light = store.current.light;
    store.setting = s; try { localStorage.setItem(KEY, s); } catch { /* private mode */ }
    resolve(); if (store.current.light !== light) store.canvas++;
    emit();
  },
};
/** Key of the canvas. Antialiasing and the kept buffer are fixed when a canvas is made, so a person who changes between a
 *  light and a full setting gets a new one. The governor stepping down by itself keeps the picture as it is. */
export const useCanvasKey = () => useSyncExternalStore(subscribe, () => store.canvas);
export const useGfx = () => useSyncExternalStore(subscribe, () => store.current);
/** Pixel ratio of the canvas: at most `max` on a sharp screen, 1 on Low, less when the governor asks for it. */
export const pixelRatio = (g: Gfx, max = g.dpr) => (g.dpr <= 1 ? g.dpr : Math.max(1, Math.min(max, window.devicePixelRatio || 1)));
export const useGfxSetting = () => useSyncExternalStore(subscribe, () => store.setting);

/** Live numbers for the stats overlay (updated twice a second). */
export const perfStats = { fps: 0, ms: 0, calls: 0, tris: 0, tier: "balanced" as Tier, stepped: false, still: 0 };             // still: share of the picture that did not have to be drawn (still.ts)

/** How many pictures a second the scene itself needs. A scene that knows that nothing in it moves says so (a paused shift), and
 *  the driver looks for changes a few times a second instead of thirty. Camera motion is not touched by it. */
export const need = { fps: Infinity };
/** Interaction boost: camera motion (drag, wheel, fly-to) renders at fpsActive until it settles. */
let activeUntil = 0;
let wakeUp: (() => void) | null = null;                 // the driver sleeps between two pictures: this ends the nap
export const markActive = (ms = 400) => { activeUntil = Math.max(activeUntil, performance.now() + ms); wakeUp?.(); };
/** The last sign of life: a hand on the mouse, or a show that runs by itself (it calls this while it runs). */
let touched = 0;
export const stayAwake = () => { const now = performance.now(), long = now - touched > 5000; touched = now; if (long) wakeUp?.(); };
if (import.meta.env.DEV && typeof window !== "undefined") Object.assign(window, { __nap: () => { touched = -1e9; } });       // measurements do not wait for the idle time

/** Twice a second: is the frame rate held? Returns what to give up when it is not. `ms` = work of the browser per frame:
 *  fewer pixels only help while the GPU is the slow one. */
export function governor(g: Gfx, auto: boolean) {
  let slow = 0, rough = 0, dull = 0;
  return (fps: number, ms: number, moving: boolean): "tier" | "motion" | "pixels" | null => {
    const target = moving ? g.fpsActive : g.fps;
    if (!g.light) {
      slow = auto && fps < target * 0.7 ? slow + 1 : 0;
      return slow >= 8 ? "tier" : null;                                      // 4 s well under target
    }
    if (moving && g.fpsActive > g.fps) {
      rough = Math.max(0, rough + (fps < target * 0.7 ? 1 : -1));       // moves are short: counted over several of them
      return rough >= 4 ? "motion" : null;
    }
    dull = fps < target * 0.9 && ms < 600 / target ? dull + 1 : 0;
    return dull >= 6 && g.dpr > 0.75 ? "pixels" : null;                      // 3 s without holding 30 fps
  };
}

/** Inside <Canvas frameloop="never">: detects the GPU once, then renders frames itself (cap, idle, shadow refresh). */
export function FrameDriver() {
  const gl = useThree((s) => s.gl);
  const g = useGfx();
  useEffect(() => {                                  // GPU detection, once per renderer
    if (store.auto) return;
    pickAuto(gl.getContext());
    emit();
  }, [gl]);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;                  // refreshed below, every `shadowEvery` frames
    gl.shadowMap.needsUpdate = true;
    gl.info.autoReset = false;                        // count every pass of a frame (composer, reflections, shadows)
    let raf = 0, nap = 0, last = 0, frames = 0, n = 0, t0 = performance.now(), warm = t0 + 4000, cpu = 0;
    const ready = startUp(gl), judge = governor(g, store.setting === "auto");
    // A callback on every refresh of the screen costs the browser a fifth of a processor core, even if it does nothing. So
    // the driver sleeps until shortly before the next picture is due.
    const next = (interval: number) => {
      const wait = interval - (performance.now() - last) - 12;
      if (wait > 12) nap = window.setTimeout(() => { nap = 0; raf = requestAnimationFrame(loop); }, wait); else raf = requestAnimationFrame(loop);
    };
    wakeUp = () => { if (!nap) return; clearTimeout(nap); nap = 0; raf = requestAnimationFrame(loop); };
    const loop = (now: number) => {
      if (!ready(now)) { raf = requestAnimationFrame(loop); t0 = now; warm = now + 4000; return; }          // files and shaders first (startup.ts)
      const asleep = now > activeUntil && now - touched > g.idleAfter * 1000;
      const cap = now < activeUntil && document.hasFocus() ? g.fpsActive : Math.min(need.fps, !document.hasFocus() ? Math.min(IDLE_FPS, g.fps) : asleep ? g.idle : g.fps);        // a scene that needs four never gets ten because nobody looks
      const interval = 1000 / cap;
      if (now - last < interval - 3) { next(interval); return; }          // -3 ms: vsync jitter, so 30 fps on 60 Hz is every 2nd frame
      last = now;
      if (g.shadows && (g.shadowEvery <= 1 || frames % g.shadowEvery === 0)) gl.shadowMap.needsUpdate = true;
      frames++;
      gl.info.reset();
      const c0 = performance.now();
      advance(now / 1000);                            // frameloop "never": timestamp in seconds
      cpu += performance.now() - c0;
      started();
      n++;
      if (now - t0 >= 500) {                          // stats twice a second, and auto step-down
        const fps = (n * 1000) / (now - t0);
        Object.assign(perfStats, { fps, ms: cpu / n, calls: gl.info.render.calls, tris: gl.info.render.triangles, tier: g.tier });
        const ease = document.hasFocus() && !asleep && now > warm ? judge(fps, cpu / n, now < activeUntil) : null;
        if (ease) {
          if (ease === "tier") { store.auto = ORDER[ORDER.indexOf(g.tier) - 1]; perfStats.stepped = true; }
          else if (ease === "motion") store.motion = g.fps;
          else store.scale *= 0.85;
          emit();                                       // new settings: this effect starts over
        }
        t0 = now; n = 0; cpu = 0;
      }
      next(interval);
    };
    raf = requestAnimationFrame(loop);
    const wake = () => { stayAwake(); markActive(1500); };
    stayAwake();
    window.addEventListener("pointermove", stayAwake, { passive: true });
    window.addEventListener("pointerdown", wake); window.addEventListener("wheel", wake, { passive: true }); window.addEventListener("keydown", wake);
    return () => {
      cancelAnimationFrame(raf); clearTimeout(nap); wakeUp = null;
      window.removeEventListener("pointermove", stayAwake); window.removeEventListener("pointerdown", wake); window.removeEventListener("wheel", wake); window.removeEventListener("keydown", wake);
    };
  }, [gl, g]);
  return null;
}

/** Re-render the calling component `hz` times a second while `active()` holds (and once when it stops). For the few
 *  scene components that show plain React state, now that the memoised canvas no longer follows the HUD refresh. */
export function useRefresh(hz: number, active: () => boolean) {
  const [, set] = useState(0);
  const fn = useRef(active), was = useRef(false);
  fn.current = active;
  useEffect(() => {
    const t = setInterval(() => { const a = fn.current(); if (a || was.current) set((x) => x + 1); was.current = a; }, 1000 / hz);
    return () => clearInterval(t);
  }, [hz]);
}

/** Small-feature culling. Bolts, LEDs and fittings far from the camera cover less than a pixel, yet each one is a draw
 *  call in the main pass and again in the shadow pass. Registered meshes whose bounding sphere projects to under
 *  CULL_PX pixels (radius) go to a layer no camera renders (main, shadow, reflection) until the camera comes closer.
 *  `userData.keep` (faulted, selected, hovered, on the bench...) always stays drawn. */
const CULL_LAYER = 30, CULL_PX = 1;
const cullables = new Set<THREE.Mesh>();
export function detailCull(m: THREE.Mesh) {
  cullables.add(m);
  return () => { cullables.delete(m); m.layers.set(0); };
}
const cv = new THREE.Vector3();
const seen = new WeakSet<THREE.Object3D>();
/** Any plain mesh can be culled when tiny on screen: not instanced sets (their sphere is one instance), fat lines,
 *  overlays drawn without depth test, helpers, or meshes that opt out with `userData.noCull`. */
const cullableMesh = (m: THREE.Mesh) => !(m as THREE.InstancedMesh).isInstancedMesh && !/Line/.test(m.type) && !m.userData.helper && !m.userData.noCull
  && !Array.isArray(m.material) && m.material.depthTest !== false;
export function DetailCull() {
  const tick = useRef(0);
  useFrame(({ camera, size, scene }) => {
    if (tick.current++ % 2) return;                    // every other frame is plenty
    if (tick.current % 60 === 1) scene.traverse((o) => {   // pick up meshes mounted since (props, stations, workers...)
      const m = o as THREE.Mesh;
      if (!m.isMesh || seen.has(m)) return;
      seen.add(m);
      if (cullableMesh(m)) cullables.add(m);
    });
    const cam = camera as THREE.PerspectiveCamera;
    const k = size.height / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov ?? 40) / 2);
    for (const m of cullables) {
      if (!m.parent) { cullables.delete(m); seen.delete(m); m.layers.set(0); continue; }   // unmounted
      if (!m.visible) { if (m.layers.mask !== 1) m.layers.set(0); continue; }                  // drawn by its batch, still clickable
      const g = m.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const bs = g.boundingSphere!;
      cv.copy(bs.center).applyMatrix4(m.matrixWorld);
      const px = ((bs.radius * m.matrixWorld.getMaxScaleOnAxis()) / Math.max(0.05, cv.distanceTo(cam.position))) * k;
      const layer = px < CULL_PX && !m.userData.keep ? CULL_LAYER : 0;
      if (m.layers.mask !== 1 << layer) m.layers.set(layer);
    }
  });
  return null;
}
