// Keeps the 3D view clear of the HUD: screen rectangles of the side panels (refreshed at most every 300 ms), a visibility
// test for a world point (in front of the camera, inside the canvas, not behind a panel) and where the free area is.
import * as THREE from "three";

let rects: DOMRect[] = [], stamp = 0;
function panels() {
  const now = performance.now();
  if (now - stamp > 300) { stamp = now; rects = [...document.querySelectorAll("aside, header")].map((e) => e.getBoundingClientRect()); }
  return rects;
}
const v = new THREE.Vector3();
let atX = 0, atY = 0;                    // last point tested, in page pixels
/** true when `world` projects to a free part of the canvas. */
export function labelVisible(world: THREE.Vector3, camera: THREE.Camera, canvas: HTMLCanvasElement) {
  v.copy(world).project(camera);
  if (v.z > 1 || Math.abs(v.x) > 0.98 || Math.abs(v.y) > 0.98) return false;
  const r = canvas.getBoundingClientRect(), x = r.left + ((v.x + 1) / 2) * r.width, y = r.top + ((1 - v.y) / 2) * r.height;
  atX = x; atY = y;
  return !panels().some((p) => x > p.left - 8 && x < p.right + 8 && y > p.top - 8 && y < p.bottom + 8);
}
/** Free width (px) to the right of the point last given to labelVisible: up to a side panel or the window edge. */
export function roomRight() {
  let edge = window.innerWidth;
  for (const p of panels()) if (p.left > atX && atY > p.top && atY < p.bottom) edge = Math.min(edge, p.left);
  return edge - atX;
}
/** How far (px) the middle of what the side panels leave free lies to the left of the middle of the canvas. */
export function freeShift(canvas: HTMLCanvasElement) {
  const r = canvas.getBoundingClientRect(), middle = r.left + r.width / 2;
  let left = r.left, right = r.right;
  for (const p of panels()) {
    if (p.height < r.height / 2 || p.right <= r.left || p.left >= r.right) continue;      // the header, a closed drawer
    if (p.left + p.right < 2 * middle) left = Math.max(left, p.right); else right = Math.min(right, p.left);
  }
  return Math.round(middle - (left + right) / 2);
}
