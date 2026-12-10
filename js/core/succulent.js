// Cacti & succulents: ribbed columns (saguaro, barrel), thick "puffed" agave leaves, chained prickly-pear pads.
// Vertex-coloured, no textures; rigid (wind A = 0) except a tiny sway on agave leaf tips.
import { makeRng, v3 } from './rng.js';
import { MeshB, C, scalec } from './mesh.js';

// tube whose cross-section is ribbed: r(θ) = R(t)·(1 + depth·shape(cos(ribs·θ)))
function ribbed(M, pts, radius, ribs, depth, segs, col, rng, ph) {
  const n = pts.length;
  const T = pts.map((_, i) => v3.norm(v3.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let N = v3.perp(T[0]); const rows = [];
  for (let i = 0; i < n; i++) {
    if (i) { const ax = v3.cross(T[i - 1], T[i]), l = v3.len(ax); if (l > 1e-6) N = v3.rot(N, v3.mul(ax, 1 / l), Math.atan2(l, v3.dot(T[i - 1], T[i]))); N = v3.norm(v3.sub(N, v3.mul(T[i], v3.dot(N, T[i])))); }
    const B = v3.cross(T[i], N), t = i / (n - 1), R = radius(t), row = [];
    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2, c = Math.cos(a * ribs), rib = Math.sign(c) * Math.pow(Math.abs(c), 0.6);
      const d = v3.add(v3.mul(N, Math.cos(a)), v3.mul(B, Math.sin(a)));
      const ridge = 0.5 + 0.5 * rib, areole = ridge > 0.95 && (i % 2 === 0) ? 1.35 : 1;
      row.push(M.v(v3.add(pts[i], v3.mul(d, R * (1 + depth * rib))), scalec(col, (0.72 + 0.4 * ridge) * areole * (0.95 + rng() * 0.1)), 0, 0, ph));
    }
    rows.push(row);
  }
  M.grid(n, segs + 1, (i, j) => rows[i][j]);
}
const dome = (R, cap = 0.12) => (t) => (t < 1 - cap ? R : R * Math.sqrt(Math.max(0, 1 - Math.pow((t - (1 - cap)) / cap, 2))));

function spheroid(M, c, a, R, Hh, col, rings, segs, ph, wind = [0, 0]) {
  const b1 = v3.perp(a), b2 = v3.cross(a, b1), rows = [];
  for (let i = 0; i <= rings; i++) { const phi = (i / rings) * Math.PI, row = []; for (let j = 0; j <= segs; j++) { const th = (j / segs) * Math.PI * 2, r = Math.sin(phi) * R; row.push(M.v(v3.add(v3.add(c, v3.mul(a, Math.cos(phi) * Hh)), v3.add(v3.mul(b1, Math.cos(th) * r), v3.mul(b2, Math.sin(th) * r))), scalec(col, 0.8 + 0.3 * Math.cos(phi * 0.5)), wind[0], wind[1], ph)); } rows.push(row); }
  M.grid(rings + 1, segs + 1, (i, j) => rows[i][j]);
}

export function buildSucculent(p, lod = 0) {
  const rng = makeRng(p.seed), M = new MeshB(), col = C(p.bodyColor || { h: 110, s: 0.35, l: 0.32 });
  const segs = lod >= 2 ? Math.max(6, p.ribs) : lod ? Math.max(8, p.ribs * 2) : Math.max(12, p.ribs * 3);
  const rows = lod >= 2 ? 6 : lod ? 10 : 18;
  if (p.kind === 'saguaro' || p.kind === 'column') {
    const H = p.trunkHeight, R = p.trunkRadius, pts = [];
    for (let i = 0; i <= rows; i++) { const t = i / rows; pts.push([Math.sin(t * 2 + p.seed) * (p.gnarl || 0) * H * 0.05, t * H, 0]); }
    ribbed(M, pts, dome(R, (R * 1.1) / H), p.ribs, p.ribDepth ?? 0.08, segs, col, rng, 0);
    const arms = Math.round(p.arms ?? 0);
    for (let k = 0; k < arms; k++) {
      const y = H * rng.range(0.32, 0.62), a = k * 2.39996 + rng() * 0.6, out = [Math.cos(a), 0, Math.sin(a)];
      const r = R * rng.range(0.6, 0.78), reach = R * rng.range(1.6, 2.6), rise = H * rng.range(0.22, 0.42);
      const ctrl = [[0, y, 0], v3.add([0, y + r * 0.3, 0], v3.mul(out, R * 0.9)), v3.add([0, y + r * 0.8, 0], v3.mul(out, R + reach * 0.75)), v3.add([0, y + r * 2.2, 0], v3.mul(out, R + reach)), v3.add([0, y + rise, 0], v3.mul(out, R + reach))];
      const path = []; const m = lod >= 2 ? 6 : 12;
      for (let i = 0; i <= m; i++) { const t = (i / m) * (ctrl.length - 1), i0 = Math.min(ctrl.length - 2, Math.floor(t)); path.push(v3.lerp(ctrl[i0], ctrl[i0 + 1], t - i0)); }
      ribbed(M, path, dome(r, 0.18), p.ribs, p.ribDepth ?? 0.08, segs, col, rng, 0);
    }
    if (p.flowers && lod < 2) for (let k = 0; k < p.flowers; k++) { const a = k * 2.39996; spheroid(M, [Math.cos(a) * R * 0.5, H - R * 0.15, Math.sin(a) * R * 0.5], [0, 1, 0], R * 0.18, R * 0.12, C(p.flowerColor || { h: 50, s: 0.2, l: 0.92 }), 2, 6, 0); }
  } else if (p.kind === 'barrel') {
    const R = p.trunkRadius, H = p.trunkHeight, pts = [];
    for (let i = 0; i <= rows; i++) pts.push([0, (i / rows) * H, 0]);
    ribbed(M, pts, (t) => R * Math.max(0.02, Math.pow(Math.sin(Math.PI * (0.18 + t * 0.82)), 0.55)), p.ribs, p.ribDepth ?? 0.12, segs, col, rng, 0);
    if (p.flowers && lod < 2) for (let k = 0; k < p.flowers; k++) { const a = (k / p.flowers) * Math.PI * 2; spheroid(M, [Math.cos(a) * R * 0.35, H * 0.98, Math.sin(a) * R * 0.35], [0, 1, 0], R * 0.14, R * 0.09, C(p.flowerColor || { h: 48, s: 0.9, l: 0.55 }), 2, 6, 0); }
  } else if (p.kind === 'agave') {
    const n = Math.max(5, Math.round(p.leaves * (lod >= 2 ? 0.6 : 1))), S = lod >= 2 ? 3 : lod ? 4 : 6, ring = lod >= 2 ? 4 : 6;
    const tipC = C(p.tipColor || { h: 25, s: 0.4, l: 0.15 }), edgeC = C(p.edgeColor || { h: 60, s: 0.35, l: 0.6 });
    for (let k = 0; k < n; k++) {
      const age = k / Math.max(1, n - 1), a = k * 2.39996, out = [Math.cos(a), 0, Math.sin(a)];
      const el = ((1 - age) * (p.elevLow ?? 12) + age * (p.elevHigh ?? 75)) * Math.PI / 180;
      const L = p.leafLen * (1 - 0.45 * age) * rng.range(0.9, 1.1), W = p.leafWid * (1 - 0.3 * age), Tk = W * (p.thickness ?? 0.45);
      let d = v3.norm([out[0] * Math.cos(el), Math.sin(el), out[2] * Math.cos(el)]), c = [out[0] * 0.02, 0.01, out[2] * 0.02];
      const side = v3.norm(v3.cross([0, 1, 0], out)), rowsI = [];
      const ph = rng();
      for (let i = 0; i <= S; i++) {
        const s = i / S, w = W * Math.pow(Math.sin(Math.PI * Math.min(1, 0.5 + s * 0.5)), 0.8) * (i === S ? 0.02 : 1), th = Tk * (1 - s * 0.85);
        const upv = v3.norm(v3.cross(side, d)), row = [];
        for (let j = 0; j < ring; j++) {
          const t = (j / ring) * Math.PI * 2, x = Math.cos(t), y = Math.sin(t);
          const q = v3.add(v3.add(c, v3.mul(side, x * w)), v3.mul(upv, (y > 0 ? y * th * 0.5 : y * th) - Math.abs(x) * th * 0.25)); // concave top, keeled bottom
          const cc = s > 0.88 ? tipC : Math.abs(x) > 0.85 ? edgeC : col;
          row.push(M.v(q, scalec(cc, 0.8 + 0.25 * s), 1, s, ph));
        }
        rowsI.push(row);
        d = v3.norm(v3.rot(d, side, (p.leafCurl ?? 0.25) / S)); c = v3.add(c, v3.mul(d, L / S));
      }
      for (let i = 0; i < S; i++) for (let j = 0; j < ring; j++) { const a0 = rowsI[i][j], b0 = rowsI[i][(j + 1) % ring], c0 = rowsI[i + 1][j], d0 = rowsI[i + 1][(j + 1) % ring]; M.idx.push(a0, c0, b0, b0, c0, d0); }
    }
  } else if (p.kind === 'pads') { // prickly pear: chained puffed pads
    const rings = lod >= 2 ? 3 : lod ? 4 : 5, sg = lod >= 2 ? 6 : lod ? 8 : 12;
    const pad = (base, up, face, size, depth) => {
      const A = size, B = size * (p.padAspect ?? 0.75), Tn = size * (p.padThick ?? 0.18);
      const right = v3.norm(v3.cross(up, face)), c = v3.add(base, v3.mul(up, A));
      const rowsP = [];
      for (let i = 0; i <= rings; i++) { const phi = (i / rings) * Math.PI, row = []; for (let j = 0; j <= sg; j++) { const th = (j / sg) * Math.PI * 2; const q = v3.add(v3.add(v3.add(c, v3.mul(up, Math.cos(phi) * A)), v3.mul(right, Math.sin(phi) * Math.cos(th) * B)), v3.mul(face, Math.sin(phi) * Math.sin(th) * Tn)); const speck = ((i * 7 + j * 3) % 5 === 0) ? 1.3 : 1; row.push(M.v(q, scalec(col, (0.8 + 0.25 * (1 - i / rings)) * speck), 0, 0, 0)); } rowsP.push(row); }
      M.grid(rings + 1, sg + 1, (i, j) => rowsP[i][j]);
      if (depth >= (p.depth ?? 3)) { if (p.fruit && rng() < 0.6 && lod < 2) spheroid(M, v3.add(c, v3.mul(up, A * 1.02)), up, size * 0.12, size * 0.16, C(p.fruitColor || { h: 345, s: 0.7, l: 0.4 }), 2, 6, 0); return; }
      const kids = 1 + Math.floor(rng() * (p.branching ?? 2.2));
      for (let k = 0; k < kids; k++) {
        const ang = rng.signed() * 1.25, rimDir = v3.norm(v3.add(v3.mul(up, Math.cos(ang)), v3.mul(right, Math.sin(ang))));
        const nb = v3.add(c, v3.add(v3.mul(up, Math.cos(ang) * A * 0.92), v3.mul(right, Math.sin(ang) * B * 0.92)));
        const nu = v3.norm(v3.add(rimDir, [0, 0.15, 0])), nf = v3.norm(v3.rot(face, nu, rng.signed() * 1.3));
        pad(nb, nu, v3.norm(v3.sub(nf, v3.mul(nu, v3.dot(nf, nu)))), size * rng.range(0.78, 0.95), depth + 1);
      }
    };
    const bases = Math.max(1, Math.round(p.stems ?? 1));
    for (let s = 0; s < bases; s++) { const a = s * 2.39996; pad([Math.cos(a) * 0.08 * (bases > 1), 0, Math.sin(a) * 0.08 * (bases > 1)], v3.norm([Math.cos(a) * 0.25 * (bases > 1), 1, Math.sin(a) * 0.25 * (bases > 1)]), v3.norm([Math.sin(a), 0, -Math.cos(a)]), p.padSize ?? 0.16, 1); }
  }
  const out = M.finish();
  return { body: out, height: out.height, stats: { tris: out.index.length / 3 } };
}

const SBASE = { mode: 'succ', seed: 9, gnarl: 0 };
export const SUCCULENT_PRESETS = {
  'Saguaro cactus': { ...SBASE, kind: 'saguaro', trunkHeight: 4.2, trunkRadius: 0.24, ribs: 12, ribDepth: 0.07, arms: 3, flowers: 5, bodyColor: { h: 112, s: 0.3, l: 0.3 } },
  'Barrel cactus': { ...SBASE, kind: 'barrel', trunkHeight: 0.6, trunkRadius: 0.3, ribs: 18, ribDepth: 0.1, flowers: 8, bodyColor: { h: 105, s: 0.35, l: 0.3 } },
  'Agave': { ...SBASE, kind: 'agave', leaves: 28, leafLen: 0.75, leafWid: 0.1, thickness: 0.45, leafCurl: 0.25, elevLow: 10, elevHigh: 78, bodyColor: { h: 165, s: 0.22, l: 0.45 } },
  'Prickly pear': { ...SBASE, kind: 'pads', padSize: 0.15, padAspect: 0.75, padThick: 0.2, depth: 4, branching: 2.2, stems: 2, fruit: true, bodyColor: { h: 100, s: 0.35, l: 0.36 } },
};
