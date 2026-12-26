// One material for every painted, cast or machined surface of the factory. Colour, roughness, metalness, relief and glow
// sit in the vertices (merge.ts), so a whole machine is one draw call and nothing is re-uploaded between two machines.
// Extras a plain MeshStandardMaterial does not have:
//   - a fine relief + roughness texture projected in metres along the main axis of each face (no UVs needed), skipped on
//     the Low tier: a normal map costs an integrated GPU a quarter of its frame
//   - oil and dust near the floor (world height), for the finishes that ask for it
//   - `over`: a colour laid over the paint (fault red, X-ray blue, thermal camera, grey context), without a new shader
import * as THREE from "three";
import type { MatName } from "../twin/types";
import type { Finish } from "./merge";

/** Presets of materials.ts that need no texture of their own and are not see-through: these are painted and merged. */
const FINISH: Partial<Record<MatName, Finish>> = {
  robotOrange: { color: "#f06a0f", rough: 0.36, metal: 0.08, relief: 0.35, grime: true },
  robotYellow: { color: "#f2b705", rough: 0.36, metal: 0.08, relief: 0.35, grime: true },
  graphite: { color: "#2f343c", rough: 0.48, metal: 0.3, relief: 0.4, grime: true },
  castIron: { color: "#555b64", rough: 0.6, metal: 0.45, relief: 1, grime: true },
  steel: { color: "#a7adb5", rough: 0.33, metal: 0.95, relief: 0.12 },
  chrome: { color: "#e8ecf1", rough: 0.09, metal: 1 },
  brushedAlu: { color: "#c3c9d1", rough: 0.42, metal: 0.88, relief: 0.15 },
  anodized: { color: "#9aa3ad", rough: 0.45, metal: 0.8, relief: 0.15 },
  copper: { color: "#c46a3a", rough: 0.3, metal: 1 },
  brass: { color: "#c9a24a", rough: 0.32, metal: 1 },
  rubber: { color: "#1b1d21", rough: 0.9, metal: 0, relief: 0.4 },
  smokedGlass: { color: "#10182a", rough: 0.07, metal: 0.25 },
  sheetWhite: { color: "#e4e7ea", rough: 0.36, metal: 0.12, relief: 0.2, grime: true },
  sheetGrey: { color: "#7d8691", rough: 0.42, metal: 0.25, relief: 0.35, grime: true },
  paintBlue: { color: "#285a94", rough: 0.36, metal: 0.12, relief: 0.35, grime: true },
  paintRed: { color: "#b3201f", rough: 0.4, metal: 0.1, relief: 0.35, grime: true },
  paintGreen: { color: "#2f7d4f", rough: 0.4, metal: 0.1, relief: 0.35, grime: true },
  safetyYellow: { color: "#e3a50c", rough: 0.4, metal: 0.08, relief: 0.35, grime: true },
  cabinet: { color: "#c9ccd1", rough: 0.44, metal: 0.15, relief: 0.3, grime: true },
  plasticBlack: { color: "#1d2127", rough: 0.52, metal: 0, relief: 0.2 },
  ledGreen: { color: "#22c55e", rough: 0.4, metal: 0, glow: 3 },
  ledRed: { color: "#ef4444", rough: 0.4, metal: 0, glow: 3 },
  ledBlue: { color: "#38bdf8", rough: 0.4, metal: 0, glow: 2.5 },
  ledWhite: { color: "#fff7ed", rough: 0.4, metal: 0, glow: 3 },
};
const tinted = new Map<string, Finish>();
/** Finish of a preset (optionally tinted), or null when it needs its own material (textured, see-through). */
export function finishOf(name: MatName, tint?: string): Finish | null {
  const f = FINISH[name];
  if (!f || !tint) return f ?? null;
  const k = name + tint;
  if (!tinted.has(k)) tinted.set(k, { ...f, color: tint });
  return tinted.get(k)!;
}

// ------------------------------------------------------------------ the material
let detailTex: THREE.Texture | null = null;
/** Tileable 256 px map, 40 cm on the part: RG = slope of a soft casting / powder-coat relief, B = roughness blotches. */
function detailMap() {
  if (detailTex) return detailTex;
  const S = 256;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const noise = (cell: number) => {                            // tileable smooth value noise
    const n = S / cell, g = Array.from({ length: n * n }, rnd), at = (i: number, j: number) => g[(j % n) * n + (i % n)], s = (t: number) => t * t * (3 - 2 * t);
    return (x: number, y: number) => {
      const i = Math.floor(x / cell), j = Math.floor(y / cell), u = s(x / cell - i), w = s(y / cell - j);
      return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
    };
  };
  const fine = noise(4), mid = noise(8), wide = noise(32), blot = noise(64);
  const h = new Float32Array(S * S), out = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = fine(x, y) * 0.45 + mid(x, y) * 0.7 + wide(x, y) * 0.6;
  const at = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = (y * S + x) * 4;
    out[k] = 128 - (at(x + 1, y) - at(x - 1, y)) * 150;
    out[k + 1] = 128 - (at(x, y + 1) - at(x, y - 1)) * 150;
    out[k + 2] = 255 * (blot(x, y) * 0.6 + wide(x, y) * 0.4);
    out[k + 3] = 255;
  }
  const t = (detailTex = new THREE.DataTexture(out, S, S));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
