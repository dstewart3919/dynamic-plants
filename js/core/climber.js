// Climbers (v22): vines that grow over a support — a wall, a pillar or trunk, a boulder, an arch, a fence, or flat
// ground. A vine is a walk over the support's surface that prefers to climb (or to spread, on the ground); stems are
// tubes laid on the surface, leaves stand off it, and flower or fruit clusters hang from it. The support itself is a
// separate, plain part so it can be left out of the export.
import { dressLeaves } from './leafskin.js';
import { bunch } from './produce.js';
import { makeRng, v3 } from './rng.js';
import { MeshB, C, mixc, scalec, tube } from './mesh.js';
import { buildLeaf } from './leafmesh.js';
import { LEAF_SHAPES } from './procleaf.js';

const UP = [0, 1, 0], TAU = Math.PI * 2;
// support → { proj(p) → { p, n } on its surface, inside(p), start(k, n, rng) → a point to grow from, flow(p) → the way a vine likes to go }
export function supportOf(P) {
  const W = P.supW, H = P.supH, R = P.supR;
  switch (P.support) {
    case 'pillar': return { proj: (p) => { const n = v3.norm([p[0], 0, p[2] || 1e-6]); return { p: [n[0] * R, Math.max(0, p[1]), n[2] * R], n }; }, inside: (p) => p[1] < H, start: (k, n) => [Math.cos((k / n) * TAU) * R, 0, Math.sin((k / n) * TAU) * R], flow: (p) => { const n = v3.norm([p[0], 0, p[2]]); return v3.norm([-n[2] * P.spiral, 1, n[0] * P.spiral]); } };
    case 'boulder': { const c = [0, R * 0.45, 0]; return { proj: (p) => { const n = v3.norm(v3.sub([p[0], Math.max(0, p[1]), p[2]], c)), q = v3.add(c, v3.mul(n, R)); return { p: [q[0], Math.max(0, q[1]), q[2]], n }; }, inside: () => true, start: (k, n) => [Math.cos((k / n) * TAU) * R, 0, Math.sin((k / n) * TAU) * R], flow: () => UP }; }
    case 'arch': { const A = W / 2; const cl = (p) => { const a = Math.atan2(Math.max(0, p[1]), p[0]); return [[A * Math.cos(a), A * Math.sin(a), 0], a]; }; return { proj: (p) => { const [c] = cl(p); let n = v3.sub(p, c); n = v3.len(n) < 1e-6 ? [0, 0, 1] : v3.norm(n); return { p: v3.add(c, v3.mul(n, R)), n }; }, inside: (p) => p[1] >= -0.01, start: (k) => [(k % 2 ? -1 : 1) * A, 0, R], flow: (p) => { const [, a] = cl(p), s = p[0] >= 0 ? 1 : -1; return [-Math.sin(a) * s, Math.cos(a) * s, 0]; } }; }
    case 'ground': return { proj: (p) => ({ p: [p[0], 0, p[2]], n: UP }), inside: (p) => Math.hypot(p[0], p[2]) < W / 2, start: () => [0, 0, 0], flow: (p) => (Math.hypot(p[0], p[2]) < 1e-3 ? null : v3.norm([p[0], 0, p[2]])) };
    default: return { proj: (p) => ({ p: [Math.max(-W / 2, Math.min(W / 2, p[0])), Math.max(0, p[1]), 0], n: [0, 0, 1] }), inside: (p) => p[1] < H && Math.abs(p[0]) < W / 2, start: (k, n, rng) => [((k + 0.5) / n - 0.5) * W * 0.8 + rng.signed() * 0.05, 0, 0], flow: () => UP }; // wall, fence
  }
}

