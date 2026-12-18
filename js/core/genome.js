// Tree genome (v19), after Infinigen's tree genome (princeton-vl/infinigen, BSD-3 — re-implemented): about fifteen
// plain numbers in 0..1 (plus size in metres and trunk count) that always map to a sensible tree on our recursive
// (EZ-Tree model) generator. `randomGenome(seed)` draws one; `genomeToParams(g)` turns it into generator params.
import { makeRng } from './rng.js';
import { LEAF_SHAPES } from './procleaf.js';

export const GENES = [
  ['size', 'Size (m)', 3, 30, 0.1], ['trunks', 'Trunks', 1, 4, 1], ['trunkWarp', 'Trunk warp', 0, 1, 0.01],
  ['branchStart', 'Branches start at', 0.05, 0.85, 0.01], ['branchAngle', 'Branch angle°', 15, 100, 1], ['branchDensity', 'Branch density', 0, 1, 0.01],
  ['branchLength', 'Branch length', 0.1, 1, 0.01], ['branchWarp', 'Branch warp', 0, 1, 0.01], ['multiBranch', 'Sub-branching', 0, 1, 0.01],
  ['pullUp', 'Pull up (− weeps)', -1, 1, 0.01], ['pullOut', 'Pull outward', 0, 1, 0.01], ['outgrowth', 'Outgrowth (levels)', 0, 1, 0.01],
  ['thickness', 'Thickness', 0.5, 2, 0.01], ['twigDensity', 'Twig / leaf density', 0, 1, 0.01], ['twigScale', 'Twig / leaf size', 0, 1, 0.01],
];
export function randomGenome(seed) {
  const r = makeRng(seed * 101 + 7), pick = (a) => a[Math.floor(r() * a.length)];
  const g = { size: r.range(5, 16), trunks: r() < 0.82 ? 1 : 1 + Math.floor(r() * 3), trunkWarp: r() * 0.7, branchStart: r.range(0.15, 0.6), branchAngle: r.range(30, 80), branchDensity: r(), branchLength: r.range(0.3, 0.85), branchWarp: r() * 0.8, multiBranch: r(), pullUp: r.range(-0.5, 0.8), pullOut: r() * 0.6, outgrowth: r(), thickness: r.range(0.8, 1.4), twigDensity: r.range(0.3, 1), twigScale: r() };
  const style = { leafShapeName: pick(Object.keys(LEAF_SHAPES).filter((k) => k !== 'holly' && k !== 'willow')), leafHue: Math.round(r.range(85, 125)), barkStyle: pick(['oak', 'beech', 'plane', 'birch', 'smooth', 'shagbark', 'cherry', 'aspen']), seed: Math.floor(r() * 999) + 1 };
  return { g, style };
}
export function genomeToParams(g) {
  const L0 = g.size * (0.35 + 0.45 * g.branchStart), lb = g.size * (0.15 + 0.4 * g.branchLength), lv = 2 + (g.outgrowth > 0.35 ? 1 : 0);
  return {
    mode: 'rec', treeType: 'deciduous', levels: lv, stems: Math.round(g.trunks), stemSpread: 0.15, stemLean: 0.5,
    lengths: [L0, lb, lb * (0.35 + 0.15 * g.multiBranch), lb * 0.18],
    children: [Math.round(4 + 7 * g.branchDensity), Math.round(2 + 3 * g.multiBranch), Math.round(2 + 2 * g.twigDensity)], // kept modest: a random tree should be game-ready
    angles: [0, g.branchAngle, g.branchAngle * 0.8 + 10, 40], starts: [0, g.branchStart, 0.25, 0.2],
    gnarls: [0.01 + 0.12 * g.trunkWarp, 0.03 + 0.15 * g.branchWarp, 0.05 + 0.15 * g.branchWarp, 0.15], sections: [Math.round(8 + 4 * g.size / 15), 6, 4, 3],
    force: 0.03 * g.pullUp, forceDir: [0, 1, 0], droop: Math.max(0, -g.pullUp) * 0.8 + g.pullOut * 0.5, climb: g.pullOut * 0.3,
    thickness: g.thickness, leafSize: 0.3 + 0.35 * g.twigScale, leafDensity: 0.4 + 0.4 * g.twigDensity, leavesPerNode: 1, leafMaxRadius: 0.028,
  };
}
