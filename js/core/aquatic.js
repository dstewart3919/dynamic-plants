// Underwater plants & reef life. Like flowers/grass: K variant meshes (vertex colours, one material) scattered as
// instances. Plants sway with the shared wind (read it as current); corals and sponges are rigid (_WIND = 0).
// Reef structure ideas from Coralize (Abela, Liapis & Yannakakis 2015: stony corals, soft corals, sponges).
import { makeRng, v3 } from './rng.js';
import { lerp, MeshB, C, mixc, scalec, tube } from './mesh.js';

const UP = [0, 1, 0], CUR = v3.norm([1, 0, 0.25]); // local "current" direction (instances are yawed)

// ribbon: a strip along a centreline with `cols` columns across (odd → has a midrib); ruffled edges, twist.
function ribbon(M, pts, widths, hint, c0, c1, ph, { cols = 3, ruffle = 0, ruffleFreq = 9, twist = 0, fold = 0, r = 0.75, edge = null } = {}) {
  const n = pts.length, rows = [];
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1), T = v3.norm(v3.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    let side = v3.cross(T, hint); if (v3.len(side) < 1e-4) side = v3.perp(T); side = v3.norm(v3.rot(v3.norm(side), T, twist * s));
    const nrm = v3.norm(v3.cross(side, T)), w = widths[i], row = [];
    const col = mixc(c0, c1, s);
    for (let j = 0; j < cols; j++) {
      const u = cols === 1 ? 0 : (j / (cols - 1)) * 2 - 1;
      const rf = ruffle * w * Math.pow(Math.abs(u), 1.5) * Math.sin(s * ruffleFreq * Math.PI + u * 2.1 + ph * 10);
      const fd = fold * w * (1 - Math.abs(u)) * 0.35;
      const cc = edge && Math.abs(u) > 0.8 ? mixc(col, edge, 0.6) : scalec(col, 1 - 0.12 * (1 - Math.abs(u)) * (fold > 0 ? 1 : 0));
      row.push(M.v(v3.add(v3.add(pts[i], v3.mul(side, u * w)), v3.mul(nrm, rf - fd)), cc, r, Math.min(1, 0.3 + s), ph));
    }
    rows.push(row);
  }
  M.grid(n, cols, (i, j) => rows[i][j]);
}
// buoyant centreline: starts along dir, is lifted toward up (buoyancy) and carried along the current, with a slow wave
function drift(base, dir, len, segs, buoy, current, wave, ph) {
  const pts = [base]; let d = v3.norm(dir), p = base;
  for (let i = 1; i <= segs; i++) {
    const s = i / segs;
    d = v3.norm(v3.add(v3.add(d, v3.mul(UP, buoy / segs * 2)), v3.mul(CUR, current / segs * 2)));
    const w = v3.mul(v3.norm(v3.cross(d, UP).every((x) => Math.abs(x) < 1e-6) ? [1, 0, 0] : v3.cross(d, UP)), Math.sin(s * 6 + ph * 9) * wave * len / segs);
    p = v3.add(v3.add(p, v3.mul(d, len / segs)), w); pts.push(p);
  }
  return pts;
}
const sphere = (M, c, R, col, rings, segs, ph, r = 0.6, squash = 1) => {
  const rows = [];
  for (let i = 0; i <= rings; i++) { const phi = (i / rings) * Math.PI, row = []; for (let j = 0; j <= segs; j++) { const t = (j / segs) * Math.PI * 2; row.push(M.v(v3.add(c, [Math.sin(phi) * Math.cos(t) * R, Math.cos(phi) * R * squash, Math.sin(phi) * Math.sin(t) * R]), scalec(col, 0.8 + 0.3 * (1 - i / rings)), r, 1, ph)); } rows.push(row); }
  M.grid(rings + 1, segs + 1, (i, j) => rows[i][j]);
};