export function buildClimber(P, V, lod = 0) {
  const rng = makeRng(V.seed), M = new MeshB(), S = supportOf(P), ph = V.phase;
  const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor, V.hue), spec = (typeof P.leaf === 'string' ? LEAF_SHAPES[P.leaf] : P.leaf) || LEAF_SHAPES.ovate;
  const step = P.step * [1, 1.6, 2.6][lod], leafP = P.leafDensity * [1, 0.6, 0.3][lod];
  let budget = Math.round(P.length / step), leafN = 0, k0 = 0; const gg = P.grow ? 1.12 * P.grow.g : 9, out1 = (b) => Math.max(0, Math.min(1, (gg - b) / 0.12)); /* v38 how far out this bit is of what it will be: b = when the vine reaches it, 0 … 1 */
  const grow = (p0, h0, steps, lv, b0 = 0) => {
    let { p, n } = S.proj(p0), h = h0, last = 0; const pts = [v3.add(p, v3.mul(n, P.stemRadius))], lv2 = [];
    for (let i = 0; i < steps && budget > 0; i++, budget--) {
      const fl = S.flow(p) || h, tan = (v) => v3.sub(v, v3.mul(n, v3.dot(v, n)));
      h = v3.norm(tan(v3.add(v3.add(v3.mul(h, 1), v3.mul(fl, P.climb)), v3.mul(rng.unitVec(), P.wander))));
      const q = S.proj(v3.add(p, v3.mul(h, step)));
      if (!S.inside(q.p)) break;
      p = q.p; n = q.n; pts.push(v3.add(p, v3.mul(n, P.stemRadius * (lv ? 0.6 : 1))));
      const b = Math.min(1, b0 + (i / Math.max(1, steps)) * (1 - b0) * 0.98), s = 0.002 + 0.998 * out1(b); if (out1(b) > 0) last = pts.length - 1;
      const g = Math.min(1, 0.15 + (p[1] / Math.max(0.5, P.supH)) * 0.6);
      for (let l = 0; l < 2; l++) if (rng() < leafP) { // a leaf standing off the surface, turned to the light
        const side = v3.norm(v3.cross(h, n)), d = v3.norm(v3.add(v3.add(v3.mul(side, l ? 1 : -1), v3.mul(h, rng.signed() * 0.7)), v3.add(v3.mul(n, 0.55), [0, -P.hang, 0])));
        buildLeaf(M, { base: v3.add(p, v3.mul(n, P.stemRadius)), T: d, N: v3.add(n, [0, 0.4, 0]), len: P.bladeLen * s * rng.range(0.65, 1.15), spec, lod: Math.min(2, lod + 1), small: true, rows: spec.compound && spec.compound !== 'none' ? undefined : [4, 3, 3][lod], cols: lod > 1 ? 2 : 3, droop: P.droop, fold: 0.15, ruffle: P.ruffle || 0, c0: gC, c1: mixc(tC, C(P.accent || P.tipColor || P.color, V.hue), rng() < (P.accentShare || 0) ? 1 : 0), stemColor: sC, g0: g, g1: Math.min(1, g + 0.4), ph: ph + (leafN++) * 0.037 });
      }
      if (P.clusters && rng() < P.clusters * [1, 0.7, 0.4][lod]) { // a hanging raceme, a bunch of grapes, or a single bloom
        const cC = C(P.clusterColor, V.hue + rng.signed() * 8), c2 = C(P.clusterColor2 || P.clusterColor, V.hue), L = P.clusterLen * s * rng.range(0.6, 1.1), base = v3.add(p, v3.mul(n, P.stemRadius + P.clusterSize * 0.8)), nb = Math.max(1, Math.round(P.clusterBlobs * [1, 0.6, 0.3][lod]));
        if (P.clusterType && lod < 2) { const B = bunch('grapes', P.clusterType, Math.round(P.clusterBlobs * rng.range(0.7, 1.2)), v3.add(p, v3.mul(n, P.stemRadius + P.clusterSize * 2.2)), P.clusterSize * s * 2.1, Math.round(rng() * 9999)); B.draw(M, 1, { g: Math.min(1, g + 0.4), ph }); (M.hang ??= []).push(...B.items.map((it) => ({ ...it, type: P.clusterType, ripe: P.ripeness ?? true, g: Math.min(1, g + 0.4), ph }))); } else
        for (let b = 0; b < nb; b++) { const f = nb > 1 ? b / (nb - 1) : 0, R = P.clusterSize * s * (1 - 0.55 * f) * rng.range(0.8, 1.1), c = v3.add(base, [rng.signed() * R * 1.2 * (1 - f), -L * f, rng.signed() * R * 1.2 * (1 - f)]), i0 = M.pos.length / 3, col = mixc(cC, c2, f);
          for (const [x, y, z] of [[0, 1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, -1, 0]]) M.v(v3.add(c, [x * R, y * R * (P.clusterFlat ?? 1), z * R]), scalec(col, 0.85 + 0.25 * y), 0.8, Math.min(1, g + 0.3 + 0.3 * f), ph); // an octahedron reads as a berry or a floret at this size
          M.idx.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2, i0, i0 + 4, i0 + 3, i0, i0 + 1, i0 + 4, i0 + 5, i0 + 1, i0 + 2, i0 + 5, i0 + 2, i0 + 3, i0 + 5, i0 + 3, i0 + 4, i0 + 5, i0 + 4, i0 + 1); }
      }
      if (lv < P.levels && rng() < P.branching) lv2.push([p, v3.norm(tan(v3.add(h, v3.mul(v3.cross(h, n), rng() < 0.5 ? 1.2 : -1.2)))), Math.round((steps - i) * 0.6), b]);
    }
    for (let i = last + 1; i < pts.length; i++) pts[i] = v3.lerp(pts[last], pts[i], 0.002);
    if (pts.length > 1) tube(M, pts, pts.map((_, i) => P.stemRadius * (0.002 + 0.998 * out1(b0)) * (0.35 + 0.65 * Math.min(1, gg)) * (lv ? 0.55 : 1) * (1 - 0.6 * i / (pts.length - 1))), lod ? 3 : lv ? 4 : 5, sC, (t) => 0.05 + 0.1 * t, ph + (k0++) * 0.2);
    for (const [bp, bh, bs, bb] of lv2) grow(bp, bh, bs, lv + 1, bb);
  };
  const m = Math.max(1, Math.round(P.vines));
  for (let k = 0; k < m; k++) { const p = S.start(k, m, rng), f = S.flow(p) || [Math.cos((k / m) * TAU), 0, Math.sin((k / m) * TAU)]; grow(p, f, Math.ceil(budget / (m - k) * 0.7), 0); }
  const out = P.skinned ? dressLeaves(M.finish()) : M.finish(); if (M.hang?.length) out.hang = M.hang;
  out.stats = { tris: out.index.length / 3 };
  return out;
}

