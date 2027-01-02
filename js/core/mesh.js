// Mesh kit shared by the vertex-coloured generators (flowers, grass, underwater, succulents):
// colour helpers (HSL -> linear RGB), the MeshB triangle builder and a parallel-transport tube.
import { v3 } from './rng.js';

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (x) => Math.max(0, Math.min(1, x));
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export function hsl(h, s, l) { // -> linear RGB (glTF COLOR_0 / three vertex colours are linear)
  h = (((h % 360) + 360) % 360) / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [toLin(f(h + 1 / 3)), toLin(f(h)), toLin(f(h - 1 / 3))];
}
export const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const scalec = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
export const C = (o, hueShift = 0) => hsl(o.h + hueShift, o.s, o.l);

// Vertices that only touch zero-area triangles (collapsed tube tips, poles) get no face normal — engines would
// shade them black. Give them the average direction of their triangle neighbours (or +Y). Works on raw,
// un-normalised accumulated normals in place.
export function fillZeroNormals(N, I) {
  const n = N.length / 3, zero = new Uint8Array(n); let any = false;
  for (let i = 0; i < n; i++) if (Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) < 1e-12) { zero[i] = 1; any = true; }
  if (!any) return 0;
  const add = new Float64Array(N.length);
  for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
    const v = I[t + e]; if (!zero[v]) continue;
    for (const w of [I[t + ((e + 1) % 3)], I[t + ((e + 2) % 3)]]) {
      if (zero[w]) continue;
      const l = Math.hypot(N[w * 3], N[w * 3 + 1], N[w * 3 + 2]);
      add[v * 3] += N[w * 3] / l; add[v * 3 + 1] += N[w * 3 + 1] / l; add[v * 3 + 2] += N[w * 3 + 2] / l;
    }
  }
  let fixed = 0;
  for (let i = 0; i < n; i++) if (zero[i]) {
    fixed++;
    if (Math.hypot(add[i * 3], add[i * 3 + 1], add[i * 3 + 2]) < 1e-9) { N[i * 3] = 0; N[i * 3 + 1] = 1; N[i * 3 + 2] = 0; }
    else { N[i * 3] = add[i * 3]; N[i * 3 + 1] = add[i * 3 + 1]; N[i * 3 + 2] = add[i * 3 + 2]; }
  }
  return fixed;
}

export class MeshB {
  constructor() { this.pos = []; this.col = []; this.wind = []; this.idx = []; this.lc = []; this.grids = []; }
  v(p, c, r, g, ph, along, across) { if (along !== undefined) this.lc.push(this.pos.length / 3, along, across); this.pos.push(p[0], p[1], p[2]); this.col.push(c[0], c[1], c[2]); this.wind.push(r, g, ph, 0); return this.pos.length / 3 - 1; }
  sheet(rows, cols, tip = 0) { if (rows + tip > 1 && cols > 1) this.grids.push(this.idx.length, rows, cols, tip, this.k || 0); } // v43 the next (rows − 1)(cols − 1) quads (and with `tip` the fan that closes them) form a surface: the close-up level resamples it (core/fine.js)
  grid(rows, cols, at) { this.sheet(rows, cols); // at(i, j) -> vertex index; emits quads (both windings handled by DoubleSide)
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) {
      const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j), d = at(i + 1, j + 1);
      this.idx.push(a, b, c, b, d, c);
    }
  }
  finish() {
    const P = new Float32Array(this.pos), N = new Float32Array(P.length), I = new Uint32Array(this.idx);
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      for (const q of [a, b, c]) { N[q] += nx; N[q + 1] += ny; N[q + 2] += nz; }
    }
    fillZeroNormals(N, I);
    let H = 0.001; for (let i = 1; i < P.length; i += 3) H = Math.max(H, P[i]);
    const W = new Float32Array(this.wind);
    for (let i = 0; i < P.length / 3; i++) {
      const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l;
      const h = Math.max(0, P[i * 3 + 1]) / H; W[i * 4 + 3] = Math.min(1, h * h);
    }
    for (const [i, n] of this.given || []) { N[i * 3] = n[0]; N[i * 3 + 1] = n[1]; N[i * 3 + 2] = n[2]; } // normals a generator worked out itself
    const lc = new Float32Array((P.length / 3) * 2).fill(-1); for (let i = 0; i < this.lc.length; i += 3) { lc[this.lc[i] * 2] = this.lc[i + 1]; lc[this.lc[i] * 2 + 1] = this.lc[i + 2]; } // v28 where on its leaf a vertex sits
    return { position: P, normal: N, color: new Float32Array(this.col), wind: W, index: I, height: H, grids: new Int32Array(this.grids), ...(this.lc.length ? { extra: { leafc: [lc, 2] } } : {}) };
  }
}

// tube along a polyline: parallel-transport frames, `segs` sides, colour brightening toward the tip,
// _WIND = (0.33, gFn(t), ph) per vertex
export function tube(M, pts, rads, segs, col, gFn, ph) {
  const n = pts.length; if (n < 2) return;
  const T = pts.map((_, i) => v3.norm(v3.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let N = v3.perp(T[0]); const rows = [];
  for (let i = 0; i < n; i++) {
    if (i) { const ax = v3.cross(T[i - 1], T[i]), l = v3.len(ax); if (l > 1e-6) N = v3.rot(N, v3.mul(ax, 1 / l), Math.atan2(l, v3.dot(T[i - 1], T[i]))); N = v3.norm(v3.sub(N, v3.mul(T[i], v3.dot(N, T[i])))); }
    const B = v3.cross(T[i], N), row = [];
    for (let j = 0; j <= segs; j++) { const a = (j / segs) * Math.PI * 2; row.push(M.v(v3.add(pts[i], v3.mul(v3.add(v3.mul(N, Math.cos(a)), v3.mul(B, Math.sin(a))), rads[i])), scalec(col, 0.9 + 0.2 * (i / n)), 0.33, gFn(i / (n - 1)), ph)); }
    rows.push(row);
  }
  const was = M.k; if (was !== undefined) M.k = 3; M.grid(n, segs + 1, (i, j) => rows[i][j]); M.k = was;
}
