// Flower skins (v44): one painted atlas per species. Colour (it multiplies the vertex colours, which carry hue and variety),
// normal, height, shade, roughness, and how much light comes through. Left half a petal, then a leaf; on the right a stem
// rolled out, the middle seen from above, and pollen. `dress` lays a finished flower mesh onto it and gives every surface
// true smooth normals, worked out from the curve instead of from its few triangles.
import { bake, materialArrays, ss, cl, mixv, rgb, shade, hash } from './texgen.js';
import { n3 } from './produce.js';
import { gridIds } from './fine.js';

export const FLOWER_DEPTH = 0.011;
export const CELL = { 1: [0.506, 0.008, 0.238, 0.984], 2: [0.008, 0.008, 0.484, 0.984], 3: [0.758, 0.508, 0.234, 0.484], 4: [0.758, 0.258, 0.234, 0.234], 6: [0.758, 0.008, 0.234, 0.234] }; // u, v, width, height
/** What a skin depends on. */
export const flowerSpec = (P) => ({ ...(P.skin || {}), leaf: (P.leafWid ?? 0.02) / (P.leafLen ?? 0.1) < 0.14 ? 'parallel' : 'pinnate', strap: P.petalProfile === 'strap', slim: +((P.petalWid || 0.01) / (P.petalLen || 0.02)).toFixed(2) });

// the noise the close-up shader uses (microglsl.js), so veins painted here and drawn there are the same veins
const H2 = (x, y, s) => { x = (x + s * 7919) >>> 0; y = (y + s * 10473) >>> 0; const M = 1664525, r = () => { x = (x + Math.imul(y, M)) >>> 0; y = (y + Math.imul(x, M)) >>> 0; x ^= x >>> 16; y ^= y >>> 16; x >>>= 0; y >>>= 0; }; x = (Math.imul(x, M) + 1013904223) >>> 0; y = (Math.imul(y, M) + 1013904223) >>> 0; r(); r(); return x * 2.3283064e-10; };
const mn = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), a = H2(i, j, s), b = H2(i + 1, j, s), c = H2(i, j + 1, s), d = H2(i + 1, j + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v - 0.5; };
/** Petal veins at s (0 foot … 1 rim), t (−1 … 1 across): three generations, each twice as many. The same as petalVeins() in macro.js. */
export function petalVeins(s, t, V) { const z = mn(s * 5, t * 1.6 + 3, 3); let e = 0; for (let k = 0; k < 3; k++) { const n = V * 2 ** k, a = (t + 1) * 0.5 * n + z * 0.55, d = ((a - Math.floor(a) - 0.5) * 2) / n, w = 0.024 / (1 + 0.7 * k); e = Math.max(e, ss(0.02 + 0.2 * k, 0.16 + 0.26 * k, s) * (1 - 0.6 * ss(0.9, 1, s)) * ss(w, w * 0.2, Math.abs(d)) * (1 - 0.18 * k)); } return e; }
function leafVeins(s, t, kind) { const a = Math.abs(t); if (kind === 'parallel') { const x = (t + 1) * 4.5, d = Math.abs(x - Math.floor(x) - 0.5) / 4.5; return [Math.max(ss(0.05, 0.01, a), 0.7 * ss(0.03, 0.004, d)) * (1 - 0.5 * ss(0.85, 1, s)), d * 4.5 * 2]; }
  const w = 0.055 * (1 - 0.65 * s), m = ss(w, w * 0.3, a), b = s * 7.5 - a * 1.25 + (t > 0 ? 0.5 : 0) + 0.12 * mn(s * 9, t * 5, 4), d = Math.abs(b - Math.floor(b) - 0.5), e = ss(0.1, 0.02, d) * (1 - ss(0.82, 1, a)) * ss(0.03, 0.1, s); return [Math.max(m, e * 0.75), d * 2]; }

