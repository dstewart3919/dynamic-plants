// The fine level of a plant (v43): a finished mesh from any MeshB generator, made smooth for a camera a few centimetres
// away. Pure arrays, runs in the worker. Every surface a generator laid out as a grid (petal, leaf, stem, seed head) is
// resampled along smooth curves; each new vertex also carries
//   surf  (x, y in metres along and across its own surface; s 0…1 along, −1 = not a leaf or petal; t −1…1 across)
//   mpos  (the way back to the plain mesh, and what it is: 1 leaf, 2 petal, 3 stem, 4 flower centre, 5 grass blade + half width)
//   cnor  (the plain mesh's normal), so the fine plant can grow out of the plain one without a jump.
import { makeRng } from './rng.js';

const hyp = Math.hypot, mixv = (a, b, t) => a + (b - a) * t, sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); // Catmull–Rom

export function fineGeom(g, { seg = 0.0016, max = 70000 } = {}) {
  const plan = plans(g); let k = 1; const count = () => plan.reduce((s, q) => s + 2 * (q.rows - 1) * q.along(seg * k) * (q.cols - 1) * q.across(seg * k), 0); while (count() > max && k < 40) k *= 1.25;
  return build(g, plan, seg * k);
}
/** The corners of the grid recorded at G[q …]: start, rows, columns, runs out to a point, kind. */
export function gridIds(g, q) {
  const I = g.index, G = g.grids, at = G[q], cols = G[q + 2], tip = G[q + 3], body = G[q + 1], rows = body + tip, id = new Int32Array(rows * cols), w = (cols - 1) * 6;
  for (let i = 0; i < body - 1; i++) for (let j = 0; j < cols - 1; j++) { const o = at + i * w + j * 6; id[i * cols + j] = I[o]; id[i * cols + j + 1] = I[o + 1]; id[(i + 1) * cols + j] = I[o + 2]; id[(i + 1) * cols + j + 1] = I[o + 4]; }
  if (tip) id.fill(I[at + (body - 1) * w + 2], body * cols); // a blade that runs out to a point
  return { at, rows, cols, id, n: (body - 1) * w + tip * (cols - 1) * 3 };
}
// what each grid is: how long, how wide, closed or open, and of what
function plans(g) {
  const P = g.position, C = g.color, cs = g.colorSize || 3, out = [], G = g.grids || [];
  for (let q = 0; q < G.length; q += 5) {
    const { at, rows, cols, id, n } = gridIds(g, q), said = G[q + 4];
    const d = (a, b) => hyp(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]), mid = (cols - 1) >> 1, X = new Float32Array(rows), W = new Float32Array(rows); let wide = 0;
    for (let i = 0; i < rows; i++) { if (i) X[i] = X[i - 1] + (d(id[i * cols + mid], id[(i - 1) * cols + mid]) + d(id[i * cols], id[(i - 1) * cols]) + d(id[i * cols + cols - 1], id[(i - 1) * cols + cols - 1])) / 3; for (let j = 1; j < cols; j++) W[i] += d(id[i * cols + j], id[i * cols + j - 1]); wide = Math.max(wide, W[i]); }
    const L = X[rows - 1], m = rows >> 1, closed = cols > 3 && d(id[m * cols], id[m * cols + cols - 1]) < 1e-7 && W[m] > 1e-7, c = id[m * cols + mid] * cs, green = C[c + 1] >= C[c] && C[c + 1] > C[c + 2] * 1.3;
    const kind = said === 2 ? 2 : said === 3 || said === 4 ? said : said === 6 ? 4 : closed ? (L > wide * 0.9 ? 3 : 4) : wide < L * 0.05 || (green && (wide < 0.006 || wide < L * 0.17)) ? 5 : green ? 1 : 2, bent = kind === 5 && wide < 0.012;
    out.push({ at, n, bent, rows, cols, id, X, W, L, wide, closed, kind, along: (s) => Math.max(1, Math.min(8, Math.ceil(L / (rows - 1) / (kind === 3 ? s * 5 : s)))), across: (s) => Math.max(1, Math.min(closed ? 3 : 8, Math.ceil(wide / (cols - 1) / s))) });
  }
  return out;
}
function build(g, plan, seg) {
  const P = g.position, N0 = g.normal, C = g.color, cs = g.colorSize || 3, W4 = g.wind, I = g.index, glow = g.extra?.glow?.[0], lc = g.extra?.leafc?.[0], uv0 = g.uv, rng = makeRng(7), used = new Uint8Array(I.length);
  const pos = [], nrm = [], col = [], win = [], srf = [], mor = [], cno = [], glo = [], tex = [], idx = [], runs = []; let n = 0;
  for (const q of plan) {
    runs.push(idx.length);
    used.fill(1, q.at, q.at + q.n);
    const { rows, cols, id, closed, kind, L } = q, A = q.along(seg), B = q.across(seg), R = (rows - 1) * A, S = (cols - 1) * B, first = n, seed = rng() * 100, flat = kind === 1 || kind === 2 || kind === 5, endW = q.W[rows - 1] / 2, blunt = kind === 2 && !uv0 && endW > q.wide * 0.05, wAt = (r0) => { const i = Math.min(rows - 2, Math.floor(r0 / A)), u = r0 / A - i; return mixv(q.W[i], q.W[i + 1], u) / 2; };
    const ctl = (i, j, k) => { // a control point, continued past the edges (or round, on a closed one)
      if (closed) j = ((j % (cols - 1)) + cols - 1) % (cols - 1); let a = 0, b = 0, ii = i, jj = j; if (i < 0) { a = 1; ii = 0; } else if (i >= rows) { a = -1; ii = rows - 1; } if (j < 0) { b = 1; jj = 0; } else if (j >= cols) { b = -1; jj = cols - 1; }
      const v = P[id[ii * cols + jj] * 3 + k]; return a || b ? 2 * v - P[id[(ii + a) * cols + jj + b] * 3 + k] : v; };
    const grid = new Float64Array((R + 1) * (S + 1) * 3);
    for (let r = 0; r <= R; r++) { const i = Math.min(rows - 2, Math.floor(r / A)), u = r / A - i;
      for (let c = 0; c <= S; c++) { const j = Math.min(cols - 2, Math.floor(c / B)), v = c / B - j, o = (r * (S + 1) + c) * 3;
        for (let k = 0; k < 3; k++) { const y = [0, 1, 2, 3].map((a) => cr(ctl(i + a - 1, j - 1, k), ctl(i + a - 1, j, k), ctl(i + a - 1, j + 1, k), ctl(i + a - 1, j + 2, k), v)); grid[o + k] = cr(y[0], y[1], y[2], y[3], u); }
      } }
    if (kind === 2) { // petals: the end rounds off instead of being cut straight, and the rim is a little crinkled and uneven
      const dl = L / R, along = (r, c, k) => (grid[(r * (S + 1) + c) * 3 + k] - grid[((r - 1) * (S + 1) + c) * 3 + k]) / Math.max(1e-9, dl), end = [0, 1, 2].map((k) => along(R, S >> 1, k));
      for (let r = 1; r <= R; r++) for (let c = 0; c <= S; c++) { const o = (r * (S + 1) + c) * 3, s = r / R, t = (c / S) * 2 - 1, m0 = (r * (S + 1) + (S >> 1)) * 3, rim = sm(0.5, 1, Math.max(Math.abs(t) * sm(0.25, 0.6, s), s * s)), e = blunt ? sm(0.72, 1, s) : 0;
        const wob = Math.sin(t * 7.3 + seed) * 0.6 + Math.sin(t * 17.1 + seed * 2.3) * 0.4, lift = blunt ? (0.75 * (1 - t * t) + 0.06 * wob) * e * endW : 0, cut = blunt ? 1 - 0.3 * sm(0.8, 1, s) * Math.abs(t) ** 1.5 : 1;
        for (let k = 0; k < 3; k++) grid[o + k] = mixv(grid[m0 + k], grid[o + k], cut) + end[k] * lift;
        grid[o + 1] += rim * wAt(r) * 0.06 * (Math.sin(s * 23 + t * 9 + seed) * 0.6 + Math.sin(s * 41 - t * 15 + seed * 1.7) * 0.4);
      } }
    if (kind === 2 && rows > 3 && !uv0) for (let r = 0; r <= R; r++) { const i = Math.round(r / A), m = id[i * cols + ((cols - 1) >> 1)] * 3, s = r / R, k0 = 0.16 * sm(0.05, 0.45, s) * (1 - s * 0.15); for (let c = 0; c <= S; c++) { const o = (r * (S + 1) + c) * 3, t = (c / S) * 2 - 1, w = Math.min(wAt(r), L * 0.3) * k0 * t; for (let k = 0; k < 3; k++) grid[o + k] += N0[m + k] * w; } } // one edge over the next petal, the other under the last: petals lie like roof tiles and no longer run through each other
    const at = (r, c) => (r * (S + 1) + c) * 3;
    for (let r = 0; r <= R; r++) { const i = Math.min(rows - 2, Math.floor(r / A)), u = r / A - i, xm = mixv(q.X[i], q.X[i + 1], u), wm = mixv(q.W[i], q.W[i + 1], u);
      for (let c = 0; c <= S; c++) { const j = Math.min(cols - 2, Math.floor(c / B)), v = c / B - j, o = at(r, c), a = id[i * cols + j], b = id[i * cols + j + 1], d = id[(i + 1) * cols + j], e = id[(i + 1) * cols + j + 1];
        // the same spot on the plain mesh: its two triangles are a b d and b e d
        const low = u + v <= 1, wa = low ? 1 - u - v : 0, wb = low ? v : 1 - u, wd = low ? u : 1 - v, we = low ? 0 : u + v - 1, pick = (T, s, k) => T[a * s + k] * wa + T[b * s + k] * wb + T[d * s + k] * wd + T[e * s + k] * we;
        const r0 = Math.max(0, r - 1), r1 = Math.min(R, r + 1), c0 = closed ? (c === 0 ? S - 1 : c - 1) : Math.max(0, c - 1), c1 = closed ? (c === S ? 1 : c + 1) : Math.min(S, c + 1), du = [0, 1, 2].map((k) => grid[at(r1, c) + k] - grid[at(r0, c) + k]), dv = [0, 1, 2].map((k) => grid[at(r, c1) + k] - grid[at(r, c0) + k]);
        let nx = dv[1] * du[2] - dv[2] * du[1], ny = dv[2] * du[0] - dv[0] * du[2], nz = dv[0] * du[1] - dv[1] * du[0], l = hyp(nx, ny, nz); const cn = [pick(N0, 3, 0), pick(N0, 3, 1), pick(N0, 3, 2)], cl = hyp(...cn) || 1; for (let k = 0; k < 3; k++) cn[k] /= cl;
        if (l < 1e-16 || q.bent) [nx, ny, nz, l] = [...cn, 1]; else if (nx * cn[0] + ny * cn[1] + nz * cn[2] < 0) l = -l;
        pos.push(grid[o], grid[o + 1], grid[o + 2]); nrm.push(nx / l, ny / l, nz / l); cno.push(...cn); col.push(pick(C, cs, 0), pick(C, cs, 1), pick(C, cs, 2)); win.push(pick(W4, 4, 0), pick(W4, 4, 1), pick(W4, 4, 2), pick(W4, 4, 3)); if (glow) glo.push(pick(glow, 3, 0), pick(glow, 3, 1), pick(glow, 3, 2)); if (uv0) tex.push(pick(uv0, 2, 0), pick(uv0, 2, 1));
        const t = (c / S) * 2 - 1, an = t * Math.PI; srf.push(kind === 4 ? xm * Math.cos(an) : xm, kind === 4 ? xm * Math.sin(an) : t * wm * 0.5, flat ? r / R : -1, t); mor.push(pick(P, 3, 0) - grid[o], pick(P, 3, 1) - grid[o + 1], pick(P, 3, 2) - grid[o + 2], kind + Math.min(0.95, kind === 4 ? q.wide * 0.16 : wm * 0.5)); n++;
      } }
    for (let r = 0; r < R; r++) for (let c = 0; c < S; c++) { const a = first + r * (S + 1) + c, b = a + 1, d = a + S + 1, e = d + 1; idx.push(a, b, d, b, e, d); }
  }
  // what was not a grid (cut leaves, torn ones) keeps its triangles and only learns where on its surface each corner sits
  runs.push(idx.length); const rest = new Map(), take = (i) => { let k = rest.get(i); if (k === undefined) { rest.set(i, k = n++); pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); nrm.push(N0[i * 3], N0[i * 3 + 1], N0[i * 3 + 2]); cno.push(N0[i * 3], N0[i * 3 + 1], N0[i * 3 + 2]); col.push(C[i * cs], C[i * cs + 1], C[i * cs + 2]); win.push(W4[i * 4], W4[i * 4 + 1], W4[i * 4 + 2], W4[i * 4 + 3]); if (glow) glo.push(glow[i * 3], glow[i * 3 + 1], glow[i * 3 + 2]); if (uv0) tex.push(uv0[i * 2], uv0[i * 2 + 1]); srf.push(0, 0, -1, 0); mor.push(0, 0, 0, 1); } return k; };
  const tri = []; for (let t = 0; t < I.length; t += 3) if (!used[t]) { const a = I[t], b = I[t + 1], c = I[t + 2]; idx.push(take(a), take(b), take(c)); tri.push(a, b, c); }
  if (tri.length && lc) { // one blade = one connected piece; how many metres its 0…1 stand for comes from its own triangles
    const up = new Map(), root = (x) => { while (up.get(x) !== x) { up.set(x, up.get(up.get(x))); x = up.get(x); } return x; }; for (const v of tri) if (!up.has(v)) up.set(v, v); for (let t = 0; t < tri.length; t += 3) { const a = root(tri[t]); up.set(root(tri[t + 1]), a); up.set(root(tri[t + 2]), a); }
    const box = new Map(); for (const v of up.keys()) { if (lc[v * 2] < 0) continue; const r = root(v); let b = box.get(r); if (!b) box.set(r, b = { lo: 9, hi: -9, a: 0, b: 0, l: 9, r: -9, p: 0, q: 0 }); const s = lc[v * 2], t = lc[v * 2 + 1]; if (s < b.lo) { b.lo = s; b.a = v; } if (s > b.hi) { b.hi = s; b.b = v; } if (t < b.l) { b.l = t; b.p = v; } if (t > b.r) { b.r = t; b.q = v; } }
    const d = (a, b) => hyp(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    for (const [v, k] of rest) { const s = lc[v * 2], b = box.get(root(v)); if (s < 0 || !b) continue; const t = lc[v * 2 + 1] * 2 - 1, L = d(b.a, b.b) / Math.max(0.05, b.hi - b.lo), w = Math.min(L, d(b.p, b.q) / Math.max(0.05, b.r - b.l)) * 0.5; srf[k * 4] = s * L; srf[k * 4 + 1] = t * w; srf[k * 4 + 2] = s; srf[k * 4 + 3] = t; const green = C[v * cs + 1] >= C[v * cs]; mor[k * 4 + 3] = (w < L * 0.03 ? 5 : green ? 1 : 2) + Math.min(0.95, w); }
  }
  const F = (a) => new Float32Array(a);
  const pieces = []; runs.push(idx.length); for (let q = 0; q < runs.length - 1; q++) for (let a = runs[q]; a < runs[q + 1]; a += 1152) { const e = Math.min(runs[q + 1], a + 1152), lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = a; i < e; i++) for (let k = 0; k < 3; k++) { const v = pos[idx[i] * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2); pieces.push(a, e, ...c, hyp(hi[0] - c[0], hi[1] - c[1], hi[2] - c[2])); } // spheres round short runs of triangles, so a ray looks at few of them
  return { position: F(pos), normal: F(nrm), color: F(col), wind: F(win), index: new Uint32Array(idx), height: g.height, ...(uv0 ? { uv: F(tex) } : {}), pieces: F(pieces), extra: { surf: [F(srf), 4], mpos: [F(mor), 4], cnor: [F(cno), 3], ...(glow ? { glow: [F(glo), 3] } : {}) } };
}

