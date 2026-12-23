// Flora catalogue (v22): ferns, mushrooms, moss & lichen, crops, tropical plants, climbers and single leaves. Like
// flowers / underwater: K variant meshes (vertex colours, one material) scattered as instances; each species is a
// `kind` (a generator below) plus numbers. Leaves come from core/leafmesh.js, so any leaf spec works on any plant.
import { makeRng, v3 } from './rng.js';
import { lerp, MeshB, C, mixc, scalec, tube } from './mesh.js';
import { blade, buildLeaf } from './leafmesh.js';
import { LEAF_SHAPES } from './procleaf.js';
import { PRODUCE, shapeOf, frameOf, addTop, bunch, cornHusk } from './produce.js';

const UP = [0, 1, 0], TAU = Math.PI * 2, GA = 2.39996;
const dirOf = (yaw, el) => [Math.cos(yaw) * Math.cos(el), Math.sin(el), Math.sin(yaw) * Math.cos(el)];
const L3 = (n) => (lod, a = n) => Math.max(1, Math.round(a * [1, 0.6, 0.35][Math.min(2, lod)]));
const cnt = (n, lod) => L3(n)(lod);
// a line that starts along d and sags (sag > 0) or lifts (sag < 0) as it goes
function curve(base, d, len, segs, sag = 0, wob = 0, rng = null) {
  const pts = [base]; let p = base, t = v3.norm(d);
  for (let i = 1; i <= segs; i++) { t = v3.norm(v3.add(v3.add(t, [0, -sag / segs, 0]), rng && wob ? v3.mul(rng.unitVec(), wob) : [0, 0, 0])); p = v3.add(p, v3.mul(t, len / segs)); pts.push(p); }
  return pts;
}
const along = (pts, f) => { const x = Math.max(0, Math.min(pts.length - 1 - 1e-6, f * (pts.length - 1))), i = Math.floor(x); return { p: v3.lerp(pts[i], pts[i + 1], x - i), t: v3.norm(v3.sub(pts[i + 1], pts[i])) }; };
// a flat strip a → b (2 triangles), `w` wide, facing `face`
function strip(M, a, b, w, face, c0, c1, g0, g1, ph, r = 0.8) {
  let s = v3.cross(v3.sub(b, a), face); s = v3.len(s) < 1e-9 ? v3.perp(v3.norm(v3.sub(b, a))) : v3.norm(s); s = v3.mul(s, w / 2);
  const i = M.v(v3.sub(a, s), c0, r, g0, ph); M.v(v3.add(a, s), c0, r, g0, ph); M.v(v3.sub(b, v3.mul(s, 0.4)), c1, r, g1, ph); M.v(v3.add(b, v3.mul(s, 0.4)), c1, r, g1, ph);
  M.idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
}
// surface of revolution round the axis through c: prof(k) → [radius, height] for k = 0 … 1; col(k, a); mod(a, k) scales
// the radius; arc < 2π makes a fan (bracket fungi); `ax` tilts the axis
function lathe(M, c, prof, rings, segs, col, { mod = null, g = 0.2, r = 0.33, ph = 0, arc = TAU, a0 = 0, ax = UP } = {}) {
  const X = v3.perp(ax), Z = v3.cross(ax, X), ids = [];
  for (let i = 0; i <= rings; i++) {
    const k = i / rings, [R, h] = prof(k), row = [];
    for (let j = 0; j <= segs; j++) { const a = a0 + (j / segs) * arc, rr = R * (mod ? mod(a, k) : 1); row.push(M.v(v3.add(v3.add(c, v3.mul(ax, h)), v3.add(v3.mul(X, Math.cos(a) * rr), v3.mul(Z, Math.sin(a) * rr))), col(k, a, j), r, typeof g === 'function' ? g(k) : g, ph)); }
    ids.push(row);
  }
  M.grid(rings + 1, segs + 1, (i, j) => ids[i][j]);
}
const ball = (M, c, R, col, lod, o = {}) => lathe(M, c, (k) => [Math.sin(k * Math.PI) * R, -Math.cos(k * Math.PI) * R * (o.squash ?? 1)], [5, 4, 2][lod], [8, 6, 4][lod], typeof col === 'function' ? col : (k) => scalec(col, 0.8 + 0.3 * k), o);
const leafSpec = (P) => (typeof P.leaf === 'string' ? LEAF_SHAPES[P.leaf] : P.leaf) || LEAF_SHAPES.ovate;

// v37 fruit is not part of this mesh: it is listed here (M.hang) and drawn with its own skin; only its stalk and calyx are
// added now. it: { type, o (stalk end), ax (the way it points), s (length, m), g, ph, ripe, spin }
const shapes = new Map(), shape = (t) => { if (!shapes.has(t)) shapes.set(t, shapeOf(PRODUCE[t])); return shapes.get(t); };
function hangOn(M, it, lod, rng, top = true) { it.spin ??= rng() * TAU; it.ripe ??= true; (M.hang ??= []).push(it); if (top) { const F = frameOf(it), S = shape(it.type); addTop(M, S, F.X, F.D, it.s, 1, { g: it.g || 0, ph: it.ph || 0, leaf: false }, rng); } }