const B = {
  // ---------------- plants ----------------
  kelp(M, P, V, rng, lod, ph) { // giant kelp: buoyant stipes with alternating blades on gas bladders
    const stipes = Math.max(1, Math.round(P.stipes * (lod >= 2 ? 0.5 : 1))), segs = lod >= 2 ? 6 : lod ? 10 : 16;
    const stC = C(P.stemColor, V.hue), bC = C(P.color, V.hue), bT = C(P.tipColor || P.color, V.hue), blC = C(P.bladderColor || P.stemColor, V.hue);
    for (let s = 0; s < stipes; s++) {
      const a = rng() * 6.283, H = V.height * rng.range(0.75, 1.05), base = [Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04];
      const pts = drift(base, v3.norm([Math.cos(a) * 0.15, 1, Math.sin(a) * 0.15]), H, segs, P.buoyancy, P.current * 0.6, P.wave, ph + s);
      tube(M, pts, pts.map((_, i) => P.stemRadius * (1 - 0.5 * i / segs)), lod >= 2 ? 3 : 4, stC, (t) => t, ph);
      const nb = Math.max(2, Math.round(P.blades * (lod >= 2 ? 0.35 : lod ? 0.6 : 1)));
      for (let k = 0; k < nb; k++) {
        const t = 0.12 + 0.86 * (k + rng() * 0.5) / nb, i = Math.min(segs - 1, Math.floor(t * segs)), q = pts[i];
        const sideA = k * 2.4 + rng() * 0.6, out = [Math.cos(sideA), 0, Math.sin(sideA)];
        if (lod < 2 && P.bladders) sphere(M, q, P.stemRadius * 2.4, blC, 3, 5, ph, 0.75, 1.3);
        const L = P.bladeLen * rng.range(0.7, 1.15) * (t > 0.85 ? 1.3 : 1), bs = lod >= 2 ? 3 : lod ? 4 : 6;
        const bp = drift(q, v3.norm(v3.add(v3.mul(out, 0.8), [0, 0.6, 0])), L, bs, P.buoyancy * 0.6, P.current, P.wave * 0.5, ph + k);
        ribbon(M, bp, bp.map((_, j) => P.bladeWidth * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * j / bs)) ** 0.7), out, bC, bT, ph + k * 0.13, { cols: lod ? 2 : 3, ruffle: lod ? 0 : P.ruffle, r: 1 });
      }
    }
  },
  bullKelp(M, P, V, rng, lod, ph) { // single stipe → float bulb → streaming straps
    const segs = lod >= 2 ? 6 : lod ? 9 : 14, H = V.height;
    const pts = drift([0, 0, 0], [0.05, 1, 0], H, segs, P.buoyancy, P.current * 0.4, P.wave, ph);
    tube(M, pts, pts.map((_, i) => P.stemRadius * (0.6 + 0.6 * i / segs)), lod >= 2 ? 3 : 5, C(P.stemColor, V.hue), (t) => t, ph);
    const top = pts[segs]; sphere(M, top, P.bulbSize, C(P.bladderColor, V.hue), lod ? 4 : 6, lod ? 6 : 10, ph, 0.7);
    const n = Math.max(3, Math.round(P.blades * (lod >= 2 ? 0.4 : lod ? 0.7 : 1)));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.283 + rng() * 0.3, out = [Math.cos(a), 0.2, Math.sin(a)], bs = lod >= 2 ? 3 : lod ? 5 : 8;
      const bp = drift(v3.add(top, v3.mul(out, P.bulbSize * 0.8)), v3.norm(v3.add(out, v3.mul(CUR, 1.5))), P.bladeLen * rng.range(0.7, 1.1), bs, -0.2, P.current, P.wave, ph + k);
      ribbon(M, bp, bp.map((_, j) => P.bladeWidth * (0.6 + 0.4 * Math.sin(Math.PI * j / bs))), out, C(P.color, V.hue), C(P.tipColor, V.hue), ph + k * 0.1, { cols: lod ? 2 : 3, ruffle: lod ? 0 : P.ruffle, r: 1 });
    }
  },
  ribbons(M, P, V, rng, lod, ph) { // eelgrass / tape grass / sea lettuce: buoyant ribbons from the base
    const n = Math.max(2, Math.round(P.blades * (lod >= 2 ? 0.35 : lod ? 0.6 : 1))), segs = lod >= 2 ? 3 : lod ? 5 : (P.segs || 8);
    for (let k = 0; k < n; k++) {
      const a = rng() * 6.283, r = Math.sqrt(rng()) * P.clumpRadius, out = [Math.cos(a), 0, Math.sin(a)];
      const L = V.height * rng.range(0.6, 1.05), sp = (P.spread * Math.PI) / 180 * rng.range(0.4, 1);
      const pts = drift([out[0] * r, 0, out[2] * r], [out[0] * Math.sin(sp), Math.cos(sp), out[2] * Math.sin(sp)], L, segs, P.buoyancy, P.current * rng.range(0.6, 1.2), P.wave, ph + k);
      const tip = P.roundTip ? (j) => Math.sqrt(Math.max(0, 1 - Math.pow(j / segs, 6))) : (j) => 1 - Math.pow(j / segs, 1.6);
      ribbon(M, pts, pts.map((_, j) => P.bladeWidth * rng.range(0.85, 1.1) * tip(j) * (P.wideMid ? Math.sin(Math.PI * Math.min(1, 0.15 + 0.85 * j / segs)) ** 0.5 : 1)), out,
        scalec(C(P.color, V.hue), rng.range(0.85, 1.1)), C(P.tipColor || P.color, V.hue), ph + k * 0.07, { cols: lod ? 2 : P.cols || 2, ruffle: lod >= 2 ? 0 : P.ruffle, ruffleFreq: P.ruffleFreq || 9, twist: P.twist * rng.range(0.5, 1.2), r: 1 });
    }
  },
  sword(M, P, V, rng, lod, ph) { // aquarium rosette (Amazon sword): petioles + lanceolate blades with a midrib
    const n = Math.max(3, Math.round(P.blades * (lod >= 2 ? 0.5 : 1))), bs = lod >= 2 ? 3 : lod ? 4 : 7;
    for (let k = 0; k < n; k++) {
      const a = k * 2.39996, age = k / n, out = [Math.cos(a), 0, Math.sin(a)], el = lerp(75, 35, age) * Math.PI / 180;
      const d = v3.norm([out[0] * Math.cos(el), Math.sin(el), out[2] * Math.cos(el)]), pl = V.height * 0.35 * (1 - 0.3 * age);
      const pEnd = v3.add([0, 0, 0], v3.mul(d, pl));
      if (lod < 2) tube(M, [[0, 0, 0], pEnd], [P.stemRadius, P.stemRadius * 0.7], 3, C(P.stemColor, V.hue), (t) => t * 0.5, ph);
      const pts = drift(pEnd, v3.norm(v3.add(d, [0, 0.1, 0])), V.height * 0.65 * (1 - 0.35 * age), bs, -0.25, P.current * 0.3, 0.02, ph + k);
      ribbon(M, pts, pts.map((_, j) => P.bladeWidth * Math.pow(Math.sin(Math.PI * Math.min(1, 0.05 + 0.95 * j / bs)), P.leafRound ?? 0.8)), out, C(P.color, V.hue + age * 6), C(P.tipColor, V.hue), ph + k * 0.1, { cols: lod ? 2 : P.ruffle ? 5 : 3, fold: lod ? 0 : 0.6, ruffle: lod ? 0 : P.ruffle || 0, ruffleFreq: 8, r: 1 });
    }
  },
  whorls(M, P, V, rng, lod, ph) { // hornwort / cabomba: stems with whorls of needles
    const stems = Math.max(1, Math.round(P.stems * (lod >= 2 ? 0.6 : 1))), segs = lod >= 2 ? 6 : 10;
    for (let s = 0; s < stems; s++) {
      const a = rng() * 6.283, H = V.height * rng.range(0.7, 1.05);
      const pts = drift([Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03], v3.norm([Math.cos(a) * 0.25, 1, Math.sin(a) * 0.25]), H, segs, 0.4, P.current * 0.4, P.wave, ph + s);
      tube(M, pts, pts.map(() => P.stemRadius), 3, C(P.stemColor, V.hue), (t) => t, ph);
      const nw = Math.max(3, Math.round(P.whorls * (lod >= 2 ? 0.4 : lod ? 0.7 : 1))), per = lod >= 2 ? 4 : P.needles;
      for (let w = 0; w < nw; w++) {
        const t = 0.1 + 0.9 * w / nw, i = Math.min(segs - 1, Math.floor(t * segs)), q = v3.lerp(pts[i], pts[i + 1], t * segs - i), T = v3.norm(v3.sub(pts[i + 1], pts[i]));
        const L = P.needleLen * (1 - 0.5 * t) * (t > 0.9 ? 0.7 : 1), col = C(P.color, V.hue + t * 8);
        for (let k = 0; k < per; k++) {
          const sd = v3.norm(v3.rot(v3.perp(T), T, (k / per) * 6.283 + w * 0.4)), dd = v3.norm(v3.add(v3.mul(sd, 0.8), v3.mul(T, 0.55)));
          const e = v3.add(q, v3.mul(dd, L)), m = v3.add(v3.lerp(q, e, 0.5), v3.mul(T, L * 0.1)), wv = v3.mul(v3.norm(v3.cross(dd, T)), P.needleWidth);
          const i0 = M.v(v3.sub(q, wv), scalec(col, 0.8), 1, 0.8, ph), i1 = M.v(v3.add(q, wv), scalec(col, 0.8), 1, 0.8, ph), i2 = M.v(m, col, 1, 0.9, ph), i3 = M.v(e, scalec(col, 1.15), 1, 1, ph);
          M.idx.push(i0, i1, i2, i1, i3, i2, i0, i2, i3);
        }
      }
    }
  },
  lily(M, P, V, rng, lod, ph) { // water lily: petioles to floating pads at the surface + a flower
    const n = Math.max(2, Math.round(P.blades * (lod >= 2 ? 0.6 : 1))), D = V.height, ring = P.padSize < 0.03 ? (lod ? 5 : 7) : lod >= 2 ? 8 : lod ? 12 : 20;
    const padC = C(P.color, V.hue), padE = C(P.tipColor, V.hue), stC = C(P.stemColor, V.hue);
    for (let k = 0; k < n; k++) {
      const a = k * 2.39996 + rng() * 0.4, r = P.spreadRadius * Math.sqrt((k + 0.5) / n), c = [Math.cos(a) * r, D, Math.sin(a) * r], R = P.padSize * rng.range(0.7, 1.15);
      const mid = [c[0] * 0.4 + rng.signed() * 0.05, D * 0.5, c[2] * 0.4 + rng.signed() * 0.05];
      if (lod < 2 && !P.noStem) tube(M, [[0, 0, 0], mid, v3.add(c, [0, -0.01, 0])], [P.stemRadius, P.stemRadius, P.stemRadius * 0.8], 3, stC, (t) => t, ph);
      const notch = P.noNotch ? 0 : rng() * 6.283, nw = P.noNotch ? 0 : 0.18, ctr = M.v(v3.add(c, [0, 0.004, 0]), padC, 0.9, 1, ph), rim = [];
      for (let j = 0; j <= ring; j++) { const t = notch + nw + (j / ring) * (6.283 - 2 * nw), rr = R * (1 + 0.03 * Math.sin(t * 7)); rim.push(M.v([c[0] + Math.cos(t) * rr, D + 0.006 * Math.sin(t * 3), c[2] + Math.sin(t) * rr], mixc(padC, padE, 0.6), 0.9, 1, ph)); }
      for (let j = 0; j < ring; j++) M.idx.push(ctr, rim[j + 1], rim[j]);
    }
    if (P.flower && lod < 2) { // a cupped lily flower on the surface
      const c = [0, D + 0.01, 0], np = P.petals || 14, fc = C(P.flowerColor), fb = C(P.flowerBase || P.flowerColor);
      for (let k = 0; k < np; k++) { const L = k < np / 2 ? 1 : 0.75, a = (k / (np / 2)) * 6.283 + (k >= np / 2 ? 0.4 : 0), el = (k < np / 2 ? 35 : 55) * Math.PI / 180, out = [Math.cos(a), 0, Math.sin(a)];
        const d = v3.norm([out[0] * Math.cos(el), Math.sin(el), out[2] * Math.cos(el)]), pts = [c, v3.add(c, v3.mul(d, P.flowerSize * 0.5 * L)), v3.add(c, v3.mul(v3.norm(v3.add(d, [0, 0.25, 0])), P.flowerSize * L))];
        ribbon(M, pts, [P.flowerSize * 0.12, P.flowerSize * 0.2 * L, 0.0005], out, fb, fc, ph, { cols: 3, fold: 0.5, r: 0.66 }); }
      sphere(M, v3.add(c, [0, 0.012, 0]), P.flowerSize * 0.12, C({ h: 50, s: 0.9, l: 0.55 }), 3, 6, ph, 0.66, 0.6);
    }
  },
  anemone(M, P, V, rng, lod, ph) { // column + oral disc + rings of tapered, curling tentacles
    const R = P.columnRadius, H = V.height * 0.35, colC = C(P.stemColor, V.hue), tc = C(P.color, V.hue), tt = C(P.tipColor, V.hue), segs = lod >= 2 ? 6 : 10;
    const col = []; for (let i = 0; i <= 3; i++) col.push([0, H * i / 3, 0]);
    tube(M, col, col.map((_, i) => R * (1 + 0.25 * Math.sin(i))), segs, colC, () => 0.2, ph);
    const rings = lod >= 2 ? 1 : 2, per = Math.max(6, Math.round(P.blades * (lod >= 2 ? 0.4 : lod ? 0.65 : 1)) / rings | 0), ts = lod >= 2 ? 2 : lod ? 3 : 5;
    for (let r = 0; r < rings; r++) for (let k = 0; k < per; k++) {
      const a = (k / per) * 6.283 + r * 0.3, out = [Math.cos(a), 0, Math.sin(a)], base = [out[0] * R * (0.95 - 0.35 * r), H, out[2] * R * (0.95 - 0.35 * r)];
      const L = V.height * 0.75 * (1 - 0.25 * r) * rng.range(0.8, 1.1), pts = [base]; let d = v3.norm([out[0], 1.2 - 0.3 * r, out[2]]), p = base;
      for (let i = 1; i <= ts; i++) { d = v3.norm(v3.rot(d, v3.norm(v3.cross(out, UP)), -(P.curl ?? 0.4) / ts)); d = v3.norm(v3.add(d, v3.mul(CUR, P.current / ts))); p = v3.add(p, v3.mul(d, L / ts)); pts.push(p); }
      tube(M, pts, pts.map((_, i) => P.tentacleRadius * (1 - 0.75 * i / ts)), lod ? 3 : 4, mixc(tc, tt, 0.3), (t) => 0.4 + 0.6 * t, ph + k * 0.05);
      if (lod < 2) sphere(M, p, P.tentacleRadius * 0.6, tt, 2, 4, ph, 1);
    }
  },
  seaFan(M, P, V, rng, lod, ph) { // gorgonian soft coral: planar fractal branching, sways gently
    const yaw = rng() * 6.283, X = [Math.cos(yaw), 0, Math.sin(yaw)], col = C(P.color, V.hue), tip = C(P.tipColor, V.hue);
    const maxD = lod >= 2 ? P.levels - 1 : P.levels;
    const br = (p, ang, len, rad, d) => {
      const n = 3, pts = [p]; let q = p, a = ang;
      for (let i = 1; i <= n; i++) { a += rng.signed() * 0.12; q = v3.add(q, v3.add(v3.mul(X, Math.sin(a) * len / n), [0, Math.cos(a) * len / n, 0])); pts.push(q); }
      tube(M, pts, pts.map((_, i) => rad * (1 - 0.3 * i / n)), lod ? 3 : 4, mixc(col, tip, d / P.levels), () => 0.3 + 0.7 * d / P.levels, ph + d * 0.1);
      if (d >= maxD) return;
      const kids = 2 + (rng() < 0.35 ? 1 : 0);
      for (let k = 0; k < kids; k++) { const t = 0.35 + 0.6 * (k + rng() * 0.6) / kids, i = Math.min(n - 1, Math.floor(t * n)); br(v3.lerp(pts[i], pts[i + 1], t * n - i), a + (k % 2 ? 1 : -1) * rng.range(0.35, 0.7), len * rng.range(0.55, 0.75), rad * 0.72, d + 1); }
    };
    br([0, 0, 0], rng.signed() * 0.1, V.height * 0.35, P.stemRadius, 0);
  },
  // ---------------- rigid reef (corals, sponges) ----------------
  staghorn(M, P, V, rng, lod, ph) {
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), maxD = Math.min(P.levels, lod >= 2 ? 2 : P.levels);
    const br = (p, d, len, rad, depth) => {
      const n = lod ? 2 : 3, pts = [p]; let q = p, dd = d;
      for (let i = 1; i <= n; i++) { dd = v3.norm(v3.add(dd, v3.add(v3.mul(rng.unitVec(), 0.12), [0, 0.08, 0]))); q = v3.add(q, v3.mul(dd, len / n)); pts.push(q); }
      const end = depth >= maxD;
      tube(M, pts, pts.map((_, i) => rad * (1 - (end ? 0.35 : 0.15) * i / n)), lod >= 2 ? 4 : 6, mixc(col, tip, Math.min(1, depth / P.levels + (end ? 0.3 : 0))), () => 0, ph);
      if (end) { sphere(M, q, rad * 0.66, tip, 2, lod >= 2 ? 4 : 6, ph, 0); return; }
      const kids = 2;
      for (let k = 0; k < kids; k++) br(q, v3.norm(v3.add(v3.mul(dd, 0.7), v3.add(v3.mul(rng.unitVec(), 0.6), [0, 0.25, 0]))), len * rng.range(0.7, 0.9), rad * 0.82, depth + 1);
    };
    const n = P.stems; for (let s = 0; s < n; s++) { const a = (s / n) * 6.283 + rng() * 0.5; br([0, 0, 0], v3.norm([Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6]), V.height * 0.3, P.stemRadius, 0); }
  },
  brain(M, P, V, rng, lod, ph) { // hemisphere with meandering grooves
    const R = V.height, rings = lod >= 2 ? 8 : lod ? 14 : 26, segs = lod >= 2 ? 14 : lod ? 24 : 48, k = P.ridges, rows = [];
    const col = C(P.color, V.hue), groove = C(P.tipColor, V.hue), off = rng() * 10;
    for (let i = 0; i <= rings; i++) {
      const phi = (i / rings) * Math.PI * 0.5 * 1.08, row = [];
      for (let j = 0; j <= segs; j++) {
        const t = (j / segs) * 6.283, x = Math.sin(phi) * Math.cos(t), y = Math.cos(phi), z = Math.sin(phi) * Math.sin(t);
        const m = Math.abs(Math.sin(k * (x * 0.8 + z * 0.6) + 2.2 * Math.sin(k * 0.55 * y + off + 1.3 * Math.sin(k * 0.7 * x - off))));
        const gr = lod >= 2 ? 0 : Math.pow(1 - m, 6) * P.grooveDepth;
        const rr = R * (1 - gr) * (P.flatten ? (1 - P.flatten * (1 - y) * 0) : 1);
        row.push(M.v([x * rr * 1.15, Math.max(0, y * rr * (P.squash || 0.75)), z * rr * 1.15], mixc(col, groove, Math.min(1, gr / P.grooveDepth * 1.2)), 0, 0, ph));
      }
      rows.push(row);
    }
    M.grid(rings + 1, segs + 1, (i, j) => rows[i][j]);
  },
  tubeSponge(M, P, V, rng, lod, ph) { // cluster of open, flaring tubes with an inner wall and a rim
    const n = Math.max(1, Math.round(P.stems)), sg = P.ridges ? (lod >= 2 ? 8 : lod ? 24 : 48) : lod >= 2 ? 6 : lod ? 9 : 14, col = C(P.color, V.hue), inner = C(P.tipColor, V.hue);
    for (let s = 0; s < n; s++) {
      const a = (s / n) * 6.283 + rng() * 0.8, lean = rng.range(0.05, 0.35), H = V.height * rng.range(0.55, 1.05), R = P.stemRadius * rng.range(0.75, 1.2);
      const base = [Math.cos(a) * R * 0.9 * (n > 1), 0, Math.sin(a) * R * 0.9 * (n > 1)], top = v3.add(base, [Math.cos(a) * lean * H, H, Math.sin(a) * lean * H]);
      const ring = (c, r, colr) => { const out = []; for (let j = 0; j <= sg; j++) { const t = (j / sg) * 6.283; out.push(M.v([c[0] + Math.cos(t) * r, c[1], c[2] + Math.sin(t) * r], colr, 0, 0, ph)); } return out; };
      const lv = lod >= 2 ? 2 : 4, rows = [];
      for (let i = 0; i <= lv; i++) { const t = i / lv, rr = R * (0.8 + (P.flare ?? 0.35) * t * t) * (1 + 0.06 * Math.sin(t * 9 + s)); if (P.ridges && lod < 2) { const c0 = v3.lerp(base, top, t), out = []; for (let j = 0; j <= sg; j++) { const a2 = (j / sg) * 6.283, rr2 = rr * (1 + P.ridges * (0.5 + 0.5 * Math.cos(a2 * (P.ridgeCount || 12)))); out.push(M.v([c0[0] + Math.cos(a2) * rr2, c0[1], c0[2] + Math.sin(a2) * rr2], scalec(col, (0.7 + 0.3 * t) * (0.85 + 0.25 * Math.cos(a2 * (P.ridgeCount || 12)))), 0, 0, ph)); } rows.push(out); } else rows.push(ring(v3.lerp(base, top, t), rr, scalec(col, 0.75 + 0.3 * t))); }
      const inn = ring(v3.lerp(base, top, 0.55), R * 0.6, scalec(inner, 0.5)), innTop = ring(top, R * 0.85, inner);
      for (let i = 0; i < lv; i++) for (let j = 0; j < sg; j++) { const a0 = rows[i][j], b0 = rows[i][j + 1], c0 = rows[i + 1][j], d0 = rows[i + 1][j + 1]; M.idx.push(a0, b0, c0, b0, d0, c0); }
      const rimO = rows[lv];
      for (let j = 0; j < sg; j++) { M.idx.push(rimO[j], innTop[j], rimO[j + 1], rimO[j + 1], innTop[j], innTop[j + 1]); M.idx.push(innTop[j], inn[j], innTop[j + 1], innTop[j + 1], inn[j], inn[j + 1]); }
    }
  },
  // ---------------- v11 additions: algae & aquarium plants ----------------
  halimeda(M, P, V, rng, lod, ph) { // cactus algae: branching chains of small calcified discs
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), maxD = lod >= 2 ? 1 : 3, ring = lod ? 5 : 8;
    const disc = (c, d, r) => { const sd = v3.norm(v3.rot(v3.perp(d), d, rng() * 6.283)), nrm = v3.norm(v3.cross(sd, d)), ctr = M.v(c, mixc(col, tip, rng() * 0.5), 0.8, 0.8, ph), rim = [];
      for (let j = 0; j <= ring; j++) { const a = (j / ring) * 6.283; rim.push(M.v(v3.add(c, v3.add(v3.mul(sd, Math.cos(a) * r * 1.2), v3.mul(d, Math.sin(a) * r * 0.8 + r * 0.2))), scalec(col, 0.85), 0.8, 0.8, ph)); }
      for (let j = 0; j < ring; j++) M.idx.push(ctr, rim[j], rim[j + 1]); return nrm; };
    const chain = (p, d, n, r, depth) => { let q = p, dd = d;
      for (let i = 0; i < n; i++) { dd = v3.norm(v3.add(dd, v3.add(v3.mul(rng.unitVec(), 0.35), [0, 0.15, 0]))); q = v3.add(q, v3.mul(dd, r * 1.7)); disc(q, dd, r);
        if (depth < maxD && rng() < 0.28) chain(q, v3.norm(v3.add(dd, v3.mul(rng.unitVec(), 0.9))), Math.max(2, n - i - 1), r * 0.92, depth + 1); } };
    for (let s = 0; s < P.stems; s++) chain([0, 0, 0], v3.norm(v3.add([0, 1, 0], v3.mul(rng.unitVec(), 0.5))), Math.round(V.height / (P.discSize * 1.7)), P.discSize, 0);
  },
  padina(M, P, V, rng, lod, ph) { // fan algae: cupped, funnel-like fans with concentric growth bands
    const n = Math.max(1, Math.round(P.blades * (lod >= 2 ? 0.5 : 1))), rr = lod >= 2 ? 3 : lod ? 5 : 8, ss = lod >= 2 ? 6 : lod ? 10 : 16;
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + rng() * 0.6, R = V.height * rng.range(0.6, 1), spread = rng.range(2.2, 3.6), rows = [];
      const fwd = [Math.cos(a), 0, Math.sin(a)], side = [-Math.sin(a), 0, Math.cos(a)], up = 0.75;
      for (let i = 0; i <= rr; i++) { const t = i / rr, row = [];
        for (let j = 0; j <= ss; j++) { const u = (j / ss - 0.5) * spread, curl = P.cup * t * t;
          const pt = v3.add(v3.add(v3.mul(fwd, Math.cos(u) * R * t * (1 - curl * 0.3)), v3.mul(side, Math.sin(u) * R * t)), [0, R * t * up + (1 - Math.cos(u)) * R * t * P.cup * 0.4, 0]);
          const band = 0.5 + 0.5 * Math.sin(t * 22), cc = mixc(C(P.color, V.hue), C(P.tipColor, V.hue), band * 0.6 + t * 0.2);
          row.push(M.v(pt, cc, 0.8, t, ph)); }
        rows.push(row); }
      M.grid(rr + 1, ss + 1, (i, j) => rows[i][j]);
    }
  },
  caulerpa(M, P, V, rng, lod, ph) { // grape algae: creeping runner with upright stalks covered in little spheres
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), n = Math.max(2, Math.round(P.blades * (lod >= 2 ? 0.5 : 1)));
    const run = []; let p = [-0.1, 0.004, 0], a = rng() * 6.283; for (let i = 0; i <= n; i++) { a += rng.signed() * 0.6; p = v3.add(p, [Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04]); run.push(p); }
    tube(M, run, run.map(() => 0.0025), 3, scalec(col, 0.7), () => 0.1, ph);
    for (let i = 1; i <= n; i++) { const b = run[i], H = V.height * rng.range(0.5, 1), top = v3.add(b, [rng.signed() * 0.01, H, rng.signed() * 0.01]);
      tube(M, [b, top], [0.0018, 0.0014], 3, col, (t) => t, ph);
      const g = lod >= 2 ? 3 : lod ? 6 : 12; for (let k = 0; k < g; k++) { const t = 0.3 + 0.7 * k / g, q = v3.add(v3.lerp(b, top, t), v3.mul(rng.unitVec(), 0.006)); sphere(M, q, P.grape * rng.range(0.8, 1.2), mixc(col, tip, rng()), 2, lod ? 4 : 5, ph, 0.8); } }
  },
  sargassum(M, P, V, rng, lod, ph) { // gulfweed: branching stems with small serrated leaves and round floats
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), segs = lod >= 2 ? 5 : 8;
    for (let s = 0; s < P.stems; s++) {
      const a2 = rng() * 6.283, pts = drift([0, 0, 0], v3.norm([Math.cos(a2) * 0.4, 1, Math.sin(a2) * 0.4]), V.height * rng.range(0.7, 1), segs, P.buoyancy, P.current, P.wave, ph + s);
      tube(M, pts, pts.map(() => 0.0018), 3, scalec(col, 0.7), (t) => t, ph);
      const nl = lod >= 2 ? 5 : lod ? 10 : 18;
      for (let k = 0; k < nl; k++) { const t = 0.1 + 0.9 * k / nl, i = Math.min(segs - 1, Math.floor(t * segs)), q = v3.lerp(pts[i], pts[i + 1], t * segs - i), T = v3.norm(v3.sub(pts[i + 1], pts[i]));
        const sd = v3.norm(v3.rot(v3.perp(T), T, k * 2.4)), d = v3.norm(v3.add(v3.mul(sd, 0.85), v3.mul(T, 0.5)));
        if (k % 3 === 2 && lod < 2) sphere(M, v3.add(q, v3.mul(sd, 0.006)), P.floatSize, C(P.floatColor || P.tipColor, V.hue), 2, 5, ph, 0.9);
        else { const L = P.bladeLen * rng.range(0.7, 1.1), lp = [q, v3.add(q, v3.mul(d, L * 0.5)), v3.add(q, v3.mul(d, L))]; ribbon(M, lp, [P.bladeWidth * 0.3, P.bladeWidth, 0.0003], sd, col, tip, ph + k * 0.1, { cols: 2, r: 1 }); } }
    }
  },
  moss(M, P, V, rng, lod, ph) { // java moss: a low mound of fine wiry strands
    const n = Math.max(20, Math.round(P.blades * (lod >= 2 ? 0.25 : lod ? 0.5 : 1))), R = P.spreadRadius, col = C(P.color, V.hue), tip = C(P.tipColor, V.hue);
    for (let k = 0; k < n; k++) {
      const a = rng() * 6.283, r = Math.sqrt(rng()) * R, base = [Math.cos(a) * r, V.height * (1 - (r / R) ** 2) * 0.6 * rng(), Math.sin(a) * r];
      const d = v3.norm(v3.add(rng.unitVec(), [Math.cos(a) * 0.6, 0.9, Math.sin(a) * 0.6])), L = P.bladeLen * rng.range(0.6, 1.2), pts = [base, v3.add(base, v3.add(v3.mul(d, L * 0.5), v3.mul(rng.unitVec(), L * 0.15))), v3.add(base, v3.mul(d, L))];
      ribbon(M, pts, [P.bladeWidth, P.bladeWidth * 0.8, P.bladeWidth * 0.3], rng.unitVec(), scalec(col, rng.range(0.7, 1)), tip, ph + k * 0.01, { cols: 2, r: 1 });
    }
  },
  // ---------------- v11 additions: stony corals ----------------
  table(M, P, V, rng, lod, ph) { // table Acropora: short stalk + broad flat plate with radial branch texture and a scalloped rim
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), H = V.height * 0.45, R = V.height * P.plateRatio;
    tube(M, [[0, 0, 0], [0.02, H * 0.6, 0], [0, H, 0]], [R * 0.14, R * 0.1, R * 0.16], lod ? 6 : 8, scalec(col, 0.7), () => 0, ph);
    const tiers = P.tiers || 1;
    for (let tr = 0; tr < tiers; tr++) {
      const y0 = H + tr * R * 0.12, Rt = R * (1 - tr * 0.3), rr = lod >= 2 ? 4 : lod ? 7 : 12, ss = lod >= 2 ? 16 : lod ? 32 : 64, rows = [], bot = [];
      for (let i = 0; i <= rr; i++) { const t = i / rr, row = [], brow = [];
        for (let j = 0; j <= ss; j++) { const a = (j / ss) * 6.283 + tr, rim = 1 + 0.08 * Math.sin(a * 9 + tr) + 0.04 * Math.sin(a * 23), r2 = Rt * t * rim;
          const ridge = lod >= 2 ? 0 : 0.5 + 0.5 * Math.cos(a * (P.radials || 40)), y = y0 + Rt * 0.08 * (1 - t * t) * 0.5 - Rt * 0.04 * t * t + ridge * Rt * 0.012 * t;
          row.push(M.v([Math.cos(a) * r2, y, Math.sin(a) * r2], mixc(scalec(col, 0.85 + 0.25 * ridge), tip, t ** 3), 0, 0, ph));
          brow.push(M.v([Math.cos(a) * r2 * 0.98, y - Rt * 0.03, Math.sin(a) * r2 * 0.98], scalec(col, 0.55), 0, 0, ph)); }
        rows.push(row); bot.push(brow); }
      M.grid(rr + 1, ss + 1, (i, j) => rows[i][j]); M.grid(rr + 1, ss + 1, (i, j) => bot[i][ss - j]);
    }
  },
  elkhorn(M, P, V, rng, lod, ph) { // elkhorn: broad, flattened, forking antler-like branches reaching out and up
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), maxD = lod >= 2 ? 1 : P.levels;
    const br = (p, d, len, w, depth) => {
      const n = lod ? 3 : 5, pts = [p]; let q = p, dd = d;
      for (let i = 1; i <= n; i++) { dd = v3.norm(v3.add(dd, [0, 0.05, 0])); q = v3.add(q, v3.mul(dd, len / n)); pts.push(q); }
      const sd = v3.norm(v3.cross(d, [0, 1, 0])), nrm = v3.norm(v3.cross(sd, d)), end = depth >= maxD;
      for (const off of [1, -1]) ribbon(M, pts.map((x) => v3.add(x, v3.mul(nrm, off * w * 0.12))), pts.map((_, i) => w * (1 + 0.35 * i / n) * (end ? 1 - 0.5 * (i / n) ** 2 : 1)), nrm, mixc(col, tip, depth / P.levels * 0.6), mixc(col, tip, Math.min(1, depth / P.levels + 0.3)), ph, { cols: 3, r: 0 });
      if (end) return;
      const spread = rng.range(0.35, 0.6);
      for (const sgn of [-1, 1]) br(q, v3.norm(v3.add(v3.mul(dd, Math.cos(spread)), v3.mul(sd, sgn * Math.sin(spread)))), len * rng.range(0.65, 0.85), w * 0.85, depth + 1);
    };
    for (let s = 0; s < P.stems; s++) { const a = (s / P.stems) * 6.283 + rng() * 0.4; br([0, 0, 0], v3.norm([Math.cos(a), 0.55, Math.sin(a)]), V.height * 0.35, P.stemRadius, 0); }
  },
  pillar(M, P, V, rng, lod, ph) { // pillar coral: upright columns with rounded, fuzzy (polyp-speckled) tops
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), n = Math.round(P.stems), sg = lod >= 2 ? 6 : lod ? 8 : 12;
    for (let s = 0; s < n; s++) { const a = rng() * 6.283, r = Math.sqrt(rng()) * P.clumpRadius, base = [Math.cos(a) * r, 0, Math.sin(a) * r], H = V.height * rng.range(0.45, 1), R = P.stemRadius * rng.range(0.8, 1.2);
      const pts = [base, v3.add(base, [rng.signed() * 0.02, H * 0.5, rng.signed() * 0.02]), v3.add(base, [rng.signed() * 0.03, H, rng.signed() * 0.03])];
      tube(M, pts, [R * 1.1, R, R * 0.95], sg, mixc(col, tip, 0.2), () => 0, ph); sphere(M, pts[2], R * 0.95, tip, lod ? 3 : 5, sg, ph, 0); }
  },
  plate(M, P, V, rng, lod, ph) { // lettuce / plate coral: overlapping whorls of thin, ruffled, upturned plates
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), n = Math.max(2, Math.round(P.blades * (lod >= 2 ? 0.5 : 1))), rr = lod >= 2 ? 3 : lod ? 5 : 8, ss = lod >= 2 ? 6 : lod ? 10 : 18;
    for (let k = 0; k < n; k++) { const a0 = k * 2.39996, span = rng.range(1.2, 2.2), y0 = V.height * (k / n) * 0.6, R = V.height * rng.range(0.6, 1) * (1 - 0.3 * k / n), tilt = rng.range(0.25, 0.7), rows = [];
      for (let i = 0; i <= rr; i++) { const t = i / rr, row = [];
        for (let j = 0; j <= ss; j++) { const a = a0 + (j / ss - 0.5) * span, rf = P.ruffle * R * 0.12 * t * t * Math.sin(a * 11 + k);
          row.push(M.v([Math.cos(a) * R * (0.15 + 0.85 * t), y0 + Math.sin(tilt) * R * t + rf, Math.sin(a) * R * (0.15 + 0.85 * t)], mixc(col, tip, t ** 2), 0, 0, ph)); }
        rows.push(row); }
      M.grid(rr + 1, ss + 1, (i, j) => rows[i][j]); }
  },
  mushroom(M, P, V, rng, lod, ph) { // mushroom coral: free-living oval disc with radial septa
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), R = V.height, rr = lod >= 2 ? 4 : lod ? 8 : 14, ss = lod >= 2 ? 16 : lod ? 40 : 96, rows = [], k = P.radials || 48;
    for (let i = 0; i <= rr; i++) { const t = i / rr, row = [];
      for (let j = 0; j <= ss; j++) { const a = (j / ss) * 6.283, sept = lod >= 2 ? 0 : Math.pow(0.5 + 0.5 * Math.cos(a * k), 4), r2 = R * t;
        row.push(M.v([Math.cos(a) * r2 * 1.3, R * 0.28 * (1 - t * t) + sept * R * 0.025 * t, Math.sin(a) * r2 * 0.95], mixc(tip, col, Math.min(1, t * 1.3 + sept * 0.3)), 0, 0, ph)); }
      rows.push(row); }
    M.grid(rr + 1, ss + 1, (i, j) => rows[i][j]);
  },
  bubble(M, P, V, rng, lod, ph) { // bubble coral: a mound packed with grape-like translucent vesicles
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), n = Math.max(8, Math.round(P.blades * (lod >= 2 ? 0.35 : lod ? 0.6 : 1))), R = V.height;
    for (let k = 0; k < n; k++) { const u = (k + 0.5) / n, th = Math.acos(1 - u), phi = k * 2.39996, rr = R * rng.range(0.9, 1.05);
      const c = [Math.sin(th) * Math.cos(phi) * rr * 1.2, Math.cos(th) * rr * 0.8, Math.sin(th) * Math.sin(phi) * rr * 1.2];
      sphere(M, c, R * P.bubbleSize * rng.range(0.75, 1.25), mixc(col, tip, rng() * 0.5), lod ? 3 : 4, lod ? 5 : 8, ph, 0); }
  },
  // ---------------- v11 additions: soft corals ----------------
  leather(M, P, V, rng, lod, ph) { // toadstool leather coral: thick stalk + wavy, polyp-fuzzed cap
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), H = V.height * 0.55, R = V.height * 0.6, rr = lod >= 2 ? 3 : lod ? 5 : 9, ss = lod >= 2 ? 12 : lod ? 24 : 48;
    tube(M, [[0, 0, 0], [0.01, H * 0.6, 0], [0, H, 0]], [R * 0.32, R * 0.26, R * 0.3], lod ? 8 : 12, scalec(col, 0.8), (t) => t * 0.3, ph);
    for (const side of [1, -1]) { const rows = [];
      for (let i = 0; i <= rr; i++) { const t = i / rr, row = [];
        for (let j = 0; j <= ss; j++) { const a = (j / ss) * 6.283, wav = P.ruffle * R * 0.12 * t * t * Math.sin(a * 6 + rng() * 0.2), r2 = R * t;
          row.push(M.v([Math.cos(a) * r2, H + R * 0.12 * (1 - t * t) + wav - (side < 0 ? R * 0.04 : 0), Math.sin(a) * r2], side > 0 ? mixc(col, tip, (0.5 + 0.5 * Math.sin(j * 7.3 + i * 3.1)) * 0.6) : scalec(col, 0.7), 0.5, 0.5 * t, ph)); }
        rows.push(row); }
      M.grid(rr + 1, ss + 1, (i, j) => (side > 0 ? rows[i][j] : rows[i][ss - j])); }
  },
  treeCoral(M, P, V, rng, lod, ph) { // Dendronephthya: translucent branching trunk crowned with clusters of colourful polyp puffs
    const stem = C(P.stemColor, V.hue), col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), maxD = lod >= 2 ? 1 : P.levels;
    const br = (p, d, len, r, depth) => { const q = v3.add(p, v3.mul(d, len)), m = v3.add(v3.lerp(p, q, 0.5), v3.mul(rng.unitVec(), len * 0.08));
      tube(M, [p, m, q], [r, r * 0.85, r * 0.7], lod ? 4 : 6, stem, () => 0.3 + 0.2 * depth, ph);
      if (depth >= maxD) { const n = lod >= 2 ? 2 : lod ? 4 : 7; for (let k = 0; k < n; k++) sphere(M, v3.add(q, v3.mul(rng.unitVec(), len * 0.35)), len * P.puffSize * rng.range(0.7, 1.2), mixc(col, tip, rng()), 2, lod ? 4 : 6, ph, 0.8); return; }
      const kids = 2 + (rng() < 0.5 ? 1 : 0); for (let k = 0; k < kids; k++) br(q, v3.norm(v3.add(v3.mul(d, 0.6), v3.add(v3.mul(rng.unitVec(), 0.7), [0, 0.3, 0]))), len * rng.range(0.6, 0.8), r * 0.7, depth + 1); };
    br([0, 0, 0], [0, 1, 0], V.height * 0.35, P.stemRadius, 0);
  },
  seaWhip(M, P, V, rng, lod, ph) { // sea whips: a few long, thin, unbranched whips from one holdfast
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), segs = lod >= 2 ? 5 : lod ? 8 : 12;
    for (let s = 0; s < P.stems; s++) { const a = rng() * 6.283, pts = drift([0, 0, 0], v3.norm([Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35]), V.height * rng.range(0.6, 1), segs, 0.3, P.current, P.wave, ph + s);
      tube(M, pts, pts.map((_, i) => P.stemRadius * (1 - 0.6 * i / segs)), lod ? 3 : 5, mixc(col, tip, 0.3), (t) => t, ph); }
  },
  seaPen(M, P, V, rng, lod, ph) { // sea pen: a quill — bare stalk below, two rows of polyp leaves above
    const col = C(P.color, V.hue), tip = C(P.tipColor, V.hue), H = V.height, segs = lod >= 2 ? 4 : 8;
    const pts = drift([0, 0, 0], [0, 1, 0], H, segs, 0.1, P.current * 0.3, 0.01, ph); tube(M, pts, pts.map((_, i) => P.stemRadius * (1 - 0.5 * i / segs)), 5, scalec(col, 0.85), (t) => t, ph);
    const nl = lod >= 2 ? 6 : lod ? 10 : 18;
    for (let k = 0; k < nl; k++) { const t = 0.35 + 0.62 * k / nl, i = Math.min(segs - 1, Math.floor(t * segs)), q = v3.lerp(pts[i], pts[i + 1], t * segs - i), L = H * 0.22 * Math.sin(Math.PI * (t - 0.3) / 0.72);
      for (const sgn of [1, -1]) { const d = v3.norm([sgn, 0.55, 0.1]), lp = [q, v3.add(q, v3.mul(d, L * 0.5)), v3.add(q, v3.mul(d, L))]; ribbon(M, lp, [P.bladeWidth * 0.4, P.bladeWidth, P.bladeWidth * 0.6], [0, 0, 1], col, tip, ph + k * 0.05, { cols: 2, ruffle: lod ? 0 : 0.4, ruffleFreq: 5, r: 0.8 }); } }
  },
  zoanthids(M, P, V, rng, lod, ph) { // zoanthid / polyp carpet: dense short polyps with coloured oral discs and tentacle rims
    const n = Math.max(6, Math.round(P.blades * (lod >= 2 ? 0.35 : lod ? 0.6 : 1))), R = P.spreadRadius, col = C(P.stemColor, V.hue), disc = C(P.color, V.hue), rimC = C(P.tipColor, V.hue), sg = lod ? 6 : 9;
    for (let k = 0; k < n; k++) { const a = k * 2.39996, r = R * Math.sqrt((k + 0.5) / n), base = [Math.cos(a) * r, 0, Math.sin(a) * r], H = V.height * rng.range(0.6, 1.1), pr = P.polypRadius * rng.range(0.8, 1.15), top = v3.add(base, [rng.signed() * pr * 0.4, H, rng.signed() * pr * 0.4]);
      tube(M, [base, top], [pr * 0.8, pr], sg, col, (t) => t * 0.3, ph);
      const ctr = M.v(v3.add(top, [0, pr * 0.1, 0]), scalec(disc, 0.7), 0.5, 0.3, ph), rim = [];
      for (let j = 0; j <= sg * 2; j++) { const t = (j / (sg * 2)) * 6.283, tt = j % 2 ? 1.45 : 1.05; rim.push(M.v(v3.add(top, [Math.cos(t) * pr * tt, pr * 0.05, Math.sin(t) * pr * tt]), j % 2 ? rimC : disc, 0.5, 0.3, ph)); }
      for (let j = 0; j < sg * 2; j++) M.idx.push(ctr, rim[j + 1], rim[j]); }
  },
};
const RIGID = new Set(['staghorn', 'brain', 'tubeSponge', 'table', 'elkhorn', 'pillar', 'plate', 'mushroom', 'bubble', 'halimeda']);

