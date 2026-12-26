// Paint that can break: ragged dark pits with an amber edge, worked out in the space of the piece, so they follow any
// curve (a raceway, a tooth flank, a thread) and never float above it. One shader for every kind of surface damage.
import * as THREE from "three";
import { PaintMaterial } from "../../scene3d/paint";

export const SPOTS = 48;
export class WornMaterial extends PaintMaterial {
  /** Centre of each pit in the space of the piece (m), w = its radius now. */
  readonly spots = { value: Array.from({ length: SPOTS }, () => new THREE.Vector4(0, 0, 0, 0)) };
  /** Cells per metre of the noise that tears the edges. */
  readonly grain = { value: 300 };
  readonly edge = { value: new THREE.Color("#f0a020") };
  /** Counts the changes of the pits: still.ts looks at it to know whether to draw. */
  stamp = 0;
  /** 1 = the pit itself glows (a broken bar that arcs). */
  readonly ember = { value: 0 };

  constructor() {
    super();
    const base = this.onBeforeCompile;
    this.onBeforeCompile = (sh, renderer) => {
      base.call(this, sh, renderer);
      Object.assign(sh.uniforms, { spots: this.spots, grain: this.grain, edge: this.edge, ember: this.ember });
      const after = (a: string, b: string) => { if (!sh.fragmentShader.includes(a)) throw new Error("paint shader changed"); sh.fragmentShader = sh.fragmentShader.replace(a, `${a}\n${b}`); };
      after("#include <common>", `uniform vec4 spots[${SPOTS}]; uniform float grain; uniform vec3 edge; uniform float ember;
float cell(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float rag(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cell(i), cell(i + vec3(1, 0, 0)), f.x), mix(cell(i + vec3(0, 1, 0)), cell(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(cell(i + vec3(0, 0, 1)), cell(i + vec3(1, 0, 1)), f.x), mix(cell(i + vec3(0, 1, 1)), cell(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`);
      after("diffuseColor.rgb = mix(diffuseColor.rgb, over.rgb, over.w);", `  float pit = 0.0, brim = 0.0, near = 9.0; vec3 crumble = vec3(0.0);
  for (int i = 0; i < ${SPOTS}; i++) if (spots[i].w > 0.0) near = min(near, distance(vObjP, spots[i].xyz) / spots[i].w);
  if (near < 1.7) {
    vec3 g = vObjP * grain; float n = rag(g);
    near += (n - 0.5) * 0.8 + (rag(g * 2.9) - 0.5) * 0.35;
    pit = 1.0 - smoothstep(0.84, 0.96, near); brim = (1.0 - smoothstep(1.16, 1.28, near)) * (1.0 - pit);
    if (pit > 0.0) crumble = (vec3(rag(g + vec3(0.35, 0, 0)), rag(g + vec3(0, 0.35, 0)), rag(g + vec3(0, 0, 0.35))) - n) * 2.4 * pit;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.017, 0.012, 0.01) * (0.5 + n), pit);
    diffuseColor.rgb = mix(diffuseColor.rgb, edge, brim);
  }`);
      after("roughnessFactor = mix(roughnessFactor, 1.0, matte);", "  roughnessFactor = mix(roughnessFactor, 0.92, max(pit, brim));");
      after("float metalnessFactor = metalness * vSurf.y * (1.0 - matte);", "  metalnessFactor *= 1.0 - max(pit * 0.85, brim);");
      after("normal = normalize(normal + normalMatrix * slope * faceDirection);", "  if (pit > 0.0) normal = normalize(normal - normalMatrix * crumble * faceDirection);");
      after("totalEmissiveRadiance += vTint.rgb * vTint.w * gain * (1.0 - over.w);", "  totalEmissiveRadiance += edge * (brim * 0.42 + pit * ember * 0.8);");
    };
    this.customProgramCacheKey = () => "paint-worn";
  }
}