// the support as a plain grey part (rigid)
export function buildSupport(P) {
  const M = new MeshB(), W = P.supW, H = P.supH, R = P.supR, col = C(P.supColor || { h: 30, s: 0.08, l: 0.5 }, 0), d2 = scalec(col, 0.8);
  const box = (a, b) => { const v = []; for (const x of [a[0], b[0]]) for (const y of [a[1], b[1]]) for (const z of [a[2], b[2]]) v.push(M.v([x, y, z], y === a[1] ? d2 : col, 0, 0, 0)); for (const [i, j, k, l] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) M.idx.push(v[i], v[j], v[k], v[i], v[k], v[l]); };
  if (P.support === 'pillar') tube(M, [[0, 0, 0], [0, H / 2, 0], [0, H, 0]], [R * 0.98, R * 0.98, R * 0.98], 14, col, () => 0, 0);
  else if (P.support === 'boulder') { const rows = []; for (let i = 0; i <= 7; i++) { const a = (i / 7) * Math.PI, row = []; for (let j = 0; j <= 12; j++) { const t = (j / 12) * TAU, rr = R * 0.98 * (1 + 0.05 * Math.sin(t * 3 + a * 4)); row.push(M.v([Math.sin(a) * Math.cos(t) * rr, Math.max(0, R * 0.45 + Math.cos(a) * rr), Math.sin(a) * Math.sin(t) * rr], scalec(col, 0.75 + 0.3 * (1 - i / 7)), 0, 0, 0)); } rows.push(row); } M.grid(8, 13, (i, j) => rows[i][j]); }
  else if (P.support === 'arch') tube(M, Array.from({ length: 17 }, (_, i) => [Math.cos((i / 16) * Math.PI) * W / 2, Math.sin((i / 16) * Math.PI) * W / 2, 0]), Array(17).fill(R * 0.97), 8, col, () => 0, 0);
  else if (P.support === 'fence') { const n = Math.max(2, Math.round(W / 0.9) + 1); for (let i = 0; i < n; i++) { const x = -W / 2 + (i / (n - 1)) * W; box([x - 0.04, 0, -0.09], [x + 0.04, H, -0.01]); } for (const y of [H * 0.3, H * 0.8]) box([-W / 2, y - 0.04, -0.04], [W / 2, y + 0.04, -0.005]); for (let i = 0; i < Math.round(W / 0.14); i++) { const x = -W / 2 + 0.07 + i * 0.14; box([x - 0.045, 0.03, -0.012], [x + 0.045, H * 0.97, -0.002]); } }
  else if (P.support === 'wall') box([-W / 2, 0, -0.2], [W / 2, H, -0.004]);
  else return null;
  const out = M.finish(); out.wind.fill(0); out.stats = { tris: out.index.length / 3 };
  return out;
}

