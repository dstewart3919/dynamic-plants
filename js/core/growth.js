// Growth (v38): a plant part-way through its life is the same plant with its size sliders turned down. Lengths, widths,
// leaves and fruit are scaled; counts, seeds and angles are never touched, so the shape and the mesh keep their structure
// and one stage can slide into the next. g: 0 (sprout) … 1 (as set).
import { v3 } from './rng.js';

const cl = (x) => Math.max(0, Math.min(1, x)), ease = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** How big each kind of part is at g, as a share of its full size. */
export function phases(g) {
  g = cl(g); const body = 0.025 + 0.975 * (0.6 * Math.pow(g, 0.8) + 0.4 * ease(0, 0.92, g)), late = (a, b) => 0.004 + 0.996 * ease(a, b, g);
  return { body, girth: 0.03 + 0.97 * Math.pow(g, 1.25), limb: [1, 0.2 + 0.8 * ease(-0.05, 0.75, g), 0.3 + 0.7 * ease(0, 0.85, g), 0.4 + 0.6 * ease(0, 0.92, g)], leaf: body ** 0.75 * late(-0.06, 0.2), foliage: (0.2 + 0.8 * ease(0.4, 0.92, g)) * Math.min(1, body * 2.6), bloom: body * late(0.4, 0.78), fruit: late(0.55, 0.9), open: ease(0.55, 0.95, g), ripe: ease(0.7, 0.99, g) };
}
/** One leaf's own share of its size at g: each opens at its own time (n: any whole number that names the leaf), a few from
 *  the start so that a sapling is never bare; blossom comes after the leaves. */
export function opening(g, n, seed = 1, blossom = false) {
  let h = Math.imul(n + 1, 0x9E3779B1) ^ Math.imul(seed + 7, 0x85EBCA6B); h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D); h = ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  const t = blossom ? 0.48 + 0.24 * h : h < 0.14 ? -0.3 + h : 0.02 + 0.6 * ((h - 0.14) / 0.86); return 0.004 + 0.996 * ease(t, t + 0.28, g);
}
const K = {
  flowers: { body: ['heightMin', 'heightMax', 'stemRadius', 'leafLen', 'leafWid'], bloom: ['petalLen', 'petalWid', 'bulbMin', 'bulbMax', 'stamenLen', 'antherSize', 'pistilLen', 'pistilRadius', 'pedicel', 'umbelRadius'], open: ['openMin', 'openMax'] },
  grass: { body: ['heightMin', 'heightMax', 'clumpRadius', 'width'], bloom: ['headLen'] },
  underwater: { body: ['heightMin', 'heightMax', 'stemRadius', 'bladeLen', 'bladeWidth', 'bulbSize', 'clumpRadius', 'needleLen', 'needleWidth', 'spreadRadius', 'padSize', 'flowerSize', 'columnRadius', 'tentacleRadius', 'discSize', 'floatSize', 'puffSize', 'polypRadius', 'bubbleSize', 'grape'] },
  flora: { body: ['heightMin', 'heightMax', 'stemRadius', 'trunkRadius', 'vineLen', 'clumpRadius', 'needleLen', 'needleWidth', 'size', 'tuftLen', 'strandWidth', 'shelfSize', 'bladeWidth', 'fruitStalk', 'shoulder', 'rootLen', 'rootRadius', 'tuberSpread'], leaf: ['bladeLen'], bloom: ['head', 'awnLen', 'earWidth', 'flowerSize'], fruit: ['fruitSize', 'earLen', 'tuberSize', 'clusterSize', 'clusterLen'] },
  palm: { body: ['trunkHeight', 'trunkRadius', 'frondLen', 'leafletLen', 'barkTexWorld'], fruit: ['fruitSize'] },
  produce: { body: ['size'] },
  succ: { body: ['trunkHeight', 'trunkRadius', 'leafLen', 'leafWid', 'padSize'] },
};
/** A panel's settings at growth g. kind: flowers | grass | underwater | flora | palm | succ */
export function grownParams(kind, P, g = P.growth ?? 1) {
  if (!(g < 0.999)) return P; const Q = structuredClone(P), f = phases(g), M = K[kind], s = { body: f.body, leaf: f.leaf, bloom: f.bloom, fruit: f.fruit * f.body ** 0.4, open: f.open };
  for (const [how, keys] of Object.entries(M)) for (const k of keys) if (typeof Q[k] === 'number') Q[k] *= s[how];
  if (kind === 'flora') { if (Q.kind === 'banana') Q.petiole *= f.body; if (Q.kind === 'mushroom') { Q.capRatio *= 0.45 + 0.55 * f.open; } if (Q.kind === 'fern' && typeof P.frondLen === 'number') Q.frondLen = P.frondLen; if (Q.kind === 'climber') { for (const k of ['stemRadius', 'bladeLen', 'clusterSize', 'clusterLen']) if (typeof P[k] === 'number') Q[k] = P[k]; } if (Q.kind === 'hanging') Q.width *= 0.4 + 0.6 * f.body; }
  if (Q.kind === 'cereal' && typeof P.ripe === 'number') Q.ripe = P.ripe * f.ripe;
  if (kind === 'produce') { Q.size = P.size * (0.06 + 0.94 * ease(0, 0.95, g)); Q.ripe = P.ripe * Math.round(f.ripe * 8) / 8; }
  Q.ripeness = Math.max(0.01, Math.round(f.ripe * 8) / 8); Q.grow = { k: f.body, g, bloom: 0.004 + 0.996 * ease(0.4, 0.78, g) }; return Q;
}
/** A full-grown tree's nodes and settings → the same at g. level: how each node's wood grows (tree.js nodeLevels).
 *  live: for the moving preview — limbs overlap instead of being joined, because whether a joint fits depends on size. */