export function flowerArrays(K, size = 1024) {
  const T = new Uint8ClampedArray(size * size), V = K.veins ?? 6, vein = K.vein ?? 0.5, cr = K.crinkle ?? 0.35, gr = K.groove ?? 0, slim = Math.min(1.5, (K.slim || 0.4) * 2); let tr = 1;
  const C = { x: 0, y: 0, a: 9, b: 9, id: 0 }, vor = (x, y, s) => { const X = Math.floor(x), Y = Math.floor(y); C.a = C.b = 9; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const h = hash(X + i, Y + j, s), dx = X + i + h - x, dy = Y + j + hash(X + i, Y + j, s + 7) - y, d = dx * dx + dy * dy; if (d < C.a) { C.b = C.a; C.a = d; C.id = h; C.x = dx; C.y = dy; } else if (d < C.b) C.b = d; } C.a = Math.sqrt(C.a); C.b = Math.sqrt(C.b); return C; };
  const petal = (s, t, e) => {
    const at = Math.abs(t), m = n3(s * 3, t * 2.2 * slim + 4, 1, 3), f = n3(s * 7, t * 26 * slim, 2, 5), g = n3(s * 22, t * 70 * slim, 3, 6), w = (n3(s * 6, t * 5 * slim, 7, 8) - 0.5) * 2, L = petalVeins(s, t, V); rgb(e, 0.97, 0.97, 0.97); let h = 0.5; e.ro = K.rough ?? 0.58;
    shade(e, 0.95 + 0.1 * (m - 0.4) + 0.05 * (f - 0.5) + 0.03 * (g - 0.5)); // broad unevenness, silky threads
    h += cr * (0.2 * (n3(s * 2.2 + 0.2 * w, t * 13 * slim, 9, 11) - 0.5) + 0.10 * (n3(s * 5, t * 34 * slim, 9, 12) - 0.5)) + 0.03 * (f - 0.5) + 0.012 * (g - 0.5); if (cr > 0.5) { const c = Math.abs(n3(s * 1.7, t * 10 * slim, 13, 14) - 0.5) * 2; h -= (cr - 0.3) * 0.16 * (1 - ss(0, 0.16, c)); shade(e, 1 - 0.07 * cr * (1 - ss(0, 0.2, c))); }
    if (gr) { const q = Math.cos(t * Math.PI * (K.grooves ?? 2)); h += gr * 0.16 * q * ss(0, 0.2, s) * (1 - ss(0.9, 1, s)); shade(e, 1 - gr * 0.1 * (0.5 - 0.5 * q)); }
    h -= L * vein * 0.13; mixv(e, e.r * 0.86, e.g * 0.72, e.b * 0.78, L * vein * 0.8); if (K.midrib) { const q = ss(0.13, 0.02, at) * (1 - ss(0.75, 1, s)); h -= 0.16 * K.midrib * q; mixv(e, 0.86, 0.95, 0.72, q * K.midrib * 0.6); }
    if (K.edge) { const q = ss(0.5, 1, Math.max(at, s * s) + 0.18 * w); mixv(e, e.r, e.g * 0.62, e.b * 0.72, K.edge * q); } // deeper toward the rim
    if (K.flame) { const q = ss(0.15, 0.62, at + 0.42 * (n3(t * 9 * slim, s * 2.4, 15, 16) - 0.5) + (s - 0.55) * 0.5); mixv(e, e.r * 0.97, e.g * 0.55, e.b * 0.6, K.flame * q); }
    if (K.streak) { const x = t * 2.6 + 0.12 * w, q = ss(0.24, 0.1, Math.abs(x - Math.round(x))) * ss(0.06, 0.25, s) * (1 - ss(0.72, 0.95, s + 0.12 * at)); mixv(e, e.r * 0.5, e.g * 0.34, e.b * 0.62, K.streak * q); }
    if (K.star) { const q = ss(0.24 - 0.1 * s, 0.05, at) * ss(0.05, 0.3, s); mixv(e, 1, 0.93, 1, K.star * q); shade(e, 1 - 0.16 * K.star * (1 - q)); }
    if (K.rays) { const n = K.raysN ?? 9, x = (t + 1) * 0.5 * n + 0.25 * w, q = ss(0.2, 0.07, Math.abs(x - Math.floor(x) - 0.5)) * ss(0.02, 0.08, s) * (1 - ss(0.34, 0.62, s + 0.25 * at + 0.1 * w)); mixv(e, e.r * 0.16, e.g * 0.08, e.b * 0.2, K.rays * q); }
    if (K.blotch) { const q = 1 - ss((K.blotchTo ?? 0.3) - 0.07, (K.blotchTo ?? 0.3) + 0.05, s + 0.1 * at * at + 0.07 * w + 0.03 * (f - 0.5)); mixv(e, 0.1, 0.06, 0.1, K.blotch * q); h -= 0.02 * q; }
    if (K.spots) { const c = vor(t * 6 * slim + 9, s * 13, 17), q = (1 - ss(0.16, 0.26, c.a)) * (c.id > 0.42 ? 1 : 0) * ss(0.05, 0.14, s) * (1 - ss(0.42, 0.62, s + 0.25 * at)); mixv(e, 0.34, 0.06, 0.1, K.spots * q); h += 0.1 * q * K.spots; }
    if (K.pale) mixv(e, 1, 1, 1, K.pale * (1 - ss(0.1, 0.45, s)));
    if (K.netted) { const c = vor(t * 7 * slim, s * 9, 19), q = ss(0.12, 0.03, c.b - c.a) * (1 - ss(0.4, 0.66, s)); mixv(e, e.r * 0.45, e.g * 0.28, e.b * 0.4, K.netted * q); }
    shade(e, 0.74 + 0.26 * ss(0, 0.16, s)); shade(e, 1 - 0.1 * ss(0.86, 1, at)); e.h = h; tr = (0.95 - 0.5 * L * vein) * (0.45 + 0.55 * ss(0, 0.3, s));
  };
  const leaf = (s, t, e) => {
    const [L, d] = leafVeins(s, t, K.leaf), at = Math.abs(t), m = n3(s * 5, t * 3, 21, 22), f = n3(s * 34, t * 12, 23, 24), par = K.leaf === 'parallel', c = vor(t * (par ? 14 : 9) + 30, s * (par ? 10 : 40) + 0.01, 25), net = ss(0.1, 0.02, c.b - c.a); rgb(e, 0.8, 0.84, 0.78); shade(e, 0.88 + 0.24 * m + 0.1 * (f - 0.5) + 0.06 * (c.id - 0.5)); let h = 0.5 + 0.03 * (f - 0.5);
    if (par) h += 0.09 * ss(0, 0.9, d); else { h += 0.05 * ss(0, 0.7, d) * (1 - ss(0.85, 1, at)); mixv(e, 0.9, 0.93, 0.76, net * 0.22); h -= net * 0.025; }
    mixv(e, 1, 1, 0.84, L * 0.9); h += (par ? -0.03 : 0.03) * L; shade(e, 1 - 0.14 * ss(0.84, 1, at)); mixv(e, 0.8, 0.62, 0.4, 0.3 * ss(0.94, 1, s)); e.ro = (K.glossy ? 0.38 : 0.56) + 0.12 * (f - 0.5) + 0.1 * L; e.h = h; tr = 0.9 - 0.5 * L;
  };
  const stem = (s, u, e) => { const a = u * 6.2832, ca = Math.cos(a), sa = Math.sin(a), r = 0.5 + 0.5 * Math.cos(a * 7 + 0.7 * (n3(ca, s * 5, sa, 31) - 0.5)), f = n3(ca * 9, s * 11, sa * 9, 32), g = n3(ca * 26, s * 90, sa * 26, 33), m = n3(ca * 2, s * 4, sa * 2, 34); rgb(e, 0.9, 0.92, 0.87); shade(e, 0.84 + 0.12 * r + 0.14 * (f - 0.5) + 0.1 * (g - 0.5)); mixv(e, 0.86, 0.6, 0.55, 0.45 * ss(0.5, 0.78, m) * (1 - 0.6 * s)); e.h = 0.42 + 0.2 * r + 0.06 * (f - 0.5) + 0.04 * (g - 0.5); e.ro = 0.6; tr = 0.22; };
  // the middle: florets set at the golden angle, each a small dome with a star in it, tighter and greener inside; or a smooth knob with rays
  const N = K.florets ?? 0, pts = [], G = 30, near = Array.from({ length: G * G }, () => []); for (let i = 0; i < N; i++) { const r = Math.sqrt((i + 0.5) / N) * 1.0, a = i * 2.39996323, x = Math.cos(a) * r, y = Math.sin(a) * r, q = [x, y, a, hash(i, 1, 41), r]; pts.push(q); const X = Math.floor((x * 0.5 + 0.5) * G), Y = Math.floor((y * 0.5 + 0.5) * G); for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (X + c >= 0 && X + c < G && Y + b >= 0 && Y + b < G) near[(Y + b) * G + X + c].push(q); }
  const middle = (x, y, e) => { const r = Math.hypot(x, y), a = Math.atan2(y, x), f = n3(x * 30, y * 30, 1, 42); rgb(e, 0.92, 0.92, 0.92); tr = 0.12; e.ro = 0.72;
    if (!N) { const n = K.raysC ?? 0, q = n ? ss(0.18, 0.06, Math.abs((((a / 6.2832) * n) % 1 + 1.5) % 1 - 0.5)) * ss(0.12, 0.3, r) * (1 - ss(0.8, 0.95, r)) : 0; shade(e, 0.84 + 0.2 * f); shade(e, 1 - 0.6 * q); e.h = 0.5 + 0.12 * q + 0.05 * (f - 0.5) + 0.1 * (1 - r); return; }
    const R = 1.0 / Math.sqrt(N), X = cl(Math.floor((x * 0.5 + 0.5) * G), 0, G - 1), Y = cl(Math.floor((y * 0.5 + 0.5) * G), 0, G - 1); let d = 9, q = null; for (const p of near[Y * G + X]) { const z = Math.hypot(x - p[0], y - p[1]); if (z < d) { d = z; q = p; } } const k = d / R; if (!q) { shade(e, 0.4); e.h = 0.2; return; }
    const open = ss(0.35, 0.62, q[4] + 0.12 * (q[3] - 0.5)), an = Math.atan2(y - q[1], x - q[0]) - q[2], star = 0.5 + 0.5 * Math.cos(an * 5), dome = Math.sqrt(Math.max(0, 1 - Math.min(1, k * 0.95) ** 2)); shade(e, (0.5 + 0.5 * dome) * (0.8 + 0.3 * q[3]) * (0.94 + 0.12 * f)); mixv(e, e.r * 0.8, e.g * 0.95, e.b * 0.62, 0.7 * (1 - open)); const hole = open * (1 - ss(0.16, 0.42, k * (1.25 - 0.5 * star))); shade(e, 1 - 0.5 * hole); mixv(e, 1, 0.96, 0.8, open * ss(0.42, 0.55, k) * (1 - ss(0.6, 0.85, k)) * star * 0.7); e.h = 0.18 + 0.5 * dome - 0.3 * hole + 0.14 * open * star * ss(0.3, 0.5, k) * (1 - ss(0.6, 0.9, k)); e.ro = 0.78; };
  const pollen = (x, y, e) => { const c = vor(x * 11 + 50, y * 11, 51), k = ss(0.02, 0.3, c.b - c.a), g = ss(0.1, 0.02, Math.abs(x)); rgb(e, 0.95, 0.94, 0.9); shade(e, (0.56 + 0.44 * k) * (0.84 + 0.3 * c.id) * (1 - 0.3 * g)); e.h = 0.3 + 0.4 * k - 0.2 * g; e.ro = 0.85; tr = 0.15; };
  const inv = (u, v, c, e) => { const R = CELL[c], x = cl((u - R[0]) / R[2], 0, 1), y = cl((v - R[1]) / R[3], 0, 1); if (c === 2) petal(y, x * 2 - 1, e); else if (c === 1) leaf(y, x * 2 - 1, e); else if (c === 3) stem(y, ((u - R[0]) / R[2] + 1) % 1, e); else { const X = x * 2 - 1, Y = y * 2 - 1; if (c === 4) { const q = Math.max(1, Math.hypot(X, Y)); middle(X / q, Y / q, e); } else pollen(X, Y, e); } };
  const M = bake(size, size, (u, y, e) => { const v = 1 - y; tr = 1; inv(u, v, u < 0.499 ? 2 : u < 0.751 ? 1 : v > 0.5 ? 3 : v > 0.25 ? 4 : 6, e); T[Math.round(y * size) * size + Math.round(u * size)] = tr * 255; });
  const A = materialArrays(M, FLOWER_DEPTH, { aoMix: 0.15 }), orm = new Uint8ClampedArray(size * size * 4); for (let i = 0; i < T.length; i++) { orm[i * 4] = A.ao[i * 4]; orm[i * 4 + 1] = A.roughness[i * 4]; orm[i * 4 + 2] = T[i]; orm[i * 4 + 3] = 255; } return { ...A, orm };
}

