// Crown work for cheaper leaves (v40): which cards of a crown are buried. Pure data in and out: no three.js, no DOM.
import { cellOutlines } from './leafoutline.js';

/** What is painted in a leaf atlas, small enough to keep and to send to a worker: four cells of n × n (0 | 1), column + 2 × row, rows from the
 *  bottom, as the cards number them. alpha: one byte per texel of the W × W atlas, first row at the top.
 *  outlines: what trimCards cuts the cards to. grey: the same at 2n with the grey kept, and the share of each cell that is painted (for tracing outlines). */
export function leafMask(alpha, W, n = 64, cut = 115) {
  const S = W / 2, small = (c, n) => { const k = S / n, x0 = (c % 2) * S, y0 = (1 - (c >> 1)) * S, M = new Uint8Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0, m = 0; for (let j = Math.floor((n - 1 - y) * k); j < (n - y) * k; j++) for (let i = Math.floor(x * k); i < (x + 1) * k; i++) { s += alpha[(y0 + j) * W + x0 + i]; m++; } M[y * n + x] = s / m; } return M; };
  const C = [0, 1, 2, 3], g = Math.min(S, n * 2), fill = C.map((c) => { let q = 0; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (alpha[((1 - (c >> 1)) * S + y) * W + (c % 2) * S + x] > cut) q++; return q / S / S; });
  return { n, outlines: cellOutlines(alpha, W), cells: C.map((c) => small(c, n).map((x) => (x > cut ? 1 : 0))), grey: { n: g, cells: C.map((c) => small(c, g)), fill } };
}
const DIRS = Array.from({ length: 24 }, (_, v) => { const y = -0.45 + (1.35 * (v + 0.5)) / 24, a = v * 2.39996, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r]; });

/**
 * Cards a crown can lose. Every card is drawn small from 24 sides (a little from below to nearly overhead); one may go only
 * when it lies deep (occ: 1 = open air … 0 = buried, from the density AO field), is hardly ever in front, and other leaves
 * cover nearly all it covers, so gaps and outline stay and no
 * limb is laid bare (wood: the bark mesh). amount 0 … 1 sets how much outline may change in all (about 0.5% at 1).
 * → Uint8Array (1 = stays), or null when it is not worth it: thin crowns, hanging strands, under a third of the cards (that is about a tenth of the shading).
 */