export function shrinkTree(nodes, p, g, level, live = false) {
  const f = phases(g), k = f.body, r = f.girth * 0.65 + k * 0.35, out = nodes.map((n) => ({ ...n })); let H = 0.01;
  for (const key of Object.keys(nodes)) if (!/^\d+$/.test(key)) out[key] = nodes[key];
  for (let i = 0; i < nodes.length; i++) { const n = nodes[i], q = n.parent; H = Math.max(H, n.pos[1]); out[i].pos = q === undefined || q === null || q < 0 ? v3.mul(n.pos, k) : v3.add(out[q].pos, v3.mul(v3.sub(n.pos, nodes[q].pos), k * (level.L[i] ? f.limb[level.L[i]] : f.limb[1] + (1 - f.limb[1]) * level.lead[i]))); if (n.r !== undefined) out[i].r = n.r * r; }
  const Q = { ...p, twigRadius: p.twigRadius * r, leafMaxRadius: p.leafMaxRadius * r, leafSize: (p.leafSize ?? 0.3) * f.foliage, barkTexWorld: (p.barkTexWorld || 1) * r, barkDirt: (p.barkDirt ?? 0.6) * ease(0.1, 0.7, g), grow: { g, k, r, H, live, leaf: f.foliage, old: ease(0.35, 1, g), ivy: ease(0.3, 1, g), full: nodes } };
  if (p.fruit) Q.fruit = { ...p.fruit, size: (p.fruit.size ?? 1.5) * f.fruit * k ** 0.4, ripeness: Math.max(0.01, Math.round(f.ripe * 8) / 8) };
  if (live) Q.weldLimbs = false; return { nodes: out, p: Q };
}
/** Ivy (core/ivy.js growIvy) that has climbed part of the way: the same stems and leaves, those above the front drawn in.
 *  map(point) → where a point of the full-grown plant is now. */
export function creep(iv, g, H, map = (q) => q, k = 1) {
  const front = 1.3 * H * g, s = (y) => cl((front - y) / (0.3 * H)); if (g >= 1 && k === 1) return iv;
  return { stems: iv.stems.map((st) => { let last = 0; while (last + 1 < st.pts.length && st.pts[last + 1][1] < front) last++; return { ...st, r: st.r * Math.max(0.02, s(st.pts[0][1])) * (0.4 + 0.6 * k), pts: st.pts.map((q, i) => map(i <= last ? q : v3.lerp(st.pts[last], q, 0.002))) }; }), leaves: iv.leaves.map((l) => ({ ...l, pos: map(l.pos), size: l.size * (0.002 + 0.998 * s(l.pos[1])) * (0.4 + 0.6 * k) })) };
}
