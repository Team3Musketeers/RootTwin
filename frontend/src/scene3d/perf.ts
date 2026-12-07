// Graphics tiers and the frame governor. The 3D view is by far the heaviest thing the app does, so this decides how
// much of it to pay for on the machine it runs on (pixel ratio, frame rate, sun shadows, floor reflections,
// post-processing, dynamic lights) and drives the render loop itself: frames are capped, rendered faster only while the
// camera moves, and slowed right down when the window is in the background.
//   Auto: picks a tier from the GPU the browser reports (integrated / software -> low, entry discrete -> balanced),
//   then steps down at run time if the frame rate stays well under the target. The choice is kept in localStorage.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { advance, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

export type Tier = "low" | "balanced" | "high";
export type GfxSetting = Tier | "auto";
export interface Gfx {
  tier: Tier;
  dpr: number;          // max device pixel ratio
  fps: number;          // frame cap at rest (window focused)
  fpsActive: number;    // frame cap while the camera moves
  shadows: boolean;     // real-time sun shadows (else the baked contact shadow only)
  shadowMap: number;    // shadow map size (texels)
  shadowEvery: number;  // shadow map refresh: every n rendered frames (robots / AGVs move)
  reflections: boolean; // mirror floor: one more scene render per frame
  post: boolean;        // bloom on HDR emissives + SMAA + tone mapping pass
  ao: boolean;          // N8AO ambient occlusion
  lights: number;       // dynamic point lights for alarm beacons (each one costs on every lit pixel)
}
export const TIERS: Record<Tier, Gfx> = {
  low: { tier: "low", dpr: 1, fps: 30, fpsActive: 30, shadows: false, shadowMap: 1024, shadowEvery: 0, reflections: false, post: false, ao: false, lights: 0 },
  balanced: { tier: "balanced", dpr: 1.25, fps: 30, fpsActive: 60, shadows: true, shadowMap: 2048, shadowEvery: 2, reflections: false, post: true, ao: false, lights: 2 },
  high: { tier: "high", dpr: 1.75, fps: 60, fpsActive: 60, shadows: true, shadowMap: 2048, shadowEvery: 1, reflections: true, post: true, ao: true, lights: 2 },
};
export const TIER_LABEL: Record<GfxSetting, string> = { auto: "Auto", low: "Low (laptop)", balanced: "Balanced", high: "High" };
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
  setting: ((): GfxSetting => { try { const s = localStorage.getItem(KEY); return s && s in TIER_LABEL ? (s as GfxSetting) : "auto"; } catch { return "auto"; } })(),
  auto: null as Tier | null,       // what auto picked (and stepped down to)
  gpu: "",
  listeners: new Set<() => void>(),
  current: TIERS.balanced,
};
const resolve = () => (store.current = TIERS[store.setting === "auto" ? (store.auto ?? "balanced") : store.setting]);
resolve();
const emit = () => { resolve(); store.listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { store.listeners.add(l); return () => store.listeners.delete(l); };

export const gfx = {
  get setting() { return store.setting; },
  get current() { return store.current; },
  get gpu() { return store.gpu; },
  set(s: GfxSetting) { store.setting = s; try { localStorage.setItem(KEY, s); } catch { /* private mode */ } emit(); },
};
export const useGfx = () => useSyncExternalStore(subscribe, () => store.current);
export const useGfxSetting = () => useSyncExternalStore(subscribe, () => store.setting);

/** Live numbers for the stats overlay (updated twice a second). */
export const perfStats = { fps: 0, ms: 0, calls: 0, tris: 0, tier: "balanced" as Tier, stepped: false };

/** Interaction boost: camera motion (drag, wheel, fly-to) renders at fpsActive until it settles. */
let activeUntil = 0;
export const markActive = (ms = 400) => { activeUntil = Math.max(activeUntil, performance.now() + ms); };

/** Inside <Canvas frameloop="never">: detects the GPU once, then renders frames itself (cap, idle, shadow refresh). */
export function FrameDriver() {
  const gl = useThree((s) => s.gl);
  const g = useGfx();
  useEffect(() => {                                  // GPU detection, once per renderer
    if (store.auto) return;
    const ctx = gl.getContext(), ext = ctx.getExtension("WEBGL_debug_renderer_info");
    store.gpu = String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER));
    const nav = navigator as Navigator & { deviceMemory?: number };
    store.auto = tierForGpu(store.gpu, nav.hardwareConcurrency ?? 8, nav.deviceMemory ?? 8);
    emit();
  }, [gl]);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;                  // refreshed below, every `shadowEvery` frames
    gl.shadowMap.needsUpdate = true;
    gl.info.autoReset = false;                        // count every pass of a frame (composer, reflections, shadows)
    let raf = 0, last = 0, frames = 0, n = 0, t0 = performance.now(), slow = 0, cpu = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const cap = !document.hasFocus() ? IDLE_FPS : now < activeUntil ? g.fpsActive : g.fps;
      const interval = 1000 / cap;
      if (now - last < interval - 3) return;          // -3 ms: vsync jitter, so 30 fps on 60 Hz is every 2nd frame
      last = now;
      if (g.shadows && (g.shadowEvery <= 1 || frames % g.shadowEvery === 0)) gl.shadowMap.needsUpdate = true;
      frames++;
      gl.info.reset();
      const c0 = performance.now();
      advance(now / 1000);                            // frameloop "never": timestamp in seconds
      cpu += performance.now() - c0;
      n++;
      if (now - t0 >= 500) {                          // stats twice a second, and auto step-down
        const fps = (n * 1000) / (now - t0);
        Object.assign(perfStats, { fps, ms: cpu / n, calls: gl.info.render.calls, tris: gl.info.render.triangles, tier: g.tier });
        const target = now < activeUntil ? g.fpsActive : g.fps;
        if (store.setting === "auto" && document.hasFocus() && fps < target * 0.7) slow++; else slow = 0;
        if (slow >= 8 && store.auto && ORDER.indexOf(store.auto) > 0) {      // 4 s well under target -> one tier down
          store.auto = ORDER[ORDER.indexOf(store.auto) - 1]; perfStats.stepped = true; slow = 0; emit();
        }
        t0 = now; n = 0; cpu = 0;
      }
    };
    raf = requestAnimationFrame(loop);
    const wake = () => markActive(1500);
    window.addEventListener("pointerdown", wake); window.addEventListener("wheel", wake, { passive: true }); window.addEventListener("keydown", wake);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointerdown", wake); window.removeEventListener("wheel", wake); window.removeEventListener("keydown", wake);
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
