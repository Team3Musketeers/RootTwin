// Soft light of the hall: the environment picture (light from every side, reflections) and the cool fill lamp.
// An integrated GPU spends more than half of a frame on these two: three.js looks the picture up four times per pixel and
// works out a highlight for the lamp. On the Low tier one light probe (9 colours: the light that comes from each side,
// blurred) stands for both. The picture is then only looked up for surfaces smooth enough to mirror something.
import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useGfx } from "./perf";

/** Brightness of the environment picture (`environmentIntensity`). */
export const ENVIRONMENT = 0.63;
const FILL = { position: [-10, 14, -12], color: "#d4eaff", intensity: 1.38 } as const;

// Only changes scenes that have a light probe. Rough surfaces blur what they mirror so much that the probe does as well.
const MAPS = THREE.ShaderChunk.lights_fragment_maps, DIFFUSE = "iblIrradiance += getIBLIrradiance( geometryNormal );", MIRROR = "radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );";
THREE.ShaderChunk.lights_fragment_maps = MAPS
  .replace(DIFFUSE, `#ifndef USE_LIGHT_PROBES\n${DIFFUSE}\n#endif`)
  .replace(MIRROR, `#if defined( USE_LIGHT_PROBES ) && defined( ENVMAP_TYPE_CUBE_UV )
  {
    float rough = material.roughness;
    vec3 from = inverseTransformDirection( normalize( mix( reflect( - geometryViewDir, geometryNormal ), geometryNormal, rough * rough ) ), viewMatrix );
    if ( rough > 0.5 ) radiance += max( vec3( 0.0 ), shGetIrradianceAt( from, lightProbe ) ) * RECIPROCAL_PI;
    else radiance += textureCubeUV( envMap, envMapRotation * from, rough ).rgb * envMapIntensity;
  }
#else
${MIRROR}
#endif`);

/** The picture as spherical harmonics: a weighted average of its pixels, every second one in both directions. */
export function harmonics(picture: THREE.Texture | null, brightness = 1) {
  const sh = new THREE.SphericalHarmonics3(), image = picture?.image as { data?: ArrayLike<number>; width: number; height: number } | undefined;
  if (!image?.data) return sh;
  const { data, width: w, height: h } = image, size = data.length / (w * h), basis = new Array<number>(9).fill(0), dir = new THREE.Vector3(), c = new THREE.Vector3();
  const read = picture!.type === THREE.HalfFloatType ? (i: number) => THREE.DataUtils.fromHalfFloat(data[i]) : (i: number) => data[i];
  for (let y = 0; y < h; y += 2) {
    const up = Math.PI * (0.5 - (y + 1) / h), share = Math.cos(up) * ((4 * Math.PI) / w) * ((2 * Math.PI) / h) * brightness;       // solid angle of four pixels
    for (let x = 0; x < w; x += 2) {
      const turn = 2 * Math.PI * ((x + 1) / w - 0.5), i = (y * w + x) * size;
      dir.set(Math.cos(up) * Math.cos(turn), Math.sin(up), Math.cos(up) * Math.sin(turn));
      THREE.SphericalHarmonics3.getBasisAt(dir, basis);
      c.set(read(i), read(i + 1), read(i + 2)).multiplyScalar(share);
      sh.coefficients.forEach((k, j) => k.addScaledVector(c, basis[j]));
    }
  }
  return sh;
}
/** Adds a far lamp shining from `position`. */
export function addLamp(sh: THREE.SphericalHarmonics3, position: readonly [number, number, number], color: THREE.ColorRepresentation, intensity: number) {
  const basis = new Array<number>(9).fill(0), c = new THREE.Color(color).multiplyScalar(intensity);
  THREE.SphericalHarmonics3.getBasisAt(new THREE.Vector3(...position).normalize(), basis);
  sh.coefficients.forEach((k, j) => k.addScaledVector(new THREE.Vector3(c.r, c.g, c.b), basis[j]));
  return sh;
}

/** The fill lamp, or on Low the probe that stands for it and the environment. `dim`: the hall dimmer. */
export function SoftLight({ dim = () => 1 }: { dim?: () => number }) {
  const low = useGfx().light, scene = useThree((s) => s.scene);
  const lamp = useRef<THREE.DirectionalLight>(null), probe = useRef<THREE.LightProbe>(null), taken = useRef<THREE.Texture | null>();
  useFrame(() => {
    if (lamp.current) lamp.current.intensity = FILL.intensity * dim();
    const p = probe.current;
    if (!p) { taken.current = undefined; return; }
    if (taken.current !== scene.environment) {                 // the picture arrives after the first frames
      taken.current = scene.environment;
      p.sh = addLamp(harmonics(scene.environment, ENVIRONMENT), FILL.position, FILL.color, FILL.intensity);
    }
    p.intensity = dim();
  });
  return low ? <lightProbe ref={probe} /> : <directionalLight ref={lamp} position={FILL.position} intensity={FILL.intensity} color={FILL.color} />;
}
