import { describe, expect, it } from "vitest";
import { governor, TIERS, tierForGpu, type Gfx } from "./perf";

describe("graphics tiers", () => {
  it("picks a tier from the GPU the browser reports", () => {
    expect(tierForGpu("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("low");
    expect(tierForGpu("ANGLE (NVIDIA, NVIDIA GeForce MX250 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("balanced");
    expect(tierForGpu("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("high");
    expect(tierForGpu("Google SwiftShader")).toBe("low");
    expect(tierForGpu("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)", 4, 8)).toBe("low");   // 4 cores
  });
  it("costs only go up with the tier", () => {
    const [e, l, b, h] = [TIERS.eco, TIERS.low, TIERS.balanced, TIERS.high];
    expect(e.light && l.light && !b.light && !h.light).toBe(true);
    expect(e.fps < l.fps && e.fpsActive < l.fpsActive && e.idle < l.idle && e.idleAfter < l.idleAfter).toBe(true);
    expect([e.shadows, e.reflections, e.post, e.ao, e.lights]).toEqual([false, false, false, false, 0]);
    expect(l.dpr <= b.dpr && b.dpr <= h.dpr).toBe(true);
    expect(l.fps <= b.fps && b.fps <= h.fps).toBe(true);
    expect([l.shadows, l.reflections, l.post, l.ao, l.lights]).toEqual([false, false, false, false, 0]);
    expect(h.reflections && h.ao && !b.reflections && !b.ao).toBe(true);
  });
});

describe("governor", () => {
  const run = (g: Gfx, auto: boolean, n: number, fps: number, ms: number, moving: boolean) => { const judge = governor(g, auto); return Array.from({ length: n }, () => judge(fps, ms, moving)).find(Boolean) ?? null; };
  const calm: Gfx = { ...TIERS.low, fpsActive: 30 };
  it("leaves a view alone that holds its frame rate", () => {
    expect(run(TIERS.low, true, 50, 30, 12, false)).toBeNull();
    expect(run(TIERS.low, true, 50, 52, 12, true)).toBeNull();
    expect(run(TIERS.balanced, true, 50, 30, 12, false)).toBeNull();
  });
  it("steps down a tier on Auto only", () => {
    expect(run(TIERS.balanced, true, 8, 15, 12, false)).toBe("tier");
    expect(run(TIERS.balanced, true, 7, 15, 12, false)).toBeNull();
    expect(run(TIERS.balanced, false, 50, 15, 12, false)).toBeNull();
  });
  it("on Low first steadies the motion, then draws fewer pixels", () => {
    expect(run(TIERS.low, true, 4, 33, 12, true)).toBe("motion");
    expect(run(calm, true, 6, 24, 12, true)).toBe("pixels");
    expect(run(calm, true, 6, 24, 25, true)).toBeNull();                        // the browser is the slow one: no use
    expect(run({ ...calm, dpr: 0.7225 }, true, 50, 20, 12, false)).toBeNull();   // twice at most
  });
  it("counts short camera moves together", () => {
    const judge = governor(TIERS.low, true), out: unknown[] = [];
    for (let i = 0; i < 4; i++) { out.push(judge(30, 12, false)); out.push(judge(30, 12, true)); }
    expect(out.pop()).toBe("motion");
  });
});
