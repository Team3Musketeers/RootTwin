// Start-up of the 3D view. The graphics driver builds a shader when its material is first drawn, and the page stands
// still until it is done. Drawn while the factory streams in, the materials wait for each other: 14 s in a row with an
// empty shader cache. So nothing is drawn until the files are in. Then a frame is compiled instead of drawn, every pass
// of it: that starts all the shaders, and the driver builds them side by side while the loading screen keeps moving.
import { useSyncExternalStore } from "react";
import { advance } from "@react-three/fiber";
import { useProgress } from "@react-three/drei";
import * as THREE from "three";

export type Phase = "files" | "shaders" | "ready";
const IDLE_MS = 250;                                   // no file for this long: the scene is there
const MOUNT_MS = 600;                                  // React shows what a file brought up to half a second later
const FILES_MAX = 30_000, SHADERS_MAX = 20_000;        // a missing file or a stuck driver never blocks the view

const state = { phase: "files" as Phase, gl: null as THREE.WebGLRenderer | null, listeners: new Set<() => void>() };
const go = (phase: Phase) => { state.phase = phase; state.listeners.forEach((l) => l()); };
/** Real frames are drawn now, not only prepared. */
export const isReady = () => state.phase === "ready";
/** What the loading screen waits for: "ready" once the first frame is on screen. */
export const usePhase = () => useSyncExternalStore((l) => { state.listeners.add(l); return () => state.listeners.delete(l); }, () => state.phase);

/** Requests that decide what is loaded next (is this file there? which models?): the loading manager does not see them. */
let pending = 0;
export function counted<T>(p: Promise<T>) { pending++; return p.finally(() => { pending--; }); }

/** A frame in which every draw only starts the shaders it needs. Draws made while one is being prepared are real: that is
 *  how the environment map is turned into light, once and for good. */
export function compileFrame(gl: THREE.WebGLRenderer, seconds: number, frame: (t: number) => void = advance) {
  const draw = gl.render;
  let nested = false;
  gl.render = (scene, camera) => {
    if (nested) { draw.call(gl, scene, camera); return; }
    nested = true;
    try { gl.compile(scene, camera); } finally { nested = false; }
  };
  try { frame(seconds); } finally { gl.render = draw; }
}

/** Called every animation frame until the view is ready. True: draw this frame. */
export function startUp(gl: THREE.WebGLRenderer) {
  let last = performance.now(), idle = 0, since = last, looked = 0;
  if (state.gl !== gl) { state.gl = gl; go("files"); }
  gl.debug.checkShaderErrors = import.meta.env.DEV;     // reading each shader's log is one more wait
  const programs = () => (gl.info.programs ?? []) as unknown as { isReady(): boolean }[];
  return (now: number): boolean => {
    if (state.phase === "ready") return true;
    if (state.phase === "files") {
      idle = useProgress.getState().active || pending ? 0 : idle + Math.min(50, now - last);   // counts frames, not time the page stood still
      last = now;
      if (idle < IDLE_MS && now - since < FILES_MAX) return false;
      since = now;
      go("shaders");
    } else if (now - since > SHADERS_MAX) return true;
    const built = programs().every((p) => p.isReady());
    if (!built && now - looked < 250) return false;
    looked = now;
    const known = programs().length;                     // whatever was mounted since the last look brings its own shaders
    compileFrame(gl, now / 1000);
    return built && programs().length === known && known > 0 && now - since > MOUNT_MS - IDLE_MS;
  };
}
/** After the first frame was drawn. */
export const started = () => { if (state.phase !== "ready") go("ready"); };