export function buildAquatic(P, V, lod = 0) {
  const rng = makeRng(V.seed), M = new MeshB();
  B[P.kind](M, P, V, rng, lod, V.phase);
  const out = M.finish();
  if (RIGID.has(P.kind)) out.wind.fill(0);
  out.stats = { tris: out.index.length / 3 };
  return out;
}
export function makeAquaticVariants(P, K) {
  const rng = makeRng(P.seed * 173 + 11), out = [];
  for (let v = 0; v < K; v++) out.push({ seed: P.seed * 829 + v * 6481, phase: rng(), height: lerp(P.heightMin, P.heightMax, rng()), hue: rng.signed() * (P.hueJitter ?? 8) });
  return out;
}

const AQ = { seed: 4, variants: 4, count: 24, patchRadius: 1.2, clump: 0.6, clumpSize: 6, scaleMin: 0.8, scaleMax: 1.2, tintJitter: 0.1, hueJitter: 8, buoyancy: 0.6, current: 0.25, wave: 0.03, ruffle: 0, twist: 0, stemRadius: 0.006 };
const G = (h, s, l) => ({ h, s, l });
export const AQUATIC_PRESETS = {
  'Giant kelp': { ...AQ, kind: 'kelp', count: 9, patchRadius: 1.6, variants: 3, heightMin: 3.5, heightMax: 6, stipes: 3, blades: 16, bladeLen: 0.55, bladeWidth: 0.07, bladders: true, ruffle: 0.35, buoyancy: 0.9, current: 0.35, wave: 0.05, stemRadius: 0.012, color: G(40, 0.6, 0.32), tipColor: G(48, 0.55, 0.45), stemColor: G(35, 0.55, 0.22), bladderColor: G(42, 0.6, 0.35) },
  'Bull kelp': { ...AQ, kind: 'bullKelp', count: 7, patchRadius: 1.5, variants: 3, heightMin: 2.5, heightMax: 4, blades: 14, bladeLen: 1.4, bladeWidth: 0.05, bulbSize: 0.07, ruffle: 0.25, buoyancy: 1.2, current: 0.6, stemRadius: 0.012, color: G(38, 0.55, 0.3), tipColor: G(45, 0.5, 0.42), stemColor: G(32, 0.5, 0.25), bladderColor: G(36, 0.55, 0.3) },
  'Eelgrass meadow': { ...AQ, kind: 'ribbons', count: 140, patchRadius: 1.6, variants: 5, heightMin: 0.5, heightMax: 0.9, blades: 9, clumpRadius: 0.03, bladeWidth: 0.0045, spread: 15, roundTip: true, buoyancy: 0.5, current: 0.35, wave: 0.02, segs: 8, color: G(110, 0.55, 0.25), tipColor: G(95, 0.5, 0.4) },
  'Tape grass (Vallisneria)': { ...AQ, kind: 'ribbons', count: 60, patchRadius: 1.0, heightMin: 0.4, heightMax: 0.8, blades: 12, clumpRadius: 0.04, bladeWidth: 0.006, spread: 12, roundTip: true, twist: 2.4, buoyancy: 0.7, current: 0.2, color: G(100, 0.55, 0.3), tipColor: G(90, 0.5, 0.42) },
  'Sea lettuce': { ...AQ, kind: 'ribbons', count: 30, patchRadius: 0.9, heightMin: 0.15, heightMax: 0.3, blades: 7, clumpRadius: 0.03, bladeWidth: 0.05, spread: 55, wideMid: true, cols: 5, ruffle: 0.6, ruffleFreq: 6, buoyancy: 0.25, current: 0.15, segs: 6, color: G(105, 0.65, 0.42), tipColor: G(95, 0.7, 0.55) },
  'Red algae': { ...AQ, kind: 'ribbons', count: 40, patchRadius: 0.9, heightMin: 0.15, heightMax: 0.35, blades: 10, clumpRadius: 0.03, bladeWidth: 0.012, spread: 40, cols: 3, ruffle: 0.5, ruffleFreq: 12, twist: 1, buoyancy: 0.35, current: 0.15, segs: 6, color: G(350, 0.55, 0.32), tipColor: G(5, 0.6, 0.45) },
  'Amazon sword': { ...AQ, kind: 'sword', count: 14, patchRadius: 0.8, heightMin: 0.3, heightMax: 0.45, blades: 14, bladeWidth: 0.025, stemRadius: 0.003, current: 0.1, color: G(115, 0.6, 0.3), tipColor: G(100, 0.55, 0.42), stemColor: G(100, 0.4, 0.4) },
  'Hornwort': { ...AQ, kind: 'whorls', count: 14, patchRadius: 0.8, heightMin: 0.4, heightMax: 0.7, stems: 4, whorls: 14, needles: 8, needleLen: 0.03, needleWidth: 0.0012, stemRadius: 0.0018, current: 0.2, wave: 0.02, color: G(105, 0.6, 0.3), stemColor: G(95, 0.4, 0.35) },
  'Water lily': { ...AQ, kind: 'lily', count: 5, patchRadius: 1.6, clump: 0.2, variants: 3, heightMin: 0.7, heightMax: 1.0, blades: 7, spreadRadius: 0.45, padSize: 0.16, stemRadius: 0.004, flower: true, flowerSize: 0.09, petals: 14, current: 0.05, buoyancy: 0, color: G(110, 0.5, 0.25), tipColor: G(15, 0.4, 0.3), stemColor: G(20, 0.35, 0.3), flowerColor: G(330, 0.5, 0.85), flowerBase: G(340, 0.6, 0.65) },
  'Sea anemone': { ...AQ, kind: 'anemone', count: 10, patchRadius: 0.8, heightMin: 0.1, heightMax: 0.18, blades: 40, columnRadius: 0.035, tentacleRadius: 0.004, curl: 0.5, current: 0.15, hueJitter: 25, color: G(320, 0.55, 0.6), tipColor: G(290, 0.7, 0.75), stemColor: G(10, 0.45, 0.4) },
  'Sea fan (gorgonian)': { ...AQ, kind: 'seaFan', count: 6, patchRadius: 1.0, clump: 0.3, variants: 3, heightMin: 0.6, heightMax: 1.0, levels: 5, stemRadius: 0.01, current: 0.1, hueJitter: 20, color: G(285, 0.55, 0.35), tipColor: G(300, 0.6, 0.55) },
  // ---- v11: more plants & algae ----
  'Turtle grass': { ...AQ, kind: 'ribbons', count: 110, patchRadius: 1.5, variants: 5, heightMin: 0.2, heightMax: 0.35, blades: 5, clumpRadius: 0.015, bladeWidth: 0.009, spread: 12, roundTip: true, buoyancy: 0.4, current: 0.25, segs: 6, color: G(95, 0.5, 0.26), tipColor: G(70, 0.35, 0.42) },
  'Java fern': { ...AQ, kind: 'sword', count: 10, patchRadius: 0.7, heightMin: 0.18, heightMax: 0.3, blades: 9, bladeWidth: 0.018, leafRound: 1, ruffle: 0.35, stemRadius: 0.002, current: 0.08, color: G(120, 0.5, 0.2), tipColor: G(110, 0.45, 0.32), stemColor: G(30, 0.3, 0.25) },
  'Anubias': { ...AQ, kind: 'sword', count: 10, patchRadius: 0.6, heightMin: 0.1, heightMax: 0.18, blades: 8, bladeWidth: 0.03, leafRound: 0.5, stemRadius: 0.0025, current: 0.05, color: G(125, 0.55, 0.18), tipColor: G(118, 0.5, 0.28), stemColor: G(110, 0.35, 0.3) },
  'Cryptocoryne': { ...AQ, kind: 'sword', count: 14, patchRadius: 0.6, heightMin: 0.12, heightMax: 0.22, blades: 10, bladeWidth: 0.016, ruffle: 0.25, stemRadius: 0.002, current: 0.06, hueJitter: 20, color: G(15, 0.4, 0.3), tipColor: G(60, 0.4, 0.3), stemColor: G(10, 0.35, 0.3) },
  'Java moss': { ...AQ, kind: 'moss', count: 8, patchRadius: 0.6, clump: 0.3, heightMin: 0.05, heightMax: 0.09, blades: 220, spreadRadius: 0.12, bladeLen: 0.03, bladeWidth: 0.0012, current: 0.05, color: G(110, 0.55, 0.22), tipColor: G(95, 0.55, 0.38) },
  'Duckweed': { ...AQ, kind: 'lily', count: 8, patchRadius: 0.9, clump: 0.5, variants: 3, heightMin: 0.6, heightMax: 0.6, blades: 60, spreadRadius: 0.22, padSize: 0.006, noStem: true, noNotch: true, flower: false, current: 0, buoyancy: 0, stemColor: G(95, 0.4, 0.3), color: G(95, 0.65, 0.4), tipColor: G(90, 0.6, 0.45) },
  'Halimeda (cactus algae)': { ...AQ, kind: 'halimeda', count: 12, patchRadius: 0.7, heightMin: 0.1, heightMax: 0.2, stems: 3, discSize: 0.009, color: G(100, 0.5, 0.35), tipColor: G(80, 0.35, 0.65) },
  'Padina (fan algae)': { ...AQ, kind: 'padina', count: 14, patchRadius: 0.7, heightMin: 0.06, heightMax: 0.11, blades: 4, cup: 0.6, current: 0.05, color: G(40, 0.45, 0.5), tipColor: G(45, 0.25, 0.8) },
  'Caulerpa (grape algae)': { ...AQ, kind: 'caulerpa', count: 10, patchRadius: 0.8, heightMin: 0.05, heightMax: 0.1, blades: 8, grape: 0.0035, current: 0.05, color: G(115, 0.55, 0.38), tipColor: G(100, 0.6, 0.5) },
  'Sargassum': { ...AQ, kind: 'sargassum', count: 8, patchRadius: 1.0, heightMin: 0.4, heightMax: 0.8, stems: 4, bladeLen: 0.025, bladeWidth: 0.004, floatSize: 0.003, buoyancy: 0.8, current: 0.3, wave: 0.03, color: G(38, 0.55, 0.32), tipColor: G(45, 0.5, 0.45), floatColor: G(35, 0.5, 0.3) },
  // ---- v11: soft corals ----
  'Leather coral (toadstool)': { ...AQ, kind: 'leather', count: 4, patchRadius: 0.8, variants: 3, heightMin: 0.15, heightMax: 0.28, ruffle: 0.7, current: 0.02, hueJitter: 12, color: G(50, 0.3, 0.6), tipColor: G(40, 0.35, 0.82) },
  'Tree coral (Dendronephthya)': { ...AQ, kind: 'treeCoral', count: 5, patchRadius: 0.8, variants: 3, heightMin: 0.25, heightMax: 0.4, levels: 3, stemRadius: 0.012, puffSize: 0.22, current: 0.05, hueJitter: 40, stemColor: G(340, 0.25, 0.85), color: G(340, 0.75, 0.55), tipColor: G(10, 0.85, 0.6) },
  'Sea whip': { ...AQ, kind: 'seaWhip', count: 8, patchRadius: 0.9, heightMin: 0.5, heightMax: 0.9, stems: 6, stemRadius: 0.004, current: 0.25, wave: 0.02, hueJitter: 25, color: G(28, 0.75, 0.5), tipColor: G(40, 0.8, 0.6) },
  'Sea pen': { ...AQ, kind: 'seaPen', count: 10, patchRadius: 0.9, heightMin: 0.2, heightMax: 0.35, stemRadius: 0.004, bladeWidth: 0.006, current: 0.1, hueJitter: 15, color: G(25, 0.7, 0.6), tipColor: G(40, 0.75, 0.78) },
  'Zoanthid polyps': { ...AQ, kind: 'zoanthids', count: 6, patchRadius: 0.6, clump: 0.4, heightMin: 0.012, heightMax: 0.02, blades: 60, spreadRadius: 0.1, polypRadius: 0.006, current: 0.02, hueJitter: 60, stemColor: G(30, 0.3, 0.35), color: G(140, 0.8, 0.5), tipColor: G(25, 0.9, 0.55) },
  // ---- v11: stony corals & sponges ----
  'Table coral': { ...AQ, kind: 'table', count: 3, patchRadius: 1.2, clump: 0.1, variants: 3, heightMin: 0.35, heightMax: 0.6, plateRatio: 1.4, tiers: 1, radials: 44, color: G(35, 0.35, 0.55), tipColor: G(190, 0.4, 0.75) },
  'Elkhorn coral': { ...AQ, kind: 'elkhorn', count: 3, patchRadius: 1.2, variants: 3, heightMin: 0.6, heightMax: 0.9, stems: 4, levels: 2, stemRadius: 0.05, color: G(32, 0.5, 0.5), tipColor: G(40, 0.35, 0.75) },
  'Pillar coral': { ...AQ, kind: 'pillar', count: 3, patchRadius: 1.0, variants: 3, heightMin: 0.5, heightMax: 1.0, stems: 9, clumpRadius: 0.2, stemRadius: 0.05, color: G(45, 0.35, 0.55), tipColor: G(60, 0.3, 0.78) },
  'Finger coral': { ...AQ, kind: 'staghorn', count: 5, patchRadius: 0.9, variants: 3, heightMin: 0.25, heightMax: 0.4, stems: 9, levels: 1, stemRadius: 0.022, color: G(40, 0.4, 0.55), tipColor: G(260, 0.25, 0.7) },
  'Lettuce coral': { ...AQ, kind: 'plate', count: 4, patchRadius: 0.9, variants: 3, heightMin: 0.2, heightMax: 0.35, blades: 12, ruffle: 0.8, hueJitter: 15, color: G(85, 0.35, 0.45), tipColor: G(70, 0.4, 0.72) },
  'Mushroom coral': { ...AQ, kind: 'mushroom', count: 8, patchRadius: 0.8, clump: 0.3, variants: 3, heightMin: 0.06, heightMax: 0.11, radials: 52, hueJitter: 30, color: G(160, 0.45, 0.5), tipColor: G(320, 0.5, 0.65) },
  'Bubble coral': { ...AQ, kind: 'bubble', count: 4, patchRadius: 0.8, variants: 3, heightMin: 0.12, heightMax: 0.18, blades: 70, bubbleSize: 0.22, hueJitter: 10, color: G(55, 0.35, 0.82), tipColor: G(140, 0.3, 0.8) },
  'Barrel sponge': { ...AQ, kind: 'tubeSponge', count: 2, patchRadius: 1.0, variants: 2, heightMin: 0.6, heightMax: 1.0, stems: 1, stemRadius: 0.28, flare: 0.25, ridges: 0.06, ridgeCount: 14, hueJitter: 10, color: G(15, 0.45, 0.42), tipColor: G(10, 0.4, 0.22) },
  'Vase sponge': { ...AQ, kind: 'tubeSponge', count: 4, patchRadius: 0.9, variants: 3, heightMin: 0.35, heightMax: 0.55, stems: 1, stemRadius: 0.07, flare: 1.4, hueJitter: 40, color: G(195, 0.55, 0.55), tipColor: G(200, 0.5, 0.3) },
  'Staghorn coral': { ...AQ, kind: 'staghorn', count: 6, patchRadius: 1.0, variants: 3, heightMin: 0.5, heightMax: 0.8, stems: 4, levels: 3, stemRadius: 0.03, hueJitter: 10, color: G(30, 0.45, 0.5), tipColor: G(20, 0.4, 0.75) },
  'Brain coral': { ...AQ, kind: 'brain', count: 5, patchRadius: 1.0, clump: 0.2, variants: 3, heightMin: 0.2, heightMax: 0.35, ridges: 12, grooveDepth: 0.13, squash: 0.95, hueJitter: 12, color: G(75, 0.45, 0.45), tipColor: G(30, 0.55, 0.2) },
  'Tube sponge': { ...AQ, kind: 'tubeSponge', count: 6, patchRadius: 0.9, variants: 3, heightMin: 0.35, heightMax: 0.6, stems: 4, stemRadius: 0.05, hueJitter: 30, color: G(275, 0.5, 0.45), tipColor: G(285, 0.5, 0.25) },
};
