import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { compileFrame, counted } from "./startup";

describe("start-up", () => {
  it("compiles a frame instead of drawing it, except what a material draws while it is prepared", () => {
    const log: string[] = [], env = new THREE.Scene(), scene = new THREE.Scene(), pass = new THREE.Scene(), camera = new THREE.Camera();
    const gl = {
      render: (s: THREE.Object3D) => { log.push(s === env ? "draw environment" : "draw"); },
      compile: (s: THREE.Object3D) => { log.push(s === scene ? "compile scene" : "compile pass"); if (s === scene) gl.render(env); return new Set(); },
    };
    const draw = gl.render, renderer = gl as unknown as THREE.WebGLRenderer;
    compileFrame(renderer, 1, () => { renderer.render(scene, camera); renderer.render(pass, camera); });
    expect(log).toEqual(["compile scene", "draw environment", "compile pass"]);
    expect(gl.render).toBe(draw);
  });

  it("gives the renderer its draw function back when a frame fails", () => {
    const gl = { render: () => undefined, compile: () => new Set() }, draw = gl.render;
    expect(() => compileFrame(gl as unknown as THREE.WebGLRenderer, 1, () => { throw new Error("frame"); })).toThrow("frame");
    expect(gl.render).toBe(draw);
  });

  it("passes the answer of a counted request through", async () => {
    await expect(counted(Promise.resolve(7))).resolves.toBe(7);
    await expect(counted(Promise.reject(new Error("no")))).rejects.toThrow("no");
  });
});
