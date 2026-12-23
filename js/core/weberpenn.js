// Weber & Penn trees (v19, mode 'wp'), re-implemented from the paper: J. Weber & J. Penn, "Creation and Rendering of
// Realistic Trees", SIGGRAPH 1995. No code from tree-gen / Modular Tree (GPL) is used; the species numbers are in
// wpspecies.js. Each stem is a curve of `curveRes` segments with its own curvature (curve, or curve then curveBack
// for S-shapes; negative curveV = helix), tapers (0–1 cone, 1–2 rounded tip, 2–3 periodic swelling) and can fork
// (segSplits / baseSplits) into clones. Children leave at downAngle (or by position when downAngleV < 0), spiral by
// `rotate` (negative = alternate), and their length follows the crown shape (8 envelopes) on the trunk or the
// parent's remaining length higher up; radii follow ratio × length^ratioPower. Optional envelope pruning (pruneRatio).
// Output = our node graph with explicit radii (n.r), stem ids (n.sid: which child continues a stem) and leaf counts
// (n.leafN), so leaf cards, LODs, collars, density AO, collision and wind elements work unchanged.
// Performance: branch counts below level 1 are × `wpDetail`, and leaves come from a card budget (`leafCards`): when the
// tree "wants" more leaves than that, cards become sprigs of several leaves (bigger cards, same leaf size).
import { makeRng, v3 } from './rng.js';

export function shapeRatio(shape, r, W = {}) {
  r = Math.max(0, Math.min(1, r));
  switch (shape) {
    case 0: return 0.2 + 0.8 * r; // conical
    case 1: return 0.2 + 0.8 * Math.sin(Math.PI * r); // spherical
    case 2: return 0.2 + 0.8 * Math.sin(0.5 * Math.PI * r); // hemispherical
    case 3: return 1; // cylindrical
    case 4: return 0.5 + 0.5 * r; // tapered cylindrical
    case 5: return r <= 0.7 ? r / 0.7 : (1 - r) / 0.3; // flame
    case 6: return 1 - 0.8 * r; // inverse conical
    case 7: return r <= 0.7 ? 0.5 + 0.5 * r / 0.7 : 0.5 + 0.5 * (1 - r) / 0.3; // tend flame
    case 8: { const pk = W.pruneWidthPeak ?? 0.5; return r <= 0 || r >= 1 ? 0 : r < pk ? Math.pow(r / pk, W.prunePowerLow ?? 0.5) : Math.pow((1 - r) / (1 - pk), W.prunePowerHigh ?? 0.5); } // envelope
    case 9: return 0.09 + 0.91 * Math.pow(r, 0.95); // spire (v35): a pointed conifer
    default: return 1;
  }
}
export const WP_SHAPES = ['Conical', 'Spherical', 'Hemispherical', 'Cylindrical', 'Tapered cylindrical', 'Flame', 'Inverse conical', 'Tend flame', 'Envelope', 'Spire (pointed)'];
export const WP_DEF = { levels: 3, ratio: 0.015, ratioPower: 1.2, flare: 0.6, baseSplits: 0, baseSize: [0.3, 0.02, 0.02, 0.02], downAngle: [0, 60, 45, 45], downAngleV: [0, -50, 10, 10], rotate: [0, 140, 140, 77], rotateV: [0, 0, 0, 0], branches: [1, 50, 30, 10], length: [1, 0.3, 0.6, 0], lengthV: [0, 0, 0, 0], taper: [1, 1, 1, 1], segSplits: [0, 0, 0, 0], splitAngle: [40, 0, 0, 0], splitAngleV: [5, 0, 0, 0], curveRes: [5, 5, 3, 1], curve: [0, -40, -40, 0], curveBack: [0, 0, 0, 0], curveV: [20, 50, 75, 0], radiusMod: [1, 1, 1, 1], leafBlosNum: 40, leafScale: 0.17, leafScaleX: 1, tropism: [0, 0, 0.5], pruneRatio: 0, pruneWidth: 0.5, gScale: 13, gScaleV: 3, shape: 7 };
const D2R = Math.PI / 180;

