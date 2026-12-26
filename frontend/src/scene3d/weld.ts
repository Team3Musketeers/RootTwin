// mergeVertices() of three.js with the same result, but several times faster: whole numbers in a hash table instead of a
// text built for every vertex. The factory's parts are built in the browser, so this is start-up time.
import * as THREE from "three";

const isPlain = (s: THREE.BufferAttribute) => !(s as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute;

export function weld(g: THREE.BufferGeometry, tolerance = 1e-5): THREE.BufferGeometry {
  const names = Object.keys(g.attributes), src = names.map((n) => g.attributes[n] as THREE.BufferAttribute), index = g.index;
  const n = index ? index.count : g.attributes.position.count, width = src.reduce((a, s) => a + s.itemSize, 0);
  const mul = 1 / tolerance, seen = g.attributes.position.count;
  const key = new Int32Array(seen * width);                 // each source vertex as whole steps of the tolerance
  let at = 0;
  for (const s of src) {
    const size = s.itemSize, a = isPlain(s) && !s.normalized ? s.array : null;
    for (let i = 0; i < seen; i++) for (let c = 0; c < size; c++) key[i * width + at + c] = ~~((a ? a[i * size + c] : s.getComponent(i, c)) * mul + 0.5);
    at += size;
  }
  let cap = 16;
  while (cap < Math.min(n, seen) * 2) cap *= 2;
  const table = new Int32Array(cap).fill(-1), kept = new Uint32Array(Math.min(n, seen)), out = new Uint32Array(n), known = new Int32Array(seen).fill(-1);
  let next = 0;
  for (let i = 0; i < n; i++) {
    const v = index ? index.getX(i) : i;
    if (known[v] < 0) {
      let h = 2166136261;
      for (let c = 0; c < width; c++) h = Math.imul(h ^ key[v * width + c], 16777619);
      let slot = (h ^ (h >>> 15)) & (cap - 1);
      for (; ; slot = (slot + 1) & (cap - 1)) {
        const k = table[slot];
        if (k < 0) { table[slot] = next; kept[next] = v; known[v] = next++; break; }
        const a = kept[k] * width, b = v * width;
        let c = 0;
        while (c < width && key[a + c] === key[b + c]) c++;
        if (c === width) { known[v] = k; break; }
      }
    }
    out[i] = known[v];
  }
  const res = new THREE.BufferGeometry();
  names.forEach((name, j) => {
    const s = src[j], size = s.itemSize, Arr = s.array.constructor as Float32ArrayConstructor, a = new Arr(next * size);
    const plain = isPlain(s);
    for (let i = 0; i < next; i++) for (let c = 0; c < size; c++) a[i * size + c] = plain ? s.array[kept[i] * size + c] : s.getComponent(kept[i], c);
    res.setAttribute(name, new THREE.BufferAttribute(a, size, plain && s.normalized));
  });
  res.setIndex(new THREE.BufferAttribute(next > 65535 ? out : Uint16Array.from(out), 1));
  return res;
}
