// Leaf cards cut close to the painted leaf (v24). A card is a rectangle whose transparent corners the graphics card
// still has to shade, layer behind layer in a dense crown. Each atlas cell gets the convex outline of what is painted
// in it (4–6 corners), and every card is swapped for that shape: same picture, far fewer wasted pixels.
import { leafOrders } from '../core/crown.js';

const cache = new WeakMap(); // atlas canvas → 4 cell outlines
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };
function hullOf(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (L) => { const h = []; for (const p of L) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(pts), ...half([...pts].reverse())];
}
// drop edges one at a time (its neighbours are run on until they meet), cheapest first, never leaving the cell
function reduceTo(P, k, S) {
  P = P.slice();
  while (P.length > k) {
    let best = null; const n = P.length;
    for (let i = 0; i < n; i++) {
      const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n], d = P[(i + 2) % n], rx = b[0] - a[0], ry = b[1] - a[1], sx = c[0] - d[0], sy = c[1] - d[1], den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((d[0] - b[0]) * sy - (d[1] - b[1]) * sx) / den, u = ((d[0] - b[0]) * ry - (d[1] - b[1]) * rx) / den; if (t < 0 || u < 1) continue;
      const q = [b[0] + rx * t, b[1] + ry * t]; if (q[0] < 0 || q[1] < 0 || q[0] > S || q[1] > S) continue;
      const add = Math.abs(cross(b, c, q)) / 2; if (!best || add < best.add) best = { add, i, q };
    }
    if (!best) return null;
    P[best.i] = best.q; P.splice((best.i + 1) % P.length, 1);
  }
  return P;
}
// → per cell (index = column + 2 × row counted from the bottom, as the cards number them) a polygon in 0..1 of the cell
export function cellOutlines(canvas) {
  if (cache.has(canvas)) return cache.get(canvas);
  const W = canvas.width, S = W / 2, D = canvas.getContext('2d').getImageData(0, 0, W, W).data, step = Math.max(1, Math.round(S / 256)), pad = Math.max(2, S * 0.012), out = [];
  for (let c = 0; c < 4; c++) {
    const x0 = (c % 2) * S, y0 = (1 - Math.floor(c / 2)) * S, pts = [];
    for (let y = 0; y < S; y += step) {
      let lo = -1, hi = -1; for (let x = 0; x < S; x++) if (D[((y0 + y) * W + x0 + x) * 4 + 3] > 40) { if (lo < 0) lo = x; hi = x; }
      if (lo >= 0) for (const [px, py] of [[lo - pad, y - pad], [lo - pad, y + pad], [hi + pad, y - pad], [hi + pad, y + pad]]) pts.push([Math.max(0, Math.min(S, px)), Math.max(0, Math.min(S, S - py))]);
    }
    if (pts.length < 3) { out.push(null); continue; }
    const H = hullOf(pts), xs = H.map((p) => p[0]), ys = H.map((p) => p[1]), a = Math.min(...xs), b = Math.max(...xs), lo = Math.min(...ys), hi = Math.max(...ys);
    let best = [[a, lo], [b, lo], [b, hi], [a, hi]], cost = area(best) / (S * S);
    for (const k of [4, 5, 6]) { const P = H.length > k ? reduceTo(H, k, S) : H; if (!P) continue; const q = area(P) / (S * S) + 0.035 * (P.length - 4); if (q < cost) { cost = q; best = P; } } // an extra corner has to earn its triangle
    out.push(best.map(([x, y]) => [x / S, y / S]));
  }
  cache.set(canvas, out);
  return out;
}
export const outlineArea = area;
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