// performance: grow, and if the graph is over the node budget (`wpMaxNodes`), thin the side-branch levels and regrow
export function growWeberPenn(p) {
  const target = p.wpMaxNodes ?? 5000;
  let detail = p.wpDetail ?? 0.5, nodes = growWP(p, detail);
  for (let t = 0; t < 6 && nodes.length > target * 1.15; t++) { detail *= Math.pow(target / nodes.length, 0.85); nodes = growWP(p, detail); }
  // v33: when that would strip nearly every side branch (Acer, Small pine), the cause is limbs that fork again and again.
  // Fork them less instead, until the side branches can stay
  if (detail < 0.1 * (p.wpDetail ?? 0.5) / 0.5) for (const fork of [0.6, 0.4, 0.25, 0.12]) { let d = p.wpDetail ?? 0.5, N = growWP(p, d, fork); for (let t = 0; t < 6 && N.length > target * 1.15; t++) { d *= Math.pow(target / N.length, 0.85); N = growWP(p, d, fork); } nodes = N; detail = d; if (d > 0.22) break; }
  nodes.wpLeaf.detail = +detail.toFixed(3);
  return nodes;
}
function growWP(p, detail, fork = 1) {
  const W = { ...WP_DEF, ...p.wp }, rng = makeRng(p.seed * 41 + 3);
  const A = (k, l) => { const a = W[k] ?? WP_DEF[k]; return Array.isArray(a) ? (a[Math.min(3, l)] ?? 0) : a; };
  const L0 = Math.max(1, Math.min(4, Math.round(p.wpLevels ?? W.levels))), age = p.age ?? 1;
  // a 4-level tree's last level is tiny twigs: they become part of the leaf cards (leaves move one level in, times
  // that level's branch count), which keeps the graph small and the crown full
  const twigsToLeaves = L0 >= 4 && p.wpTwigLeaves !== false, levels = twigsToLeaves ? L0 - 1 : L0;
  const scale = Math.max(0.5, (W.gScale + rng.signed() * W.gScaleV) * (p.wpScale ?? 1) * (0.25 + 0.75 * age));
  const T = W.tropism || [0, 0, 0], trop = [T[0], T[2], T[1]]; // Blender z-up → y-up
  const nodes = [{ pos: [0, 0, 0], parent: -1, children: [], r: 0, sid: 0, leafN: 0 }];
  let sidN = 1;
  const add = (pos, parent, r, sid) => { const i = nodes.length; nodes.push({ pos, parent, children: [], r, sid, leafN: 0 }); nodes[parent].children.push(i); return i; };
  const trunkLen = scale * (A('length', 0) + rng.signed() * A('lengthV', 0)), baseLen = A('baseSize', 0) * scale;
  const rTrunk = trunkLen * W.ratio * A('radiusMod', 0);
  const queue = [], hosts = [];
  const taperAt = (L, z, r0, len) => {
    const tp = A('taper', L), unit = tp < 1 ? tp : tp < 2 ? 2 - tp : 0;
    let rz = r0 * (1 - unit * z);
    if (tp > 1) { // rounded tip / periodic swelling (paper, section 4.3)
      const z2 = (1 - z) * len, depth = tp < 2 || rz === 0 ? 1 : tp - 2, z3 = tp < 2 ? z2 : Math.abs(z2 - 2 * rz * Math.round(z2 / (2 * rz || 1)));
      if (tp < 2 || z3 < rz) rz = (1 - depth) * rz + depth * Math.sqrt(Math.max(0, rz * rz - (z3 - rz) * (z3 - rz)));
    }
    if (L === 0 && W.flare) { const y = Math.max(0, 1 - 8 * z); rz *= W.flare * (Math.pow(100, y) - 1) / 100 + 1; }
    return Math.max(0.0015, rz);
  };
  const ortho = (d) => v3.perp(d);
  // envelope test for pruning: is a point inside the crown envelope?
  const inside = (q) => { const zr = (q[1] - baseLen) / Math.max(0.1, scale - baseLen); return Math.hypot(q[0], q[2]) / scale < W.pruneWidth * shapeRatio(8, zr, W) && zr <= 1; };
  // stem spec: { node, d, x, len, r0, L, parentLen, offset, sid, seg0, splitErr, density, rot }
  const stem = (s) => {
    const L = s.L, twig = L >= 2 && L === levels - 1, res = Math.max(1, Math.min(twig ? 2 : 99, Math.round(A('curveRes', L)))), segL = s.len / res, cv = A('curveV', L), helix = cv < 0;
    const cb = A('curveBack', L), cur = A('curve', L);
    const base = L === 0 ? baseLen : A('baseSize', L) * s.len;
    // children (stems of level L+1) as a density along the stem, so split clones share it
    let density = s.density;
    if (density === undefined) {
      let n = 0;
      if (L < levels - 1) {
        if (L === 0) n = A('branches', 1) * Math.min(1, Math.sqrt(detail / 0.5));
        else n = A('branches', L + 1) * (0.2 + 0.8 * (s.len / Math.max(1e-3, s.parentLen)) / Math.max(0.05, A('length', L))) * detail;
        if (L === 0 && A('branches', 0) > 1) n /= A('branches', 0); // clumps (bamboo): share the count
      }
      density = n / Math.max(1e-3, s.len - base);
    }
    const sub0 = twig ? 1 : Math.max(1, Math.min(4, Math.ceil(density * segL / 2)));
    let d = s.d, x = s.x, node = s.node, err = s.splitErr ?? 0, rot = s.rot ?? rng() * 360, alt = 1, childAcc = rng();
    const axis0 = s.d, helixK = helix ? Math.abs(cv) * D2R : 0;
    if (helix && s.seg0 === 0) d = v3.norm(v3.rot(axis0, ortho(axis0), helixK));
    const isHost = L === levels - 1 && (W.leafBlosNum ?? 0) !== 0 && p.leaves !== false;
    const hostCount = isHost ? Math.abs(W.leafBlosNum) * (L === 0 ? 1 : shapeRatio(4, s.offset / Math.max(1e-3, s.parentLen))) * (twigsToLeaves ? Math.max(1, A('branches', L0 - 1) * 0.35) : 1) : 0;
    for (let i = s.seg0; i < res; i++) {
      const sub = L === 0 && W.shape === 9 && i >= res - 2 ? 5 : sub0;
      for (let k = 1; k <= sub; k++) {
        const pos = v3.add(nodes[node].pos, v3.mul(d, segL / sub)); if (pos[1] < 0) pos[1] = 0;
        const zt = (i + k / sub) / res, along = zt * s.len;
        node = add(pos, node, taperAt(L, zt, s.r0, s.len), s.sid);
        if (isHost) hosts.push([node, hostCount / (res * sub)]);
        // children leaving this piece
        if (along > base) {
          childAcc += density * (segL / sub);
          while (childAcc >= 1) {
            childAcc -= 1;
            const off = along - rng() * segL / sub, cl = L + 1;
            const lmax = A('length', cl) + rng.signed() * A('lengthV', cl);
            let len = L === 0 ? trunkLen * lmax * shapeRatio(W.shape, (trunkLen - off) / Math.max(0.1, trunkLen - baseLen), W) : lmax * (s.len - 0.6 * off);
            if (len < 0.02) continue;
            const dv = A('downAngleV', cl), da = (dv >= 0 ? A('downAngle', cl) + rng.signed() * dv : A('downAngle', cl) + dv * (1 - 2 * shapeRatio(0, (s.len - off) / Math.max(1e-3, s.len - base)))) * D2R;
            const rv = A('rotate', cl);
            rot += rv >= 0 ? rv + rng.signed() * A('rotateV', cl) : (alt = -alt) * (180 + rv) + 180 + rng.signed() * A('rotateV', cl);
            const side = v3.rot(ortho(d), d, rot * D2R), ax = v3.norm(v3.cross(d, side));
            let cd = v3.norm(v3.rot(d, ax, da));
            if (L === 0 && W.pruneRatio > 0) { // envelope pruning: shorten until the tip is inside the crown
              let pl = len; for (let t = 0; t < 10 && !inside(v3.add(pos, v3.mul(cd, pl))); t++) pl *= 0.82;
              len = len + (pl - len) * W.pruneRatio;
            }
            const r0 = Math.min(nodes[node].r * 0.92, s.r0 * Math.pow(len / Math.max(1e-3, s.len), W.ratioPower) * A('radiusMod', cl));
            if (cl < levels || isHost) queue.push({ node, d: cd, x: ax, len, r0, L: cl, parentLen: s.len, offset: off, sid: sidN++, seg0: 0 });
          }
        }
      }
      if (i === res - 1) break;
      // curvature for the next segment (about the stem's own bend axis), random wander, helix, tropism
      if (helix) d = v3.norm(v3.rot(d, axis0, (2 * Math.PI * 2) / res));
      else {
        const c = cb === 0 ? cur / res : i < res / 2 ? cur / (res / 2) : cb / (res / 2);
        d = v3.norm(v3.rot(d, x, (c + rng.signed() * cv / res) * D2R));
      }
      if (L >= 1) d = v3.norm(v3.add(d, v3.mul(trop, (L >= 2 ? 1 : 0.5) / res)));
      // splits (baseSplits on the trunk's first segment, segSplits with error carry elsewhere)
      let ns = 0;
      if (L === 0 && i === 0 && W.baseSplits > 0) ns = W.baseSplits;
      else if (A('segSplits', L) > 0) { const f = A('segSplits', L) * (L ? fork : 1) + err; ns = Math.round(f); err = f - ns; }
      ns = Math.min(ns, 3);
      if (ns > 0) {
        const ang = (A('splitAngle', L) + rng.signed() * A('splitAngleV', L)) * D2R, az0 = rng() * Math.PI * 2;
        for (let c = 0; c <= ns; c++) {
          const sideC = v3.rot(ortho(d), d, az0 + (c * 2 * Math.PI) / (ns + 1)), axc = v3.norm(v3.cross(d, sideC)), dc = v3.norm(v3.rot(d, axc, ang * (L === 0 ? 0.6 : 1)));
          if (c === 0) { d = dc; continue; }
          queue.push({ node, d: dc, x: axc, len: s.len, r0: s.r0 * Math.pow(1 / (ns + 1), 0.5), L, parentLen: s.parentLen, offset: s.offset, sid: sidN++, seg0: i + 1, splitErr: err, density, rot: rot + 90 * c });
        }
        s.r0 *= Math.pow(1 / (ns + 1), 0.5);
      }
    }
  };
  // trunk(s): branches[0] > 1 = a clump of stems (bamboo)
  const nT = Math.max(1, Math.round(A('branches', 0) * (A('branches', 0) > 1 ? detail : 1)));
  for (let t = 0; t < nT; t++) {
    const az = t * 2.39996 + rng() * 0.4, lean = nT > 1 ? rng.range(0.03, 0.18) : 0, rr = nT > 1 ? Math.sqrt(t / nT) * scale * 0.06 : 0;
    const start = nT > 1 ? add([Math.cos(az) * rr, 0, Math.sin(az) * rr], 0, rTrunk * (nT > 1 ? 0.6 : 1), sidN) : 0;
    const d = v3.norm([Math.cos(az) * Math.sin(lean), Math.cos(lean), Math.sin(az) * Math.sin(lean)]);
    if (start === 0) { nodes[0].r = taperAt(0, 0, rTrunk, trunkLen); nodes[0].sid = sidN; }
    queue.push({ node: start, d, x: ortho(d), len: trunkLen * (nT > 1 ? rng.range(0.6, 1) : 1), r0: rTrunk * (nT > 1 ? 0.6 : 1), L: 0, parentLen: trunkLen, offset: 0, sid: sidN++, seg0: 0 });
  }
  let guard = 0;
  while (queue.length && nodes.length < 40000 && guard++ < 60000) stem(queue.shift());
  // leaves: a card budget. A tree that wants more leaves gets sprig cards (several leaves each) instead of more cards
  let want = 0; for (const [, c] of hosts) want += c;
  const budget = p.leafCards ?? 2200, q = want > 0 ? Math.min(1, budget / want) : 1;
  let acc = rng(); for (const [n, c] of hosts) { acc += c * q; const k = Math.floor(acc); acc -= k; nodes[n].leafN += k; if (nodes[n].leafN) nodes[n].leaf = true; }
  const perCard = 1 / q;
  nodes.wpLeaf = { perCard, sprig: perCard >= 1.8 ? Math.min(14, Math.round(perCard)) : 0, size: W.leafScale * (p.wpLeafScale ?? 1) * (perCard >= 1.8 ? Math.min(4.2, 0.9 + 0.6 * Math.sqrt(perCard)) : 1) * (0.5 + 0.5 * scale / Math.max(1, W.gScale)), aspect: perCard >= 1.8 ? 1 : Math.max(0.15, W.leafScaleX ?? 1), want: Math.round(want), cards: budget };
  if (W.shape === 9) for (const n of nodes) if (n.sid === nodes[0].sid && n.pos[1] > scale * 0.86) { n.leafN += 5; n.leaf = n.lead = true; } // the leader is green to its tip
  if (W.shape === 9) for (const n of nodes) if (n.leafN) { const r = Math.max(0, Math.min(1, (scale - n.pos[1]) / Math.max(0.1, scale - baseLen))); n.leafK = n.lead ? 0.7 : 0.42 + 0.58 * Math.min(1, Math.pow(r * 2.2, 0.8)); }
  nodes.wpScale = scale;
  return nodes;
}