const TILES = "2.5";                                           // detail tiles per metre
/** Relief strength of the detail map for every painted surface; 0 (Low tier) skips the texture fetch. */
export const paintDetail = { value: 1 };

export class PaintMaterial extends THREE.MeshStandardMaterial {
  /** Linear colour laid over the paint, w = how much of it. */
  readonly over = { value: new THREE.Vector4(0, 0, 0, 0) };
  /** 1 = pure matte colour, no metal and no reflections (thermal camera). */
  readonly matte = { value: 0 };
  /** Multiplies the glow of the self-lit vertices (beacons pulse). */
  readonly gain = { value: 1 };

  constructor(p?: THREE.MeshStandardMaterialParameters) {
    super({ roughness: 1, metalness: 1, ...p });
    this.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { over: this.over, matte: this.matte, gain: this.gain, detail: paintDetail, detailMap: { value: detailMap() } });
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", `#include <common>
attribute vec4 aTint; attribute vec4 aSurf;
varying vec4 vTint; varying vec4 vSurf; varying vec3 vObjP; varying vec3 vObjN; varying float vHeight;`)
        .replace("#include <project_vertex>", `#include <project_vertex>
  vTint = vec4(mix(pow(aTint.rgb * 0.9478672986 + 0.0521327014, vec3(2.4)), aTint.rgb * 0.0773993808, vec3(lessThanEqual(aTint.rgb, vec3(0.04045)))), aTint.w * 4.0);
  vSurf = aSurf; vObjP = position; vObjN = normal;
  vec4 atWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    atWorld = instanceMatrix * atWorld;
  #endif
  vHeight = (modelMatrix * atWorld).y;`);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", `#include <common>
uniform vec4 over; uniform float matte; uniform float gain; uniform float detail; uniform sampler2D detailMap; uniform mat3 normalMatrix;
varying vec4 vTint; varying vec4 vSurf; varying vec3 vObjP; varying vec3 vObjN; varying float vHeight;`)
        .replace("#include <color_fragment>", `#include <color_fragment>
  vec3 slope = vec3(0.0); float blotch = 0.5;
  if (detail > 0.0) {                                          // relief along the face's main axis
    vec3 an = abs(vObjN);
    bool alongX = an.x > an.y && an.x > an.z, alongY = !alongX && an.y > an.z;
    vec3 d = texture2D(detailMap, (alongX ? vObjP.zy : alongY ? vObjP.xz : vObjP.xy) * ${TILES}).xyz;
    vec2 s = (d.xy - 0.502) * vSurf.z * detail;
    slope = alongX ? vec3(0.0, s.y, s.x) : alongY ? vec3(s.x, 0.0, s.y) : vec3(s, 0.0);
    blotch = d.z;
  }
  float grime = vSurf.w * (1.0 - smoothstep(0.02, 0.5, vHeight));
  diffuseColor.rgb *= vTint.rgb * (1.0 - 0.4 * grime);
  diffuseColor.rgb = mix(diffuseColor.rgb, over.rgb, over.w);`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(clamp(roughness * vSurf.x * (0.82 + 0.36 * blotch), 0.05, 1.0), 0.34, grime * 0.5);\n  roughnessFactor = mix(roughnessFactor, 1.0, matte);")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metalness * vSurf.y * (1.0 - matte);")
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n  if (detail > 0.0) normal = normalize(normal + normalMatrix * slope * faceDirection);")
        // bare metal mirrors the lamps of the HDRI at 5-20 times the paper white: rolled off, polished chrome keeps its sparkle
        .replace("#include <transmission_fragment>", `#include <transmission_fragment>
  float shine = max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)), room = mix(0.4, 2.4, smoothstep(0.26, 0.08, roughnessFactor));
  if (shine > 0.35) totalSpecular *= (0.35 + (shine - 0.35) / (1.0 + (shine - 0.35) / room)) / shine;`)
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += vTint.rgb * vTint.w * gain * (1.0 - over.w);");
    };
    this.customProgramCacheKey = () => "paint";
  }
}

/** The shared instance: everything in its normal state. */
export const paintMaterial = new PaintMaterial();
/** Paint seen through (ghosted machines, X-rayed covers): same shader, blended, writes no depth. */
export const seeThrough = () => new PaintMaterial({ transparent: true, depthWrite: false });