// hairs and pollen on the part of a fine plant that lies within R of a point. Which hairs there are depends only on the
// triangle, so they stay where they are when the camera moves on
const PER = { 1: 0.9, 2: 0, 3: 2.2, 4: 0, 5: 0.35 }, GRAIN = { 1: 0, 2: 0.05, 3: 0, 4: 9, 5: 0 }; // per mm²
export function hairsNear(f, at, R, { hairy = 1, pollen = 1, max = 4200 } = {}) {
  const P = f.position, N = f.normal, C = f.color, W = f.wind, M = f.extra.mpos[0], I = f.index, pos = [], nrm = [], col = [], win = [], srf = [], mor = [], idx = []; let n = 0, hairs = 0;
  const h = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); }, V = (v, k, s, t, k2) => v[I[t] * s + k] * (1 - k2[0] - k2[1]) + v[I[t + 1] * s + k] * k2[0] + v[I[t + 2] * s + k] * k2[1];
  for (let t = 0; t < I.length && hairs < max; t += 3) {
    const a = I[t] * 3, dx = P[a] - at[0], dy = P[a + 1] - at[1], dz = P[a + 2] - at[2], far = hyp(dx, dy, dz); if (far > R) continue; const kind = Math.floor(M[I[t] * 4 + 3]), b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], area = 0.5e6 * hyp(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), thin = 1 - sm(0.6, 1, far / R);
    for (const [per, grain] of [[(PER[kind] || 0) * hairy, false], [(GRAIN[kind] || 0) * pollen, true]]) {
      const want = area * per * thin, cnt = Math.min(60, Math.floor(want + h(t, grain ? 3 : 1)));
      for (let q = 0; q < cnt && hairs < max; q++) {
        let e = h(t + q * 7.1, 5), g = h(t + q * 3.7, 9); if (e + g > 1) { e = 1 - e; g = 1 - g; } const k2 = [e, g], o = [0, 1, 2].map((k) => V(P, k, 3, t, k2)); let nn = [0, 1, 2].map((k) => V(N, k, 3, t, k2)); const l = hyp(...nn) || 1, side = kind === 3 || kind === 4 || h(t + q, 11) < 0.55 ? 1 : -1; nn = nn.map((x) => (x / l) * side);
        const cc = [0, 1, 2].map((k) => V(C, k, 3, t, k2)), w = [0, 1, 2, 3].map((k) => V(W, k, 4, t, k2)), r1 = h(t + q, 13), r2 = h(t + q, 17) - 0.5, r3 = h(t + q, 19) - 0.5, T = [ux + vx * r2, uy + vy * r2, uz + vz * r2], tl = hyp(...T) || 1, base = n; hairs++;
        const put = (p, m, cl) => { pos.push(...p); nrm.push(...m); col.push(...cl); win.push(...w); srf.push(0, 0, -1, 0); mor.push(o[0] - p[0], o[1] - p[1], o[2] - p[2], 6.01); n++; };
        if (grain) { const r = 0.000014 + 0.000012 * r1, c0 = kind === 4 ? [Math.min(1, cc[0] * 1.5 + 0.28), Math.min(1, cc[1] * 1.3 + 0.17), cc[2] * 0.8] : [0.85, 0.62, 0.16], m = o.map((x, k) => x + nn[k] * r * 0.8); for (const ax of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) put(m.map((x, k) => x + ax[k] * r), ax, c0); for (const f3 of [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]) idx.push(...f3.map((x) => x + base)); continue; }
        const len = (kind === 3 ? 0.0009 : 0.00055) * (0.5 + r1), rad = (kind === 3 ? 0.000022 : 0.000014), bend = (kind === 3 ? 0.25 : 0.9) + 0.5 * r3, b1 = [nn[1] * T[2] - nn[2] * T[1], nn[2] * T[0] - nn[0] * T[2], nn[0] * T[1] - nn[1] * T[0]], bl = hyp(...b1) || 1, c1 = cc.map((x) => Math.min(1, x * 0.55 + 0.42)), K = 3;
        for (let i = 0; i <= K; i++) { const s = i / K, m = o.map((x, k) => x + nn[k] * len * s * (1 - 0.3 * s) + (T[k] / tl) * len * bend * s * s * 0.6 + (b1[k] / bl) * len * r2 * s * 0.5), rr = rad * (1 - s * 0.92); for (let j = 0; j < 3; j++) { const an = (j / 3) * 6.2832, dir = [0, 1, 2].map((k) => (b1[k] / bl) * Math.cos(an) + (T[k] / tl) * Math.sin(an)); put(m.map((x, k) => x + dir[k] * rr), dir, c1); } }
        for (let i = 0; i < K; i++) for (let j = 0; j < 3; j++) { const p = base + i * 3 + j, q2 = base + i * 3 + ((j + 1) % 3); idx.push(p, q2, p + 3, q2, q2 + 3, p + 3); }
      }
    }
  }
  const F = (x) => new Float32Array(x); return { position: F(pos), normal: F(nrm), color: F(col), wind: F(win), index: new Uint32Array(idx), count: hairs, extra: { surf: [F(srf), 4], mpos: [F(mor), 4], cnor: [F(nrm), 3] } };
}
