// The painted leaves of an atlas as outlines (v40): traced from a small grey picture of each cell, thinned, cut into
// triangles. Used for shadow meshes and solid leaves. No three.js, no DOM.
import { triangulate } from './limbweld.js';
import { liftOf } from './leafoutline.js';

const areaOf = (Q) => { let s = 0; for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };
const inside = (p, Q) => { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if (Q[i][1] > p[1] !== Q[j][1] > p[1] && p[0] < ((Q[j][0] - Q[i][0]) * (p[1] - Q[i][1])) / (Q[j][1] - Q[i][1]) + Q[i][0]) c = !c; return c; };
// closed loops in 0..1 of the cell, painted side on the left (marching squares over an n × n grey cell, rows from the bottom)
function loopsOf(M, n, T) {
  const G = n + 1, a = (i, j) => (i <= 0 || j <= 0 || i > n || j > n ? 0 : M[(j - 1) * n + i - 1]), next = new Map(), P = new Map(), h = (i, j) => (j * (G + 1) + i) * 2, v = (i, j) => h(i, j) + 1;
  const put = (k, i, j, e, f) => { if (!P.has(k)) { const p = a(i, j), t = (T - p) / (a(i + e, j + f) - p); P.set(k, [(i + e * t - 0.5) / n, (j + f * t - 0.5) / n]); } return k; };
  const E = { B: (i, j) => put(h(i, j), i, j, 1, 0), R: (i, j) => put(v(i + 1, j), i + 1, j, 0, 1), U: (i, j) => put(h(i, j + 1), i, j + 1, 1, 0), L: (i, j) => put(v(i, j), i, j, 0, 1) }, C = ['', 'BL', 'RB', 'RL', 'UR', 'BRUL', 'UB', 'UL', 'LU', 'BU', 'RULB', 'RU', 'LR', 'BR', 'LB', ''];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const c = C[(a(i, j) > T ? 1 : 0) | (a(i + 1, j) > T ? 2 : 0) | (a(i + 1, j + 1) > T ? 4 : 0) | (a(i, j + 1) > T ? 8 : 0)]; for (let q = 0; q < c.length; q += 2) next.set(E[c[q]](i, j), E[c[q + 1]](i, j)); }
  const out = []; while (next.size) { const s = next.keys().next().value, Q = []; let k = s; while (next.has(k)) { Q.push(P.get(k)); const q = next.get(k); next.delete(k); k = q; } if (k === s && Q.length > 3) out.push(Q); } return out;
}
function thin(Q, tol) { // Douglas–Peucker on a closed loop
  let far = 0, m = 0; Q.forEach((q, i) => { const d = Math.hypot(q[0] - Q[0][0], q[1] - Q[0][1]); if (d > m) { m = d; far = i; } }); const n = Q.length, keep = new Uint8Array(n + 1), st = [[0, far], [far, n]]; keep[0] = keep[far] = 1;
  while (st.length) { const [a, b] = st.pop(), A = Q[a], B = Q[b % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1e-9; let bi = -1, bd = tol; for (let i = a + 1; i < b; i++) { const d = Math.abs((B[0] - A[0]) * (Q[i][1] - A[1]) - (B[1] - A[1]) * (Q[i][0] - A[0])) / L; if (d > bd) { bd = d; bi = i; } } if (bi > 0) { keep[bi] = 1; st.push([a, bi], [bi, b]); } }
  return Q.filter((_, i) => keep[i]);
}
/** grey: { n, cells: 4 × Uint8Array } → per cell { P: [[x, y]], T: [a, b, c, …], area }. tol: how far an outline may stray (share of the cell). */
export function traceCells(grey, tol, { holes = true, least = tol * tol * 4, even = false } = {}) {
  return grey.cells.map((M, c) => {
    let cut = 115; if (grey.fill) { const s = Uint8Array.from(M).sort(), k = Math.round((1 - grey.fill[c]) * s.length); cut = Math.max(20, Math.min(160, k < s.length ? s[k] : 115)); } // the small picture is blurred: cut it where as much is painted as in the big one
    const L = loopsOf(M, grey.n, cut).map((Q) => ({ Q, a: areaOf(Q) })).filter((l) => Math.abs(l.a) > least).map(({ Q, a }) => ({ Q: thin(Q, tol), a })).filter((l) => l.Q.length > 2), outer = L.filter((l) => l.a > 0).sort((x, y) => x.a - y.a).map((l) => ({ ...l, in: [] })), P = [], T = []; let area = 0;
    if (even && grey.fill && !holes) { // what was dropped as too small is made up for by the rest, so the same share of the cell is filled
      const got = outer.reduce((q, o) => q + areaOf(o.Q), 0), k = Math.sqrt(grey.fill[c] / Math.max(1e-6, got)); if (k > 1.3) return null; for (const o of outer) { const m = o.Q.reduce((q, p) => [q[0] + p[0] / o.Q.length, q[1] + p[1] / o.Q.length], [0, 0]); o.Q = o.Q.map((p) => [0, 1].map((e) => Math.max(0, Math.min(1, m[e] + (p[e] - m[e]) * k)))); }
    }
    if (holes) for (const h of L) if (h.a < 0) outer.find((o) => o.a > -h.a && inside(h.Q[0], o.Q))?.in.push(h.Q);
    for (const o of outer) { const base = P.length, pts = [...o.Q], rings = o.in.map((q) => q.map((p) => pts.push(p) - 1)), t = triangulate(pts, o.Q.map((_, i) => i), rings) || triangulate(o.Q, o.Q.map((_, i) => i), []); if (!t) continue; P.push(...pts); for (const i of t) T.push(base + i); }
    for (let t = 0; t < T.length; t += 3) { const [a, b, c] = [P[T[t]], P[T[t + 1]], P[T[t + 2]]]; area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; } return { P, T, area };
  });
}
// A cell as k pairs of teeth on a middle line: each reaches as far out as the paint does and covers as much as is painted.
function combCell(grey, c, k) {
  const M = grey.cells[c], n = grey.n, P = [], T = []; let all = 0, area = 0; for (const x of M) all += x; const f = (grey.fill[c] * n * n) / Math.max(1, all); // grey to painted share
  for (let q = 0; q < k; q++) {
    const y0 = Math.round((q * n) / k), y1 = Math.round(((q + 1) * n) / k), col = new Float32Array(n); let s = 0, mx = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < n; x++) { const a = M[y * n + x] * f; col[x] += a; s += a; mx += a * (x + 0.5); }
    if (s < 1) continue; const m = mx / s;
    for (const d of [-1, 1]) { let a = 0, e = 0, r = 0; for (let x = 0; x < n; x++) if ((x + 0.5 - m) * d > 0) a += col[x]; for (let x = Math.floor(m + (d > 0 ? 0.5 : -0.5)); x >= 0 && x < n && r < a * 0.94; x += d) { r += col[x]; e = Math.abs(x + 0.5 - m) + 0.5; } if (a < 1) continue;
      const h = y1 - y0, fill = a / (h * e), y = (y0 + y1) / 2, b = P.length, at = (x, yy) => P.push([Math.max(0, Math.min(1, x / n)), yy / n]); area += a / n / n;
      if (fill <= 0.5) { const t = h * fill; at(m, y - t); at(m + d * e, y + (d > 0 ? h * 0.15 : -h * 0.15)); at(m, y + t); T.push(b, d > 0 ? b + 1 : b + 2, d > 0 ? b + 2 : b + 1); } // a tooth
      else { const t = h * (fill - 0.5); at(m, y0); at(m + d * e, y - t); at(m + d * e, y + t); at(m, y1); if (d > 0) T.push(b, b + 1, b + 2, b, b + 2, b + 3); else T.push(b, b + 2, b + 1, b, b + 3, b + 2); } } // a tooth with a blunt end
  } return { P, T, area };
}
/** Every cell as coarsely as it can be drawn and still stop as much light as the painted one, for shadows: its outline where
 *  that takes few triangles, else teeth (most: triangles per cell; pairs of teeth). */