const G = (h, s, l) => ({ h, s, l });
const CL = { seed: 3, kind: 'climber', variants: 1, count: 1, patchRadius: 1.5, heightMin: 1, heightMax: 1, hueJitter: 0, support: 'wall', showSupport: true, supW: 3, supH: 2.4, supR: 0.25, spiral: 0.6, vines: 4, length: 26, step: 0.09, climb: 0.5, wander: 0.55, branching: 0.09, levels: 2, leafDensity: 0.75, bladeLen: 0.09, droop: 0.4, hang: 0.5, stemRadius: 0.007, clusters: 0, clusterLen: 0.1, clusterSize: 0.012, clusterBlobs: 8, color: G(125, 0.5, 0.22), tipColor: G(115, 0.5, 0.3), stemColor: G(28, 0.35, 0.22) };
const IVY = { ...LEAF_SHAPES.sassafras, form: 'ivy', margin: 'entire', aspect: 1, lobeDepth: 0.75, base: 0 };
export const CLIMBER_PRESETS = {
  'Ivy on a wall': { ...CL, leaf: IVY },
  'Ivy up a pillar': { ...CL, leaf: IVY, support: 'pillar', supH: 3, vines: 3, length: 22 },
  'Ivy over a boulder': { ...CL, leaf: IVY, support: 'boulder', supR: 0.8, vines: 6, length: 24, climb: 0.3 },
  'Ground ivy (creeping)': { ...CL, leaf: IVY, support: 'ground', supW: 3, vines: 7, length: 22, climb: 0.35, hang: 0, bladeLen: 0.07 },
  'Virginia creeper (autumn)': { ...CL, leaf: { ...LEAF_SHAPES.beech, aspect: 0.5, compound: 'palmate', leaflets: 5, spread: 95, petiole: 0.3 }, bladeLen: 0.13, leafDensity: 0.4, color: G(6, 0.75, 0.36), tipColor: G(18, 0.8, 0.45), accent: G(45, 0.8, 0.5), accentShare: 0.25, stemColor: G(15, 0.4, 0.25) },
  'Grapevine on a fence': { ...CL, support: 'fence', supW: 4, supH: 1.4, vines: 3, length: 24, climb: 0.15, wander: 0.5, leaf: { ...LEAF_SHAPES.sassafras, form: 'maple', aspect: 1.05, lobeDepth: 0.35, base: 0, margin: 'entire' }, bladeLen: 0.14, leafDensity: 0.55, stemRadius: 0.012, clusters: 0.05, clusterLen: 0.16, clusterSize: 0.011, clusterBlobs: 30, clusterType: 'Grape (red)', clusterColor: G(280, 0.45, 0.25), clusterColor2: G(300, 0.4, 0.35), color: G(100, 0.55, 0.32), tipColor: G(85, 0.55, 0.42) },
  'Grapevine (white grapes)': null,
  'Wisteria over an arch': { ...CL, support: 'arch', supW: 2.6, supR: 0.09, vines: 4, length: 30, climb: 0.7, wander: 0.35, leaf: { ...LEAF_SHAPES.elliptic, compound: 'pinnate', leaflets: 5, leafletLen: 0.24, leafletAngle: 60 }, bladeLen: 0.22, leafDensity: 0.22, hang: 0.9, droop: 0.8, clusters: 0.2, clusterLen: 0.4, clusterSize: 0.024, clusterBlobs: 9, clusterColor: G(265, 0.6, 0.68), clusterColor2: G(280, 0.55, 0.5), color: G(100, 0.5, 0.36), tipColor: G(90, 0.5, 0.46) },
  'Climbing rose on a wall': { ...CL, vines: 4, length: 24, climb: 0.4, leaf: { ...LEAF_SHAPES.beech, aspect: 0.65, compound: 'pinnate', leaflets: 2, leafletLen: 0.42, leafletAngle: 62 }, bladeLen: 0.1, leafDensity: 0.5, clusters: 0.14, clusterLen: 0, clusterSize: 0.035, clusterBlobs: 1, clusterFlat: 0.6, clusterColor: G(350, 0.8, 0.5), clusterColor2: G(345, 0.8, 0.62), color: G(118, 0.5, 0.24), tipColor: G(110, 0.5, 0.32) },
  'Jungle liana on a trunk': { ...CL, support: 'pillar', supR: 0.35, supH: 4, spiral: 1.2, vines: 3, length: 30, step: 0.14, wander: 0.3, stemRadius: 0.03, leaf: { ...LEAF_SHAPES.linden, aspect: 0.8, base: 0.7, margin: 'entire' }, bladeLen: 0.26, leafDensity: 0.35, hang: 0.9, color: G(120, 0.55, 0.24), tipColor: G(108, 0.55, 0.34), supColor: G(25, 0.3, 0.22) },
  'Morning glory on a fence': { ...CL, support: 'fence', supW: 3, supH: 1.5, vines: 5, length: 24, climb: 0.3, stemRadius: 0.003, leaf: { ...LEAF_SHAPES.linden, aspect: 0.85, base: 0.7, margin: 'entire' }, bladeLen: 0.07, leafDensity: 0.6, clusters: 0.12, clusterLen: 0, clusterSize: 0.03, clusterBlobs: 1, clusterFlat: 0.5, clusterColor: G(250, 0.75, 0.55), clusterColor2: G(290, 0.7, 0.7), color: G(112, 0.55, 0.3), tipColor: G(100, 0.55, 0.4) },
};
CLIMBER_PRESETS['Grapevine (white grapes)'] = { ...structuredClone(CLIMBER_PRESETS['Grapevine on a fence']), seed: 8, clusterType: 'Grape (green)', clusterColor: { h: 74, s: 0.5, l: 0.5 }, clusterColor2: { h: 70, s: 0.5, l: 0.45 } };