export function buriedCards(leaves, { amount, mask, occ = null, wood = null, size = 192 }) {
  const P = leaves.position, U = leaves.uv, n = P.length / 12; if (!(amount > 0) || !mask || leaves.strandOf || n < 40) return null;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  const c = lo.map((x, k) => (x + hi[k]) / 2), R = Math.hypot(...lo.map((x, k) => (hi[k] - x) / 2)), S = size, N = S * S, K = S / 2 / R, m = mask.n;
  const count = new Uint16Array(N * DIRS.length), front = new Float32Array(N * DIRS.length).fill(-1e9), who = new Int32Array(N * DIRS.length).fill(-1), bare = new Float32Array(N * DIRS.length).fill(-1e9), spots = Array.from({ length: n }, () => []), cellOf = new Uint8Array(n);
  for (let q = 0; q < n; q++) { let x = 0, y = 0; for (let v = 0; v < 4; v++) { x += U[(q * 4 + v) * 2]; y += U[(q * 4 + v) * 2 + 1]; } cellOf[q] = Math.min(1, Math.floor(x / 2)) + 2 * Math.min(1, Math.floor(y / 2)); }
  DIRS.forEach((d, v) => {
    const l = Math.hypot(d[0], d[2]), r = [d[2] / l, 0, -d[0] / l], u = [r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]], o = v * N, at = (A, i, a) => (A[i * 3] - c[0]) * a[0] + (A[i * 3 + 1] - c[1]) * a[1] + (A[i * 3 + 2] - c[2]) * a[2];
    if (wood) { const W = wood.position, n = W.length / 3, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n), I = wood.index; for (let i = 0; i < n; i++) { X[i] = S / 2 + at(W, i, r) * K; Y[i] = S / 2 + at(W, i, u) * K; Z[i] = at(W, i, d); }
      for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], e = I[t + 2], D = (X[b] - X[a]) * (Y[e] - Y[a]) - (Y[b] - Y[a]) * (X[e] - X[a]); if (D > -1e-6 && D < 1e-6) continue; const x1 = Math.min(S - 1, Math.floor(Math.max(X[a], X[b], X[e]) - 0.5)), y1 = Math.min(S - 1, Math.floor(Math.max(Y[a], Y[b], Y[e]) - 0.5)); for (let y = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[e]) - 0.5)); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[e]) - 0.5)); x <= x1; x++) { const p = x + 0.5 - X[a], q = y + 0.5 - Y[a], s = (p * (Y[e] - Y[a]) - q * (X[e] - X[a])) / D, w = ((X[b] - X[a]) * q - (Y[b] - Y[a]) * p) / D; if (s < 0 || w < 0 || s + w > 1) continue; const z = Z[a] + (Z[b] - Z[a]) * s + (Z[e] - Z[a]) * w, k = o + y * S + x; if (z > bare[k]) bare[k] = z; } } }
    for (let q = 0; q < n; q++) {
      const a = q * 4, x0 = S / 2 + at(P, a, r) * K, y0 = S / 2 + at(P, a, u) * K, ax = at(P, a + 1, r) * K + S / 2 - x0, ay = at(P, a + 1, u) * K + S / 2 - y0, bx = at(P, a + 2, r) * K + S / 2 - x0, by = at(P, a + 2, u) * K + S / 2 - y0, D = ax * by - ay * bx; if (Math.abs(D) < 0.05) continue;
      const z0 = at(P, a, d), za = at(P, a + 1, d) - z0, zb = at(P, a + 2, d) - z0, M = mask.cells[cellOf[q]], X0 = Math.max(0, Math.floor(x0 + Math.min(0, ax) + Math.min(0, bx))), X1 = Math.min(S - 1, Math.ceil(x0 + Math.max(0, ax) + Math.max(0, bx))), Y0 = Math.max(0, Math.floor(y0 + Math.min(0, ay) + Math.min(0, by))), Y1 = Math.min(S - 1, Math.ceil(y0 + Math.max(0, ay) + Math.max(0, by)));
      for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { const e = x + 0.5 - x0, f = y + 0.5 - y0, s = (e * by - f * bx) / D, t = (ax * f - ay * e) / D; if (s < 0 || t < 0 || s >= 1 || t >= 1 || !M[Math.floor(t * m) * m + Math.floor(s * m)]) continue; const i = o + y * S + x, z = z0 + za * s + zb * t; if (z < bare[i]) continue; /* behind a limb */ count[i]++; spots[q].push(i); if (z > front[i]) { front[i] = z; who[i] = q; } }
    }
  });
  let cover = 0, sum = 0; for (let i = 0; i < count.length; i++) if (count[i]) { cover++; sum += count[i]; } if (sum / cover < 2.2) return null; // a thin crown: every leaf counts
  const seen = new Uint32Array(n); for (let i = 0; i < who.length; i++) if (who[i] >= 0) seen[who[i]]++;
  const alone = (q) => { let s = 0; for (const i of spots[q]) if (count[i] === 1) s += bare[i] > -1e9 ? 2.5 : 1; /* bare wood shows more than a speck of sky */ return s; }, keep = new Uint8Array(n).fill(1), cost = (q) => alone(q) / (spots[q].length + 1);
  const deep = occ ? [...occ].sort((a, b) => a - b)[Math.floor(n * 0.8)] : 1, L = []; for (let q = 0; q < n; q++) if (spots[q].length && (!occ || occ[q] <= deep) && seen[q] <= 0.45 * spots[q].length) L.push([cost(q) + 0.02 * (occ ? occ[q] : 0) + 0.02 * (seen[q] / spots[q].length), q]);
  L.sort((a, b) => a[0] - b[0] || a[1] - b[1]); let lost = 0, gone = 0; const budget = 0.0045 * Math.min(1, amount) * cover;
  for (const [, q] of L) { const s = alone(q); if (s > 0.06 * spots[q].length || lost + s > budget) continue; lost += s; keep[q] = 0; gone++; for (const i of spots[q]) count[i]--; }
  return gone > 0.3 * n ? keep : null;
}
/** The cards that stay (every per-vertex array is cut down; 4 vertices and 6 indices a card). */
export function keepCards(g, keep) {
  const n = keep.length, ids = []; for (let q = 0; q < n; q++) if (keep[q]) ids.push(q); const nv = n * 4, cut = (A) => { const z = A.length / nv, o = new A.constructor(ids.length * 4 * z); ids.forEach((q, i) => o.set(A.subarray(q * 4 * z, (q + 1) * 4 * z), i * 4 * z)); return o; };
  const out = { ...g, index: new g.index.constructor(ids.length * 6), cardStride: 4 }; ids.forEach((q, i) => { for (let k = 0; k < 6; k++) out.index[i * 6 + k] = g.index[q * 6 + k] - q * 4 + i * 4; });
  for (const [k, A] of Object.entries(g)) if (k !== 'index' && ArrayBuffer.isView(A) && A.length % nv === 0) out[k] = cut(A); if (g.extra) out.extra = Object.fromEntries(Object.entries(g.extra).map(([k, [A, z]]) => [k, [cut(A), z]])); return out;
}
/** Which card (connected group of triangles) each triangle belongs to. → { of: Int32Array per triangle, n } */
export function cardGroups(g) {
  const nv = g.position.length / 3, f = new Int32Array(nv), root = (i) => { while (f[i] !== i) i = f[i] = f[f[i]]; return i; }, I = g.index, of = new Int32Array(I.length / 3), ids = new Map(); for (let i = 0; i < nv; i++) f[i] = i;
  for (let t = 0; t < I.length; t += 3) { const a = root(I[t]); f[root(I[t + 1])] = a; f[root(I[t + 2])] = a; }
  for (let t = 0; t < of.length; t++) { const a = root(I[t * 3]); let k = ids.get(a); if (k === undefined) ids.set(a, (k = ids.size)); of[t] = k; } return { of, n: ids.size };
}
/** Six index lists of the same triangles, nearest card first for a camera on the +x, −x, +y, −y, +z, −z side of the tree
 *  (turn the camera into the tree's own space first). Early depth testing then rejects most of what lies behind. */
