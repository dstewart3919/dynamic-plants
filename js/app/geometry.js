// Plain-array geometry <-> three.js, triangle counts, instancing helpers.
import * as THREE from 'three';
import { leafOrders } from '../core/crown.js';

// limb pivots only steer the sway: half floats are plenty and halve what the graphics card has to read
function halfAttr(a, size) { const o = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) o[i] = THREE.DataUtils.toHalfFloat(a[i]); return new THREE.Float16BufferAttribute(o, size); }
// v46 the live view reads 36 bytes a corner instead of 60: directions in 8 bits, places on the picture, colours and wind in 16. Positions stay floats,
// so nothing trembles close up. Numbers outside 0 … 1 (bark that repeats) stay floats too. Exports and the close-up level ask for `full`.
const unit = (a) => { for (let i = 0; i < a.length; i++) if (!(a[i] >= 0 && a[i] <= 1)) return false; return true; };
const attr = (a, size) => { if (!unit(a)) return new THREE.BufferAttribute(a, size); const w = size === 3 ? 4 : size, n = a.length / size, o = new Uint16Array(n * w); for (let v = 0; v < n; v++) { for (let k = 0; k < size; k++) o[v * w + k] = Math.round(a[v * size + k] * 65535); if (w > size) o[v * w + 3] = 65535; } return new THREE.BufferAttribute(o, w, true); };
const dirs = (a) => { const n = a.length / 3, o = new Int8Array(n * 4); for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) o[v * 4 + k] = Math.round(Math.max(-1, Math.min(1, a[v * 3 + k])) * 127); return new THREE.BufferAttribute(o, 4, true); };
const short = (I, n) => (I instanceof Uint32Array && n < 65536 ? Uint16Array.from(I) : I);
export function toGeometry(g, { windAsColor = false, full = false } = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
  const put = full ? (a, size) => new THREE.BufferAttribute(a, size) : attr;
  if (g.normal) geo.setAttribute('normal', full ? put(g.normal, 3) : dirs(g.normal));
  if (g.uv) geo.setAttribute('uv', put(g.uv, 2));
  if (g.wind) { geo.setAttribute('wind', put(g.wind, 4)); if (windAsColor) geo.setAttribute('color', new THREE.BufferAttribute(g.wind.slice(), 4)); }
  if (g.color && !(windAsColor && g.wind)) geo.setAttribute('color', put(g.color, g.colorSize || 3));
  if (g.extra) for (const [k, [arr, size]] of Object.entries(g.extra)) geo.setAttribute(k, (k.startsWith('piv') || k === 'leafc') && !full ? halfAttr(arr, size) : new THREE.BufferAttribute(arr, size)); // v20: e.g. the alien tab's glow
  if (g.index) geo.setIndex(new THREE.BufferAttribute(full ? g.index : short(g.index, g.position.length / 3), 1));
  if (!g.normal) geo.computeVertexNormals();
  if (g.groups) for (const gr of g.groups) geo.addGroup(gr.start, gr.count, gr.materialIndex);
  geo.computeBoundingSphere();
  return geo;
}
// v41 near leaves first: the same triangles in six orders, one for each side the camera can be on (core/crown.js), so that what lies
// behind is skipped before it is shaded. which side: 0…5 for a camera at `v` in the tree's own space
export const sideOf = (x, y, z) => { const a = Math.abs(x), b = Math.abs(y), c = Math.abs(z), k = a >= b && a >= c ? 0 : b >= c ? 1 : 2; return k * 2 + ([x, y, z][k] < 0 ? 1 : 0); };
export const ordersOf = (g) => (g.leafOrder ??= leafOrders(g));
const eye = new THREE.Vector3();
/** One mesh: all six lists in its index, the right one picked just before it is drawn. */
export function nearFirst(mesh, g) {
  const L = ordersOf(g), n = g.index.length, all = new (g.position.length / 3 < 65536 ? Uint16Array : L[0].constructor)(n * 6); L.forEach((o, k) => all.set(o, k * n)); const G = mesh.geometry, c = G.boundingSphere.center, prev = mesh.onBeforeRender; G.setDrawRange(0, n); G.setIndex(new THREE.BufferAttribute(all, 1));
  mesh.onBeforeRender = (r, s, cam, ...rest) => { eye.setFromMatrixPosition(cam.matrixWorld); mesh.worldToLocal(eye).sub(c); G.setDrawRange(sideOf(eye.x, eye.y, eye.z) * n, n); prev?.call(mesh, r, s, cam, ...rest); };
}
export const triCount = (g) => (g.index ? g.index.length : g.position.length / 3) / 3;
export const vertCount = (g) => g.position.length / 3;
export const trisOf = (parts) => parts.reduce((s, p) => s + triCount(p.geom), 0);
// per-variant instance transforms/tints from scatter() output
export const perVariant = (inst, n) => Array.from({ length: n }, (_, k) => instanceArrays(inst.filter((it) => it.variant === k)));
export function instanceArrays(list) {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const matrices = new Float32Array(list.length * 16), colors = new Float32Array(list.length * 3);
  list.forEach((it, i) => { m4.compose(new THREE.Vector3(it.x, 0, it.z), q.setFromAxisAngle(up, it.yaw), new THREE.Vector3(it.scale, it.scale, it.scale)).toArray(matrices, i * 16); colors.set(it.tint, i * 3); });
  return { count: list.length, matrices, colors };
}
// merged copy of every instance (for engines/viewers without instancing)
export function bakePatch(a, lod = 0) {
  const parts = a.lods[lod], uvs = parts.every((p) => p.geom.uv) ? [] : null, pos = [], nrm = [], col = [], wind = [], idx = [];
  const m4 = new THREE.Matrix4(), n3 = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const p of parts) {
    const g = p.geom, I = p.instances;
    for (let i = 0; i < I.count; i++) {
      m4.fromArray(I.matrices, i * 16); n3.getNormalMatrix(m4);
      const base = pos.length / 3, tint = I.colors.subarray(i * 3, i * 3 + 3);
      for (let k = 0; k < g.position.length / 3; k++) {
        v.fromArray(g.position, k * 3).applyMatrix4(m4); pos.push(v.x, v.y, v.z);
        v.fromArray(g.normal, k * 3).applyMatrix3(n3).normalize(); nrm.push(v.x, v.y, v.z);
        col.push(Math.min(1, g.color[k * 3] * tint[0]), Math.min(1, g.color[k * 3 + 1] * tint[1]), Math.min(1, g.color[k * 3 + 2] * tint[2]));
        uvs?.push(g.uv[k * 2], g.uv[k * 2 + 1]); wind.push(g.wind[k * 4], g.wind[k * 4 + 1], (g.wind[k * 4 + 2] + i * 0.381) % 1, g.wind[k * 4 + 3]);
      }
      for (const t of g.index) idx.push(base + t);
    }
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nrm), color: new Float32Array(col), wind: new Float32Array(wind), index: new Uint32Array(idx), ...(uvs ? { uv: new Float32Array(uvs) } : {}) };
}
