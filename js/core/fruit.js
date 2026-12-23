// Fruit, nuts and cones (v31): small low-triangle shapes turned on a lathe and hung where leaf cards grow, so they follow
// the same twigs and the same wind. One vertex-coloured mesh per tree.
import { v3, makeRng } from './rng.js';
import { hsl, MeshB } from './mesh.js';

// profile: [radius, distance down from the stalk] in units of the fruit's length; colours by row [h, s, l]
const K = {
  acorn: { len: 0.034, stalk: 0.02, prof: [[0.36, 0.03], [0.41, 0.33], [0.33, 0.34], [0.28, 0.74], [0.03, 1]], col: [[30, 0.35, 0.28], [32, 0.35, 0.34], [38, 0.6, 0.38], [34, 0.6, 0.33], [28, 0.5, 0.18]], from: 1.7, to: 3.4, n: 2 },
  apple: { len: 0.085, stalk: 0.025, prof: [[0.05, 0.09], [0.32, 0.02], [0.54, 0.36], [0.42, 0.8], [0.12, 0.98], [0.03, 0.93]], col: [[70, 0.5, 0.35], [48, 0.65, 0.42], [4, 0.75, 0.4], [0, 0.75, 0.34], [30, 0.6, 0.38], [30, 0.4, 0.2]], from: 1.7, to: 3.2, n: 1 },
  pear: { len: 0.11, stalk: 0.025, prof: [[0.1, 0], [0.18, 0.12], [0.24, 0.36], [0.37, 0.66], [0.26, 0.93], [0.03, 0.97]], col: [[70, 0.5, 0.4], [68, 0.55, 0.46], [66, 0.55, 0.48], [60, 0.55, 0.46], [48, 0.5, 0.38], [30, 0.4, 0.2]], from: 1.7, to: 3.1, n: 1 },
  cherry: { len: 0.026, stalk: 0.05, prof: [[0.06, 0.06], [0.36, 0.05], [0.52, 0.4], [0.42, 0.8], [0.04, 1]], col: [[350, 0.8, 0.2], [352, 0.85, 0.28], [354, 0.85, 0.34], [350, 0.8, 0.26], [348, 0.8, 0.18]], from: 1.3, to: 2.4, n: 2 },
  olive: { len: 0.024, stalk: 0.012, prof: [[0.06, 0], [0.3, 0.14], [0.36, 0.5], [0.26, 0.86], [0.03, 1]], col: [[80, 0.4, 0.3], [78, 0.45, 0.32], [80, 0.42, 0.3], [300, 0.2, 0.18], [300, 0.2, 0.14]], from: 1.9, to: 3.7, n: 2 },
  chestnut: { len: 0.055, stalk: 0.015, prof: [[0.08, 0], [0.42, 0.12], [0.55, 0.45], [0.42, 0.82], [0.05, 1]], col: [[80, 0.5, 0.35], [78, 0.55, 0.42], [76, 0.55, 0.45], [70, 0.5, 0.4], [60, 0.45, 0.32]], from: 1.7, to: 3.2, n: 1, spike: 0.35 },
  ball: { len: 0.034, stalk: 0.09, prof: [[0.06, 0], [0.4, 0.14], [0.52, 0.5], [0.4, 0.86], [0.05, 1]], col: [[50, 0.35, 0.3], [44, 0.35, 0.36], [40, 0.35, 0.38], [36, 0.35, 0.34], [30, 0.3, 0.26]], from: 1.6, to: 4, n: 1, spike: 0.14 },
  cone: { len: 0.085, stalk: 0.006, prof: [[0.1, 0], [0.34, 0.12], [0.26, 0.22], [0.4, 0.34], [0.27, 0.48], [0.34, 0.6], [0.2, 0.75], [0.04, 1]], col: [[26, 0.4, 0.2], [28, 0.42, 0.3], [24, 0.4, 0.16], [28, 0.42, 0.32], [24, 0.4, 0.17], [28, 0.42, 0.31], [24, 0.4, 0.17], [26, 0.4, 0.2]], from: 0, to: 4, n: 1 },
};
export const FRUITS = Object.keys(K);
export const fruitInSeason = (kind, t) => { const k = K[kind]; return !!k && t >= k.from && t <= k.to; };
/** leaves: the tree's leaf cards (4 vertices each, base first). o: { kind, count, size }. → geometry or null */
export const REAL = { acorn: 'Acorn', apple: 'Apple (red)', pear: 'Pear', cherry: 'Cherry', olive: 'Olive (black)', chestnut: 'Chestnut (in its burr)', ball: 'Plane seed ball', cone: 'Pine cone' };
export function growFruit(leaves, o, seed = 1, lod = 0, H = 1) {
  const real = lod === 0 && REAL[o.kind], hang = []; // v37 near, only the stalks are drawn here; the fruit itself is hung with its own skin
  const k = K[o.kind], nc = Math.floor((leaves?.position?.length || 0) / 12); if (!k || !nc || lod > (k.len > 0.08 ? 1 : 0)) return null; // small fruit is close-up detail only
  const rng = makeRng(seed * 53 + 21), M = new MeshB(), sides = lod || k.len < 0.04 ? 4 : 5, PF = o.whole?.()?.position, P = leaves.position, W = PF?.length === P.length ? PF : P /* v38: a part-grown tree hangs its fruit where the grown one will */, src = [], want = Math.max(1, Math.round((o.count ?? 60) * (lod ? 0.45 : 1))), S = o.size ?? 1.5, tube = lod ? k.prof.filter((_, i) => i % 2 === 0 || i === k.prof.length - 1) : k.prof, cols = lod ? k.col.filter((_, i) => i % 2 === 0 || i === k.prof.length - 1) : k.col;
  const mid = [0, 0, 0]; for (let c = 0; c < nc; c++) for (let q = 0; q < 3; q++) mid[q] += W[c * 12 + q] / nc; // most fruit hangs on the outside, in the light
  for (let f = 0, guard = 0; f < want && guard < want * 6; guard++) {
    let c = 0, far = -1; for (let t = 0; t < 3; t++) { const q = Math.floor(rng() * nc) * 12, d = Math.hypot(W[q + 6] - mid[0], (W[q + 7] - mid[1]) * 0.6, W[q + 8] - mid[2]); if (d > far) { far = d; c = q; } } const base = [0, 1, 2].map((q) => (P[c + q] + P[c + 3 + q]) / 2), tip = [0, 1, 2].map((q) => (P[c + 6 + q] + P[c + 9 + q]) / 2), lk = 0.12 + 0.3 * rng(), at = v3.lerp(base, tip, lk); if ((W[c + 1] + W[c + 4]) / 2 * (1 - lk) + (W[c + 7] + W[c + 10]) / 2 * lk < 0.15) continue; f++;
    for (let q = 0; q < k.n; q++) {
      if (q && rng() < 0.4) continue; const len = k.len * S * rng.range(0.82, 1.15), a = rng() * 6.283, ax = v3.norm([Math.cos(a) * (0.12 + 0.35 * q), -1, Math.sin(a) * (0.12 + 0.35 * q)]), s = v3.perp(ax), u = v3.cross(ax, s), top = v3.add(at, v3.mul(ax, k.stalk * S)), ph = leaves.wind[(c / 3) * 4 + 2], g = leaves.wind[(c / 3) * 4 + 1], hue = rng.signed() * 6, n0 = M.pos.length / 3;
      const sc = hsl(40, 0.35, 0.26), w = 0.0022 * S, st = [M.v(v3.add(at, v3.mul(s, w)), sc, 0.4, g, ph), M.v(v3.add(at, v3.mul(s, -w)), sc, 0.4, g, ph), M.v(v3.add(top, v3.mul(ax, len * 0.08)), sc, 0.4, g, ph)]; M.idx.push(...st);
      if (real) { hang.push({ type: o.type || real, ripe: o.ripeness ?? true, o: v3.sub(top, v3.mul(ax, len * 0.02)), ax, spin: a * 3, s: len, g, ph, src: c / 3 }); for (let i = n0; i < M.pos.length / 3; i++) src.push(c / 3); continue; }
      const rows = tube.map(([r, d], i) => { const cc = hsl(cols[i][0] + hue, cols[i][1], cols[i][2]), row = []; for (let j = 0; j < sides; j++) { const t = ((j + (k.spike && i % 2 ? 0.5 : 0)) / sides) * Math.PI * 2, R = r * len * (k.spike ? 1 + k.spike * ((i + j) % 2 ? 0.5 : -0.2) : 1); row.push(M.v(v3.add(v3.add(top, v3.mul(ax, d * len)), v3.add(v3.mul(s, Math.cos(t) * R), v3.mul(u, Math.sin(t) * R))), cc, 0.4, g, ph)); } return row; });
      for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < sides; j++) { const e = (j + 1) % sides, [A, B, C, D] = [rows[i][j], rows[i][e], rows[i + 1][j], rows[i + 1][e]]; M.idx.push(A, B, C, B, D, C); }
      for (let i = n0; i < M.pos.length / 3; i++) src.push(c / 3);
    }
  }
  if (!M.pos.length) return null; const G = M.finish(), n = G.position.length / 3; delete G.extra; for (let i = 0; i < n; i++) G.wind[i * 4 + 3] = Math.min(1, (Math.max(0, G.position[i * 3 + 1]) / H) ** 2);
  if (leaves.extra?.pivA) { const pick = (A) => { const out = new Float32Array(n * 4); for (let i = 0; i < n; i++) for (let q = 0; q < 4; q++) out[i * 4 + q] = A[src[i] * 4 + q]; return out; }; G.extra = { pivA: [pick(leaves.extra.pivA[0]), 4], pivB: [pick(leaves.extra.pivB[0]), 4] }; }
  if (leaves.elem) G.elem = Float32Array.from(src, (v) => leaves.elem[v]); if (hang.length) G.hang = hang; return G;
}
// which trees bear what
export const FRUIT_OF = [[/oak/i, 'acorn', 32, 1.7], [/apple/i, 'apple', 80, 1.4], [/pear/i, 'pear', 34, 1.3], [/hill cherry/i, 'cherry', 60, 1.6], [/olive/i, 'olive', 70, 1.5], [/chestnut/i, 'chestnut', 60, 1.4], [/plane/i, 'ball', 70, 1.5], [/spruce|pine|conifer|fir|larch|redwood|cypress/i, 'cone', 40, 1.25]];