export function leafOrders(g) {
  const { of, n } = cardGroups(g), I = g.index, P = g.position, c = new Float64Array(n * 3), m = new Uint32Array(n), start = new Uint32Array(n + 1), tris = new Uint32Array(of.length), T = P.length / 3 < 65536 ? Uint16Array : Uint32Array;
  for (let t = 0; t < of.length; t++) { const q = of[t]; m[q]++; for (let e = 0; e < 3; e++) for (let k = 0; k < 3; k++) c[q * 3 + k] += P[I[t * 3 + e] * 3 + k]; }
  for (let q = 0; q < n; q++) { start[q + 1] = start[q] + m[q]; for (let k = 0; k < 3; k++) c[q * 3 + k] /= 3 * m[q]; } const at = start.slice(); for (let t = 0; t < of.length; t++) tris[at[of[t]]++] = t;
  return [0, 1, 2].flatMap((k) => [-1, 1].map((s) => { const L = Array.from({ length: n }, (_, q) => q).sort((a, b) => s * (c[a * 3 + k] - c[b * 3 + k]) || a - b), out = new T(I.length); let o = 0; for (const q of L) for (let j = start[q]; j < start[q + 1]; j++) for (let e = 0; e < 3; e++) out[o++] = I[tris[j] * 3 + e]; return out; }));
}