const K = {
  // ------------------------------------------------ ferns ------------------------------------------------
  fern(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor, V.hue);
    const trunkH = V.height * (P.trunk || 0), Hc = V.height - trunkH, top = [0, trunkH, 0];
    if (trunkH > 0) tube(M, curve([0, 0, 0], [rng.signed() * 0.05, 1, rng.signed() * 0.05], trunkH, [6, 4, 2][lod], 0), Array.from({ length: [7, 5, 3][lod] }, (_, i) => P.trunkRadius * (1.15 - 0.3 * i / 6)), [8, 6, 4][lod], C(P.trunkColor || P.stemColor, V.hue), () => 0.05, ph);
    const n = Math.max(2, Math.round(P.fronds * (lod >= 2 ? 0.7 : 1))), spec = leafSpec(P), A = (P.pinnaAngle * Math.PI) / 180;
    for (let f = 0; f < n; f++) {
      const yaw = f * GA + rng() * 0.5, el = ((90 - P.arch * (0.55 + 0.45 * ((f % 3) / 2))) * Math.PI) / 180, len = (Hc * 1.5 / Math.max(0.35, Math.sin(el) * 0.75 + 0.2)) * rng.range(0.8, 1.05) * (P.frondLen ?? 1);
      const d = dirOf(yaw, el), fp = ph + f * 0.13;
      if (P.simple || lod >= 2) { blade(M, { base: top, T: d, N: v3.cross(v3.cross(d, UP), d), len, spec: P.simple ? spec : { ...LEAF_SHAPES.elliptic, aspect: Math.min(0.9, P.pinnaLen * 2), tip: 0.5 + 0.4 * P.taper }, rows: P.simple ? [10, 6, 4][lod] : 5, cols: 3, droop: P.droop * 1.5, fold: 0.15, ruffle: P.ruffle || 0, c0: gC, c1: tC, vein: P.simple ? sC : null, g0: 0.2, g1: 1, ph: fp }); continue; }
      const pts = curve(top, d, len, lod ? 6 : 10, P.droop * 1.6), pairs = cnt(P.pairs, lod);
      tube(M, pts, pts.map((_, i) => P.stemRadius * (1 - 0.8 * i / (pts.length - 1))), 3, sC, (t) => 0.2 + 0.8 * t, fp);
      for (let k = 0; k < pairs; k++) {
        const u = P.stipe + (1 - P.stipe) * (k + 0.5) / pairs, tt = (k + 0.5) / pairs, q = along(pts, u), s = v3.norm(v3.cross(q.t, UP)), nn = v3.cross(s, q.t);
        const pl = len * P.pinnaLen * lerp(0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, tt * 1.1 + 0.08)), 1.05 - tt, P.taper);
        for (const sd of [1, -1]) blade(M, { base: q.p, T: v3.add(v3.mul(q.t, Math.cos(A)), v3.mul(s, sd * Math.sin(A))), N: nn, len: pl, spec, rows: lod ? 3 : 4, cols: lod ? 2 : 3, droop: P.pinnaDroop ?? 0.3, fold: 0.1, c0: gC, c1: tC, g0: 0.2 + 0.7 * u, g1: 0.3 + 0.7 * u, ph: fp + k * 0.01 });
      }
    }
    if (lod < 2) for (let c = 0; c < (P.croziers || 0); c++) { // fiddleheads: a stalk that rolls up at the top
      const yaw = rng() * TAU, h = Hc * rng.range(0.25, 0.5), pts = [], r0 = h * 0.16, x = Math.cos(yaw), z = Math.sin(yaw);
      for (let i = 0; i <= 5; i++) pts.push([top[0] + x * 0.02 * i, top[1] + (h * i) / 5, top[2] + z * 0.02 * i]);
      for (let i = 1; i <= 9; i++) { const a = (i / 9) * 4.2, rr = r0 * (1 - i / 11); pts.push([top[0] + x * (0.1 + r0 - Math.cos(a) * rr), top[1] + h + Math.sin(a) * rr, top[2] + z * (0.1 + r0 - Math.cos(a) * rr)]); }
      tube(M, pts, pts.map((_, i) => P.stemRadius * 1.6 * (1 - 0.5 * i / pts.length)), lod ? 3 : 4, mixc(sC, gC, 0.5), (t) => t * 0.6, ph + c);
    }
  },
  // jointed stems with whorls of thin branches: horsetail; small and dense it is haircap moss or clubmoss
  whorls(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor || P.color, V.hue), n = cnt(P.stems, lod);
    for (let s = 0; s < n; s++) {
      const a = rng() * TAU, r = Math.sqrt(rng()) * P.clumpRadius, H = V.height * rng.range(0.6, 1.05), base = [Math.cos(a) * r, 0, Math.sin(a) * r];
      const pts = curve(base, [rng.signed() * P.lean, 1, rng.signed() * P.lean], H, [8, 5, 3][lod], P.sag || 0);
      tube(M, pts, pts.map((_, i) => P.stemRadius * (1 - 0.6 * i / (pts.length - 1))), lod ? 3 : 5, sC, (t) => t, ph + s);
      const W = cnt(P.whorls, lod), nd = cnt(P.needles, lod);
      for (let w = 0; w < W; w++) {
        const u = P.bare + (1 - P.bare) * (w + 0.5) / W, q = along(pts, u), L = P.needleLen * (P.cone ? 1.2 - u : 0.6 + 0.4 * Math.sin(Math.PI * u));
        for (let k = 0; k < nd; k++) { const an = (k / nd) * TAU + w * 0.7, d = v3.norm(v3.add(dirOf(an, 0), v3.mul(q.t, P.needleUp))); strip(M, q.p, v3.add(q.p, v3.mul(d, L)), P.needleWidth, q.t, gC, tC, u, Math.min(1, u + 0.1), ph + s); }
      }
      if (P.cones && lod < 2 && s % 2 === 0) ball(M, v3.add(pts[pts.length - 1], [0, P.stemRadius * 3, 0]), P.stemRadius * 2.2, C(P.coneColor || P.stemColor, V.hue), lod + 1, { squash: 2.2, g: 1, ph });
    }
  },
  // ------------------------------------------------ mushrooms ------------------------------------------------
  mushroom(M, P, V, rng, lod, ph) {
    const capC = C(P.color, V.hue), capE = C(P.tipColor || P.color, V.hue), stC = C(P.stemColor, V.hue), gillC = C(P.gillColor || P.stemColor, V.hue), spotC = C(P.spotColor || { h: 50, s: 0.2, l: 0.92 }, 0);
    const n = Math.max(1, Math.round(P.cluster));
    for (let m = 0; m < n; m++) {
      const a = m * GA + rng(), rr = n > 1 ? Math.sqrt((m + 0.3) / n) * P.clusterRadius : 0, sc = n > 1 ? rng.range(0.45, 1) : 1, H = V.height * sc, R = H * P.capRatio * rng.range(0.9, 1.1), sr = H * P.stemRatio;
      const base = [Math.cos(a) * rr, 0, Math.sin(a) * rr], lean = P.lean * (n > 1 ? 1 + rr / (P.clusterRadius + 1e-6) : 1);
      const sp = curve(base, v3.norm([Math.cos(a) * lean + rng.signed() * 0.08, 1, Math.sin(a) * lean + rng.signed() * 0.08]), H * (1 - P.capHeight * 0.5), [5, 3, 2][lod], -lean * 0.8);
      tube(M, sp, sp.map((_, i) => sr * (1 + P.bulb * Math.pow(1 - i / (sp.length - 1), 3))), [8, 6, 4][lod], stC, (t) => t * P.sway, ph + m);
      const top = sp[sp.length - 1], ax = v3.norm(v3.sub(top, sp[sp.length - 2])), cH = H * P.capHeight, sh = P.capShape, g = P.sway;
      const prof = (t) => (sh === 'flat' ? [R * t, cH * (1 - Math.pow(t, 3)) * 0.6] : sh === 'bell' ? [R * Math.pow(t, 0.75) * (0.55 + 0.45 * t), cH * (1 - Math.pow(t, 2.4))] : sh === 'cone' ? [R * t * 0.7, cH * (1 - t)]
        : sh === 'funnel' ? [R * t, cH * (0.25 + 0.75 * Math.pow(t, 1.4)) - cH * 0.6] : sh === 'umbo' ? [R * t, cH * (0.7 * (1 - Math.pow(t, 2.5)) + 0.3 * Math.exp(-t * t * 30))] : [R * Math.sin((t * Math.PI) / 2), cH * Math.cos((t * Math.PI) / 2)]);
      const wav = (an, t) => 1 + P.wavy * t * Math.sin(an * P.waves + ph * 40 + m);
      if (sh === 'ball') { ball(M, v3.add(top, v3.mul(ax, R * 0.6)), R, (k) => mixc(capE, capC, k), lod, { g, ph, mod: (an, k) => 1 + P.wavy * Math.sin(an * 5 + k * 9) }); continue; }
      if (sh === 'morel') { lathe(M, top, (k) => [R * 0.6 * Math.sin(Math.PI * Math.min(1, k * 0.92 + 0.08)) + sr * 0.3, cH * 2.2 * k], [9, 6, 3][lod], [12, 8, 5][lod], (k, an, j) => ((j + Math.round(k * 9)) % 2 ? capC : capE), { g, ph, ax, mod: (an, k) => 1 + 0.12 * Math.sin(an * 7) * Math.sin(k * 22) }); continue; }
      lathe(M, top, prof, [6, 4, 2][lod], [16, 10, 6][lod], (k) => mixc(capC, capE, Math.pow(k, 1.5)), { g, ph, ax, mod: wav });
      const [rimR, rimY] = prof(1); // gills: from the rim back in to the stem, light and dark by turns
      lathe(M, top, (k) => [lerp(rimR, sr * 1.05, k), lerp(rimY, sh === 'funnel' ? -cH * 1.4 : rimY - cH * 0.04, k) - (sh === 'funnel' ? 0 : cH * 0.12 * Math.sin(k * Math.PI))], lod ? 1 : 2, [16, 10, 6][lod], (k, an, j) => scalec(gillC, lod === 0 && j % 2 ? 0.72 : 1), { g, ph, ax, mod: (an, k) => wav(an, 1 - k) });
      if (lod < 2 && P.ring) lathe(M, v3.add(top, v3.mul(ax, -H * 0.18)), (k) => [sr * (1.05 + 1.3 * k), -H * 0.05 * k], 1, [8, 6][lod], () => scalec(stC, 0.95), { g: g * 0.8, ph, ax });
      if (lod === 0) for (let s = 0; s < (P.spots || 0); s++) { // warts: small raised flecks on the cap
        const t = Math.sqrt(rng()) * 0.92, an = rng() * TAU, [r1, y1] = prof(t), [r2, y2] = prof(Math.min(1, t + 0.04)), X = v3.perp(ax), Z = v3.cross(ax, X), rad = v3.add(v3.mul(X, Math.cos(an)), v3.mul(Z, Math.sin(an)));
        const p = v3.add(v3.add(top, v3.mul(ax, y1 + R * 0.012)), v3.mul(rad, r1)), q = v3.add(v3.add(top, v3.mul(ax, y2 + R * 0.012)), v3.mul(rad, r2));
        strip(M, p, v3.add(p, v3.mul(v3.sub(q, p), rng.range(0.8, 1.8))), R * P.spotSize * rng.range(0.6, 1.3), v3.cross(v3.sub(q, p), v3.cross(ax, rad)), spotC, spotC, g, g, ph, 0.33);
      }
    }
  },
  // shelf fungi up a trunk: half caps stacked and overlapping, with or without a piece of log to sit on
  bracket(M, P, V, rng, lod, ph) {
    const cC = C(P.color, V.hue), eC = C(P.tipColor || P.color, V.hue), uC = C(P.gillColor || P.tipColor || P.color, V.hue), hr = P.hostRadius, H = V.height;
    if (P.host) tube(M, [[0, 0, 0], [0, H * 0.5, 0], [0, H, 0]], [hr * 1.05, hr, hr * 0.97], [10, 8, 6][lod], C(P.hostColor || { h: 28, s: 0.3, l: 0.2 }, 0), () => 0, ph);
    const n = cnt(P.shelves, lod);
    for (let s = 0; s < n; s++) {
      const an = P.side * rng.signed() + (P.spiral || 0) * s, y = H * (0.12 + 0.8 * (s + rng() * 0.6) / n), R = P.shelfSize * rng.range(0.55, 1.1), out = dirOf(an, 0), c = v3.add([0, y, 0], v3.mul(out, hr * 0.92));
      const X = out, Z = v3.cross(UP, X), th = R * P.thick, bands = P.bands || 0, ids = [], rings = [5, 3, 2][lod], segs = [12, 8, 5][lod];
      for (const [layer, yy] of [[0, 1], [1, 0]]) for (let i = 0; i <= rings; i++) { const k = i / rings, row = []; for (let j = 0; j <= segs; j++) { const a = -Math.PI / 2 + (j / segs) * Math.PI, rr = R * k * (1 + P.wavy * Math.sin(a * P.waves + s * 2) * k); row.push(M.v(v3.add(v3.add(c, v3.add(v3.mul(X, Math.cos(a) * rr * (P.reach ?? 1)), v3.mul(Z, Math.sin(a) * rr))), [0, th * (yy ? 1 - k * k : -0.25 * (1 - k)) + R * P.tilt * k, 0]), layer ? scalec(uC, 0.9) : bands ? (Math.floor(k * bands + 0.5) % 2 ? cC : eC) : mixc(cC, eC, k * k), 0.33, 0, ph)); } ids.push(row); }
      M.grid(rings + 1, segs + 1, (i, j) => ids[i][j]); M.grid(rings + 1, segs + 1, (i, j) => ids[rings + 1 + i][j]);
    }
  },
  // ------------------------------------------------ moss & lichen ------------------------------------------------
  // cushions, carpets and crusts: low bumpy mounds with a ragged edge, tufted on top when seen close
  mound(M, P, V, rng, lod, ph) {
    const cC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), n = Math.max(1, Math.round(P.cluster));
    for (let m = 0; m < n; m++) {
      const a = m * GA + rng(), rr = n > 1 ? Math.sqrt((m + 0.4) / n) * P.clusterRadius : 0, R = P.size * (n > 1 ? rng.range(0.4, 1) : 1) * rng.range(0.85, 1.15), H = n > 1 ? V.height * rng.range(0.5, 1) : V.height, c = [Math.cos(a) * rr, 0, Math.sin(a) * rr], s1 = rng() * 9, s2 = rng() * 9;
      const mod = (an, k) => 1 + k * (P.ragged * (0.6 * Math.sin(an * P.lobes + s1) + 0.4 * Math.sin(an * (P.lobes * 2.3 + 1) + s2))) + P.bumps * Math.sin(an * 9 + k * 14 + s1) * 0.4;
      const hOf = (k) => H * (P.rim ? 0.5 + 0.5 * Math.sin(k * Math.PI * 0.9) * (0.6 + 0.4 * k) : Math.cos((k * Math.PI) / 2)) * (1 + P.bumps * Math.sin(k * 17 + s2));
      lathe(M, c, (k) => [R * Math.sin((k * Math.PI) / 2), k >= 1 ? 0 : hOf(k)], [6, 4, 2][lod], [16, 10, 6][lod], (k, an) => scalec(mixc(tC, cC, P.rim ? Math.abs(Math.sin(k * P.zones * Math.PI)) : k), 0.85 + 0.25 * Math.sin(an * 11 + k * 13 + s1) * P.mottle + 0.1), { g: P.sway, ph, mod });
      if (lod === 0) for (let f = 0; f < P.tufts; f++) { const k = Math.sqrt(rng()) * 0.9, an = rng() * TAU, r = R * Math.sin((k * Math.PI) / 2) * mod(an, k), p = v3.add(c, [Math.cos(an) * r, hOf(k) * 0.9, Math.sin(an) * r]); strip(M, p, v3.add(p, [Math.cos(an) * k * P.tuftLen, P.tuftLen, Math.sin(an) * k * P.tuftLen]), P.tuftLen * 0.5, dirOf(an + 1.57, 0), cC, tC, P.sway, P.sway * 2, ph + f); }
    }
  },
  // reindeer lichen and coral fungi: a cushion of forking twigs
  forks(M, P, V, rng, lod, ph) {
    const cC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), depth = Math.max(1, Math.round(P.levels) - (lod >= 2 ? 1 : 0));
    const grow = (p, d, len, lv, u) => {
      const q = v3.add(p, v3.mul(d, len)), r0 = P.stemRadius * Math.pow(0.7, depth - lv), g0 = u * P.sway, g1 = (u + 1 / depth) * P.sway;
      if (lod === 0 && lv > 1) tube(M, [p, q], [r0, r0 * 0.7], 4, mixc(cC, tC, u), () => g1, ph); else strip(M, p, q, r0 * 2.2, v3.perp(d), mixc(cC, tC, u), mixc(cC, tC, u + 1 / depth), g0, g1, ph);
      if (lv <= 1) return;
      const k = lv === depth ? cnt(P.stems, lod) : rng() < P.fork ? 3 : 2, ax = v3.perp(d), tw = rng() * TAU;
      for (let i = 0; i < k; i++) grow(q, v3.norm(v3.add(v3.mul(d, 1 - P.spread * 0.5), v3.mul(v3.rot(ax, d, tw + (i / k) * TAU), P.spread * rng.range(0.7, 1.2)))), len * rng.range(0.6, 0.85), lv - 1, u + 1 / depth);
    };
    grow([0, 0, 0], UP, V.height * 0.28, depth, 0);
  },
  // beard lichen, Spanish moss: strands that hang from the top (put the top of the asset on the branch)
  hanging(M, P, V, rng, lod, ph) {
    const cC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), n = cnt(P.strands, lod), H = V.height, segs = [7, 4, 2][lod];
    for (let s = 0; s < n; s++) {
      const x = rng.signed() * P.width * 0.5, z = rng.signed() * P.width * 0.12, L = H * rng.range(0.45, 1); let p = [x, H, z];
      for (let i = 0; i < segs; i++) {
        const f = (i + 1) / segs, q = [x + Math.sin(f * 5 + s) * P.wave * L + rng.signed() * P.wave * L * 0.4, H - L * f, z + Math.cos(f * 4 + s * 2) * P.wave * L];
        strip(M, p, q, P.strandWidth * (1 - 0.5 * f), [Math.sin(s * 1.7), 0, Math.cos(s * 1.7)], mixc(cC, tC, f), mixc(cC, tC, f), f, f, ph + s * 0.1);
        if (lod === 0 && rng() < P.wisps) strip(M, q, v3.add(q, [rng.signed() * L * 0.12, -L * 0.14, rng.signed() * L * 0.12]), P.strandWidth * 0.6, [1, 0, 0.3], cC, tC, f, f, ph + s);
        p = q;
      }
    }
  },
  // ------------------------------------------------ crops ------------------------------------------------
  // corn, sorghum, sugarcane: one jointed stalk, long arching leaves in two ranks, ears, a tassel or a seed head
  corn(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor, V.hue), H = V.height, SR = P.stemRadius, n = Math.max(3, Math.round(P.blades * (lod >= 2 ? 0.6 : 1))), spec = leafSpec(P), topH = H * (P.tassel || P.head ? 0.86 : 0.97), yaw0 = rng() * TAU;
    // the stalk: nodes close together at the foot, swollen and pale-ringed, the joints between them a little flattened
    const nodes = [0]; for (let i = 1; i <= n; i++) nodes.push(P.bare + (1 - P.bare) * ((i / n) ** 1.12)); const ln = curve([0, 0, 0], [rng.signed() * 0.035, 1, rng.signed() * 0.035], topH, 12, 0, 0.012, rng), at = (u) => along(ln, Math.min(0.9999, u)), rad = (u) => SR * (1 - 0.62 * u ** 1.4), pts = [], rads = [], cols = [];
    const ringC = mixc(sC, [0.75, 0.72, 0.4], 0.45), low = P.lowColor ? C(P.lowColor, 0) : mixc(sC, [0.25, 0.05, 0.08], 0.3);
    for (let i = 0; i < nodes.length; i++) { const u = nodes[i], base = u < 0.16 ? mixc(sC, low, 1 - u / 0.16) : sC; if (lod === 0 && i) { const e = 0.006 / H * (1 + SR * 60); for (const [d, k, c] of [[-e * 1.6, 1, base], [0, 1.2, ringC], [e * 1.6, 1.06, base]]) { const q = Math.max(0, u + d); pts.push(at(q).p); rads.push(rad(q) * k); cols.push(c); } } else { pts.push(at(u).p); rads.push(rad(u) * 1.05); cols.push(base); } }
    if (P.tassel || P.head) { pts.push(v3.add(at(1).p, [0, H * 0.05, 0])); rads.push(SR * 0.22); cols.push(sC); }
    { const i0 = M.pos.length / 3, sides = [9, 6, 3][lod]; tube(M, pts, rads, sides, sC, (t) => t, ph); for (let r = 0; r < pts.length; r++) for (let j = 0; j <= sides; j++) { const k = (i0 + r * (sides + 1) + j) * 3, f = 0.92 + 0.12 * ((j * 5) % 3) / 2; for (let q = 0; q < 3; q++) M.col[k + q] = Math.min(1, cols[r][q] * f); } }
    if (lod < 2 && P.brace) for (let k = 0; k < [11, 6][lod]; k++) { const a = k * GA, u = k % 2 ? 0.035 : 0.018, p = at(u).p, d = rng.range(0.05, 0.085) * (1 + SR * 10); tube(M, [v3.add(p, v3.mul(dirOf(a, 0), SR * 0.8)), v3.add(p, v3.add(v3.mul(dirOf(a, 0), d * 0.6), [0, -p[1] * 0.35, 0])), [p[0] + Math.cos(a) * d, -0.015, p[2] + Math.sin(a) * d]], [SR * 0.2, SR * 0.17, SR * 0.14], lod ? 3 : 5, mixc(low, sC, 0.5), () => 0, ph); } // brace roots
    // leaves: each one's sheath wraps the joint above its node, then the blade leaves the stalk, rises and arches over
    const axil = [];
    for (let k = 0; k < n; k++) {
      const u = nodes[k + 1] * 0.97, next = nodes[Math.min(n, k + 2)], yaw = yaw0 + k * Math.PI + rng.signed() * 0.3, mid = Math.sin(Math.PI * Math.min(1, 0.2 + 0.72 * (k + 0.5) / n)), L = P.bladeLen * rng.range(0.88, 1.08) * (0.45 + 0.65 * mid), up = Math.min(0.96, u + (next - u) * 0.8 + 0.01), c = at(up), lp = ph + k * 0.07, sheathC = mixc(sC, gC, 0.45); axil.push({ u: up, yaw });
      if (lod < 2) { const rows = lod ? 1 : 3, cs = lod ? 4 : 7, ids = []; for (let r = 0; r <= rows; r++) { const f = r / rows, w = at(u + (up - u) * f), row = [], open = 1.9 + 1.05 * (1 - f); for (let j = 0; j <= cs; j++) { const x = (j / cs) * 2 - 1, a = yaw + x * open, rr = rad(u) * (1.14 + 0.16 * f + 0.05 * Math.abs(x)); row.push(M.v(v3.add(w.p, [Math.cos(a) * rr, 0, Math.sin(a) * rr]), scalec(mixc(sheathC, ringC, f > 0.9 ? 0.6 : 0.12 * (1 - f)), 0.9 + 0.16 * ((j * 3) % 4) / 3), 0.5, u * 0.5, lp)); } ids.push(row); } M.grid(rows + 1, cs + 1, (i, j) => ids[i][j]); }
      const el = ((90 - P.spread * rng.range(0.75, 1.2)) * Math.PI) / 180, d = dirOf(yaw, el), dry = P.dryLow && k < 2 ? 1 : 0, c0 = dry ? hslDry : gC, c1 = dry ? hslDry : tC, wv = P.ruffle * rng.range(0.7, 1.3);
      cornBlade(M, v3.add(c.p, v3.mul(dirOf(yaw, 0), rad(u) * 1.1)), d, L, { w: L * 0.5 * (spec.aspect ?? 0.12) * (0.95 + 0.1 * rng()), droop: P.droop * rng.range(0.75, 1.25) * (0.75 + 0.5 * mid), wave: wv, twist: rng.signed() * 0.7, tear: lod ? 0 : P.tears || 0, rows: [11, 6, 4][lod], c0, c1, rib: mixc(c0, [0.6, 0.72, 0.32], 0.3), g: Math.min(1, u * 0.6 + 0.1), ph: lp, rng, lod });
    }
    // ears sit in a leaf's armpit about halfway up, wrapped in husk, silk hanging out of the top
    for (let e = 0; e < (P.ears || 0); e++) {
      const A = axil[Math.max(0, Math.min(n - 1, Math.round(n * (0.44 + 0.13 * e))))], q = at(A.u), hang = P.earHang ? -0.9 : rng.range(1.02, 1.22), ax = dirOf(A.yaw + rng.signed() * 0.2, hang), L = P.earLen * (1 - 0.18 * e) * rng.range(0.92, 1.06), o = v3.add(q.p, v3.add(v3.mul(dirOf(A.yaw, 0), rad(A.u) * 1.1 + L * 0.06), [0, -L * 0.02, 0])), it = { type: P.earType || 'Corn cob', o, ax, s: L, g: A.u * 0.6 + 0.1, ph, spin: rng() * 6 }, F = frameOf(it), hC = P.huskColor || { h: 84, s: 0.45, l: 0.42 }, open = rng() < (P.openEars ?? 0.3);
      if (lod >= 2) { lathe(M, o, (k) => [L * 0.17 * Math.sin(Math.PI * Math.min(1, k * 0.86 + 0.12)) + 0.002, L * 1.12 * k], 2, 5, (k) => (k > 0.6 && open ? C(P.kernels, 0) : C(hC, V.hue)), { g: it.g, ph, ax }); continue; }
      cornHusk(M, shape('Corn cob'), F.X, L, lod, { g: it.g, ph }, { n: open ? 7 : 6, open: open ? 1.7 : 0.16, from: open ? 0.16 : 0.5, c: [hC.h + V.hue * 0.5, hC.s, hC.l], rows: lod ? 4 : 8, cols: lod ? 2 : 3, silk: lod ? 5 : 24, dry: P.silkDry ?? 0.45 }, rng);
      if (open) hangOn(M, it, lod, rng, false);
      tube(M, [v3.add(q.p, [0, -0.02, 0]), o, F.X([0, -0.05, 0])], [SR * 0.45, SR * 0.5, L * 0.07], lod ? 4 : 6, C(hC, V.hue), () => it.g, ph);
    }
    const top = v3.add(at(1).p, [0, H * 0.04, 0]);
    if (P.tassel) { // a spike and side branches, each set with paired spikelets that dangle anthers
      const tC2 = C(P.tasselColor, 0), tG = mixc(tC2, gC, 0.35), nb = [13, 8, 5][lod], bl = P.grow?.bloom ?? 1, bk = bl * (P.grow?.k ?? 1), TL = H * 0.13 * bl; /* v38: it comes out late */
      for (let s = 0; s < nb; s++) { const c = s === 0, a = s * GA, h = c ? 1 : s / nb, o = v3.add(top, [0, c ? 0 : TL * 0.42 * (1 - h), 0]), d = c ? [rng.signed() * 0.06, 1, rng.signed() * 0.06] : dirOf(a, rng.range(0.75, 1.15)), len = TL * (c ? 1.45 : rng.range(0.75, 1.1)), sp = curve(o, d, len, [6, 3, 2][lod], c ? 0.1 : rng.range(0.7, 1.5));
        if (lod < 2) tube(M, sp, sp.map((_, i) => 0.0016 * bk * (1.6 - i / sp.length)), 3, tG, () => 1, ph); else { strip(M, sp[0], sp[2], 0.014 * bk, v3.perp(d), tC2, tC2, 1, 1, ph); continue; }
        const m = lod ? 5 : Math.round(len / (0.013 * bk)); for (let i = 0; i < m; i++) { const t = 0.12 + 0.88 * (i + 0.5) / m, q = along(sp, t), b = i * 2.4 + s, sd = v3.norm(v3.add(v3.mul(q.t, 0.9), v3.add(v3.mul(v3.perp(q.t), Math.cos(b)), v3.mul(v3.cross(q.t, v3.perp(q.t)), Math.sin(b))))), l = (lod ? 0.03 : 0.016) * bk * (1.1 - 0.35 * t); strip(M, q.p, v3.add(q.p, v3.mul(sd, l)), (lod ? 0.008 : 0.0052) * bk, v3.perp(sd), scalec(tG, 0.85), scalec(tC2, 0.9 + 0.25 * rng()), 1, 1, ph); if (!lod && i % 4 === 0) { const e = v3.add(q.p, v3.mul(sd, l * 0.8)); strip(M, e, v3.add(e, [rng.signed() * 0.002, -0.009, rng.signed() * 0.002]), 0.0016, v3.perp([0, -1, 0]), hslAnther, hslAnther, 1, 1, ph); } }
      }
    }
    if (P.head) lathe(M, top, (k) => [P.head * 0.32 * Math.sin(Math.PI * Math.min(1, k * 0.95 + 0.05)) + 0.003, P.head * k], [10, 4, 2][lod], [12, 6, 4][lod], (k, a, j) => scalec(C(P.headColor, V.hue), (j + Math.round(k * 10)) % 2 ? 0.72 : 1.1), { g: 1, ph, mod: (a, k) => 1 + 0.12 * Math.sin(a * 6 + k * 20) });
  },
  // wheat, barley, rice, oats: a tuft of thin stalks, each with an ear (awned or drooping) and a couple of leaves
  cereal(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), eC = C(P.earColor, V.hue), n = cnt(P.stems, lod), spec = LEAF_SHAPES.willow;
    for (let s = 0; s < n; s++) {
      const a = rng() * TAU, r = Math.sqrt(rng()) * P.clumpRadius, H = V.height * rng.range(0.82, 1.05), base = [Math.cos(a) * r, 0, Math.sin(a) * r], d0 = v3.norm([Math.cos(a) * P.lean, 1, Math.sin(a) * P.lean]);
      const pts = curve(base, d0, H * 0.85, [6, 4, 2][lod], P.nod * 0.5), sp = ph + s * 0.09;
      for (let i = 0; i + 1 < pts.length; i++) strip(M, pts[i], pts[i + 1], P.stemRadius * 2, dirOf(a + 1.57, 0), gC, mixc(gC, eC, P.ripe * (i + 1) / pts.length), i / pts.length, (i + 1) / pts.length, sp, 0.6);
      const top = pts[pts.length - 1], ed = v3.norm(v3.sub(top, pts[pts.length - 2])), ep = curve(top, ed, P.earLen, lod ? 2 : 4, P.nod * 2);
      if (P.panicle) { for (let k = 0; k < cnt(7, lod); k++) { const q = along(ep, (k + 0.5) / 7), dd = v3.norm(v3.add(q.t, v3.mul(rng.unitVec(), 0.9))); strip(M, q.p, v3.add(q.p, v3.add(v3.mul(dd, P.earLen * 0.3), [0, -P.earLen * 0.12 * P.nod, 0])), P.earWidth, v3.perp(dd), eC, scalec(eC, 1.15), 0.9, 1, sp); } }
      else for (const face of lod ? [UP] : [dirOf(a, 0), dirOf(a + 1.57, 0)]) for (let i = 0; i + 1 < ep.length; i++) { const f0 = i / (ep.length - 1), f1 = (i + 1) / (ep.length - 1), w = (f) => P.earWidth * (0.5 + Math.sin(Math.PI * Math.min(1, f * 0.9 + 0.1))); const sA = v3.mul(v3.norm(v3.cross(v3.sub(ep[i + 1], ep[i]), face)), 0.5); const i0 = M.v(v3.sub(ep[i], v3.mul(sA, w(f0))), eC, 0.8, 0.95, sp); M.v(v3.add(ep[i], v3.mul(sA, w(f0))), eC, 0.8, 0.95, sp); M.v(v3.sub(ep[i + 1], v3.mul(sA, w(f1))), scalec(eC, 1.12), 0.8, 1, sp); M.v(v3.add(ep[i + 1], v3.mul(sA, w(f1))), scalec(eC, 1.12), 0.8, 1, sp); M.idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2); }
      if (lod === 0) for (let k = 0; k < (P.awns || 0); k++) { const q = along(ep, 0.2 + 0.8 * (k / P.awns)), dd = v3.norm(v3.add(v3.mul(q.t, 1.6), dirOf(k * GA, 0.2))); strip(M, q.p, v3.add(q.p, v3.mul(dd, P.awnLen)), 0.0012, v3.perp(dd), eC, scalec(eC, 1.2), 1, 1, sp); }
      if (lod < 2) for (let k = 0; k < 2; k++) { const q = along(pts, 0.25 + 0.3 * k), yaw = a + k * 2.6 + rng(), d = dirOf(yaw, 1.0); blade(M, { base: q.p, T: d, N: v3.cross(v3.cross(d, UP), d), len: P.bladeLen * rng.range(0.7, 1.1), spec, rows: lod ? 3 : 5, cols: 2, droop: 1.4, fold: 0, width: P.bladeWidth / (P.bladeLen * 0.08), c0: gC, c1: mixc(tC, eC, P.ripe * 0.6), g0: 0.3, g1: 0.9, ph: sp }); }
    }
  },
  // a clump of leaves on stalks from one point — strawberry, rhubarb, beet tops, monstera, elephant ear — with optional
  // fruit among them and an optional root (carrot, beet, onion) or tuber cluster (potato) below
  clump(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor, V.hue), vC = P.veinColor ? C(P.veinColor, V.hue) : null, spec = leafSpec(P), H = V.height;
    const lift = P.root && P.pulled ? P.rootLen : 0, crown = [0, lift + (P.root ? P.shoulder : 0), 0];
    if (P.root && P.fruitType && lod < 2) hangOn(M, { type: P.fruitType, o: [0, lift + P.shoulder, 0], ax: [0.001, -1, 0], s: P.rootLen, g: 0, ph }, lod, rng, false); else if (P.root) { const rC = C(P.rootColor, V.hue), R = P.rootRadius; lathe(M, [0, lift + P.shoulder, 0], (k) => [R * (P.rootShape === 'globe' ? Math.sin(Math.PI * Math.min(1, k * 0.96 + 0.02)) + 0.02 * (1 - k) : (1 - Math.pow(k, 1.3)) * (0.75 + 0.25 * Math.sin(Math.PI * Math.min(1, k * 3)))) + 0.001, -P.rootLen * k * (P.rootShape === 'globe' ? 1 : 1)], [7, 4, 2][lod], [9, 6, 4][lod], (k, a) => scalec(mixc(rC, C(P.rootTip || P.rootColor, V.hue), k), 0.92 + 0.1 * Math.sin(k * 40 + a * 2)), { g: 0, ph, mod: (a, k) => 1 + 0.04 * Math.sin(a * 3 + k * 9) }); }
    if (P.tubers) { // a potato cluster: tubers hung on stolons from the stem base, all hooked together
      const tC2 = C(P.tuberColor, V.hue), n = cnt(P.tubers, Math.min(1, lod)), up = P.tuberMode === 'lifted';
      for (let t = 0; t < n; t++) { const a = t * GA + rng(), d = P.tuberSpread * Math.sqrt((t + 0.5) / n), R = P.tuberSize * rng.range(0.6, 1.15), c = [Math.cos(a) * d, up ? R * 0.7 : -R * 0.2 - rng() * R * 0.5, Math.sin(a) * d], s1 = rng() * 9;
        if (P.fruitType && lod < 2) { const ax = v3.norm([Math.cos(a + 1.2 * rng.signed()), rng.signed() * 0.25, Math.sin(a + 1.2 * rng.signed())]), s = R * 2.3; hangOn(M, { type: P.fruitType, o: v3.sub(c, v3.mul(ax, s * 0.5)), ax, s, g: 0, ph }, lod, rng, false); } else ball(M, c, R, (k, an) => scalec(tC2, 0.82 + 0.25 * k + 0.08 * Math.sin(an * 5 + s1)), lod, { squash: rng.range(0.6, 0.85), g: 0, ph, ax: v3.norm([rng.signed(), 0.5, rng.signed()]), mod: (an, k) => 1 + 0.13 * Math.sin(an * 2 + s1) + 0.07 * Math.sin(an * 5 + k * 7) });
        if (lod < 2) tube(M, [[0, up ? 0.02 : -0.01, 0], [c[0] * 0.5, c[1] + R * 0.9, c[2] * 0.5], v3.add(c, [0, R * 0.45, 0])], [0.004, 0.003, 0.003], 3, C(P.stolonColor || { h: 40, s: 0.3, l: 0.7 }, 0), () => 0, ph); }
    }
    const n = P.tuberMode === 'only' ? 0 : Math.max(P.blades ? 2 : 0, Math.round(P.blades * (lod >= 2 ? 0.6 : 1)));
    for (let k = 0; k < n; k++) {
      const f = n > 1 ? k / (n - 1) : 0.5, yaw = k * (P.ranks === 2 ? Math.PI : GA) + rng.signed() * 0.3, el = ((lerp(P.elMin, P.elMax, P.ranks === 2 ? rng() : f) * Math.PI) / 180), d = dirOf(yaw, el), pl = P.petiole * H * rng.range(0.75, 1.1) * (0.6 + 0.4 * f), L = P.bladeLen * rng.range(0.8, 1.1) * (0.7 + 0.3 * f), lp = ph + k * 0.11;
      const pp = curve(crown, d, pl, [5, 3, 2][lod], P.petioleSag ?? 0.3), end = pp[pp.length - 1], pt = v3.norm(v3.sub(end, pp[pp.length - 2]));
      if (pl > 0.005 * (P.grow?.k ?? 1)) tube(M, pp, pp.map((_, i) => P.stemRadius * (1 - 0.4 * i / (pp.length - 1))), lod ? 3 : 5, sC, (t) => t * 0.7, lp);
      const out = v3.norm([Math.cos(yaw), 0, Math.sin(yaw)]), T = v3.norm(v3.add(v3.mul(pt, Math.cos(P.bladeTilt)), v3.mul(v3.add(out, [0, -1.2, 0]), Math.sin(P.bladeTilt)))); // tilt: 0 = on along the stalk, + = nodding outward and down
      buildLeaf(M, { base: end, T, N: v3.add(v3.mul(UP, 1), v3.mul(out, -0.3 + P.bladeTilt)), len: L, spec, lod, rows: spec.compound && spec.compound !== 'none' ? undefined : [P.rows || 12, 7, 4][lod], droop: P.droop, fold: P.fold, ruffle: P.ruffle, holes: P.holes, tears: P.tears, c0: gC, c1: tC, vein: vC, edge: P.edgeColor ? C(P.edgeColor, V.hue) : null, stemColor: sC, g0: 0.5, g1: 1, ph: lp });
    }
    for (let k = 0; k < (lod >= 2 ? Math.ceil((P.fruits || 0) / 2) : P.fruits || 0); k++) { // fruit on short arching stalks, low among the leaves
      const yaw = k * GA + 1, pp = curve(crown, dirOf(yaw, 0.9), P.fruitStalk * rng.range(0.7, 1.2), 3, 1.5), e = pp[3], ripe = rng() < P.ripe;
      if (lod < 2) tube(M, pp, [0.002, 0.002, 0.0015, 0.0015], 3, sC, () => 0.5, ph);
      if (P.fruitType && lod < 2) { hangOn(M, { type: P.fruitType, o: e, ax: v3.norm([Math.cos(yaw) * 0.5, -1, Math.sin(yaw) * 0.5]), s: P.fruitSize * (P.fruitLen || 1) * rng.range(0.85, 1.15), g: 0.6, ph, ripe }, lod, rng); continue; }
      lathe(M, v3.add(e, [0, -P.fruitSize * 0.5, 0]), (q) => [P.fruitSize * 0.5 * Math.sin(Math.PI * Math.min(1, q * (P.fruitPoint ? 0.8 : 1) + (P.fruitPoint ? 0.2 : 0))), P.fruitSize * (P.fruitLen || 1) * (q - 0.5)], [4, 3, 2][lod], [7, 5, 4][lod], (q) => scalec(C(ripe ? P.fruitColor : P.unripeColor || P.fruitColor, V.hue), 0.8 + 0.3 * q), { g: 0.6, ph });
    }
  },
  // cabbage, lettuce, cauliflower: wrapper leaves spiralling in to a head
  head(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), hC = C(P.headColor, V.hue), R = V.height * 0.5 * P.headSize, spec = leafSpec(P), n = cnt(P.blades, lod);
    ball(M, [0, R * 0.95, 0], R, (k, a) => scalec(mixc(hC, P.curd ? hC : tC, 0.3 * k), 0.85 + (P.curd ? 0.18 * Math.sin(a * 9 + k * 16) : 0.2 * k)), lod, { squash: P.curd ? 0.75 : 0.95, g: 0.15, ph, mod: (a, k) => 1 + (P.curd ? 0.08 * Math.sin(a * 8) * Math.sin(k * 14) : 0.03 * Math.sin(a * 5 + k * 6)) });
    for (let k = 0; k < n; k++) {
      const f = k / n, yaw = k * GA, el = lerp(1.25, 0.55, f), d = dirOf(yaw, el), L = V.height * lerp(0.7, 1, f) * P.leafLen;
      blade(M, { base: [Math.cos(yaw) * R * 0.25, 0.01, Math.sin(yaw) * R * 0.25], T: d, N: v3.cross(v3.cross(d, UP), d), len: L, spec, rows: [8, 5, 3][lod], cols: lod ? 3 : 5, droop: lerp(-0.9, 0.7, f * f) * P.cup, fold: 0.45 * P.cup, ruffle: P.ruffle, c0: mixc(hC, gC, 0.4 + 0.6 * f), c1: mixc(tC, gC, f), vein: lod ? null : mixc(hC, [1, 1, 1], 0.4), g0: 0.15, g1: 0.5 + 0.5 * f, ph: ph + k * 0.1 });
    }
  },
  // pumpkin, watermelon, squash: a vine along the ground, big leaves standing on stalks, fruit lying beside it
  vinecrop(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor, V.hue), fC = C(P.fruitColor, V.hue), f2 = C(P.fruitColor2 || P.fruitColor, V.hue), spec = leafSpec(P);
    for (let v = 0; v < P.vines; v++) {
      const yaw = (v / P.vines) * TAU + rng(), segs = [12, 7, 4][lod], pts = [[0, 0.015, 0]]; let h = yaw;
      for (let i = 1; i <= segs; i++) { h += rng.signed() * P.wander; const p = pts[i - 1]; pts.push([p[0] + (Math.cos(h) * P.vineLen) / segs, 0.015 + 0.01 * Math.sin(i * 2.1), p[2] + (Math.sin(h) * P.vineLen) / segs]); }
      tube(M, pts, pts.map((_, i) => P.stemRadius * (1 - 0.6 * i / segs)), lod ? 3 : 5, sC, () => 0.05, ph + v);
      const nl = cnt(P.blades, lod);
      for (let k = 0; k < nl; k++) {
        const q = along(pts, (k + 0.6) / (nl + 0.3)), side = k % 2 ? 1 : -1, s = v3.norm(v3.cross(q.t, UP)), hgt = V.height * rng.range(0.6, 1), end = v3.add(q.p, v3.add(v3.mul(s, side * hgt * 0.35), [0, hgt, 0]));
        if (lod < 2) tube(M, [q.p, v3.lerp(q.p, end, 0.5), end], [P.stemRadius * 0.6, P.stemRadius * 0.5, P.stemRadius * 0.4], 3, sC, (t) => t * 0.7, ph + k);
        const d = v3.norm(v3.add(v3.mul(s, side), v3.mul(q.t, rng.signed() * 0.6)));
        blade(M, { base: end, T: v3.norm(v3.add(d, [0, 0.15, 0])), N: UP, len: P.bladeLen * rng.range(0.75, 1.1), spec, rows: [8, 5, 3][lod], cols: lod ? 3 : 5, droop: 0.5, fold: -0.18, ruffle: P.ruffle, c0: gC, c1: tC, vein: lod ? null : mixc(gC, [1, 1, 0.9], 0.3), g0: 0.6, g1: 1, ph: ph + k * 0.13 });
      }
      for (let k = 0; k < P.fruits; k++) {
        const q = along(pts, 0.3 + 0.6 * (k + rng() * 0.5) / P.fruits), s = v3.norm(v3.cross(q.t, UP)), R = P.fruitSize * rng.range(0.6, 1.1), c = v3.add(q.p, v3.mul(s, (k % 2 ? 1 : -1) * R * 1.3)), sq = P.fruitSquash, s1 = rng() * 9;
        if (P.fruitType && lod < 2) { const T = PRODUCE[P.fruitType], side = T.lie, Sz = shape(P.fruitType), len = side ? (R * 2) / (Sz.Rmax * 2) * 0.95 : R / Sz.Rmax, ax = side ? v3.norm([Math.cos(s1), -0.04, Math.sin(s1)]) : [0.05 * Math.sin(s1), -1, 0.05 * Math.cos(s1)], cy = side ? R * 0.93 : len * Sz.hi * 0.985; hangOn(M, { type: P.fruitType, o: side ? [c[0] - ax[0] * len / 2, cy, c[2] - ax[2] * len / 2] : [c[0], cy, c[2]], ax, s: len, g: 0, ph }, lod, rng); continue; }
        lathe(M, [c[0], R * sq, c[2]], (t) => [R * Math.sin(Math.PI * t) * (P.fruitLen ? 0.75 : 1), -Math.cos(Math.PI * t) * R * sq * (P.fruitLen || 1)], [7, 5, 3][lod], [16, 10, 6][lod], (t, a, j) => (P.stripes ? (Math.sin(a * P.stripes + Math.sin(t * 9 + s1) * 0.6) > 0.2 ? f2 : fC) : scalec(mixc(f2, fC, Math.sin(Math.PI * t)), P.ribs && lod === 0 && j % 2 ? 0.86 : 1)), { g: 0, ph, ax: P.fruitLen ? v3.norm([Math.cos(s1), 0.05, Math.sin(s1)]) : UP, mod: (a) => 1 - (P.ribs ? 0.07 * Math.abs(Math.sin((a * P.ribs) / 2)) : 0) });
        if (lod < 2 && !P.fruitLen) tube(M, [[c[0], R * sq * 1.95, c[2]], [c[0] + 0.01, R * sq * 2.05 + R * 0.22, c[2]]], [R * 0.07, R * 0.045], 5, sC, () => 0, ph);
      }
    }
  },
  // tomato, pepper, aubergine, cotton, beans: a small branching bush with fruit hanging in it, staked or not
  bushcrop(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor, V.hue), spec = leafSpec(P), H = V.height;
    if (P.stake && lod < 2) tube(M, [[0.03, 0, 0.02], [0.03, H * 1.1, 0.02]], [0.012, 0.012], 4, C({ h: 32, s: 0.35, l: 0.45 }, 0), () => 0, ph);
    const tips = [], br = (p, d, len, lv, u) => {
      const pts = curve(p, d, len, lv > 1 ? [4, 3, 2][lod] : 2, P.sag, 0.05, rng); tube(M, pts, pts.map((_, i) => P.stemRadius * Math.pow(0.62, P.levels - lv) * (1 - 0.3 * i / (pts.length - 1))), lod ? 3 : 5, sC, () => u, ph);
      const n = lv > 1 ? P.branches : 0;
      for (let i = 0; i < n; i++) { const q = along(pts, 0.3 + 0.6 * (i + 0.5) / n); br(q.p, v3.norm(v3.add(v3.mul(q.t, 0.8), dirOf(i * GA + lv, 0.35))), len * 0.6, lv - 1, u + 0.3); }
      for (let i = 0; i < (lv > 1 ? 1 : 2); i++) tips.push({ ...along(pts, lv > 1 ? 1 : 0.5 + 0.5 * i), u: Math.min(1, u + 0.3) });
    };
    br([0, 0, 0], [rng.signed() * 0.05, 1, rng.signed() * 0.05], H * 0.6, Math.round(P.levels), 0.1);
    tips.forEach((q, k) => { if (lod >= 2 && k % 2) return; const d = v3.norm(v3.add(v3.mul(q.t, 0.4), dirOf(k * GA, 0.25))); buildLeaf(M, { base: q.p, T: d, N: UP, len: P.bladeLen * rng.range(0.8, 1.15), spec, lod, rows: spec.compound && spec.compound !== 'none' ? undefined : [6, 4, 3][lod], cols: 3, droop: P.droop, fold: 0.15, c0: gC, c1: tC, stemColor: sC, g0: q.u, g1: 1, ph: ph + k * 0.05 }); });
    const nf = lod >= 2 ? Math.ceil(P.fruits / 2) : P.fruits;
    for (let k = 0; k < nf; k++) {
      const q = tips[Math.floor(rng() * tips.length)], ripe = rng() < P.ripe, R = P.fruitSize * rng.range(0.7, 1.1) * 0.5, c = v3.add(q.p, [rng.signed() * 0.04, -R * (P.fruitLen || 1) - 0.02, rng.signed() * 0.04]), fc = C(ripe ? P.fruitColor : P.unripeColor || P.fruitColor, V.hue);
      if (P.fruitType && lod < 2) { const L = P.fruitSize * (P.fruitLen || 1) * rng.range(0.75, 1.1), o = v3.add(q.p, [rng.signed() * 0.03, -L * 0.3 - 0.008, rng.signed() * 0.03]); if (P.truss) { const B = bunch('truss', P.fruitType, Math.round(rng.range(3, P.truss + 0.9)), q.p, L, k + 1, dirOf(k * GA, 0)); B.draw(M, 1, { g: q.u, ph }); for (const it of B.items) hangOn(M, { ...it, type: P.fruitType, g: q.u, ph, ripe: rng() < P.ripe }, lod, rng, false); } else { tube(M, [q.p, o], [P.stemRadius * 0.25, P.stemRadius * 0.22], 3, sC, () => q.u, ph); hangOn(M, { type: P.fruitType, o, ax: v3.norm([rng.signed() * 0.25, P.fruitUp ? 1 : -1, rng.signed() * 0.25]), s: L, g: q.u, ph, ripe }, lod, rng); } continue; }
      lathe(M, c, (t) => [R * Math.sin(Math.PI * Math.min(1, P.fruitPoint ? 0.25 + 0.75 * t : t)) + 0.0005, R * 2 * (P.fruitLen || 1) * (t - 0.5)], [5, 3, 2][lod], [8, 6, 4][lod], (t, a) => scalec(fc, 0.8 + 0.3 * t + (P.fluffy ? 0.1 * Math.sin(a * 5) : 0)), { g: q.u, ph, mod: P.fluffy ? (a, t) => 1 + 0.18 * Math.sin(a * 4) * Math.sin(t * 6) : null });
    }
  },
  // ------------------------------------------------ tropical ------------------------------------------------
  // banana, bird of paradise, traveller's palm, heliconia, canna: a stem of wrapped leaf bases (or none) and huge
  // paddle leaves, in a spiral or in two ranks like a fan; fruit bunch, crane flowers or hanging bracts
  banana(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor, V.hue), vC = C(P.veinColor || P.tipColor || P.color, V.hue), spec = leafSpec(P), H = V.height, tH = H * P.trunk;
    const tp = curve([0, 0, 0], [rng.signed() * 0.06, 1, rng.signed() * 0.06], Math.max(0.01, tH), [6, 4, 2][lod], 0, 0.02, rng), top = tp[tp.length - 1];
    if (P.trunk > 0.02) tube(M, tp, tp.map((_, i) => P.stemRadius * (1.25 - 0.45 * i / (tp.length - 1))), [10, 7, 5][lod], sC, (t) => t * 0.3, ph);
    const n = cnt(P.blades, lod >= 2 ? 1 : 0), fanAx = rng() * TAU;
    for (let k = 0; k < n; k++) {
      const f = n > 1 ? k / (n - 1) : 0.5, yaw = P.ranks === 2 ? fanAx + (k % 2 ? Math.PI : 0) : k * GA + rng.signed() * 0.2, el = (P.ranks === 2 ? lerp(P.elMax, P.elMin, Math.floor(k / 2) / Math.max(1, Math.floor((n - 1) / 2))) : lerp(P.elMin, P.elMax, f)) * (Math.PI / 180), d = dirOf(yaw, el);
      const pl = P.petiole * rng.range(0.8, 1.1), pp = curve(top, d, pl, [4, 3, 2][lod], 0.25), end = pp[pp.length - 1], lp = ph + k * 0.09;
      tube(M, pp, pp.map((_, i) => P.stemRadius * 0.28 * (1.3 - 0.6 * i / (pp.length - 1))), lod ? 3 : 5, mixc(sC, gC, 0.5), (t) => 0.3 + 0.4 * t, lp);
      const T = v3.norm(v3.sub(end, pp[pp.length - 2]));
      blade(M, { base: end, T, N: v3.cross(v3.cross(T, UP), T), len: P.bladeLen * rng.range(0.8, 1.1) * (0.75 + 0.25 * f), spec, rows: [14, 8, 4][lod], cols: lod ? 3 : 5, droop: P.droop * rng.range(0.6, 1.3) * (P.ranks === 2 ? 0.6 : 1.3 - 0.6 * f), fold: 0.22, ruffle: P.ruffle, tears: lod ? 0 : P.tears, c0: gC, c1: tC, vein: vC, g0: 0.5, g1: 1, ph: lp });
    }
    if (P.bunch && lod < 2) { // a hanging stalk with hands of fingers and the bud at its end
      const bp = curve(top, dirOf(fanAx + 1, 0.5), H * 0.3, 5, 2.6), fC = C(P.fruitColor, V.hue);
      tube(M, bp, bp.map(() => 0.018), 4, sC, () => 0.5, ph);
      if (lod < 2) for (let h = 0; h < (P.hands || 6); h++) { const q = along(bp, 0.3 + 0.52 * (h / (P.hands || 6))), a = h * 2.1; for (let k = 0; k < 2; k++) { const B = bunch('hand', 'Banana', 8, v3.add(q.p, v3.mul(dirOf(a + k * Math.PI, 0), 0.01)), 0.17 * (1 - 0.05 * h), h * 2 + k + 1, dirOf(a + k * Math.PI, 0)); for (const it of B.items) { const up = { ...it, ax: v3.norm([it.ax[0], Math.abs(it.ax[1]) * 0.55, it.ax[2]]) }; let bs = 0, by = -9; for (let z = 0; z < 16; z++) { const F = frameOf({ ...up, spin: (z / 16) * TAU }); if (F.Xa[1] > by) { by = F.Xa[1]; bs = (z / 16) * TAU; } } hangOn(M, { ...up, spin: bs, type: 'Banana', g: 0.5, ph, ripe: rng() < (P.ripe ?? 0.15) }, lod, rng, false); } } } else for (let h = 0; h < 4; h++) { const q = along(bp, 0.35 + 0.15 * h); for (let i = 0; i < [7, 4][lod]; i++) { const a = (i / [7, 4][lod]) * TAU, o = dirOf(a, 0.5); lathe(M, v3.add(q.p, v3.mul(o, 0.03)), (t) => [0.016 * Math.sin(Math.PI * Math.min(1, t + 0.05)), 0.11 * t], 2, 4, (t) => scalec(fC, 0.8 + 0.3 * t), { g: 0.5, ph, ax: v3.norm(v3.add(o, [0, 0.9, 0])) }); } }
      ball(M, v3.add(bp[5], [0, -0.05, 0]), 0.045, C(P.budColor || { h: 330, s: 0.5, l: 0.25 }, 0), 1, { squash: 1.6, g: 0.6, ph });
    }
    for (let k = 0; k < (lod >= 2 ? 0 : P.flowers || 0); k++) { // crane flowers (a beak with a crest) or a chain of bracts
      const yaw = fanAx + 1.57 + k * 2.2, fp = curve(top, dirOf(yaw, 1.15), H * P.flowerHeight * rng.range(0.8, 1), 4, P.bracts ? 1.8 : 0.2), e = fp[4], c1 = C(P.flowerColor, V.hue), c2 = C(P.flowerColor2 || P.flowerColor, V.hue);
      tube(M, fp, fp.map(() => P.stemRadius * 0.16), 3, sC, (t) => 0.4 + 0.5 * t, ph + k);
      if (P.bracts) for (let i = 0; i < P.bracts; i++) { const q = along(fp, 0.35 + 0.65 * i / P.bracts), sd = i % 2 ? 1 : -1, s = v3.norm(v3.cross(q.t, UP)); blade(M, { base: q.p, T: v3.norm(v3.add(v3.mul(s, sd), v3.mul(q.t, 0.5))), N: q.t, len: P.flowerSize, spec: LEAF_SHAPES.willow, width: 2.2, rows: 3, cols: 3, fold: 0.8, c0: c1, c1: c2, g0: 0.8, g1: 1, ph }); }
      else { const out = dirOf(yaw, 0.15); blade(M, { base: e, T: out, N: UP, len: P.flowerSize, spec: LEAF_SHAPES.willow, width: 1.6, rows: 3, cols: 3, fold: 0.9, c0: mixc(gC, c2, 0.4), c1: c2, g0: 0.9, g1: 1, ph }); for (let i = 0; i < 4; i++) { const d = v3.norm(v3.add(v3.mul(out, 0.5 - 0.25 * i), [0, 1, 0])); strip(M, v3.add(e, v3.mul(out, P.flowerSize * 0.2 * i)), v3.add(v3.add(e, v3.mul(out, P.flowerSize * 0.2 * i)), v3.mul(d, P.flowerSize * 0.75)), P.flowerSize * 0.16, v3.cross(out, UP), i === 3 ? c2 : c1, i === 3 ? c2 : scalec(c1, 1.15), 1, 1, ph); } }
    }
  },
  // bromeliad, pineapple, ti plant, yucca-like: strap leaves in a spiral, upright in the heart and arching outside
  rosette(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), hC = C(P.heartColor || P.color, V.hue), spec = leafSpec(P), n = cnt(P.blades, lod), tH = V.height * (P.trunk || 0), top = [0, tH, 0];
    if (tH > 0) tube(M, [[0, 0, 0], [0, tH * 0.5, 0], top], [P.stemRadius * 1.1, P.stemRadius, P.stemRadius * 0.9], [7, 5, 4][lod], C(P.stemColor, V.hue), (t) => t * 0.2, ph);
    for (let k = 0; k < n; k++) {
      const f = k / n, yaw = k * GA, d = dirOf(yaw, lerp(P.elMax, P.elMin, f) * (Math.PI / 180));
      blade(M, { base: v3.add(top, [Math.cos(yaw) * 0.01, 0, Math.sin(yaw) * 0.01]), T: d, N: v3.cross(v3.cross(d, UP), d), len: P.bladeLen * lerp(0.55, 1, Math.sin(Math.PI * Math.min(1, f + 0.25))) * rng.range(0.9, 1.1), spec, rows: [8, 5, 3][lod], cols: 3, droop: P.droop * (0.3 + f), fold: P.fold, ruffle: P.ruffle || 0, c0: mixc(hC, gC, Math.min(1, f * 2)), c1: mixc(hC, tC, Math.min(1, f * 2.5)), edge: P.edgeColor ? C(P.edgeColor, V.hue) : null, g0: 0.3, g1: 1, ph: ph + k * 0.07 });
    }
    if (P.fruitSize) { const fc = C(P.fruitColor, V.hue), R = P.fruitSize, c = v3.add(top, [0, P.fruitStalk, 0]); if (lod < 2) tube(M, [top, c], [0.015, 0.015], 4, C(P.stemColor, V.hue), () => 0.3, ph);
      if (P.fruitType && lod < 2) { hangOn(M, { type: P.fruitType, o: v3.add(c, [0, R * 1.5, 0]), ax: [0.001, -1, 0], s: R * 1.5, g: 0.4, ph }, lod, rng); return; }
      lathe(M, c, (t) => [R * 0.5 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)), R * 1.5 * t], [7, 4, 2][lod], [10, 7, 5][lod], (t, a, j) => scalec(fc, (j + Math.round(t * 7)) % 2 ? 0.8 : 1.08), { g: 0.4, ph, mod: (a, t) => 1 + 0.05 * Math.sin(a * 10) * Math.sin(t * 22) });
      for (let k = 0; k < cnt(9, lod); k++) { const d = dirOf(k * GA, 0.9 + 0.5 * (k / 9)); blade(M, { base: v3.add(c, [0, R * 1.45, 0]), T: d, N: v3.cross(v3.cross(d, UP), d), len: R * 0.9, spec, rows: 3, cols: 2, droop: 0.6, fold: 0, c0: gC, c1: tC, g0: 0.6, g1: 0.9, ph }); } }
  },
  // ------------------------------------------------ leaves ------------------------------------------------
  // one leaf, held up on its stalk to look at, or lying on the ground (leaf litter)
  leaf(M, P, V, rng, lod, ph) {
    const gC = C(P.color, V.hue), tC = C(P.tipColor || P.color, V.hue), sC = C(P.stemColor, V.hue), spec = leafSpec(P), L = V.height;
    const o = { spec, lod, len: L, droop: P.droop, fold: P.fold, ruffle: P.ruffle, twist: P.twist || 0, holes: P.holes, tears: P.tears, c0: gC, c1: tC, vein: P.veinColor ? C(P.veinColor, V.hue) : null, edge: P.edgeColor ? C(P.edgeColor, V.hue) : null, stemColor: sC, rows: spec.compound && spec.compound !== 'none' ? undefined : [P.rows || 24, 10, 4][lod], ph };
    if (P.lying) { const yaw = rng() * TAU, d = dirOf(yaw, 0.04); buildLeaf(M, { ...o, base: [0, 0.006 + L * 0.02, 0], T: d, N: [rng.signed() * 0.2, rng() < 0.3 ? -1 : 1, rng.signed() * 0.2], droop: P.droop * rng.range(-0.6, 1), twist: rng.signed() * 0.6, g0: 0.2, g1: 0.5 }); return; }
    const el = (P.tilt * Math.PI) / 180, d = dirOf(0, el), pl = L * P.petiole, pp = curve([0, 0, 0], [0.15, 1, 0], pl, 4, 0.4), e = pp[4];
    tube(M, pp, pp.map((_, i) => L * 0.012 * (1.2 - 0.5 * i / 4)), lod ? 3 : 5, sC, (t) => t * 0.5, ph);
    buildLeaf(M, { ...o, fine: true, base: e, T: d, N: v3.cross(v3.cross(d, UP), d), g0: 0.5, g1: 1 });
  },
};
const hslDry = C({ h: 40, s: 0.42, l: 0.5 }, 0), hslAnther = C({ h: 48, s: 0.8, l: 0.6 }, 0);
// a maize leaf: long strap, pale raised midrib in a V, edges that ripple because they are longer than the middle
function cornBlade(M, base, T, len, { w, droop, wave, twist, tear, rows, c0, c1, rib, g, ph, rng, lod }) {
  const cols = lod === 0 ? [-1, -0.55, -0.09, 0.09, 0.55, 1] : lod === 1 ? [-1, 0, 1] : [-1, 1], p0 = rng() * 6, p1 = rng() * 6, out = v3.norm([T[0], 0, T[2]]), side = v3.norm(v3.cross(T, UP)), ids = []; let p = base, t = T, tw = 0;
  for (let i = 0; i <= rows; i++) { const f = i / rows, hw = w * Math.min(1, 0.62 + f * 2.4) * (1 - Math.max(0, (f - 0.3) / 0.7) ** 1.7) + 0.0008, s = v3.rot(side, t, tw * Math.sin(f * 2.6)), N = v3.norm(v3.cross(s, t)), row = [], fold = 0.42 * (1 - 0.65 * f), torn = tear && rng() < tear * 0.35 ? rng.signed() : 0;
    for (const x of cols) { const ax = Math.abs(x), e = lod < 2 ? wave * w * 0.6 * ax * ax * Math.sin(f * len * 26 + (x < 0 ? p0 : p1)) * Math.min(1, f * 5) * (1 - f * 0.5) : 0, cut = torn && Math.sign(x) === Math.sign(torn) && ax === 1 ? 0.45 : 1; row.push(M.v(v3.add(p, v3.add(v3.mul(s, x * hw * cut), v3.mul(N, ax * hw * fold + e - (ax < 0.2 ? 0.0012 : 0)))), scalec(mixc(ax < 0.2 && lod === 0 ? rib : c0, c1, f * f), ax === 1 ? 0.9 : ax > 0.3 ? 1 : 1.05), 0.8, Math.min(1, g + (1 - g) * f), ph, f, Math.max(0.002, Math.min(0.998, x * 0.5 + 0.5)))); }
    ids.push(row); tw = twist; t = v3.norm(v3.add(t, v3.add([0, (-droop / rows) * (0.35 + 1.5 * f), 0], v3.mul(out, 0.25 / rows)))); p = v3.add(p, v3.mul(t, len / rows)); }
  M.grid(rows + 1, cols.length, (i, j) => ids[i][j]);
}
const HANG = new Set(['hanging']);

