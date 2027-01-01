// Real leaves for Nanite (v39): every leaf card → the painted leaves themselves, cut out of the picture as triangles. Same
// UVs and texture, nothing see-through left, so the material is opaque. Far too many triangles for a phone or for plain
// LODs: this is only for engines that stream geometry, and only in the export.
import * as THREE from 'three';

const cache = new WeakMap();
// the edge of what is painted in one atlas cell, as closed loops in 0..1 of the cell (marching squares, y up)
function loopsOf(D, W, x0, y0, S, G) {
  const at = (i, j) => { if (i <= 0 || j <= 0 || i >= G || j >= G) return 0; const x = Math.min(S - 1, Math.round((i / G) * S)), y = Math.min(S - 1, Math.round((1 - j / G) * S)); return D[((y0 + y) * W + x0 + x) * 4 + 3]; };
  const A = new Float32Array((G + 1) * (G + 1)), T = 115; for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) A[j * (G + 1) + i] = at(i, j);
  const a = (i, j) => A[j * (G + 1) + i], next = new Map(), P = new Map(), h = (i, j) => (j * (G + 1) + i) * 2, v = (i, j) => (j * (G + 1) + i) * 2 + 1; // points on the grid's horizontal and vertical edges
  const put = (k, i, j, e, f) => { if (!P.has(k)) { const p = a(i, j), t = (T - p) / (a(i + e, j + f) - p); P.set(k, [(i + e * t) / G, (j + f * t) / G]); } return k; };
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const c = (a(i, j) > T ? 1 : 0) | (a(i + 1, j) > T ? 2 : 0) | (a(i + 1, j + 1) > T ? 4 : 0) | (a(i, j + 1) > T ? 8 : 0); if (!c || c === 15) continue;
    const B = () => put(h(i, j), i, j, 1, 0), R = () => put(v(i + 1, j), i + 1, j, 0, 1), U = () => put(h(i, j + 1), i, j + 1, 1, 0), L = () => put(v(i, j), i, j, 0, 1), go = (p, q) => next.set(p, q); // painted side on the left
    if (c === 1) go(B(), L()); else if (c === 2) go(R(), B()); else if (c === 3) go(R(), L()); else if (c === 4) go(U(), R()); else if (c === 5) { go(B(), R()); go(U(), L()); } else if (c === 6) go(U(), B()); else if (c === 7) go(U(), L());
    else if (c === 8) go(L(), U()); else if (c === 9) go(B(), U()); else if (c === 10) { go(R(), U()); go(L(), B()); } else if (c === 11) go(R(), U()); else if (c === 12) go(L(), R()); else if (c === 13) go(B(), R()); else go(L(), B());
  }
  const out = []; while (next.size) { const s = next.keys().next().value, Q = []; let k = s; while (next.has(k)) { Q.push(P.get(k)); const n = next.get(k); next.delete(k); k = n; } if (k === s && Q.length > 3) out.push(Q); }
  return out;
}
const areaOf = (Q) => { let s = 0; for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };
const inside = (p, Q) => { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if (Q[i][1] > p[1] !== Q[j][1] > p[1] && p[0] < ((Q[j][0] - Q[i][0]) * (p[1] - Q[i][1])) / (Q[j][1] - Q[i][1]) + Q[i][0]) c = !c; return c; };
function thin(Q, tol) { // Douglas–Peucker on a closed loop
  let far = 0, m = 0; Q.forEach((q, i) => { const d = Math.hypot(q[0] - Q[0][0], q[1] - Q[0][1]); if (d > m) { m = d; far = i; } });
  const keep = new Uint8Array(Q.length + 1), n = Q.length, st = [[0, far], [far, n]]; keep[0] = keep[far] = 1;
  while (st.length) { const [a, b] = st.pop(), A = Q[a], B = Q[b % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1e-9; let bi = -1, bd = tol; for (let i = a + 1; i < b; i++) { const d = Math.abs((B[0] - A[0]) * (Q[i][1] - A[1]) - (B[1] - A[1]) * (Q[i][0] - A[0])) / L; if (d > bd) { bd = d; bi = i; } } if (bi > 0) { keep[bi] = 1; st.push([a, bi], [bi, b]); } }
  return Q.filter((_, i) => keep[i]);
}
/** The four cells of an atlas as flat meshes: [{ P: [[x, y]], T: [a, b, c …] }], x y in 0..1 of the cell. */
export function cellMeshes(canvas, tol) {
  const key = tol.toFixed(5), C = cache.get(canvas) || {}; if (C[key]) return C[key]; cache.set(canvas, C);
  const W = canvas.width, S = W / 2, D = canvas.getContext('2d').getImageData(0, 0, W, W).data, G = Math.min(512, S), out = [];
  for (let c = 0; c < 4; c++) {
    const L = loopsOf(D, W, (c % 2) * S, (1 - Math.floor(c / 2)) * S, S, G).map((q) => thin(q, tol)).filter((q) => q.length > 2 && Math.abs(areaOf(q)) > tol * tol * 4), outer = L.filter((q) => areaOf(q) > 0).map((q) => ({ q, a: areaOf(q), holes: [] })).sort((x, y) => x.a - y.a), P = [], T = [];
    for (const h of L) if (areaOf(h) < 0) outer.find((o) => o.a > -areaOf(h) && inside(h[0], o.q))?.holes.push(h);
    for (const o of outer) { const V = (q) => q.map(([x, y]) => new THREE.Vector2(x, y)), base = P.length; P.push(...o.q, ...o.holes.flat()); for (const f of THREE.ShapeUtils.triangulateShape(V(o.q), o.holes.map(V))) T.push(base + f[0], base + f[1], base + f[2]); }
    out.push({ P, T });
  }
  return (C[key] = out);
}
// the part of a cell between two heights (a card of a hanging strand shows only a piece of its cell)
function band(M, lo, hi) {
  if (lo < 0.03 && hi > 0.97) return M; const P = [], T = [], ids = new Map(), id = (q) => { const k = `${q[0].toFixed(5)},${q[1].toFixed(5)}`; let i = ids.get(k); if (i === undefined) ids.set(k, (i = P.push(q) - 1)); return i; };
  const cut = (Q, y, s) => Q.flatMap((a, i) => { const b = Q[(i + 1) % Q.length], da = s * (a[1] - y), db = s * (b[1] - y), r = da >= 0 ? [a] : []; if (da * db < 0) { const t = da / (da - db); r.push([a[0] + (b[0] - a[0]) * t, y]); } return r; });
  for (let t = 0; t < M.T.length; t += 3) { const Q = cut(cut([0, 1, 2].map((k) => M.P[M.T[t + k]]), lo, 1), hi, -1).map(id); for (let k = 1; k + 1 < Q.length; k++) if (Q[0] !== Q[k] && Q[k] !== Q[k + 1] && Q[0] !== Q[k + 1]) T.push(Q[0], Q[k], Q[k + 1]); }
  return { P, T };
}
/** Plain cards (4 vertices each) → cut-out leaves. → geometry, or null if g is not plain cards. */
export function cutCards(g, canvas, maxTris = 1.2e6) {
  const n = g.position.length / 3; if (!g.uv || !canvas?.getContext || n % 4 || g.index.length !== (n / 4) * 6) return null;
  const info = [], memo = new Map(); let tol = 0.0035, cards;
  for (let c = 0; c < n; c += 4) { const u0 = g.uv[c * 2], v0 = g.uv[c * 2 + 1], du = g.uv[c * 2 + 2] - u0, dv = g.uv[c * 2 + 5] - v0; info.push([c, u0, v0, du, dv, Math.floor(u0 * 2 + du), Math.floor(v0 * 2 + dv)]); }
  for (let go = 0; go < 5; go++, tol *= 1.7) { // heavier trees get coarser outlines
    const cells = cellMeshes(canvas, tol); memo.clear(); let tris = 0;
    cards = info.map(([c, u0, v0, du, dv, cu, cv]) => { const lo = v0 * 2 - cv, hi = (v0 + dv) * 2 - cv, k = `${cu + 2 * cv}|${lo.toFixed(3)}|${hi.toFixed(3)}`; if (!memo.has(k)) memo.set(k, cells[cu + 2 * cv] ? band(cells[cu + 2 * cv], lo, hi) : { P: [], T: [] }); const M = memo.get(k); tris += M.T.length / 3; return [c, u0, v0, du, dv, cu, cv, M]; });
    if (tris <= maxTris) break;
  }
  let N = 0, I = 0; for (const q of cards) { N += q[7].P.length; I += q[7].T.length; }
  const src = new Uint32Array(N), w = new Float32Array(N * 4), idx = new Uint32Array(I); let v = 0, t = 0;
  for (const [c, u0, v0, du, dv, cu, cv, M] of cards) {
    for (const i of M.T) idx[t++] = v + i;
    for (const [x, y] of M.P) { const s = Math.max(0, Math.min(1, ((cu + x) / 2 - u0) / du)), r = Math.max(0, Math.min(1, ((cv + y) / 2 - v0) / dv)); src[v] = c; w.set([(1 - s) * (1 - r), s * (1 - r), (1 - s) * r, s * r], v * 4); v++; }
  }
  const mix = (A, z) => { const o = new Float32Array(N * z); for (let i = 0; i < N; i++) for (let k = 0; k < z; k++) { let x = 0; for (let q = 0; q < 4; q++) x += A[(src[i] + q) * z + k] * w[i * 4 + q]; o[i * z + k] = x; } return o; };
  const out = { index: idx, position: mix(g.position, 3), normal: mix(g.normal, 3), uv: mix(g.uv, 2) }; if (g.color) out.color = mix(g.color, g.color.length / n); if (g.wind) out.wind = mix(g.wind, 4); if (g.elem) out.elem = Float32Array.from(src, (c) => g.elem[c]);
  out.card = Uint32Array.from(src, (c) => (g.strandOf ? g.strandOf[c >> 2] : c >> 2)); out.foot = (c) => [0, 1, 2].map((k) => (g.position[c * 12 + k] + g.position[c * 12 + 3 + k]) / 2); // which leaf or strand, and where it grows from
  const P = out.position, Q = out.normal, G = g.position; // a little cup, so a leaf is not a flat cut-out
  for (let i = 0; i < N; i++) {
    const o = src[i] * 3, s = w[i * 4 + 1] + w[i * 4 + 3], r = w[i * 4 + 2] + w[i * 4 + 3], a = [0, 1, 2].map((k) => G[o + 3 + k] - G[o + k]), b = [0, 1, 2].map((k) => G[o + 6 + k] - G[o + k]), c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...c) || 1, sg = c[0] * g.normal[o] + c[1] * g.normal[o + 1] + c[2] * g.normal[o + 2] < 0 ? -1 : 1, d = (sg / l) * 0.1 * (g.strandOf ? 0 : Math.hypot(...a) * (2 * s - 1) ** 2 - Math.hypot(...b) * r * r);
    const m = Math.hypot(Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]) || 1; for (let k = 0; k < 3; k++) { P[i * 3 + k] += c[k] * d; Q[i * 3 + k] /= m; }
  }
  return out;
}
