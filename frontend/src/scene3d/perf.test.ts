import { describe, expect, it } from "vitest";
import { TIERS, tierForGpu } from "./perf";

describe("graphics tiers", () => {
  it("picks a tier from the GPU the browser reports", () => {
    expect(tierForGpu("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("low");
    expect(tierForGpu("ANGLE (NVIDIA, NVIDIA GeForce MX250 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("balanced");
    expect(tierForGpu("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("high");
    expect(tierForGpu("Google SwiftShader")).toBe("low");
    expect(tierForGpu("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)", 4, 8)).toBe("low");   // 4 cores
  });
  it("costs only go up with the tier", () => {
    const [l, b, h] = [TIERS.low, TIERS.balanced, TIERS.high];
    expect(l.dpr <= b.dpr && b.dpr <= h.dpr).toBe(true);
    expect(l.fps <= b.fps && b.fps <= h.fps).toBe(true);
    expect([l.shadows, l.reflections, l.post, l.ao, l.lights]).toEqual([false, false, false, false, 0]);
    expect(h.reflections && h.ao && !b.reflections && !b.ao).toBe(true);
  });
});