// ---------- putting it on
/** Smooth normals for one recorded surface, from its own curve. → its corners { id, rows, cols }. */
export function smoothGrid(g, q) {
  const P = g.position, N = g.normal, grid = gridIds(g, q), { id, rows, cols } = grid, at = (i, j, k) => P[id[i * cols + j] * 3 + k], closed = cols > 3 && Math.hypot(at(rows >> 1, 0, 0) - at(rows >> 1, cols - 1, 0), at(rows >> 1, 0, 1) - at(rows >> 1, cols - 1, 1), at(rows >> 1, 0, 2) - at(rows >> 1, cols - 1, 2)) < 1e-7, D = new Float64Array(3), E = new Float64Array(3);
  const diff = (o, a, b, c, n1, i, ends) => { for (let k = 0; k < 3; k++) o[k] = ends === 0 ? c(i + 1, k) - c(i - 1, k) : ends < 0 ? (n1 > 2 ? -3 * c(a, k) + 4 * c(a + 1, k) - c(a + 2, k) : c(a + 1, k) - c(a, k)) : n1 > 2 ? 3 * c(b, k) - 4 * c(b - 1, k) + c(b - 2, k) : c(b, k) - c(b - 1, k); }; // along a curve, ends included
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const v = id[i * cols + j]; diff(D, 0, rows - 1, (a, k) => at(a, j, k), rows, i, i === 0 ? -1 : i === rows - 1 ? 1 : 0); if (closed) for (let k = 0; k < 3; k++) E[k] = at(i, (j + 1) % (cols - 1), k) - at(i, (j - 1 + cols - 1) % (cols - 1), k); else diff(E, 0, cols - 1, (a, k) => at(i, a, k), cols, j, j === 0 ? -1 : j === cols - 1 ? 1 : 0);
    let x = E[1] * D[2] - E[2] * D[1], y = E[2] * D[0] - E[0] * D[2], z = E[0] * D[1] - E[1] * D[0], l = Math.hypot(x, y, z);
    if (l < 1e-13) { x = y = z = 0; const r = i === 0 ? 1 : i === rows - 1 ? rows - 2 : i; for (let c = 0; c < cols - 1; c++) { const w = id[r * cols + c] * 3; x += N[w]; y += N[w + 1]; z += N[w + 2]; } l = Math.hypot(x, y, z); } // a point where a surface closes: the middle of its neighbours
    if (l > 0) { const f = x * N[v * 3] + y * N[v * 3 + 1] + z * N[v * 3 + 2] < 0 ? -l : l; N[v * 3] = x / f; N[v * 3 + 1] = y / f; N[v * 3 + 2] = z / f; }
  }
  return grid;
}
/** Smooth normals from each surface's own curve, and a place on the atlas for every corner. In place; → g. */
export function dress(g) {
  const n = g.position.length / 3, uv = new Float32Array(n * 2), G = g.grids || []; for (let i = 0; i < n; i++) { uv[i * 2] = 0.87; uv[i * 2 + 1] = 0.7; }
  for (let q = 0; q < G.length; q += 5) {
    const { id, rows, cols } = smoothGrid(g, q), kind = G[q + 4] || 1;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const v = id[i * cols + j];
      const s = rows > 1 ? i / (rows - 1) : 0, t = cols > 1 ? j / (cols - 1) : 0.5, R = CELL[kind === 7 ? 2 : kind] || CELL[1]; let U = t, W = s;
      if (kind === 4) { const a = t * Math.PI * 2; U = 0.5 + 0.495 * s * Math.cos(a); W = 0.5 + 0.495 * s * Math.sin(a); } else if (kind === 7) { const a = t * 3, f = a - Math.floor(a); U = f < 0.5 ? f * 2 : 2 - f * 2; W = Math.max(0.15, 1 - Math.abs(2 * s - 1) * 0.9); } // far heads: one puff, petals painted round it
      uv[v * 2] = R[0] + U * R[2]; uv[v * 2 + 1] = R[1] + W * R[3];
    }
  }
  g.uv = uv; return g;
}
