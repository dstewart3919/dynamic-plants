// Leaf cards cut close to the painted leaf (v24). A card is a rectangle whose transparent corners the graphics card
// still has to shade, layer behind layer in a dense crown. Each atlas cell gets the convex outline of what is painted
// in it (4–6 corners), and every card is swapped for that shape: same picture, far fewer wasted pixels.
import { leafOrders } from '../core/crown.js';
import { cellOutlines as outlinesOf } from '../core/leafoutline.js';
import { solidLeaves } from '../core/solidleaf.js';

const cache = new WeakMap(); // atlas canvas → its cells' outlines
const alphaOf = (canvas) => { const W = canvas.width, D = canvas.getContext('2d').getImageData(0, 0, W, W).data, A = new Uint8Array(W * W); for (let i = 0; i < A.length; i++) A[i] = D[i * 4 + 3]; return A; };
const cellOutlines = (canvas) => { if (!cache.has(canvas)) cache.set(canvas, outlinesOf(alphaOf(canvas), canvas.width)); return cache.get(canvas); };
/** v40 leaves as solid shapes (big leaves only), else null. */
export const solidCards = (g, canvas) => solidLeaves(g, alphaOf(canvas), canvas.width);
/** Cards (4 vertices each: base left, base right, tip left, tip right) → the cells' outlines. Every attribute is interpolated. */
export function trimCards(g, canvas) {
  const n = g.position.length / 3; if (!g.uv || n % 4 || g.index.length !== (n / 4) * 6) return g; // not plain cards
  const polys = cellOutlines(canvas), idx = [], src = [], w = [];
  for (let c = 0; c < n; c += 4) {
    const u0 = g.uv[c * 2], v0 = g.uv[c * 2 + 1], du = g.uv[c * 2 + 2] - u0, dv = g.uv[c * 2 + 5] - v0, cu = Math.floor(u0 * 2 + du), cv = Math.floor(v0 * 2 + dv), P = polys[cu + 2 * cv], base = src.length;
    const poly = P && Math.abs(du) > 0.3 && Math.abs(dv) > 0.3 ? P.map(([x, y]) => [Math.max(0, Math.min(1, ((cu + x) / 2 - u0) / du)), Math.max(0, Math.min(1, ((cv + y) / 2 - v0) / dv))]) : [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [s, t] of poly) { src.push(c); w.push((1 - s) * (1 - t), s * (1 - t), (1 - s) * t, s * t); }
    for (let k = 1; k + 1 < poly.length; k++) idx.push(base, base + k, base + k + 1);
  }
  const N = src.length, mix = (A, size) => { const o = new Float32Array(N * size); for (let i = 0; i < N; i++) for (let k = 0; k < size; k++) for (let q = 0; q < 4; q++) o[i * size + k] += A[(src[i] + q) * size + k] * w[i * 4 + q]; return o; };
  const out = { ...g, index: new Uint32Array(idx) };
  for (const [k, v] of Object.entries(g)) if (v?.length && ArrayBuffer.isView(v) && k !== 'index' && v.length % n === 0) out[k] = k === 'elem' ? Float32Array.from(src, (c) => v[c]) : mix(v, v.length / n);
  if (g.extra) out.extra = Object.fromEntries(Object.entries(g.extra).map(([k, [A, size]]) => [k, [mix(A, size), size]]));
  // v28 cupped cards: edges lifted and the tip bent back a little, by moving the corners off the plane. No extra triangles, and
  // a card seen from its edge shows a sliver of curved leaf, not a line
  const PP = out.position, cup = 0.1, bend = 0.1;
  for (let i = 0; i < N; i++) { const o = src[i] * 3, G = g.position, s = w[i * 4 + 1] + w[i * 4 + 3], t = w[i * 4 + 2] + w[i * 4 + 3], a = [0, 1, 2].map((k) => G[o + 3 + k] - G[o + k]), b = [0, 1, 2].map((k) => G[o + 6 + k] - G[o + k]);
    let nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0]; const l = Math.hypot(nx, ny, nz) || 1, sg = nx * g.normal[o] + ny * g.normal[o + 1] + nz * g.normal[o + 2] < 0 ? -1 : 1, W = Math.hypot(...a), H = Math.hypot(...b), d = (sg / l) * (cup * W * (2 * s - 1) ** 2 - bend * H * t * t); nx *= d; ny *= d; nz *= d;
    PP[i * 3] += nx; PP[i * 3 + 1] += ny; PP[i * 3 + 2] += nz; }
  if (g.leafOrder) out.leafOrder = leafOrders(out); // v40 the lists point at the trimmed corners now
  const NN = out.normal; for (let i = 0; i < NN.length; i += 3) { const l = Math.hypot(NN[i], NN[i + 1], NN[i + 2]) || 1; NN[i] /= l; NN[i + 1] /= l; NN[i + 2] /= l; }
  return out;
}