export function buildFlora(P, V, lod = 0) {
  const rng = makeRng(V.seed), M = new MeshB();
  K[P.kind](M, P, V, rng, lod, V.phase);
  const out = M.finish();
  if (HANG.has(P.kind)) for (let i = 0; i < out.wind.length / 4; i++) { const h = 1 - Math.max(0, out.position[i * 3 + 1]) / out.height; out.wind[i * 4 + 3] = Math.min(1, h * h); } // pinned at the top
  if (P.rigid) out.wind.fill(0);
  if (M.hang?.length) out.hang = M.hang;
  out.stats = { tris: out.index.length / 3 };
  return out;
}
export function makeFloraVariants(P, n) {
  const rng = makeRng(P.seed * 173 + 11), out = [];
  for (let v = 0; v < n; v++) out.push({ seed: P.seed * 829 + v * 6481, phase: rng(), height: lerp(P.heightMin, P.heightMax, rng()), hue: rng.signed() * (P.hueJitter ?? 8) });
  return out;
}
// instances: a scatter like the flowers', a fairy ring, or rows (crops)
export function scatterFlora(P, n) {
  const rng = makeRng(P.seed * 17 + 3), R = P.patchRadius, N = Math.max(1, Math.round(P.count)), out = [];
  const put = (x, z) => { const d = rng.signed() * (P.tintJitter ?? 0.1), b = rng.range(0.92, 1.06); out.push({ variant: Math.floor(rng() * n), x, z, yaw: rng() * TAU, scale: lerp(P.scaleMin ?? 0.85, P.scaleMax ?? 1.15, rng()), tint: [b * (1 + d), b * (1 + d * 0.3), b * (1 - d * 0.6)] }); };
  if (N === 1) put(0, 0);
  else if (P.layout === 'ring') for (let i = 0; i < N; i++) { const a = (i / N) * TAU + rng.signed() * 0.08, r = R * rng.range(0.93, 1.07); put(Math.cos(a) * r, Math.sin(a) * r); }
  else if (P.layout === 'rows') { const rows = Math.max(1, Math.round(Math.sqrt(N * (P.rowAspect ?? 0.5)))), per = Math.ceil(N / rows); for (let i = 0; i < N; i++) { const r = Math.floor(i / per), c = i % per; put(((c + 0.5) / per - 0.5) * 2 * R + rng.signed() * R * 0.02, ((r + 0.5) / rows - 0.5) * 2 * R * (rows > 1 ? 1 : 0) + rng.signed() * R * 0.02); } }
  else { const centers = Array.from({ length: Math.max(1, Math.round(N / Math.max(1, P.clumpSize || 6))) }, () => { const a = rng() * TAU, r = Math.sqrt(rng()) * R * 0.8; return [Math.cos(a) * r, Math.sin(a) * r]; });
    for (let i = 0; i < N; i++) { if (rng() < (P.clump ?? 0.5)) { const c = centers[Math.floor(rng() * centers.length)], g = () => (rng() + rng() + rng() - 1.5) * R * 0.18; put(c[0] + g(), c[1] + g()); } else { const a = rng() * TAU, r = Math.sqrt(rng()) * R; put(Math.cos(a) * r, Math.sin(a) * r); } } }
  return out;
}