export function coarseCells(grey, most = 30, pairs = 4) {
  const made = [0.05, 0.03, 0.02].map((t) => traceCells(grey, t, { holes: false, even: true, least: t * t * 0.5 }));
  return grey.fill.map((f, c) => made.map((m) => m[c]).find((m) => m && m.T.length <= most * 3 && Math.abs(m.area - f) <= 0.03 * f + 0.002) || combCell(grey, c, pairs));
}
// the part of a cell between two heights: a card of a hanging strand shows only a piece of its cell
function band(M, lo, hi) {
  if (lo < 0.03 && hi > 0.97) return M; const P = [], T = [], ids = new Map(), id = (q) => { const k = `${q[0].toFixed(5)},${q[1].toFixed(5)}`; let i = ids.get(k); if (i === undefined) ids.set(k, (i = P.push(q) - 1)); return i; };
  const cut = (Q, y, s) => Q.flatMap((a, i) => { const b = Q[(i + 1) % Q.length], da = s * (a[1] - y), db = s * (b[1] - y), r = da >= 0 ? [a] : []; if (da * db < 0) { const t = da / (da - db); r.push([a[0] + (b[0] - a[0]) * t, y]); } return r; });
  for (let t = 0; t < M.T.length; t += 3) { const Q = cut(cut([0, 1, 2].map((k) => M.P[M.T[t + k]]), lo, 1), hi, -1).map(id); for (let k = 1; k + 1 < Q.length; k++) if (Q[0] !== Q[k] && Q[k] !== Q[k + 1] && Q[0] !== Q[k + 1]) T.push(Q[0], Q[k], Q[k + 1]); } return { P, T };
}
/** A shape cut along the folds of the trimmed card it replaces (outline: its convex outline, a fan from the first corner), so it lies on
 *  exactly the same surface. */