// ============================================== species ==============================================
const G = (h, s, l) => ({ h, s, l });
const F0 = { seed: 5, variants: 3, count: 12, patchRadius: 1.2, clump: 0.5, clumpSize: 5, scaleMin: 0.8, scaleMax: 1.2, tintJitter: 0.1, hueJitter: 8, stemRadius: 0.006 };
const PINNA = { ...LEAF_SHAPES.willow, aspect: 0.3, tip: 0.6 }, LOBED = { ...LEAF_SHAPES.oak, aspect: 0.32, lobes: 11, lobeDepth: 0.35 }, ROUND = { ...LEAF_SHAPES.aspen, aspect: 1, tip: 0, margin: 'entire' };
const FERN = { ...F0, kind: 'fern', fronds: 9, pairs: 16, pinnaLen: 0.16, pinnaAngle: 68, taper: 0.5, stipe: 0.18, arch: 50, droop: 0.9, pinnaDroop: 0.3, frondLen: 1, leaf: PINNA, color: G(112, 0.55, 0.26), tipColor: G(100, 0.6, 0.38), stemColor: G(60, 0.4, 0.28), stemRadius: 0.006 };
export const FERN_PRESETS = {
  'Lady fern': { ...FERN, heightMin: 0.5, heightMax: 0.8, leaf: LOBED, pinnaLen: 0.19, taper: 0.35 },
  'Sword fern': { ...FERN, heightMin: 0.6, heightMax: 1.0, fronds: 10, pairs: 18, pinnaLen: 0.1, taper: 0.15, arch: 40, droop: 0.7, color: G(125, 0.55, 0.2), tipColor: G(115, 0.55, 0.3) },
  'Bracken': { ...FERN, heightMin: 0.9, heightMax: 1.5, fronds: 5, pairs: 9, pinnaLen: 0.42, pinnaAngle: 62, taper: 1, stipe: 0.4, arch: 28, droop: 1.1, leaf: LOBED, count: 9, patchRadius: 2, stemRadius: 0.009, color: G(95, 0.5, 0.3), tipColor: G(80, 0.5, 0.4) },
  'Ostrich fern (shuttlecock)': { ...FERN, heightMin: 0.9, heightMax: 1.4, fronds: 10, pairs: 18, pinnaLen: 0.13, taper: 0.1, arch: 22, droop: 0.9, stipe: 0.08, leaf: LOBED, color: G(105, 0.6, 0.32), tipColor: G(95, 0.65, 0.42) },
  'Maidenhair fern': { ...FERN, heightMin: 0.25, heightMax: 0.4, fronds: 12, pairs: 7, pinnaLen: 0.14, pinnaAngle: 55, taper: 0.2, arch: 55, droop: 1.3, leaf: ROUND, stemColor: G(20, 0.3, 0.1), stemRadius: 0.0018, color: G(110, 0.6, 0.4), tipColor: G(100, 0.65, 0.5) },
  "Hart's tongue fern": { ...FERN, simple: true, heightMin: 0.3, heightMax: 0.5, fronds: 10, arch: 45, droop: 0.9, ruffle: 0.25, leaf: { ...LEAF_SHAPES.willow, aspect: 0.2, tip: 0.5 }, color: G(118, 0.6, 0.28), tipColor: G(108, 0.6, 0.4) },
  "Bird's nest fern": { ...FERN, simple: true, heightMin: 0.5, heightMax: 0.8, fronds: 14, arch: 35, droop: 0.6, ruffle: 0.45, leaf: { ...LEAF_SHAPES.elliptic, aspect: 0.26 }, color: G(105, 0.65, 0.36), tipColor: G(95, 0.7, 0.48), stemColor: G(30, 0.4, 0.15) },
  'Fiddleheads (spring)': { ...FERN, heightMin: 0.3, heightMax: 0.45, fronds: 3, pairs: 10, croziers: 7, arch: 30, color: G(100, 0.6, 0.38), tipColor: G(90, 0.65, 0.5), stemColor: G(50, 0.45, 0.35) },
  'Tree fern': { ...FERN, heightMin: 2.4, heightMax: 3.6, trunk: 0.62, trunkRadius: 0.11, trunkColor: G(25, 0.35, 0.14), fronds: 12, pairs: 18, pinnaLen: 0.2, taper: 0.4, arch: 68, droop: 1.3, frondLen: 1.0, leaf: LOBED, stemRadius: 0.014, croziers: 2, count: 4, patchRadius: 3, variants: 3 },
  'Cycad (sago palm)': { ...FERN, heightMin: 0.9, heightMax: 1.3, trunk: 0.3, trunkRadius: 0.13, trunkColor: G(28, 0.3, 0.2), fronds: 13, pairs: 20, pinnaLen: 0.11, pinnaAngle: 60, taper: 0.1, arch: 55, droop: 0.5, pinnaDroop: 0, frondLen: 1.3, leaf: { ...LEAF_SHAPES.willow, aspect: 0.1 }, stemRadius: 0.01, color: G(130, 0.5, 0.18), tipColor: G(120, 0.5, 0.26), count: 4, patchRadius: 2.4 },
  'Horsetail': { ...F0, kind: 'whorls', heightMin: 0.4, heightMax: 0.7, stems: 7, clumpRadius: 0.1, lean: 0.08, whorls: 12, needles: 10, needleLen: 0.1, needleWidth: 0.004, needleUp: 0.5, bare: 0.15, cone: true, cones: true, stemRadius: 0.005, color: G(110, 0.5, 0.36), tipColor: G(100, 0.5, 0.46), stemColor: G(95, 0.4, 0.38), coneColor: G(35, 0.4, 0.35), count: 16 },
};
const MUSH = { ...F0, kind: 'mushroom', cluster: 1, clusterRadius: 0.06, capRatio: 0.45, capHeight: 0.3, stemRatio: 0.07, capShape: 'convex', bulb: 0.4, lean: 0.1, wavy: 0.03, waves: 5, sway: 0.08, spots: 0, spotSize: 0.1, ring: false, count: 9, patchRadius: 0.4, hueJitter: 6, tintJitter: 0.06, glow: 0, glowFrom: 0.55 };
export const MUSHROOM_PRESETS = {
  'Fly agaric': { ...MUSH, heightMin: 0.1, heightMax: 0.18, capRatio: 0.5, spots: 26, ring: true, bulb: 0.9, color: G(4, 0.85, 0.42), tipColor: G(14, 0.85, 0.5), stemColor: G(48, 0.2, 0.9), gillColor: G(48, 0.25, 0.88) },
  'Porcini (penny bun)': { ...MUSH, heightMin: 0.1, heightMax: 0.16, capRatio: 0.48, capHeight: 0.4, stemRatio: 0.16, bulb: 0.8, color: G(26, 0.55, 0.3), tipColor: G(32, 0.5, 0.42), stemColor: G(38, 0.3, 0.78), gillColor: G(55, 0.4, 0.7) },
  'Chanterelle': { ...MUSH, heightMin: 0.06, heightMax: 0.1, capShape: 'funnel', capRatio: 0.55, capHeight: 0.5, stemRatio: 0.1, bulb: -0.3, wavy: 0.16, waves: 6, cluster: 3, color: G(42, 0.9, 0.52), tipColor: G(46, 0.9, 0.6), stemColor: G(44, 0.8, 0.58), gillColor: G(44, 0.85, 0.56) },
  'Field mushroom': { ...MUSH, heightMin: 0.05, heightMax: 0.09, capRatio: 0.6, capHeight: 0.42, stemRatio: 0.12, ring: true, bulb: 0.1, color: G(40, 0.15, 0.9), tipColor: G(35, 0.2, 0.82), stemColor: G(40, 0.12, 0.88), gillColor: G(15, 0.3, 0.4), count: 14 },
  'Parasol': { ...MUSH, heightMin: 0.22, heightMax: 0.34, capShape: 'umbo', capRatio: 0.42, capHeight: 0.16, stemRatio: 0.035, ring: true, bulb: 1.2, spots: 34, spotSize: 0.07, spotColor: G(28, 0.45, 0.3), color: G(38, 0.3, 0.8), tipColor: G(36, 0.3, 0.7), stemColor: G(34, 0.25, 0.6), gillColor: G(45, 0.2, 0.9) },
  'Shaggy ink cap': { ...MUSH, heightMin: 0.12, heightMax: 0.2, capShape: 'bell', capRatio: 0.2, capHeight: 0.62, stemRatio: 0.05, spots: 22, spotSize: 0.2, spotColor: G(30, 0.3, 0.55), cluster: 3, clusterRadius: 0.07, color: G(45, 0.1, 0.93), tipColor: G(20, 0.1, 0.25), stemColor: G(45, 0.08, 0.9), gillColor: G(0, 0, 0.1) },
  'Morel': { ...MUSH, heightMin: 0.08, heightMax: 0.13, capShape: 'morel', capRatio: 0.34, capHeight: 0.3, stemRatio: 0.11, bulb: 0.2, color: G(34, 0.4, 0.2), tipColor: G(38, 0.45, 0.45), stemColor: G(42, 0.3, 0.8) },
  'Honey fungus (cluster)': { ...MUSH, heightMin: 0.08, heightMax: 0.13, cluster: 11, clusterRadius: 0.07, lean: 0.45, capRatio: 0.34, capHeight: 0.26, stemRatio: 0.05, ring: true, color: G(36, 0.65, 0.5), tipColor: G(40, 0.6, 0.62), stemColor: G(34, 0.45, 0.55), gillColor: G(40, 0.35, 0.78), count: 6 },
  'Enoki (cluster)': { ...MUSH, heightMin: 0.1, heightMax: 0.15, cluster: 15, clusterRadius: 0.03, lean: 0.35, capRatio: 0.09, capHeight: 0.07, stemRatio: 0.014, bulb: 0, color: G(44, 0.3, 0.92), tipColor: G(40, 0.4, 0.82), stemColor: G(44, 0.25, 0.92), count: 5 },
  'Puffball': { ...MUSH, heightMin: 0.03, heightMax: 0.06, capShape: 'ball', capRatio: 1.1, stemRatio: 0.3, bulb: 0, lean: 0, wavy: 0.03, color: G(40, 0.2, 0.9), tipColor: G(36, 0.25, 0.7), stemColor: G(38, 0.2, 0.8), cluster: 3, clusterRadius: 0.07 },
  'Glowing mycena': { ...MUSH, heightMin: 0.05, heightMax: 0.09, cluster: 7, clusterRadius: 0.05, lean: 0.3, capShape: 'bell', capRatio: 0.2, capHeight: 0.3, stemRatio: 0.018, bulb: 0, glow: 1.6, glowFrom: 0.3, color: G(150, 0.7, 0.6), tipColor: G(165, 0.8, 0.72), stemColor: G(140, 0.4, 0.75), gillColor: G(160, 0.7, 0.8), count: 9 },
  'Giant mushroom (fantasy)': { ...MUSH, heightMin: 2.5, heightMax: 4.5, capRatio: 0.5, capHeight: 0.22, stemRatio: 0.06, bulb: 0.7, lean: 0.18, wavy: 0.05, spots: 30, spotSize: 0.07, spotColor: G(190, 0.7, 0.75), glow: 0.35, glowFrom: 0.6, sway: 0.25, color: G(275, 0.55, 0.26), tipColor: G(205, 0.65, 0.36), stemColor: G(45, 0.2, 0.6), gillColor: G(185, 0.6, 0.5), count: 4, patchRadius: 4, variants: 3 },
  'Fairy ring': { ...MUSH, heightMin: 0.05, heightMax: 0.08, capRatio: 0.5, capHeight: 0.3, stemRatio: 0.07, layout: 'ring', count: 18, patchRadius: 0.5, color: G(34, 0.45, 0.62), tipColor: G(38, 0.4, 0.75), stemColor: G(40, 0.25, 0.82), gillColor: G(38, 0.3, 0.7) },
  'Turkey tail (bracket)': { ...F0, kind: 'bracket', rigid: true, heightMin: 0.4, heightMax: 0.6, host: true, hostRadius: 0.09, shelves: 12, shelfSize: 0.06, thick: 0.12, tilt: 0.05, side: 1.3, wavy: 0.14, waves: 7, bands: 6, color: G(25, 0.5, 0.3), tipColor: G(35, 0.3, 0.72), gillColor: G(45, 0.2, 0.9), count: 3, patchRadius: 1.2 },
  'Chicken of the woods': { ...F0, kind: 'bracket', rigid: true, heightMin: 0.5, heightMax: 0.8, host: true, hostRadius: 0.12, shelves: 8, shelfSize: 0.15, thick: 0.16, tilt: 0.12, side: 0.8, wavy: 0.2, waves: 5, color: G(28, 0.95, 0.52), tipColor: G(48, 0.95, 0.6), gillColor: G(52, 0.9, 0.62), count: 3, patchRadius: 1.4 },
  "Artist's conk": { ...F0, kind: 'bracket', rigid: true, heightMin: 0.5, heightMax: 0.7, host: true, hostRadius: 0.14, shelves: 3, shelfSize: 0.2, thick: 0.3, tilt: -0.02, side: 0.6, wavy: 0.05, waves: 3, bands: 5, color: G(26, 0.3, 0.3), tipColor: G(30, 0.25, 0.45), gillColor: G(45, 0.15, 0.92), count: 3, patchRadius: 1.4 },
  'Coral fungus': { ...F0, kind: 'forks', heightMin: 0.06, heightMax: 0.11, levels: 4, stems: 6, fork: 0.5, spread: 0.55, sway: 0.06, stemRadius: 0.006, color: G(40, 0.7, 0.6), tipColor: G(46, 0.8, 0.72), count: 8, patchRadius: 0.35 },
};
const MOUND = { ...F0, kind: 'mound', cluster: 1, clusterRadius: 0.2, size: 0.15, ragged: 0.25, lobes: 5, bumps: 0.12, mottle: 0.6, zones: 0, rim: false, tufts: 70, tuftLen: 0.012, sway: 0.04, count: 8, patchRadius: 0.6, hueJitter: 10 };
export const MOSS_PRESETS = {
  'Cushion moss': { ...MOUND, heightMin: 0.05, heightMax: 0.09, size: 0.12, ragged: 0.12, cluster: 3, clusterRadius: 0.16, color: G(108, 0.55, 0.18), tipColor: G(95, 0.6, 0.3) },
  'Carpet moss': { ...MOUND, heightMin: 0.02, heightMax: 0.035, size: 0.45, ragged: 0.45, lobes: 4, bumps: 0.3, tufts: 160, tuftLen: 0.016, color: G(110, 0.55, 0.2), tipColor: G(95, 0.65, 0.36), count: 5, patchRadius: 1.0 },
  'Sphagnum (bog moss)': { ...MOUND, heightMin: 0.05, heightMax: 0.1, size: 0.3, ragged: 0.3, bumps: 0.35, tufts: 120, tuftLen: 0.02, hueJitter: 35, color: G(20, 0.5, 0.3), tipColor: G(80, 0.6, 0.45), count: 5, patchRadius: 1.0 },
  'Haircap moss': { ...F0, kind: 'whorls', heightMin: 0.04, heightMax: 0.07, stems: 26, clumpRadius: 0.09, lean: 0.15, whorls: 7, needles: 6, needleLen: 0.012, needleWidth: 0.0022, needleUp: 0.9, bare: 0.1, stemRadius: 0.0012, color: G(105, 0.6, 0.25), tipColor: G(90, 0.65, 0.42), stemColor: G(30, 0.5, 0.25), count: 14, patchRadius: 0.4 },
  'Clubmoss': { ...F0, kind: 'whorls', heightMin: 0.1, heightMax: 0.16, stems: 6, clumpRadius: 0.1, lean: 0.5, sag: 0.4, whorls: 22, needles: 7, needleLen: 0.012, needleWidth: 0.0025, needleUp: 1.2, bare: 0, cones: true, coneColor: G(55, 0.5, 0.55), stemRadius: 0.003, color: G(100, 0.6, 0.32), tipColor: G(85, 0.6, 0.45), count: 10, patchRadius: 0.5 },
  'Crust lichen (grey)': { ...MOUND, rigid: true, heightMin: 0.004, heightMax: 0.007, size: 0.07, cluster: 5, clusterRadius: 0.16, ragged: 0.4, lobes: 7, bumps: 0.5, tufts: 0, rim: true, zones: 3, color: G(150, 0.12, 0.62), tipColor: G(120, 0.15, 0.78), count: 8 },
  'Sunburst lichen (orange)': { ...MOUND, rigid: true, heightMin: 0.005, heightMax: 0.008, size: 0.05, cluster: 6, clusterRadius: 0.13, ragged: 0.55, lobes: 9, bumps: 0.5, tufts: 0, rim: true, zones: 2, color: G(38, 0.95, 0.5), tipColor: G(48, 0.95, 0.6), count: 8 },
  'Map lichen (yellow-green)': { ...MOUND, rigid: true, heightMin: 0.003, heightMax: 0.005, size: 0.06, cluster: 8, clusterRadius: 0.18, ragged: 0.3, lobes: 6, bumps: 0.3, tufts: 0, rim: true, zones: 5, mottle: 1, color: G(68, 0.75, 0.5), tipColor: G(60, 0.1, 0.12), count: 8 },
  'Reindeer lichen': { ...F0, kind: 'forks', heightMin: 0.05, heightMax: 0.09, levels: 5, stems: 7, fork: 0.4, spread: 0.7, sway: 0.05, stemRadius: 0.004, color: G(75, 0.18, 0.72), tipColor: G(70, 0.15, 0.88), count: 18, clump: 0.8, patchRadius: 0.4 },
  "Old man's beard (hanging)": { ...F0, kind: 'hanging', heightMin: 0.4, heightMax: 0.8, strands: 26, width: 0.35, strandWidth: 0.012, wave: 0.05, wisps: 0.5, color: G(85, 0.25, 0.55), tipColor: G(80, 0.25, 0.72), count: 5, patchRadius: 1.2 },
  'Spanish moss (hanging)': { ...F0, kind: 'hanging', heightMin: 0.8, heightMax: 1.6, strands: 34, width: 0.6, strandWidth: 0.02, wave: 0.035, wisps: 0.7, color: G(95, 0.12, 0.5), tipColor: G(90, 0.1, 0.68), count: 5, patchRadius: 1.6 },
};
const STRAP = { ...LEAF_SHAPES.willow, aspect: 0.13, tip: 0.8 };
const CLUMP = { ...F0, kind: 'clump', blades: 8, petiole: 0.6, petioleSag: 0.3, elMin: 35, elMax: 80, bladeLen: 0.2, bladeTilt: 0.5, droop: 0.4, fold: 0.15, ruffle: 0, holes: 0, tears: 0, fruits: 0, color: G(110, 0.55, 0.28), tipColor: G(100, 0.55, 0.38), stemColor: G(95, 0.45, 0.38), stemRadius: 0.004 };
const ROWS = { layout: 'rows', count: 24, patchRadius: 1.6, clump: 0 };
export const CROP_PRESETS = {
  'Corn (maize)': { ...F0, ...ROWS, kind: 'corn', heightMin: 1.9, heightMax: 2.5, blades: 12, bladeLen: 0.85, spread: 40, droop: 1.7, ruffle: 0.2, bare: 0.1, ears: 2, earLen: 0.24, tassel: true, leaf: STRAP, stemRadius: 0.018, color: G(108, 0.55, 0.22), tipColor: G(100, 0.55, 0.3), stemColor: G(90, 0.45, 0.3), huskColor: G(85, 0.45, 0.42), kernels: G(48, 0.9, 0.55), tasselColor: G(45, 0.55, 0.6) },
  'Corn (dry, autumn)': { ...F0, ...ROWS, kind: 'corn', heightMin: 1.8, heightMax: 2.3, blades: 10, bladeLen: 0.8, spread: 35, droop: 2.4, ruffle: 0.5, bare: 0.1, ears: 2, earLen: 0.24, tassel: true, leaf: STRAP, stemRadius: 0.017, color: G(42, 0.45, 0.5), tipColor: G(38, 0.4, 0.62), stemColor: G(40, 0.4, 0.45), huskColor: G(45, 0.4, 0.7), kernels: G(40, 0.85, 0.5), tasselColor: G(35, 0.4, 0.45) },
  'Sorghum': { ...F0, ...ROWS, kind: 'corn', heightMin: 1.3, heightMax: 1.8, blades: 9, bladeLen: 0.6, spread: 40, droop: 1.4, ruffle: 0.15, bare: 0.15, head: 0.22, headColor: G(12, 0.6, 0.32), leaf: STRAP, stemRadius: 0.012, color: G(105, 0.5, 0.32), tipColor: G(95, 0.5, 0.42), stemColor: G(85, 0.4, 0.42) },
  'Sugarcane': { ...F0, ...ROWS, kind: 'corn', heightMin: 2.6, heightMax: 3.6, blades: 14, bladeLen: 1.2, spread: 28, droop: 1.9, ruffle: 0.1, bare: 0.45, leaf: { ...STRAP, aspect: 0.07 }, stemRadius: 0.022, color: G(100, 0.55, 0.36), tipColor: G(85, 0.5, 0.5), stemColor: G(70, 0.5, 0.42), count: 30 },
  'Wheat': { ...F0, kind: 'cereal', heightMin: 0.8, heightMax: 1.0, stems: 9, clumpRadius: 0.06, lean: 0.12, nod: 0.5, earLen: 0.09, earWidth: 0.014, awns: 8, awnLen: 0.06, ripe: 1, bladeLen: 0.3, bladeWidth: 0.012, stemRadius: 0.0016, color: G(52, 0.6, 0.55), tipColor: G(48, 0.6, 0.62), earColor: G(44, 0.7, 0.58), count: 120, patchRadius: 1.6, clump: 0.1, variants: 4 },
  'Wheat (green)': { ...F0, kind: 'cereal', heightMin: 0.7, heightMax: 0.9, stems: 9, clumpRadius: 0.06, lean: 0.1, nod: 0.2, earLen: 0.08, earWidth: 0.012, awns: 8, awnLen: 0.05, ripe: 0.1, bladeLen: 0.32, bladeWidth: 0.013, stemRadius: 0.0016, color: G(100, 0.55, 0.36), tipColor: G(92, 0.55, 0.45), earColor: G(85, 0.5, 0.5), count: 120, patchRadius: 1.6, clump: 0.1, variants: 4 },
  'Barley': { ...F0, kind: 'cereal', heightMin: 0.7, heightMax: 0.9, stems: 9, clumpRadius: 0.06, lean: 0.14, nod: 1.3, earLen: 0.08, earWidth: 0.013, awns: 14, awnLen: 0.13, ripe: 1, bladeLen: 0.28, bladeWidth: 0.011, stemRadius: 0.0015, color: G(50, 0.55, 0.58), tipColor: G(48, 0.55, 0.66), earColor: G(46, 0.6, 0.64), count: 120, patchRadius: 1.6, clump: 0.1, variants: 4 },
  'Rice': { ...F0, kind: 'cereal', heightMin: 0.6, heightMax: 0.8, stems: 12, clumpRadius: 0.05, lean: 0.2, nod: 2.2, panicle: true, earLen: 0.2, earWidth: 0.012, ripe: 0.6, bladeLen: 0.45, bladeWidth: 0.011, stemRadius: 0.0015, color: G(95, 0.6, 0.4), tipColor: G(80, 0.6, 0.5), earColor: G(50, 0.7, 0.58), ...ROWS, count: 80 },
  'Potato plant': { ...CLUMP, heightMin: 0.4, heightMax: 0.55, blades: 9, petiole: 0.5, elMin: 40, elMax: 78, bladeLen: 0.28, bladeTilt: 0.35, leaf: { ...LEAF_SHAPES.ovate, compound: 'pinnate', leaflets: 3, leafletLen: 0.42, leafletAngle: 60, petiole: 0.2 }, tubers: 7, tuberMode: 'buried', tuberSize: 0.045, tuberSpread: 0.14, tuberColor: G(38, 0.45, 0.55), ...ROWS, count: 14 },
  'Potato cluster (lifted)': { ...CLUMP, heightMin: 0.08, heightMax: 0.1, blades: 0, tubers: 9, tuberMode: 'only', rigid: true, tuberSize: 0.05, tuberSpread: 0.13, tuberColor: G(36, 0.45, 0.55), count: 6, patchRadius: 0.9 },
  'Potato plant (dug up)': { ...CLUMP, heightMin: 0.4, heightMax: 0.5, blades: 8, petiole: 0.5, elMin: 20, elMax: 70, bladeLen: 0.26, bladeTilt: 0.5, droop: 0.9, leaf: { ...LEAF_SHAPES.ovate, compound: 'pinnate', leaflets: 3, leafletLen: 0.42, leafletAngle: 60, petiole: 0.2 }, tubers: 8, tuberMode: 'lifted', tuberSize: 0.048, tuberSpread: 0.15, tuberColor: G(36, 0.45, 0.55), count: 6 },
  'Carrot': { ...CLUMP, heightMin: 0.3, heightMax: 0.4, blades: 5, petiole: 0.35, elMin: 45, elMax: 85, bladeLen: 0.24, bladeTilt: 0.2, leaf: { ...LEAF_SHAPES.willow, aspect: 0.3, compound: 'bipinnate', leaflets: 4, leafletLen: 0.3, leafletAngle: 55, taper: 0.8 }, root: true, rootShape: 'cone', rootRadius: 0.02, rootLen: 0.17, shoulder: 0.015, rootColor: G(24, 0.95, 0.5), rootTip: G(28, 0.9, 0.55), stemRadius: 0.0025, ...ROWS },
  'Carrot (pulled)': { ...CLUMP, heightMin: 0.3, heightMax: 0.4, blades: 5, petiole: 0.35, elMin: 45, elMax: 85, bladeLen: 0.24, bladeTilt: 0.2, leaf: { ...LEAF_SHAPES.willow, aspect: 0.3, compound: 'bipinnate', leaflets: 4, leafletLen: 0.3, leafletAngle: 55, taper: 0.8 }, root: true, pulled: true, rootShape: 'cone', rootRadius: 0.02, rootLen: 0.17, shoulder: 0, rootColor: G(24, 0.95, 0.5), rootTip: G(28, 0.9, 0.55), stemRadius: 0.0025, count: 6 },
  'Beetroot': { ...CLUMP, heightMin: 0.3, heightMax: 0.4, blades: 8, petiole: 0.45, elMin: 40, elMax: 80, bladeLen: 0.2, bladeTilt: 0.25, ruffle: 0.25, leaf: { ...LEAF_SHAPES.elliptic, aspect: 0.5 }, veinColor: G(345, 0.7, 0.35), stemColor: G(345, 0.7, 0.32), root: true, rootShape: 'globe', rootRadius: 0.045, rootLen: 0.09, shoulder: 0.03, rootColor: G(340, 0.6, 0.22), ...ROWS },
  'Onion': { ...CLUMP, heightMin: 0.4, heightMax: 0.55, blades: 7, petiole: 0.02, elMin: 60, elMax: 86, bladeLen: 0.45, bladeTilt: 0, droop: 0.7, fold: 0.9, leaf: { ...STRAP, aspect: 0.05 }, root: true, rootShape: 'globe', rootRadius: 0.04, rootLen: 0.075, shoulder: 0.04, rootColor: G(32, 0.6, 0.55), rootTip: G(40, 0.3, 0.8), color: G(120, 0.35, 0.38), tipColor: G(100, 0.4, 0.5), ...ROWS },
  'Cabbage': { ...F0, ...ROWS, kind: 'head', heightMin: 0.22, heightMax: 0.3, blades: 12, headSize: 0.9, leafLen: 1, cup: 1, ruffle: 0.2, leaf: { ...ROUND, aspect: 0.95 }, color: G(125, 0.3, 0.38), tipColor: G(115, 0.3, 0.5), headColor: G(95, 0.4, 0.68), count: 12 },
  'Red cabbage': { ...F0, ...ROWS, kind: 'head', heightMin: 0.22, heightMax: 0.3, blades: 12, headSize: 0.9, leafLen: 1, cup: 1, ruffle: 0.2, leaf: { ...ROUND, aspect: 0.95 }, color: G(280, 0.25, 0.3), tipColor: G(200, 0.2, 0.42), headColor: G(300, 0.4, 0.28), count: 12 },
  'Lettuce': { ...F0, ...ROWS, kind: 'head', heightMin: 0.16, heightMax: 0.22, blades: 16, headSize: 0.55, leafLen: 1.1, cup: 0.6, ruffle: 0.9, leaf: { ...ROUND, aspect: 0.85 }, color: G(98, 0.65, 0.45), tipColor: G(88, 0.7, 0.58), headColor: G(80, 0.6, 0.7), count: 14 },
  'Cauliflower': { ...F0, ...ROWS, kind: 'head', heightMin: 0.24, heightMax: 0.32, blades: 12, headSize: 0.75, leafLen: 1.25, cup: 0.5, ruffle: 0.35, curd: true, leaf: { ...LEAF_SHAPES.elliptic, aspect: 0.5 }, color: G(125, 0.35, 0.36), tipColor: G(115, 0.35, 0.48), headColor: G(50, 0.25, 0.9), count: 12 },
  'Pumpkin': { ...F0, kind: 'vinecrop', heightMin: 0.3, heightMax: 0.45, vines: 3, vineLen: 1.6, wander: 0.5, blades: 7, bladeLen: 0.3, ruffle: 0.3, fruits: 1, fruitSize: 0.2, fruitSquash: 0.75, ribs: 10, leaf: { ...LEAF_SHAPES.sassafras, form: 'ivy', aspect: 1.1, lobeDepth: 0.3, base: 0, margin: 'entire' }, stemRadius: 0.012, color: G(112, 0.5, 0.3), tipColor: G(105, 0.5, 0.4), stemColor: G(95, 0.45, 0.38), fruitColor: G(26, 0.95, 0.5), fruitColor2: G(20, 0.9, 0.4), count: 3, patchRadius: 2, variants: 3 },
  'Watermelon': { ...F0, kind: 'vinecrop', heightMin: 0.2, heightMax: 0.3, vines: 3, vineLen: 1.5, wander: 0.6, blades: 8, bladeLen: 0.2, ruffle: 0.4, fruits: 1, fruitSize: 0.16, fruitSquash: 1, fruitLen: 1.35, stripes: 9, leaf: { ...LEAF_SHAPES.oak, aspect: 0.8, lobes: 7, lobeDepth: 0.5 }, stemRadius: 0.008, color: G(115, 0.45, 0.32), tipColor: G(108, 0.45, 0.42), stemColor: G(100, 0.4, 0.4), fruitColor: G(125, 0.6, 0.22), fruitColor2: G(105, 0.55, 0.45), count: 3, patchRadius: 2, variants: 3 },
  'Tomato': { ...F0, kind: 'bushcrop', heightMin: 0.9, heightMax: 1.3, levels: 3, branches: 3, sag: 0.5, bladeLen: 0.28, droop: 0.7, stake: true, fruits: 12, fruitSize: 0.065, ripe: 0.65, leaf: { ...LEAF_SHAPES.beech, compound: 'pinnate', leaflets: 3, leafletLen: 0.4, leafletAngle: 60 }, stemRadius: 0.012, color: G(112, 0.5, 0.28), tipColor: G(105, 0.5, 0.38), stemColor: G(95, 0.45, 0.36), fruitColor: G(4, 0.85, 0.45), unripeColor: G(85, 0.6, 0.45), ...ROWS, count: 10 },
  'Chili pepper': { ...F0, kind: 'bushcrop', heightMin: 0.5, heightMax: 0.7, levels: 3, branches: 3, sag: 0.2, bladeLen: 0.12, droop: 0.5, fruits: 14, fruitSize: 0.022, fruitLen: 3.2, fruitPoint: true, ripe: 0.7, leaf: LEAF_SHAPES.elliptic, stemRadius: 0.008, color: G(118, 0.55, 0.26), tipColor: G(110, 0.55, 0.36), stemColor: G(100, 0.45, 0.34), fruitColor: G(2, 0.9, 0.45), unripeColor: G(100, 0.65, 0.35), ...ROWS, count: 12 },
  'Aubergine': { ...F0, kind: 'bushcrop', heightMin: 0.6, heightMax: 0.8, levels: 3, branches: 2, sag: 0.3, bladeLen: 0.2, droop: 0.6, fruits: 5, fruitSize: 0.07, fruitLen: 1.9, fruitPoint: true, ripe: 1, leaf: { ...LEAF_SHAPES.ovate, aspect: 0.7 }, stemRadius: 0.01, color: G(125, 0.35, 0.3), tipColor: G(115, 0.35, 0.4), stemColor: G(280, 0.2, 0.3), fruitColor: G(285, 0.5, 0.16), ...ROWS, count: 10 },
  'Cotton': { ...F0, kind: 'bushcrop', heightMin: 0.8, heightMax: 1.1, levels: 3, branches: 3, sag: 0.2, bladeLen: 0.14, droop: 0.5, fruits: 16, fruitSize: 0.05, fluffy: true, ripe: 1, leaf: { ...LEAF_SHAPES.sassafras, aspect: 0.9 }, stemRadius: 0.008, color: G(105, 0.4, 0.32), tipColor: G(60, 0.4, 0.4), stemColor: G(30, 0.4, 0.3), fruitColor: G(50, 0.1, 0.95), ...ROWS, count: 14 },
  'Strawberry': { ...CLUMP, heightMin: 0.16, heightMax: 0.22, blades: 12, petiole: 0.75, elMin: 25, elMax: 80, bladeLen: 0.11, bladeTilt: 0.9, droop: 0.3, leaf: { ...LEAF_SHAPES.beech, aspect: 0.85, teeth: 9, toothDepth: 0.06, compound: 'trifoliate', petiole: 0.08, spread: 70 }, fruits: 6, fruitSize: 0.03, fruitLen: 1.25, fruitPoint: true, fruitStalk: 0.12, ripe: 0.7, fruitColor: G(355, 0.85, 0.45), unripeColor: G(70, 0.5, 0.7), stemRadius: 0.002, ...ROWS, count: 16 },
  'Rhubarb': { ...CLUMP, heightMin: 0.6, heightMax: 0.8, blades: 9, petiole: 0.7, elMin: 35, elMax: 75, bladeLen: 0.42, bladeTilt: 0.8, ruffle: 0.5, droop: 0.6, rows: 10, leaf: { ...LEAF_SHAPES.linden, aspect: 1, base: 0.6, margin: 'crenate', teeth: 10, toothDepth: 0.05 }, stemColor: G(350, 0.7, 0.42), veinColor: G(350, 0.5, 0.6), stemRadius: 0.012, count: 6 },
};
// v37: what each crop bears (core/produce.js), and more crops from the same plants
{ const C0 = CROP_PRESETS, up = (k, o) => Object.assign(C0[k], o), from = (k, base, o) => { C0[k] = { ...structuredClone(C0[base]), ...o }; };
  const maize = { blades: 13, bladeLen: 0.95, spread: 38, droop: 2.3, ruffle: 0.55, bare: 0.05, brace: true, openEars: 0.3, tears: 0.1, stemRadius: 0.0145, earLen: 0.21, stemColor: G(92, 0.42, 0.36), color: G(112, 0.5, 0.2), tipColor: G(100, 0.5, 0.29), count: 20, tasselColor: G(46, 0.5, 0.6) };
  up('Corn (maize)', maize); up('Corn (dry, autumn)', { ...maize, droop: 3.6, ruffle: 0.9, tears: 0.7, openEars: 0.6, earHang: true, silkDry: 1, color: G(41, 0.42, 0.47), tipColor: G(38, 0.38, 0.6), stemColor: G(42, 0.38, 0.5), lowColor: G(36, 0.3, 0.4), tasselColor: G(35, 0.35, 0.42) });
  up('Sorghum', { droop: 2, ruffle: 0.4 }); up('Sugarcane', { lowColor: G(320, 0.25, 0.35), droop: 2.6, ruffle: 0.25 });
  up('Tomato', { fruitType: 'Tomato', truss: 5, fruits: 6 }); up('Chili pepper', { fruitType: 'Chili', fruitSize: 0.03, fruitLen: 2.8 }); up('Aubergine', { fruitType: 'Aubergine', fruitSize: 0.085 }); up('Strawberry', { fruitType: 'Strawberry', fruitSize: 0.034 });
  up('Pumpkin', { fruitType: 'Pumpkin' }); up('Watermelon', { fruitType: 'Watermelon' }); for (const k of ['Potato plant', 'Potato cluster (lifted)', 'Potato plant (dug up)']) up(k, { fruitType: 'Potato' });
  for (const [k, t] of [['Carrot', 'Carrot'], ['Carrot (pulled)', 'Carrot'], ['Beetroot', 'Beetroot'], ['Onion', 'Onion']]) if (C0[k]) up(k, { fruitType: t });
  from('Cherry tomato', 'Tomato', { fruitType: 'Cherry tomato', fruitSize: 0.029, truss: 9, fruits: 7, heightMin: 1.1, heightMax: 1.5 }); from('Beefsteak tomato', 'Tomato', { fruitType: 'Beefsteak tomato', fruitSize: 0.085, truss: 3, fruits: 5 });
  from('Bell pepper', 'Chili pepper', { fruitType: 'Bell pepper (red)', fruitSize: 0.085, fruitLen: 1, fruits: 6, ripe: 0.55, fruitPoint: false, bladeLen: 0.15 }); from('Bell pepper (yellow)', 'Bell pepper', { fruitType: 'Bell pepper (yellow)' });
  from('Cucumber', 'Pumpkin', { fruitType: 'Cucumber', fruitSize: 0.024, fruitSquash: 1, fruitLen: 3, fruits: 3, bladeLen: 0.17, vineLen: 1.3, stemRadius: 0.006, heightMin: 0.2, heightMax: 0.28, vines: 4, ribs: 0, fruitColor: G(112, 0.46, 0.24), fruitColor2: G(100, 0.4, 0.4) }); from('Courgette', 'Cucumber', { fruitType: 'Courgette', vineLen: 0.55, vines: 5, blades: 4, bladeLen: 0.32, heightMin: 0.35, heightMax: 0.45, fruits: 1 });
  from('Butternut squash', 'Pumpkin', { fruitType: 'Butternut squash', fruitSize: 0.06, fruitSquash: 1, fruitLen: 1.6, ribs: 0, fruits: 2, fruitColor: G(33, 0.55, 0.62), fruitColor2: G(33, 0.5, 0.55) }); from('Cantaloupe', 'Pumpkin', { fruitType: 'Cantaloupe', fruitSize: 0.075, fruitSquash: 1, ribs: 0, fruits: 2, bladeLen: 0.18, heightMin: 0.2, heightMax: 0.3, fruitColor: G(50, 0.35, 0.55), fruitColor2: G(70, 0.3, 0.45) });
  from('Red potato plant (dug up)', 'Potato plant (dug up)', { fruitType: 'Red potato', tuberColor: G(350, 0.4, 0.36), tuberSize: 0.038 }); from('Sweet potato (dug up)', 'Potato plant (dug up)', { fruitType: 'Sweet potato', tuberColor: G(14, 0.45, 0.4), tuberSize: 0.07, tubers: 5, leaf: { ...LEAF_SHAPES.linden, aspect: 0.85, base: 0.8, tip: 0.5, margin: 'entire' }, bladeLen: 0.13, blades: 16 }); from('Peanut plant (dug up)', 'Potato plant (dug up)', { fruitType: 'Peanut', tuberColor: G(38, 0.45, 0.6), tuberSize: 0.018, tubers: 16, tuberSpread: 0.1, heightMin: 0.28, heightMax: 0.36, blades: 14, bladeLen: 0.12 });
  if (C0.Beetroot) { from('Radish', 'Beetroot', { fruitType: 'Radish', rootColor: G(347, 0.76, 0.46), color: G(100, 0.5, 0.32), tipColor: G(95, 0.5, 0.42), stemColor: G(95, 0.45, 0.45), veinColor: null, edgeColor: null, rootRadius: 0.016, rootLen: 0.05, shoulder: 0.014, heightMin: 0.15, heightMax: 0.2, bladeLen: 0.1 }); from('Turnip', 'Beetroot', { fruitType: 'Turnip', rootColor: G(312, 0.36, 0.45), color: G(100, 0.45, 0.33), tipColor: G(95, 0.45, 0.43), stemColor: G(90, 0.4, 0.5), veinColor: null, edgeColor: null, rootRadius: 0.04, rootLen: 0.1, shoulder: 0.03 }); }
  if (C0.Onion) { from('Red onion', 'Onion', { fruitType: 'Red onion' }); from('Garlic', 'Onion', { fruitType: 'Garlic', heightMin: 0.35, heightMax: 0.45 }); }
}
const PADDLE = { ...LEAF_SHAPES.elliptic, aspect: 0.34, tip: 0.15, n1: 3.2 }, HEART = { ...LEAF_SHAPES.linden, aspect: 0.8, base: 0.8, tip: 0.6, margin: 'entire' };
const BAN = { ...F0, kind: 'banana', trunk: 0.45, blades: 9, petiole: 0.35, elMin: 25, elMax: 80, bladeLen: 1.7, droop: 1.1, ruffle: 0.12, tears: 0.3, leaf: PADDLE, stemRadius: 0.11, count: 4, patchRadius: 3, variants: 3, color: G(108, 0.6, 0.32), tipColor: G(95, 0.6, 0.42), veinColor: G(85, 0.55, 0.55), stemColor: G(70, 0.4, 0.38) };
const AROID = { ...CLUMP, rows: 14, stemRadius: 0.012, count: 5, patchRadius: 1.8 };
export const TROPICAL_PRESETS = {
  'Banana plant': { ...BAN, heightMin: 2.6, heightMax: 3.6, bunch: true, fruitColor: G(75, 0.6, 0.45) },
  'Banana (young, no fruit)': { ...BAN, heightMin: 1.4, heightMax: 2, blades: 7, bladeLen: 1.1, tears: 0.1, stemRadius: 0.07 },
  "Traveller's palm": { ...BAN, heightMin: 4, heightMax: 6, trunk: 0.5, ranks: 2, blades: 14, petiole: 1.3, elMin: 12, elMax: 88, bladeLen: 1.7, droop: 0.5, tears: 0.25, stemRadius: 0.16, stemColor: G(35, 0.25, 0.4) },
  'Bird of paradise': { ...BAN, heightMin: 1.1, heightMax: 1.5, trunk: 0, ranks: 2, blades: 10, petiole: 0.75, elMin: 55, elMax: 86, bladeLen: 0.5, droop: 0.35, tears: 0.05, ruffle: 0.05, leaf: { ...PADDLE, aspect: 0.4 }, stemRadius: 0.05, flowers: 3, flowerHeight: 0.85, flowerSize: 0.17, flowerColor: G(30, 0.95, 0.52), flowerColor2: G(235, 0.75, 0.42), color: G(140, 0.35, 0.3), tipColor: G(130, 0.35, 0.4), count: 5, patchRadius: 1.8 },
  'Giant bird of paradise': { ...BAN, heightMin: 3.5, heightMax: 5, trunk: 0.4, ranks: 2, blades: 12, petiole: 1.1, elMin: 30, elMax: 86, bladeLen: 1.5, droop: 0.6, tears: 0.35, stemRadius: 0.1, flowers: 2, flowerHeight: 0.12, flowerSize: 0.3, flowerColor: G(220, 0.15, 0.9), flowerColor2: G(240, 0.4, 0.3), stemColor: G(40, 0.2, 0.35) },
  'Heliconia (lobster claw)': { ...BAN, heightMin: 1.6, heightMax: 2.4, trunk: 0.25, ranks: 2, blades: 8, petiole: 0.6, elMin: 45, elMax: 82, bladeLen: 0.9, droop: 0.6, tears: 0.1, stemRadius: 0.035, flowers: 2, flowerHeight: 0.55, flowerSize: 0.12, bracts: 9, flowerColor: G(355, 0.9, 0.45), flowerColor2: G(50, 0.95, 0.55), count: 5, patchRadius: 2 },
  'Canna lily': { ...BAN, heightMin: 1.2, heightMax: 1.7, trunk: 0.55, blades: 8, petiole: 0.08, elMin: 35, elMax: 70, bladeLen: 0.5, droop: 0.6, tears: 0, leaf: { ...PADDLE, aspect: 0.42, tip: 0.5 }, stemRadius: 0.02, flowers: 1, flowerHeight: 0.25, flowerSize: 0.1, bracts: 6, flowerColor: G(8, 0.9, 0.5), flowerColor2: G(35, 0.95, 0.55), color: G(110, 0.5, 0.3), tipColor: G(20, 0.4, 0.3), count: 9, patchRadius: 1.6 },
  'Monstera': { ...AROID, heightMin: 0.9, heightMax: 1.3, blades: 9, petiole: 0.7, elMin: 30, elMax: 80, bladeLen: 0.5, bladeTilt: 1.0, droop: 0.5, holes: 0.3, leaf: { ...HEART, aspect: 0.9, margin: 'entire', form: 'monstera', cuts: 5, lobeDepth: 0.62 }, veinColor: G(100, 0.45, 0.5), color: G(128, 0.55, 0.22), tipColor: G(120, 0.55, 0.3), stemColor: G(110, 0.45, 0.32) },
  'Elephant ear (colocasia)': { ...AROID, heightMin: 1.2, heightMax: 1.8, blades: 7, petiole: 0.8, elMin: 40, elMax: 82, bladeLen: 0.75, bladeTilt: 1.5, droop: 0.35, ruffle: 0.12, leaf: HEART, veinColor: G(95, 0.4, 0.55), color: G(118, 0.5, 0.3), tipColor: G(110, 0.5, 0.38), stemColor: G(100, 0.4, 0.4), stemRadius: 0.018 },
  'Alocasia (upright)': { ...AROID, heightMin: 0.8, heightMax: 1.2, blades: 6, petiole: 0.75, elMin: 55, elMax: 85, bladeLen: 0.45, bladeTilt: -0.15, droop: 0.15, ruffle: 0.2, leaf: { ...HEART, aspect: 0.55, tip: 0.85, margin: 'crenate', teeth: 7, toothDepth: 0.05 }, veinColor: G(90, 0.25, 0.85), edgeColor: G(90, 0.25, 0.8), color: G(140, 0.4, 0.16), tipColor: G(135, 0.4, 0.22), stemColor: G(100, 0.3, 0.4) },
  'Split-leaf philodendron': { ...AROID, heightMin: 1, heightMax: 1.4, blades: 10, petiole: 0.7, elMin: 25, elMax: 80, bladeLen: 0.6, bladeTilt: 0.9, droop: 0.6, ruffle: 0.25, leaf: { ...HEART, aspect: 0.75, margin: 'entire', form: 'monstera', cuts: 8, lobeDepth: 0.8 }, veinColor: G(100, 0.45, 0.5), color: G(120, 0.55, 0.26), tipColor: G(112, 0.55, 0.36), stemColor: G(105, 0.45, 0.35) },
  'Gunnera (giant rhubarb)': { ...AROID, heightMin: 1.6, heightMax: 2.4, blades: 6, petiole: 0.8, elMin: 35, elMax: 75, bladeLen: 1.2, bladeTilt: 1.1, droop: 0.5, ruffle: 0.5, leaf: { ...LEAF_SHAPES.sassafras, form: 'maple', aspect: 1.15, lobeDepth: 0.3, base: 0, margin: 'entire' }, veinColor: G(80, 0.4, 0.5), stemRadius: 0.03, stemColor: G(20, 0.4, 0.35), count: 3, patchRadius: 2.5 },
  'Caladium (painted leaf)': { ...AROID, heightMin: 0.35, heightMax: 0.5, blades: 10, petiole: 0.75, elMin: 40, elMax: 82, bladeLen: 0.2, bladeTilt: 1.3, droop: 0.3, leaf: HEART, veinColor: G(345, 0.75, 0.5), edgeColor: G(125, 0.55, 0.3), color: G(340, 0.6, 0.7), tipColor: G(350, 0.4, 0.85), stemColor: G(340, 0.3, 0.45), stemRadius: 0.004, hueJitter: 14, count: 9, patchRadius: 1 },
  'Calathea (prayer plant)': { ...AROID, heightMin: 0.4, heightMax: 0.6, blades: 12, petiole: 0.6, elMin: 45, elMax: 85, bladeLen: 0.26, bladeTilt: 0.5, droop: 0.3, ruffle: 0.2, leaf: { ...LEAF_SHAPES.elliptic, aspect: 0.5 }, veinColor: G(100, 0.5, 0.6), edgeColor: G(320, 0.4, 0.28), color: G(130, 0.5, 0.22), tipColor: G(110, 0.5, 0.4), stemColor: G(110, 0.35, 0.35), stemRadius: 0.004, count: 9, patchRadius: 1 },
  'Bromeliad': { ...F0, kind: 'rosette', heightMin: 0.3, heightMax: 0.45, blades: 22, bladeLen: 0.4, elMin: 15, elMax: 80, droop: 1.0, fold: 0.5, leaf: { ...STRAP, aspect: 0.16, tip: 0.6 }, heartColor: G(350, 0.85, 0.5), color: G(115, 0.5, 0.3), tipColor: G(105, 0.5, 0.4), count: 8, patchRadius: 1.2 },
  'Pineapple': { ...F0, kind: 'rosette', heightMin: 0.7, heightMax: 0.9, blades: 28, bladeLen: 0.65, elMin: 15, elMax: 75, droop: 0.8, fold: 0.5, leaf: { ...STRAP, aspect: 0.09, margin: 'spiny', teeth: 12, toothDepth: 0.02 }, color: G(125, 0.3, 0.36), tipColor: G(115, 0.3, 0.46), fruitSize: 0.13, fruitStalk: 0.18, fruitColor: G(42, 0.8, 0.5), stemColor: G(100, 0.3, 0.35), ...ROWS, count: 10 },
  'Ti plant (cordyline)': { ...F0, kind: 'rosette', heightMin: 1.2, heightMax: 1.8, trunk: 0.55, blades: 26, bladeLen: 0.55, elMin: -10, elMax: 80, droop: 0.9, fold: 0.3, leaf: { ...STRAP, aspect: 0.2, tip: 0.6 }, heartColor: G(330, 0.7, 0.45), color: G(335, 0.45, 0.28), tipColor: G(345, 0.5, 0.38), stemColor: G(30, 0.25, 0.35), stemRadius: 0.025, count: 5, patchRadius: 1.6 },
};
for (const k of ['Pineapple']) if (TROPICAL_PRESETS[k]) TROPICAL_PRESETS[k].fruitType = 'Pineapple'; // v37
const LEAFP = { ...F0, kind: 'leaf', variants: 1, count: 1, patchRadius: 0.5, heightMin: 0.3, heightMax: 0.3, tilt: 55, petiole: 0.35, droop: 0.5, fold: 0.18, ruffle: 0.05, holes: 0, tears: 0, hueJitter: 0, scaleMin: 1, scaleMax: 1, color: G(112, 0.55, 0.3), tipColor: G(100, 0.55, 0.4), veinColor: G(90, 0.45, 0.55), stemColor: G(80, 0.4, 0.35) };
const LF = (shape, extra = {}, more = {}) => ({ ...LEAFP, leaf: { ...LEAF_SHAPES[shape], compound: 'none', leaflets: 5, leafletLen: 0.3, leafletAngle: 55, petiole: 0.18, taper: 0.3, ...extra }, ...more });
export const LEAF_PRESETS = {
  'Oak': LF('oak', { form: 'oak', margin: 'entire' }), 'Beech': LF('beech'), 'Birch': LF('birch'), 'Linden (heart)': LF('linden'), 'Willow': LF('willow'), 'Holly': LF('holly', {}, { color: G(135, 0.5, 0.2), tipColor: G(130, 0.5, 0.26) }),
  'Maple (palmate lobes)': LF('sassafras', { form: 'maple', aspect: 1.15, lobeDepth: 0.55, margin: 'entire', base: 0 }),
  'Ash (pinnate)': LF('cherry', { compound: 'pinnate', leaflets: 4, leafletLen: 0.34, leafletAngle: 58 }),
  'Rose (five leaflets)': LF('beech', { aspect: 0.65, compound: 'pinnate', leaflets: 2, leafletLen: 0.42, leafletAngle: 62 }),
  'Walnut (long pinnate)': LF('elliptic', { compound: 'pinnate', leaflets: 8, leafletLen: 0.22, leafletAngle: 65, taper: 0.1 }),
  'Horse chestnut (palmate)': LF('chestnut', { aspect: 0.36, compound: 'palmate', leaflets: 7, spread: 105, petiole: 0.25 }),
  'Clover (trifoliate)': LF('aspen', { aspect: 0.95, tip: 0, margin: 'entire', compound: 'trifoliate', petiole: 0.45, spread: 75 }, { heightMin: 0.08, heightMax: 0.08 }),
  'Mimosa (twice pinnate)': LF('elliptic', { aspect: 0.4, tip: 0.1, compound: 'bipinnate', leaflets: 7, leafletLen: 0.28, leafletAngle: 62, taper: 0.15 }),
  'Fern frond (three times pinnate)': LF('willow', { aspect: 0.4, compound: 'tripinnate', leaflets: 8, leafletLen: 0.3, leafletAngle: 62, taper: 0.9, petiole: 0.12 }, { heightMin: 0.6, heightMax: 0.6, droop: 0.8 }),
  'Monstera': LF('linden', { aspect: 0.9, base: 0.8, tip: 0.5, margin: 'entire', form: 'monstera', cuts: 5, lobeDepth: 0.62 }, { heightMin: 0.5, heightMax: 0.5, holes: 0.22, rows: 30, color: G(128, 0.55, 0.22), tipColor: G(120, 0.55, 0.3) }),
  'Banana paddle': LF('elliptic', { aspect: 0.34, tip: 0.15, n1: 3.2 }, { heightMin: 1.5, heightMax: 1.5, tears: 0.35, droop: 1.1, ruffle: 0.12, rows: 18, petiole: 0.2 }),
  'Elephant ear': LF('linden', { aspect: 0.8, base: 0.8, tip: 0.6, margin: 'entire' }, { heightMin: 0.7, heightMax: 0.7, tilt: 20, droop: 0.4, rows: 16 }),
  'Autumn litter (maple)': LF('sassafras', { form: 'maple', aspect: 1.15, lobeDepth: 0.55, margin: 'entire', base: 0 }, { lying: true, variants: 6, count: 90, patchRadius: 1.5, clump: 0.3, heightMin: 0.07, heightMax: 0.11, hueJitter: 28, tintJitter: 0.25, droop: 0.9, color: G(28, 0.8, 0.45), tipColor: G(45, 0.85, 0.5), veinColor: G(20, 0.6, 0.3), scaleMin: 0.8, scaleMax: 1.2 }),
  'Leaf litter (oak, brown)': LF('oak', { form: 'oak', margin: 'entire' }, { lying: true, variants: 6, count: 110, patchRadius: 1.5, clump: 0.3, heightMin: 0.06, heightMax: 0.1, hueJitter: 12, tintJitter: 0.2, droop: 1.1, color: G(28, 0.5, 0.3), tipColor: G(32, 0.5, 0.4), veinColor: G(25, 0.4, 0.22), scaleMin: 0.8, scaleMax: 1.2 }),
};