export function creased(M, outline) {
  if (!outline || outline.length < 4 || !M.T.length) return M; const P = [], T = [], ids = new Map(), id = (q) => { const k = `${q[0].toFixed(5)},${q[1].toFixed(5)}`; let i = ids.get(k); if (i === undefined) ids.set(k, (i = P.push(q) - 1)); return i; }; let area = 0;
  const cut = (Q, a, b) => { const f = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); return Q.flatMap((p, i) => { const q = Q[(i + 1) % Q.length], da = f(p), db = f(q), r = da >= -1e-9 ? [p] : []; if (da * db < 0 && Math.min(Math.abs(da), Math.abs(db)) > 1e-9) { const t = da / (da - db); r.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } return r; }); };
  for (let t = 0; t < M.T.length; t += 3) for (let k = 1; k + 1 < outline.length; k++) { let Q = [0, 1, 2].map((e) => M.P[M.T[t + e]]); if (k > 1) Q = cut(Q, outline[0], outline[k]); if (k + 2 < outline.length && Q.length > 2) Q = cut(Q, outline[k + 1], outline[0]); if (Q.length < 3) continue; const I = Q.map(id); for (let e = 1; e + 1 < I.length; e++) { const [a, b, c] = [P[I[0]], P[I[e]], P[I[e + 1]]], s = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; if (s > 1e-6) { T.push(I[0], I[e], I[e + 1]); area += s; } } }
  return { ...M, P, T, area };
}
/** Plain cards (4 vertices, 6 indices each) → the traced shapes, every per-vertex array interpolated. only: cards to use.
 *  cup: the outlines of the trimmed cards (leafoutline.js), to follow their curve. */
export function shapeCards(g, cells, { only = null, cup = null } = {}) {
  const n = g.position.length / 12, U = g.uv, memo = new Map(), list = []; let N = 0, I = 0;
  for (let q = 0; q < n; q++) {
    if (only && !only[q]) continue; const c = q * 4, u0 = U[c * 2], v0 = U[c * 2 + 1], du = U[c * 2 + 2] - u0, dv = U[c * 2 + 5] - v0, cu = Math.floor(u0 * 2 + du), cv = Math.floor(v0 * 2 + dv), lo = v0 * 2 - cv, hi = (v0 + dv) * 2 - cv, k = `${cu + 2 * cv}|${lo.toFixed(3)}|${hi.toFixed(3)}`;
    if (!memo.has(k)) { const C = cells[cu + 2 * cv]; memo.set(k, C ? band(C, lo, hi) : { P: [], T: [] }); } const M = memo.get(k); N += M.P.length; I += M.T.length; list.push([c, u0, v0, du, dv, cu, cv, M]);
  }
  const src = new Uint32Array(N), w = new Float32Array(N * 4), lifts = cup && new Float32Array(N * 2), curve = new Map(), index = N < 65536 ? new Uint16Array(I) : new Uint32Array(I); let v = 0, t = 0;
  for (const [c, u0, v0, du, dv, cu, cv, M] of list) { for (const i of M.T) index[t++] = v + i; let L = null; if (cup) { const k = `${u0},${v0},${du},${dv}`; L = curve.get(k); if (!L) curve.set(k, (L = liftOf(cup[cu + 2 * cv], u0, v0, du, dv, cu, cv))); } for (const [x, y] of M.P) { const s = Math.max(0, Math.min(1, ((cu + x) / 2 - u0) / du)), r = Math.max(0, Math.min(1, ((cv + y) / 2 - v0) / dv)); src[v] = c; if (g.strandOf) { const e = s + r <= 1; w[v * 4] = e ? 1 - s - r : 0; w[v * 4 + 1] = e ? s : 1 - r; w[v * 4 + 2] = e ? r : 1 - s; w[v * 4 + 3] = e ? 0 : s + r - 1; } /* a twisted card: as its two triangles lie */ else { w[v * 4] = (1 - s) * (1 - r); w[v * 4 + 1] = s * (1 - r); w[v * 4 + 2] = (1 - s) * r; w[v * 4 + 3] = s * r; } if (L) { const q = L(s, r); lifts[v * 2] = q[0]; lifts[v * 2 + 1] = q[1]; for (let k = 0; k < 4; k++) w[v * 4 + k] = q[k + 2]; } v++; } }
  const mix = (A, z) => { const o = new Float32Array(N * z); for (let i = 0; i < N; i++) for (let k = 0; k < z; k++) { let x = 0; for (let q = 0; q < 4; q++) x += A[(src[i] + q) * z + k] * w[i * 4 + q]; o[i * z + k] = x; } return o; };
  const nv = n * 4, out = { index, src, w }; for (const [k, A] of Object.entries(g)) if (k !== 'index' && ArrayBuffer.isView(A) && A.length % nv === 0) out[k] = k === 'elem' ? Float32Array.from(src, (c) => A[c]) : mix(A, A.length / nv);
  if (g.extra) out.extra = Object.fromEntries(Object.entries(g.extra).map(([k, [A, z]]) => [k, [mix(A, z), z]])); if (cup) cupCards(out, g, src, w, lifts); const Q = out.normal; if (Q) for (let i = 0; i < N; i++) { const m = Math.hypot(Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) Q[i * 3 + k] /= m; } return out;
}
// solid leaves lie where the trimmed card they stand for does: its corners are lifted, and all between them follows
function cupCards(out, g, src, w, lifts) {
  const P = out.position, G = g.position; for (let i = 0; i < src.length; i++) {
    const o = src[i] * 3, l = lifts[i * 2], t = lifts[i * 2 + 1], a = [0, 1, 2].map((k) => G[o + 3 + k] - G[o + k]), b = [0, 1, 2].map((k) => G[o + 6 + k] - G[o + k]), c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], m = Math.hypot(...c) || 1, d = ((c[0] * g.normal[o] + c[1] * g.normal[o + 1] + c[2] * g.normal[o + 2] < 0 ? -1 : 1) / m) * (Math.hypot(...a) * l - Math.hypot(...b) * t);
    for (let k = 0; k < 3; k++) P[i * 3 + k] += c[k] * d;
  }
}
