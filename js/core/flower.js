// Flowers: a small fractal grows the stems (and decides where leaves and heads go); the flower heads themselves
// are procedural geometry driven by seeded random values (openness, bulb size/shape, petal count, hue).
// Each species is generated as K variant meshes (one material, vertex colours) and scattered as instances,
// so a whole meadow renders with one instanced draw call per variant.
import { makeRng, v3 } from './rng.js';
import { lerp, clamp01, mixc, scalec, C, MeshB, tube } from './mesh.js';
import { dress } from './flowertex.js';

const basis = (a) => { const b1 = v3.perp(a), b2 = v3.cross(a, b1); return [b1, b2]; };

// ---------- stem fractal ----------
function growStems(P, rng, H) {
  const curves = [], heads = [], nodes = [];
  const GOLD = 2.39996;
  const branch = (start, dir, len, rad, depth, stemIdx) => {
    const n = Math.max(3, Math.round(P.stemSegs * Math.max(0.35, len / H)));
    const pts = [start], rads = [rad];
    let d = dir, p = start;
    const bendAxis = v3.norm(v3.cross(d, v3.norm([rng.signed(), 0, rng.signed()])));
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      d = v3.rot(d, bendAxis, ((P.bend * 0.6) / n) * (1 + rng.signed() * 0.6));
      if (P.nod && depth === 0 && t > 0.75) d = v3.norm(v3.lerp(d, [0, -1, 0], P.nod * 0.35));
      d = v3.norm(v3.add(d, [0, (P.upright ?? 0.04), 0]));
      p = v3.add(p, v3.mul(d, len / n));
      pts.push(p); rads.push(rad * (1 - 0.45 * t));
      nodes.push({ pos: p, dir: d, frac: t, depth, stemIdx });
    }
    curves.push({ pts, rads, depth });
    heads.push({ pos: p, dir: v3.norm(v3.lerp(d, [0, -1, 0], P.nod || 0)), scale: Math.pow(P.branchHeadScale ?? 0.8, depth), depth, stemPts: pts });
    if (depth < (P.branchDepth || 0)) {
      const nb = Math.max(1, Math.round(P.branches || 1));
      for (let k = 0; k < nb; k++) {
        const t = lerp(0.45, 0.8, nb === 1 ? 0.6 : k / (nb - 1)), i = Math.max(1, Math.round(t * n));
        const az = (k + depth) * GOLD + rng() * 0.5, out = v3.norm(v3.rot(v3.perp(d), d, az));
        const bd = v3.norm(v3.add(v3.mul(d, Math.cos(((P.branchAngle ?? 30) * Math.PI) / 180)), v3.mul(out, Math.sin(((P.branchAngle ?? 30) * Math.PI) / 180))));
        branch(pts[i], bd, len * (P.branchLen ?? 0.55) * (1 - t * 0.3), rad * 0.7, depth + 1, stemIdx);
      }
    }
  };
  const stems = Math.max(1, Math.round(P.stems || 1));
  for (let s = 0; s < stems; s++) {
    const az = s * GOLD + rng() * 0.4, spread = stems > 1 ? ((P.stemSpread ?? 15) * Math.PI) / 180 * rng.range(0.4, 1) : 0;
    const dir = v3.norm([Math.cos(az) * Math.sin(spread), Math.cos(spread), Math.sin(az) * Math.sin(spread)]);
    const base = stems > 1 ? [Math.cos(az) * 0.006, 0, Math.sin(az) * 0.006] : [0, 0, 0];
    branch(base, dir, H * (stems > 1 ? rng.range(0.75, 1) : 1), P.stemRadius, 0, s);
  }
  return { curves, heads, nodes };
}


// ---------- leaves ----------
function leafBlade(M, base, dir, len, wid, P, col, lod, ph) {
  let side = v3.cross(dir, [0, 1, 0]); if (v3.len(side) < 1e-3) side = v3.perp(dir); side = v3.norm(side);
  const nS = lod >= 2 ? 3 : lod ? 4 : 6, rows = [];
  let c = base, d = dir;
  for (let i = 0; i <= nS; i++) {
    const s = i / nS;
    const w = wid * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + Math.pow(s, 0.65) * 0.94)), 0.85);
    const up = v3.norm(v3.cross(side, d));
    const cc = scalec(col, 0.85 + 0.25 * s), us = lod ? [-1, 0, 1] : [-1, -0.5, 0, 0.5, 1];
    rows.push(us.map((u) => M.v(v3.add(v3.add(c, v3.mul(side, u * w)), v3.mul(up, (P.leafFold ?? 0.3) * w * 0.35 * (1 - Math.abs(u) ** 1.4))), cc, 1, 0.6 + 0.4 * s, ph)));
    d = v3.norm(v3.rot(d, side, -((P.leafDroop ?? 0.4) * 1.2) / nS));
    c = v3.add(c, v3.mul(d, len / nS));
  }
  M.k = 1; M.grid(nS + 1, rows[0].length, (i, j) => rows[i][j]);
}

function placeLeaves(M, P, rng, stems, H, lod, ph) {
  const col = C(P.leafColor), arr = P.leafArr || 'alternate', n = Math.max(0, Math.round(P.leafCount || 0));
  if (!n) return;
  const blade = (base, dir, sc) => leafBlade(M, base, dir, P.leafLen * sc * rng.range(0.85, 1.15), P.leafWid * sc * rng.range(0.85, 1.15), P, scalec(col, rng.range(0.9, 1.1)), lod, ph);
  if (arr === 'basal') {
    for (let k = 0; k < n; k++) {
      const az = k * 2.39996 + rng() * 0.3, pitch = (lerp(P.leafPitchMin ?? 25, P.leafPitchMax ?? 55, rng()) * Math.PI) / 180;
      const out = [Math.cos(az), 0, Math.sin(az)];
      blade(v3.add([0, 0.003, 0], v3.mul(out, P.stemRadius * 2)), v3.norm([out[0] * Math.cos(pitch), Math.sin(pitch), out[2] * Math.cos(pitch)]), 1);
    }
    return;
  }
  const main = stems.nodes.filter((nd) => nd.depth === 0 && nd.frac > (P.leafZone?.[0] ?? 0.08) && nd.frac < (P.leafZone?.[1] ?? 0.7));
  if (!main.length) return;
  const per = arr === 'opposite' ? 2 : arr === 'whorl' ? 3 : 1;
  const ang = ((P.leafAngle ?? 50) * Math.PI) / 180;
  for (let k = 0; k < n; k++) {
    const nd = main[Math.min(main.length - 1, Math.floor(((k + 0.5) / n) * main.length))];
    const az0 = arr === 'alternate' ? k * 2.39996 : arr === 'opposite' ? k * (Math.PI / 2) : k * 0.7;
    for (let q = 0; q < per; q++) {
      const az = az0 + (q * Math.PI * 2) / per;
      const out = v3.norm(v3.rot(v3.perp(nd.dir), nd.dir, az));
      blade(nd.pos, v3.norm(v3.add(v3.mul(nd.dir, Math.cos(ang)), v3.mul(out, Math.sin(ang)))), 1 - 0.45 * nd.frac);
    }
  }
}

// ---------- flower head ----------
function petalWidth(profile, s) {
  switch (profile) {
    case 'strap': return Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + s * 0.6)), 0.35) * (s > 0.92 ? Math.sqrt(Math.max(0, (1 - s) / 0.08)) : 1);
    case 'pointed': return Math.sin(Math.PI * Math.pow(Math.min(1, 0.04 + s * 0.96), 0.75));
    default: { const m = 0.6; return s > m ? Math.pow(Math.max(0, 1 - ((s - m) / (1 - m)) ** 2.3), 0.5) : 0.16 + 0.84 * Math.pow(Math.sin((Math.PI / 2) * (s / m)), 0.85); } // round: a narrow foot that widens, then a cap
  }
}

function bulbMesh(M, pos, a, r, shape, col, lod, ph, kind = 4) {
  const [b1, b2] = basis(a);
  const hf = { disc: 0.3, dome: 0.65, sphere: 1, cone: 1.4, ovoid: 2.2 }[shape] ?? 0.65;
  const full = shape === 'sphere' || shape === 'ovoid';
  const rings = lod >= 3 ? 2 : lod >= 2 ? 3 : lod ? 4 : 6, segs = lod >= 3 ? 4 : lod >= 2 ? 6 : lod ? 8 : 12, rows = [];
  for (let i = 0; i <= rings; i++) {
    const phi = (i / rings) * (full ? Math.PI : Math.PI / 2), rr = Math.sin(phi) * r, hh = Math.cos(phi) * r * hf * (shape === 'cone' ? 1 - 0.0 : 1);
    const coneR = shape === 'cone' ? r * (i / rings) : rr;
    const row = [];
    for (let j = 0; j <= segs; j++) {
      const t = (j / segs) * Math.PI * 2, dir = v3.add(v3.mul(b1, Math.cos(t)), v3.mul(b2, Math.sin(t)));
      const p = v3.add(v3.add(pos, v3.mul(a, hh + (full ? r * hf * 0.3 : 0))), v3.mul(dir, shape === 'cone' ? coneR : rr));
      row.push(M.v(p, scalec(col, 0.8 + 0.3 * Math.cos(phi)), 0.66, 1, ph));
    }
    rows.push(row);
  }
  M.k = kind; M.grid(rings + 1, segs + 1, (i, j) => rows[i][j]);
}

// low-triangle "puffed" head: one inflated spheroid shaped like the flower's silhouette at this openness
export function puffHead(M, pos, a, sc, V, P, open, ph, cheap = false) {
  const [b1, b2] = basis(a);
  const th = lerp(((P.closedAngle ?? 8) * Math.PI) / 180, ((P.openAngle ?? 80) * Math.PI) / 180, open);
  const bulb = V.bulb * sc, len = P.petalLen * sc * (0.85 + 0.15 * open);
  const R = Math.max(bulb * 1.1, bulb + len * Math.sin(Math.min(th, Math.PI / 2)));
  const Hh = Math.max(bulb * 1.2, bulb + len * Math.max(0.25, Math.cos(Math.min(th, Math.PI * 0.6))));
  const petalC = C(P.petalColor, V.hue), centerC = C(P.centerColor), baseC = C(P.petalBase || P.petalColor, V.hue);
  const rings = cheap ? 2 : 4, segs = cheap ? 5 : 7, rows = [];
  const ctr = v3.add(pos, v3.mul(a, Hh * 0.45)), eye = open > 0.5 && !cheap ? Math.asin(Math.min(0.9, Math.max(0.14, (bulb * 1.05) / R))) : 0; // two close rings at the real edge of the flower's centre, one at the rim
  for (let i = 0; i <= rings; i++) {
    const phi = eye && i < 4 ? [0, eye, Math.min(1.4, eye + 0.14), 1.75][i] : (i / rings) * Math.PI, ca = Math.cos(phi), sa = Math.sin(phi), row = [];
    for (let j = 0; j <= segs; j++) {
      const t = (j / segs) * Math.PI * 2, d = v3.add(v3.mul(b1, Math.cos(t) * sa), v3.mul(b2, Math.sin(t) * sa));
      const p = v3.add(v3.add(ctr, v3.mul(d, R)), v3.mul(a, ca * Hh * 0.55 * (ca > 0 && open > 0.6 ? 0.6 : 1)));
      const col = open > 0.5 && (i === 0 || (i === 1 && eye)) ? centerC : mixc(baseC, petalC, clamp01(sa + 0.2));
      row.push(M.v(p, col, 0.66, 1, ph));
    }
    rows.push(row);
  }
  M.k = 7; M.grid(rings + 1, segs + 1, (i, j) => rows[i][j]);
}

// petals are blunt at the rim: the last row is bowed outward and its corners drawn in, so the edge is round
// rows of a petal lie closer together toward the rim, where its outline turns
const rowAt = (i, n) => 1 - Math.pow(1 - i / n, 1.55);
// a petal is bent round the flower's axis, as it grew in the bud: a point `side` metres to one side of its middle line goes
// round the axis by that much instead of straight out, so neighbours lie on one another and do not cut through
function wrapped(pos, a, rho, tau, mid, inn, side, lift, k = 0.9) {
  const d = v3.sub(mid, pos), h = v3.dot(d, a), r = v3.dot(d, rho), R = Math.max(r, Math.abs(side) * 0.62, 1e-5), an = (side / R) * k, c = Math.cos(an), q = Math.sin(an), out = v3.add(v3.mul(rho, c), v3.mul(tau, q)), flat = side * (1 - k);
  const p = v3.add(v3.add(v3.add(pos, v3.mul(a, h)), v3.mul(rho, r - R)), v3.add(v3.mul(out, R), v3.mul(tau, flat))); return v3.add(p, v3.add(v3.mul(a, v3.dot(inn, a) * lift), v3.mul(out, v3.dot(inn, rho) * lift)));
}
const roundTip = (P, lod) => (lod < 2 && petalWidth(P.petalProfile, 1) > 0.08 ? 0.8 : 0);
// Fermat-spiral head (mattatz/unity-procedural-flower, MIT — re-implemented): petal i sits at r = c·√i on the golden
// angle; petals grow toward the rim, open angle falls toward the centre (inner petals upright, outer splayed),
// and cup/curl increase inward — dahlias, peonies, chrysanthemums, camellias. The first `budFrac` are tight bud petals.
function spiralHead(M, pos, a, sc, V, P, rng, lod, ph, open) {
  const [b1, b2] = basis(a);
  const N = Math.max(6, Math.round(V.petals * (lod >= 1 ? 0.5 : 1))), m = Math.round(N * (P.budFrac ?? 0.12));
  const bulb = V.bulb * sc, Rmax = bulb * (P.spiralSpread ?? 1.2), c = Rmax / Math.sqrt(N);
  const petalC = C(P.petalColor, V.hue), baseC = C(P.petalBase || P.petalColor, V.hue), centerC = C(P.centerColor, V.hue);
  const thOut = lerp(((P.closedAngle ?? 8) * Math.PI) / 180, ((P.openAngle ?? 80) * Math.PI) / 180, open), thIn = ((P.innerAngle ?? 6) * Math.PI) / 180;
  const nS = lod ? 3 : 6, cols = lod ? [-1, 1] : N > 50 ? [-1, 0, 1] : [-1, -0.5, 0, 0.5, 1], tip = roundTip(P, lod);
  if ((P.centerDisc ?? 0) > 0) bulbMesh(M, pos, a, bulb * P.centerDisc, 'dome', centerC, lod, ph);
  for (let i = N - 1; i >= 0; i--) { // outer first
    const t = (i + 1) / N, bud = i < m, phi = i * 2.39996323 + rng.signed() * 0.05;
    const rho = v3.add(v3.mul(b1, Math.cos(phi)), v3.mul(b2, Math.sin(phi))), tau = v3.add(v3.mul(b1, -Math.sin(phi)), v3.mul(b2, Math.cos(phi)));
    const sizeK = lerp(P.innerScale ?? 0.45, 1, Math.pow(t, P.scaleCurve ?? 0.7)) * rng.range(0.93, 1.07) * (bud ? 0.7 : 1);
    const len = P.petalLen * sc * sizeK * (0.85 + 0.15 * open), wid = P.petalWid * sc * sizeK;
    const th = bud ? thIn * 0.6 : lerp(thIn, thOut, Math.pow(t, P.angleCurve ?? 0.8));
    const inward = 1 - t, cup = (P.cup ?? 0.3) * (1 + (P.innerCup ?? 1) * inward), curl = (P.curl ?? 0) * (0.4 + 0.6 * open) * (bud ? 0.2 : 1) + (P.innerCurl ?? 0) * inward;
    let p0 = v3.add(v3.add(pos, v3.mul(rho, c * Math.sqrt(i + 1))), v3.mul(a, bulb * (P.dome ?? 0.4) * inward));
    const col0 = mixc(baseC, petalC, Math.pow(t, 0.6)), kb = rng.range(0.92, 1.06), rows = [];
    for (let k = 0; k <= nS; k++) {
      const s = rowAt(k, nS), ths = th + curl * Math.pow(s, 1.5) + (P.belly ?? 0) * (0.5 + 0.5 * inward) * (0.95 - 2.1 * s);
      const ds = v3.add(v3.mul(a, Math.cos(ths)), v3.mul(rho, Math.sin(ths))), inn = v3.cross(ds, tau), w = wid * petalWidth(P.petalProfile, s);
      const cs = scalec(mixc(col0, petalC, clamp01(s * 1.3)), kb * (0.82 + 0.18 * t) * (1 + (P.tipLight ?? 0.1) * s * s * s));
      const bow = k === nS ? tip * w : 0;
      rows.push(cols.map((u) => M.v(wrapped(pos, a, rho, tau, v3.add(p0, v3.mul(ds, bow * (1 - u * u))), inn, u * w * (bow ? 0.8 : 1), (0.1 * u * w * s + cup * 0.6 * w * u * u + (P.ruffle ? P.ruffle * w * Math.sin(u * 3 + s * 7 + i) : 0))), cs, 0.66, 1, ph)));
      p0 = v3.add(p0, v3.mul(ds, len * (rowAt(Math.min(nS, k + 1), nS) - s)));
    }
    M.k = 2; M.grid(nS + 1, cols.length, (q, j) => rows[q][j]);
  }
}
function head(M, pos, dir, sc, V, P, rng, lod, ph, floret = false) {
  const a = v3.norm(dir), [b1, b2] = basis(a);
  const open = clamp01(V.openness + rng.signed() * 0.06);
  if (P.puffHeads !== false && (lod >= 2 || (floret && lod >= 1))) { puffHead(M, pos, a, sc, V, P, open, ph, floret); return; }
  if (floret) lod = 2;
  if (P.headMode === 'spiral') { spiralHead(M, pos, a, sc, V, P, rng, lod, ph, open); return; }
  const bulb = V.bulb * sc;
  const petalC = C(P.petalColor, V.hue), baseC = C(P.petalBase || P.petalColor, V.hue), centerC = C(P.centerColor);
  bulbMesh(M, pos, a, bulb, P.bulbShape || 'dome', centerC, lod, ph);
  if (bulb > 0.009 && lod < 2) bulbMesh(M, v3.sub(pos, v3.mul(a, bulb * 0.02)), v3.mul(a, -1), bulb * 0.99, 'disc', C(P.stemColor), lod, ph, 3); // the green back of a broad head
  const layers = Math.max(1, Math.round(P.layers || 1));
  const big = P.petalWid > P.petalLen * 0.3, nS = lod >= 2 ? 2 : lod ? (big ? 5 : 3) : big && V.petals * layers <= 8 ? 8 : 6, cols = lod >= 2 ? [-1, 1] : lod || !big ? [-1, 0, 1] : V.petals * layers <= 8 ? [-1, -0.6, -0.2, 0.2, 0.6, 1] : [-1, -0.5, 0.5, 1], tip = roundTip(P, lod);
  for (let L = 0; L < layers; L++) {
    const nL = Math.max(1, Math.round(V.petals * Math.pow(P.innerRatio ?? 1, L)));
    const thOpen = (((P.openAngle ?? 80) - L * (P.layerStep ?? 12)) * Math.PI) / 180, thClosed = (((P.closedAngle ?? 8) + L * 2) * Math.PI) / 180;
    const th = lerp(thClosed, thOpen, open);
    const len = P.petalLen * sc * (1 - L * 0.12) * (0.85 + 0.15 * open), wid = P.petalWid * sc * (1 - L * 0.08);
    const attach = bulb * (P.attach ?? 0.9) * (1 - L * 0.25);
    const belly = (P.belly ?? 0) * (1 - 0.35 * open); // out first, then in again: a cup with shoulders
    const curl = (P.curl ?? 0) * (layers > 1 ? 1 - L / layers : 1) * (0.4 + 0.6 * open);
    for (let k = 0; k < nL; k++) {
      const phi = ((k + (L % 2) * 0.5) / nL) * Math.PI * 2 + (P.spiral ? L * 0.7 : 0) + rng.signed() * (P.azJitter ?? 0.08);
      const rho = v3.add(v3.mul(b1, Math.cos(phi)), v3.mul(b2, Math.sin(phi))), tau = v3.add(v3.mul(b1, -Math.sin(phi)), v3.mul(b2, Math.cos(phi)));
      let c = v3.add(v3.add(pos, v3.mul(a, bulb * (P.attachH ?? 0.25))), v3.mul(rho, attach));
      const kb = rng.range(0.93, 1.07), rows = [];
      for (let i = 0; i <= nS; i++) {
        const s = rowAt(i, nS), ths = th + curl * Math.pow(s, 1.5) + belly * (0.95 - 2.1 * s) + rng.signed() * (big ? 0.008 : 0.02);
        const ds = v3.add(v3.mul(a, Math.cos(ths)), v3.mul(rho, Math.sin(ths)));
        const inn = v3.cross(ds, tau);
        const w = wid * petalWidth(P.petalProfile, s);
        const cs = scalec(mixc(baseC, petalC, clamp01(s * 1.6)), kb * (1 + (P.tipLight ?? 0.1) * s * s * s));
        const bow = i === nS ? tip * w : 0, tile = nL > 2 ? 0.12 * s : 0; // tile: one edge over the next petal, the other under the last, so petals lie on each other instead of cutting through
        rows.push(cols.map((t) => M.v(wrapped(pos, a, rho, tau, v3.add(c, v3.mul(ds, bow * (1 - t * t))), inn, t * w * (bow ? 0.8 : 1), (tile * t * w + (P.cup ?? 0.2) * (big ? 0.5 : 1) * w * t * t + (P.ruffle ? P.ruffle * w * Math.sin(t * 3 + s * 7 + k) : 0))), cs, 0.66, 1, ph)));
        c = v3.add(c, v3.mul(ds, len * (rowAt(Math.min(nS, i + 1), nS) - s)));
      }
      M.k = 2; M.grid(nS + 1, cols.length, (i, j) => rows[i][j]);
    }
  }
  if ((P.stamens || P.pistil) && lod < 2) { // stamens: filaments + anthers; pistil: central style + stigma
    const stC = C(P.stamenColor || { h: 60, s: 0.3, l: 0.7 }), anC = C(P.antherColor || { h: 40, s: 0.9, l: 0.45 });
    const base = v3.add(pos, v3.mul(a, bulb * 0.4)), n = lod ? Math.ceil((P.stamens || 0) / 2) : P.stamens || 0;
    if (P.pistil) { const L = P.pistilLen * sc, tip = v3.add(base, v3.mul(a, L)); tube(M, [base, v3.add(base, v3.mul(v3.norm(v3.add(a, v3.mul(b1, 0.08))), L * 0.5)), tip], [P.pistilRadius ?? 0.0012, (P.pistilRadius ?? 0.0012) * 0.9, (P.pistilRadius ?? 0.0012) * 0.7], 3, C(P.pistilColor || P.stamenColor || { h: 80, s: 0.4, l: 0.6 }), () => 1, ph);
      bulbMesh(M, tip, a, (P.pistilRadius ?? 0.0012) * 1.8, 'sphere', C(P.stigmaColor || P.antherColor || { h: 0, s: 0.7, l: 0.45 }), 2, ph, 6); }
    const from = P.stamensOnPistil && P.pistil ? v3.add(base, v3.mul(a, P.pistilLen * sc * 0.7)) : base;
    for (let k = 0; k < n; k++) {
      const phi = k * 2.39996, rho = v3.add(v3.mul(b1, Math.cos(phi)), v3.mul(b2, Math.sin(phi))), sp = ((P.stamenSpread ?? 25) * Math.PI / 180) * rng.range(0.6, 1.1);
      const d = v3.norm(v3.add(v3.mul(a, Math.cos(sp)), v3.mul(rho, Math.sin(sp)))), L = (P.stamenLen ?? 0.01) * sc * rng.range(0.8, 1.1), e = v3.add(from, v3.mul(d, L));
      tube(M, [from, v3.add(v3.lerp(from, e, 0.6), v3.mul(rho, L * 0.08)), e], [0.0004, 0.00035, 0.0003], 3, stC, () => 1, ph);
      bulbMesh(M, e, d, (P.antherSize ?? 0.0012), 'ovoid', anC, (P.antherSize ?? 0.0012) < 0.0019 ? 3 : 2, ph, 6);
    }
  }
  if (P.sepals && lod < 2) {
    const n = P.sepals, sc2 = C(P.leafColor), th = lerp(0.25, 2.0, open);
    for (let k = 0; k < n; k++) {
      const phi = (k / n) * Math.PI * 2 + 0.3, rho = v3.add(v3.mul(b1, Math.cos(phi)), v3.mul(b2, Math.sin(phi))), tau = v3.add(v3.mul(b1, -Math.sin(phi)), v3.mul(b2, Math.cos(phi)));
      let c = v3.add(v3.add(pos, v3.mul(rho, bulb * 0.85)), v3.mul(a, -bulb * 0.05)); const rows = [];
      for (let i = 0; i <= 2; i++) {
        const sepL = Math.min(bulb * 1.3, P.petalLen * sc * 0.55), sepW = Math.min(bulb * 0.45, P.petalWid * sc * 0.9);
        const s = i / 2, ds = v3.add(v3.mul(a, Math.cos(th)), v3.mul(rho, Math.sin(th))), w = sepW * petalWidth('pointed', s);
        rows.push([-1, 0, 1].map((t) => M.v(v3.add(v3.add(c, v3.mul(tau, t * w)), v3.mul(a, -0.25 * w * (1 - t * t))), sc2, 0.66, 1, ph)));
        c = v3.add(c, v3.mul(ds, sepL / 2));
      }
      M.k = 1; M.grid(3, 3, (i, j) => rows[i][j]);
    }
  }
}

// heads arranged on the stem: single | raceme (nodding bells) | spike (lavender) | umbel (allium globe)
function placeHeads(M, P, V, rng, stems, lod, ph) {
  const arr = P.arrangement || 'single';
  const flo = Math.max(1, Math.round((P.florets || 1) * (lod >= 2 ? 0.5 : lod ? 0.75 : 1)));
  const stemC = C(P.stemColor);
  for (const h of stems.heads) {
    if (arr === 'single') { head(M, h.pos, h.dir, h.scale, V, P, rng, lod, ph); continue; }
    if (arr === 'umbel') {
      const R = (P.umbelRadius ?? 0.03) * h.scale;
      for (let i = 0; i < flo; i++) { // fibonacci sphere, skip the bottom cap
        const y = 1 - (i / (flo - 1 || 1)) * 1.75, r = Math.sqrt(Math.max(0, 1 - y * y)), th = i * 2.39996;
        const d = v3.norm([Math.cos(th) * r, y, Math.sin(th) * r]);
        const tip = v3.add(h.pos, v3.mul(d, R));
        if (lod < 2) tube(M, [h.pos, tip], [P.stemRadius * 0.25, P.stemRadius * 0.15], 3, stemC, () => 1, ph);
        head(M, tip, d, h.scale * 0.5, V, P, rng, lod, ph, true);
      }
      continue;
    }
    const pts = h.stemPts, n = pts.length, from = Math.floor(n * (1 - (P.spikeFrac ?? 0.35)));
    for (let i = 0; i < flo; i++) {
      const t = from + ((n - 1 - from) * i) / Math.max(1, flo - 1), i0 = Math.floor(t), i1 = Math.min(n - 1, i0 + 1);
      const p = v3.lerp(pts[i0], pts[i1], t - i0), axis = v3.norm(v3.sub(pts[i1], pts[Math.max(0, i0 - 1)]));
      const az = arr === 'raceme' ? 0.6 + rng.signed() * 0.6 : i * 2.39996;
      const out = v3.norm(v3.rot(v3.perp(axis), axis, az));
      if (arr === 'raceme') {
        const tip = v3.add(v3.add(p, v3.mul(out, P.pedicel ?? 0.012)), [0, -(P.pedicel ?? 0.012) * 0.3, 0]);
        if (lod < 2) tube(M, [p, tip], [P.stemRadius * 0.4, P.stemRadius * 0.3], 3, stemC, () => 1, ph);
        head(M, tip, v3.norm([out[0] * 0.25, -1, out[2] * 0.25]), h.scale * lerp(0.75, 1, i / flo), V, P, rng, lod, ph);
      } else {
        const d = v3.norm(v3.add(v3.mul(axis, 0.75), v3.mul(out, 0.65)));
        head(M, v3.add(p, v3.mul(out, P.stemRadius * 1.2)), d, h.scale * lerp(1, 0.65, i / flo), V, P, rng, lod, ph, true);
      }
    }
    if (arr === 'spike') head(M, pts[n - 1], h.dir, h.scale * 0.7, V, P, rng, lod, ph, true);
  }
}

/** One variant mesh. V = per-variant random values (height, openness, bulb, petals, hue). */
export function buildFlower(P, V, lod = 0) {
  const rng = makeRng(V.seed);
  const M = new MeshB(), ph = V.phase; M.k = 0;
  const stems = growStems(P, rng, V.height);
  const segs = lod >= 2 ? 3 : lod ? 4 : 7, stemC = C(P.stemColor);
  for (const cv of stems.curves) tube(M, cv.pts, cv.rads, segs, stemC, (s) => (cv.depth ? 0.5 + 0.5 * s : s), ph);
  placeLeaves(M, P, rng, stems, V.height, lod, ph);
  placeHeads(M, P, V, rng, stems, lod, ph);
  const out = dress(M.finish());
  out.stats = { heads: stems.heads.length, tris: out.index.length / 3 };
  return out;
}

/** K variant parameter sets: openness is spread evenly from openMin to openMax so every patch shows buds to full blooms. */
export function makeVariants(P, K) {
  const rng = makeRng(P.seed * 131 + 7), out = [];
  for (let v = 0; v < K; v++) {
    const t = K > 1 ? v / (K - 1) : 0.5;
    out.push({
      seed: P.seed * 977 + v * 7919,
      phase: rng(),
      height: lerp(P.heightMin, P.heightMax, rng()),
      openness: clamp01(lerp(P.openMin, P.openMax, t) + rng.signed() * 0.05),
      bulb: lerp(P.bulbMin, P.bulbMax, rng()),
      petals: Math.max(1, Math.round(P.petals + rng.signed() * (P.petalJitter || 0))),
      hue: rng.signed() * (P.hueJitter || 0),
    });
  }
  return out;
}

/** Scatter instances: clumped placement, random yaw/scale/tint. Returns [{variant, x, z, yaw, scale, tint:[r,g,b]}]. */
export function scatter(P, K) {
  const rng = makeRng(P.seed * 17 + 3), R = P.patchRadius, n = Math.max(1, Math.round(P.count));
  const centers = Array.from({ length: Math.max(1, Math.round(n / Math.max(1, P.clumpSize || 8))) }, () => { const a = rng() * 6.283, r = Math.sqrt(rng()) * R * 0.8; return [Math.cos(a) * r, Math.sin(a) * r]; });
  const out = [];
  for (let i = 0; i < n; i++) {
    let x, z;
    if (rng() < (P.clump ?? 0.6)) { const c = centers[Math.floor(rng() * centers.length)], g = () => (rng() + rng() + rng() - 1.5) * R * 0.18; x = c[0] + g(); z = c[1] + g(); }
    else { const a = rng() * 6.283, r = Math.sqrt(rng()) * R; x = Math.cos(a) * r; z = Math.sin(a) * r; }
    const d = rng.signed() * (P.tintJitter ?? 0.12), b = rng.range(0.92, 1.06);
    out.push({ variant: Math.floor(rng() * K), x, z, yaw: rng() * Math.PI * 2, scale: lerp(P.scaleMin ?? 0.85, P.scaleMax ?? 1.15, rng()), tint: [b * (1 + d), b * (1 + d * 0.3), b * (1 - d * 0.6)] });
  }
  return out;
}

const STEM = { h: 105, s: 0.45, l: 0.3 }, LEAF = { h: 108, s: 0.5, l: 0.28 };
const base = { seed: 3, variants: 5, count: 60, patchRadius: 0.8, clump: 0.6, clumpSize: 8, scaleMin: 0.85, scaleMax: 1.15, tintJitter: 0.12, stems: 1, stemSpread: 15, stemSegs: 7, bend: 0.4, nod: 0, upright: 0.04, branchDepth: 0, branches: 1, branchAngle: 30, branchLen: 0.55, branchHeadScale: 0.85, leafArr: 'alternate', leafCount: 4, leafLen: 0.07, leafWid: 0.015, leafDroop: 0.4, leafFold: 0.3, leafAngle: 50, arrangement: 'single', florets: 1, layers: 1, innerRatio: 1, petalJitter: 0, hueJitter: 8, petalProfile: 'round', cup: 0.2, curl: 0, closedAngle: 8, openAngle: 80, layerStep: 12, attach: 0.9, attachH: 0.25, sepals: 0, tipLight: 0.1, stemColor: STEM, leafColor: LEAF };
export const FLOWER_PRESETS = {
  'Daisy': { ...base, skin: { florets: 150, groove: 0.9, grooves: 2, vein: 0.25, crinkle: 0.1, rough: 0.55 }, heightMin: 0.22, heightMax: 0.38, stemRadius: 0.0022, bend: 0.5, branchDepth: 1, branches: 2, leafArr: 'basal', leafCount: 7, leafLen: 0.07, leafWid: 0.012, leafDroop: 0.6, petals: 22, petalJitter: 3, petalLen: 0.026, petalWid: 0.0045, petalProfile: 'strap', cup: 0.05, curl: 0.25, closedAngle: 14, openAngle: 95, openMin: 0.15, openMax: 1, bulbMin: 0.0055, bulbMax: 0.008, bulbShape: 'dome', hueJitter: 0, petalColor: { h: 50, s: 0.2, l: 0.95 }, petalBase: { h: 48, s: 0.5, l: 0.85 }, centerColor: { h: 44, s: 0.95, l: 0.47 } },
  'Sunflower': { ...base, skin: { florets: 620, groove: 0.8, grooves: 3, vein: 0.5, edge: 0.25, crinkle: 0.25 }, count: 18, patchRadius: 1.4, heightMin: 1.2, heightMax: 1.7, stemRadius: 0.011, stemSegs: 10, bend: 0.2, nod: 0.35, leafArr: 'alternate', leafCount: 9, leafLen: 0.19, leafWid: 0.11, leafDroop: 0.9, leafAngle: 60, petals: 26, petalJitter: 3, layers: 2, petalLen: 0.075, petalWid: 0.02, petalProfile: 'pointed', cup: 0.15, curl: 0.25, closedAngle: 22, openAngle: 92, layerStep: 6, openMin: 0.45, openMax: 1, bulbMin: 0.065, bulbMax: 0.095, bulbShape: 'disc', sepals: 14, hueJitter: 4, petalColor: { h: 47, s: 0.95, l: 0.55 }, petalBase: { h: 38, s: 0.95, l: 0.45 }, centerColor: { h: 26, s: 0.65, l: 0.17 } },
  'Tulip': { ...base, belly: 0.62, skin: { veins: 9, vein: 0.35, flame: 0.75, crinkle: 0.15, rough: 0.4, midrib: 0.5 }, stamens: 6, stamenLen: 0.02, stamenSpread: 12, antherSize: 0.002, antherColor: { h: 270, s: 0.3, l: 0.15 }, pistil: true, pistilLen: 0.018, pistilRadius: 0.0018, heightMin: 0.32, heightMax: 0.48, stemRadius: 0.0045, stemSegs: 6, bend: 0.15, leafArr: 'basal', leafCount: 3, leafLen: 0.2, leafWid: 0.024, leafPitchMin: 62, leafPitchMax: 80, leafDroop: 0.3, leafFold: 0.55, petals: 3, layers: 2, petalLen: 0.06, petalWid: 0.028, cup: 0.9, curl: -0.15, closedAngle: 4, openAngle: 42, layerStep: 6, attach: 0.7, attachH: -0.25, openMin: 0.05, openMax: 0.9, bulbMin: 0.007, bulbMax: 0.009, bulbShape: 'sphere', hueJitter: 28, petalColor: { h: 352, s: 0.85, l: 0.5 }, petalBase: { h: 40, s: 0.85, l: 0.55 }, centerColor: { h: 70, s: 0.5, l: 0.3 } },
  'Rose': { ...base, belly: 0.4, skin: { veins: 7, vein: 0.2, edge: 0.5, crinkle: 0.14, rough: 0.72, glossy: true }, heightMin: 0.45, heightMax: 0.7, stemRadius: 0.0045, stemSegs: 8, bend: 0.35, branchDepth: 1, branches: 1, leafArr: 'alternate', leafCount: 6, leafLen: 0.055, leafWid: 0.028, petals: 5, layers: 4, innerRatio: 0.9, petalLen: 0.038, petalWid: 0.026, cup: 0.7, curl: 0.7, closedAngle: 5, openAngle: 82, layerStep: 18, attachH: 0.2, spiral: true, openMin: 0.1, openMax: 0.85, bulbMin: 0.009, bulbMax: 0.011, bulbShape: 'sphere', sepals: 5, hueJitter: 10, petalColor: { h: 350, s: 0.8, l: 0.42 }, petalBase: { h: 345, s: 0.7, l: 0.3 }, centerColor: { h: 345, s: 0.6, l: 0.25 } },
  'Poppy': { ...base, belly: 0.28, skin: { veins: 8, vein: 0.55, crinkle: 1, blotch: 0.9, blotchTo: 0.26, raysC: 10, rough: 0.5 }, stamens: 30, stamenLen: 0.008, stamenSpread: 55, antherSize: 0.0009, stamenColor: { h: 0, s: 0, l: 0.1 }, antherColor: { h: 60, s: 0.3, l: 0.15 }, heightMin: 0.38, heightMax: 0.6, stemRadius: 0.0028, stemSegs: 7, bend: 0.7, branchDepth: 1, branches: 1, leafArr: 'basal', leafCount: 5, leafLen: 0.09, leafWid: 0.022, leafFold: 0.2, petals: 4, petalLen: 0.042, petalWid: 0.048, cup: 0.35, curl: 0.12, ruffle: 0.05, closedAngle: 10, openAngle: 72, openMin: 0.2, openMax: 1, bulbMin: 0.006, bulbMax: 0.009, bulbShape: 'dome', hueJitter: 6, petalColor: { h: 4, s: 0.9, l: 0.48 }, petalBase: { h: 0, s: 0.6, l: 0.1 }, centerColor: { h: 110, s: 0.3, l: 0.25 } },
  'Bluebell': { ...base, skin: { veins: 3, midrib: 0.6, edge: 0.3, glossy: true }, heightMin: 0.24, heightMax: 0.38, stemRadius: 0.0022, stemSegs: 8, bend: 1.1, leafArr: 'basal', leafCount: 5, leafLen: 0.24, leafWid: 0.011, leafPitchMin: 40, leafPitchMax: 70, leafDroop: 0.9, arrangement: 'raceme', florets: 7, spikeFrac: 0.4, pedicel: 0.012, petals: 6, petalLen: 0.016, petalWid: 0.0065, cup: 0.45, curl: 1.6, closedAngle: 8, openAngle: 20, openMin: 0.3, openMax: 1, bulbMin: 0.002, bulbMax: 0.0025, bulbShape: 'sphere', hueJitter: 12, petalColor: { h: 232, s: 0.6, l: 0.56 }, petalBase: { h: 230, s: 0.5, l: 0.42 }, centerColor: { h: 60, s: 0.4, l: 0.6 } },
  'Lavender': { ...base, skin: { veins: 3, edge: 0.4, rough: 0.75 }, count: 30, heightMin: 0.35, heightMax: 0.55, stems: 7, stemSpread: 22, stemRadius: 0.0018, stemSegs: 7, bend: 0.25, leafArr: 'opposite', leafCount: 4, leafLen: 0.04, leafWid: 0.004, leafAngle: 40, leafZone: [0.02, 0.35], leafColor: { h: 120, s: 0.2, l: 0.38 }, arrangement: 'spike', florets: 14, spikeFrac: 0.32, petals: 4, petalLen: 0.004, petalWid: 0.0022, cup: 0.3, closedAngle: 15, openAngle: 70, openMin: 0.2, openMax: 0.9, bulbMin: 0.0022, bulbMax: 0.003, bulbShape: 'ovoid', hueJitter: 10, petalColor: { h: 272, s: 0.5, l: 0.6 }, petalBase: { h: 268, s: 0.45, l: 0.45 }, centerColor: { h: 265, s: 0.4, l: 0.42 } },
  'Coneflower': { ...base, skin: { florets: 210, groove: 1, grooves: 3, vein: 0.4, edge: 0.2 }, heightMin: 0.5, heightMax: 0.8, stemRadius: 0.003, stemSegs: 7, bend: 0.3, branchDepth: 1, branches: 1, leafArr: 'alternate', leafCount: 5, leafLen: 0.08, leafWid: 0.014, petals: 14, petalJitter: 2, petalLen: 0.035, petalWid: 0.007, petalProfile: 'strap', cup: 0.2, curl: 0.55, closedAngle: 30, openAngle: 120, openMin: 0.3, openMax: 1, bulbMin: 0.01, bulbMax: 0.014, bulbShape: 'cone', hueJitter: 10, petalColor: { h: 322, s: 0.55, l: 0.62 }, petalBase: { h: 330, s: 0.6, l: 0.45 }, centerColor: { h: 22, s: 0.75, l: 0.3 } },
  'Lily': { ...base, skin: { veins: 5, vein: 0.3, midrib: 1, spots: 0.95, edge: 0.3, crinkle: 0.2, rough: 0.45, glossy: true }, stamens: 6, stamenLen: 0.06, stamenSpread: 18, antherSize: 0.003, antherColor: { h: 20, s: 0.8, l: 0.3 }, pistil: true, pistilLen: 0.065, pistilRadius: 0.0012, count: 30, heightMin: 0.6, heightMax: 0.95, stemRadius: 0.004, stemSegs: 8, bend: 0.25, nod: 0.25, branchDepth: 1, branches: 2, branchAngle: 25, leafArr: 'alternate', leafCount: 12, leafLen: 0.07, leafWid: 0.008, leafAngle: 35, leafDroop: 0.3, petals: 3, layers: 2, petalLen: 0.09, petalWid: 0.022, petalProfile: 'pointed', cup: 0.35, curl: 1.3, closedAngle: 6, openAngle: 55, layerStep: 4, openMin: 0.05, openMax: 1, bulbMin: 0.004, bulbMax: 0.005, bulbShape: 'sphere', hueJitter: 14, petalColor: { h: 24, s: 0.9, l: 0.55 }, petalBase: { h: 40, s: 0.9, l: 0.55 }, centerColor: { h: 20, s: 0.6, l: 0.25 } },
  'Foxglove': { ...base, skin: { spots: 0.9, veins: 5, pale: 0.3, crinkle: 0.3 }, count: 25, heightMin: 0.8, heightMax: 1.3, stemRadius: 0.005, stemSegs: 9, bend: 0.15, leafArr: 'basal', leafCount: 8, leafLen: 0.18, leafWid: 0.04, leafPitchMin: 20, leafPitchMax: 45, leafDroop: 0.5, arrangement: 'raceme', florets: 16, spikeFrac: 0.5, pedicel: 0.014, petals: 5, petalLen: 0.05, petalWid: 0.018, cup: 0.7, curl: 0.6, closedAngle: 5, openAngle: 22, openMin: 0.4, openMax: 1, bulbMin: 0.003, bulbMax: 0.004, bulbShape: 'sphere', hueJitter: 12, petalColor: { h: 300, s: 0.45, l: 0.62 }, petalBase: { h: 305, s: 0.35, l: 0.82 }, centerColor: { h: 300, s: 0.3, l: 0.3 } },
  'Dandelion': { ...base, skin: { groove: 0.7, grooves: 4, vein: 0.1, florets: 60 }, count: 70, patchRadius: 0.9, heightMin: 0.1, heightMax: 0.22, stemRadius: 0.0018, stemSegs: 5, bend: 0.4, leafArr: 'basal', leafCount: 8, leafLen: 0.09, leafWid: 0.012, leafPitchMin: 5, leafPitchMax: 25, leafDroop: 0.3, leafFold: 0.15, petals: 30, petalJitter: 6, layers: 3, innerRatio: 0.8, petalLen: 0.014, petalWid: 0.0018, petalProfile: 'strap', cup: 0.05, curl: 0.1, closedAngle: 10, openAngle: 85, layerStep: 25, openMin: 0.2, openMax: 1, bulbMin: 0.003, bulbMax: 0.004, bulbShape: 'dome', hueJitter: 4, petalColor: { h: 50, s: 0.95, l: 0.52 }, petalBase: { h: 44, s: 0.95, l: 0.48 }, centerColor: { h: 45, s: 0.9, l: 0.45 } },
  'Cornflower': { ...base, skin: { veins: 5, vein: 0.5, edge: 0.3, crinkle: 0.4 }, heightMin: 0.35, heightMax: 0.6, stemRadius: 0.0018, stemSegs: 7, bend: 0.5, branchDepth: 2, branches: 1, branchAngle: 28, leafArr: 'alternate', leafCount: 5, leafLen: 0.05, leafWid: 0.004, leafColor: { h: 110, s: 0.25, l: 0.38 }, petals: 9, petalJitter: 2, petalLen: 0.016, petalWid: 0.007, petalProfile: 'round', cup: 0.3, curl: 0.25, ruffle: 0.25, closedAngle: 20, openAngle: 80, openMin: 0.25, openMax: 1, bulbMin: 0.004, bulbMax: 0.005, bulbShape: 'dome', hueJitter: 10, petalColor: { h: 222, s: 0.75, l: 0.52 }, petalBase: { h: 240, s: 0.5, l: 0.35 }, centerColor: { h: 250, s: 0.4, l: 0.3 } },
  // ---- more species (v11) ----
  'Hibiscus': { ...base, skin: { veins: 9, vein: 0.8, blotch: 0.75, blotchTo: 0.2, crinkle: 0.8, rough: 0.5, glossy: true }, count: 20, heightMin: 0.6, heightMax: 0.9, stemRadius: 0.004, stemSegs: 7, bend: 0.2, branchDepth: 1, branches: 2, leafArr: 'alternate', leafCount: 7, leafLen: 0.07, leafWid: 0.04, leafFold: 0.2, petals: 5, petalLen: 0.065, petalWid: 0.05, petalProfile: 'round', cup: 0.35, curl: 0.25, ruffle: 0.06, closedAngle: 15, openAngle: 82, openMin: 0.4, openMax: 1, bulbMin: 0.004, bulbMax: 0.005, hueJitter: 20, petalColor: { h: 355, s: 0.8, l: 0.52 }, petalBase: { h: 340, s: 0.8, l: 0.25 }, centerColor: { h: 340, s: 0.8, l: 0.2 }, pistil: true, pistilLen: 0.075, pistilRadius: 0.0018, pistilColor: { h: 355, s: 0.7, l: 0.5 }, stigmaColor: { h: 0, s: 0.8, l: 0.35 }, stamens: 16, stamensOnPistil: true, stamenLen: 0.006, stamenSpread: 70, antherSize: 0.0012, antherColor: { h: 45, s: 0.9, l: 0.55 } },
  'Iris': { ...base, skin: { veins: 8, vein: 0.7, netted: 0.8, midrib: 0.7, crinkle: 0.5 }, count: 25, heightMin: 0.5, heightMax: 0.75, stemRadius: 0.0035, stemSegs: 6, bend: 0.15, leafArr: 'basal', leafCount: 6, leafLen: 0.4, leafWid: 0.014, leafPitchMin: 75, leafPitchMax: 88, leafDroop: 0.15, leafFold: 0.5, petals: 3, layers: 2, innerRatio: 1, petalLen: 0.06, petalWid: 0.026, petalProfile: 'round', cup: 0.45, curl: 0.5, closedAngle: 10, openAngle: 125, layerStep: 105, openMin: 0.4, openMax: 1, bulbMin: 0.004, bulbMax: 0.005, hueJitter: 15, petalColor: { h: 255, s: 0.55, l: 0.5 }, petalBase: { h: 50, s: 0.85, l: 0.55 }, centerColor: { h: 250, s: 0.5, l: 0.35 } },
  'Pansy': { ...base, skin: { veins: 6, vein: 0.3, rays: 1, blotch: 0.6, blotchTo: 0.13, edge: 0.35, crinkle: 0.3, rough: 0.75 }, count: 45, patchRadius: 0.7, heightMin: 0.1, heightMax: 0.18, stemRadius: 0.0018, stemSegs: 4, bend: 0.5, nod: 0.3, leafArr: 'basal', leafCount: 6, leafLen: 0.04, leafWid: 0.018, leafPitchMin: 15, leafPitchMax: 35, petals: 5, petalLen: 0.028, petalWid: 0.024, petalProfile: 'round', cup: 0.15, ruffle: 0.08, closedAngle: 20, openAngle: 95, openMin: 0.5, openMax: 1, bulbMin: 0.002, bulbMax: 0.0025, hueJitter: 60, petalColor: { h: 270, s: 0.6, l: 0.5 }, petalBase: { h: 265, s: 0.7, l: 0.1 }, centerColor: { h: 50, s: 0.9, l: 0.55 } },
  'Morning glory': { ...base, skin: { veins: 5, vein: 0.3, star: 0.9, crinkle: 0.25, rough: 0.45 }, count: 30, heightMin: 0.3, heightMax: 0.5, stemRadius: 0.002, stemSegs: 7, bend: 0.8, leafArr: 'alternate', leafCount: 5, leafLen: 0.05, leafWid: 0.04, petals: 5, petalLen: 0.045, petalWid: 0.034, petalProfile: 'round', cup: 0.6, curl: -0.4, closedAngle: 5, openAngle: 52, attach: 0.5, openMin: 0.3, openMax: 1, bulbMin: 0.003, bulbMax: 0.004, hueJitter: 18, petalColor: { h: 215, s: 0.75, l: 0.6 }, petalBase: { h: 0, s: 0, l: 0.95 }, centerColor: { h: 50, s: 0.5, l: 0.85 } },
  'Calla lily': { ...base, belly: 0.25, skin: { veins: 11, vein: 0.25, crinkle: 0.08, rough: 0.35, glossy: true }, count: 20, heightMin: 0.45, heightMax: 0.7, stemRadius: 0.004, stemSegs: 6, bend: 0.15, nod: 0.2, leafArr: 'basal', leafCount: 4, leafLen: 0.22, leafWid: 0.07, leafPitchMin: 45, leafPitchMax: 70, petals: 1, petalLen: 0.11, petalWid: 0.06, petalProfile: 'pointed', cup: 1.4, curl: -0.6, closedAngle: 5, openAngle: 30, attach: 0.2, openMin: 0.4, openMax: 1, bulbMin: 0.002, bulbMax: 0.003, hueJitter: 4, petalColor: { h: 0, s: 0, l: 0.96 }, petalBase: { h: 90, s: 0.4, l: 0.6 }, centerColor: { h: 50, s: 0.9, l: 0.55 }, pistil: true, pistilLen: 0.06, pistilRadius: 0.004, pistilColor: { h: 50, s: 0.9, l: 0.55 }, stigmaColor: { h: 50, s: 0.9, l: 0.55 } },
  'Crocus': { ...base, belly: 0.35, skin: { streak: 0.85, veins: 7, vein: 0.5, rough: 0.45 }, count: 60, patchRadius: 0.8, heightMin: 0.07, heightMax: 0.12, stemRadius: 0.002, stemSegs: 3, bend: 0.1, leafArr: 'basal', leafCount: 5, leafLen: 0.12, leafWid: 0.003, leafPitchMin: 70, leafPitchMax: 85, petals: 3, layers: 2, petalLen: 0.035, petalWid: 0.013, petalProfile: 'round', cup: 0.7, closedAngle: 4, openAngle: 40, layerStep: 8, openMin: 0.1, openMax: 1, bulbMin: 0.002, bulbMax: 0.0025, hueJitter: 30, petalColor: { h: 275, s: 0.55, l: 0.6 }, petalBase: { h: 280, s: 0.5, l: 0.4 }, centerColor: { h: 30, s: 0.9, l: 0.5 }, stamens: 3, stamenLen: 0.012, stamenSpread: 8, antherSize: 0.0018, antherColor: { h: 30, s: 0.95, l: 0.5 } },
  'Black-eyed Susan': { ...base, skin: { florets: 190, groove: 1, grooves: 3, vein: 0.3, blotch: 0.35, blotchTo: 0.12 }, count: 50, heightMin: 0.4, heightMax: 0.7, stemRadius: 0.002, stemSegs: 6, bend: 0.4, branchDepth: 1, branches: 2, leafArr: 'alternate', leafCount: 5, leafLen: 0.06, leafWid: 0.015, petals: 13, petalJitter: 2, petalLen: 0.03, petalWid: 0.008, petalProfile: 'strap', cup: 0.15, curl: 0.3, closedAngle: 30, openAngle: 105, openMin: 0.4, openMax: 1, bulbMin: 0.007, bulbMax: 0.009, bulbShape: 'cone', hueJitter: 6, petalColor: { h: 44, s: 0.95, l: 0.52 }, petalBase: { h: 35, s: 0.95, l: 0.45 }, centerColor: { h: 20, s: 0.6, l: 0.12 } },
  'Lupine': { ...base, skin: { veins: 4, edge: 0.3 }, count: 22, heightMin: 0.6, heightMax: 0.9, stemRadius: 0.004, stemSegs: 7, bend: 0.12, leafArr: 'basal', leafCount: 6, leafLen: 0.1, leafWid: 0.02, leafPitchMin: 20, leafPitchMax: 45, arrangement: 'spike', florets: 28, spikeFrac: 0.5, petals: 4, petalLen: 0.008, petalWid: 0.006, cup: 0.6, closedAngle: 10, openAngle: 55, openMin: 0.4, openMax: 1, bulbMin: 0.002, bulbMax: 0.0025, bulbShape: 'ovoid', hueJitter: 50, petalColor: { h: 245, s: 0.55, l: 0.55 }, petalBase: { h: 0, s: 0, l: 0.92 }, centerColor: { h: 245, s: 0.4, l: 0.45 } },
  'Clover': { ...base, skin: { veins: 3, groove: 0.4, edge: 0.3 }, count: 90, patchRadius: 0.8, heightMin: 0.06, heightMax: 0.12, stemRadius: 0.0012, stemSegs: 4, bend: 0.5, leafArr: 'basal', leafCount: 6, leafLen: 0.018, leafWid: 0.011, leafPitchMin: 10, leafPitchMax: 30, arrangement: 'umbel', florets: 30, umbelRadius: 0.008, petals: 4, petalLen: 0.004, petalWid: 0.0015, petalProfile: 'pointed', cup: 0.2, closedAngle: 10, openAngle: 50, openMin: 0.5, openMax: 1, bulbMin: 0.0008, bulbMax: 0.001, bulbShape: 'sphere', hueJitter: 8, petalColor: { h: 330, s: 0.35, l: 0.85 }, petalBase: { h: 330, s: 0.25, l: 0.92 }, centerColor: { h: 330, s: 0.3, l: 0.8 } },
  'Buttercup': { ...base, belly: 0.3, skin: { veins: 7, vein: 0.35, crinkle: 0.1, rough: 0.2 }, count: 70, patchRadius: 0.9, heightMin: 0.15, heightMax: 0.3, stemRadius: 0.0015, stemSegs: 5, bend: 0.5, branchDepth: 1, branches: 2, leafArr: 'basal', leafCount: 5, leafLen: 0.035, leafWid: 0.02, petals: 5, petalLen: 0.011, petalWid: 0.01, petalProfile: 'round', cup: 0.5, closedAngle: 10, openAngle: 60, openMin: 0.4, openMax: 1, bulbMin: 0.002, bulbMax: 0.0025, hueJitter: 4, tipLight: 0.3, petalColor: { h: 52, s: 0.95, l: 0.55 }, petalBase: { h: 48, s: 0.95, l: 0.5 }, centerColor: { h: 70, s: 0.6, l: 0.45 }, stamens: 12, stamenLen: 0.003, stamenSpread: 40, antherSize: 0.0007, antherColor: { h: 50, s: 1, l: 0.5 } },
  'Marigold': { ...base, belly: 0.2, skin: { veins: 6, vein: 0.35, edge: 0.55, crinkle: 0.8 }, headMode: 'spiral', count: 35, heightMin: 0.25, heightMax: 0.4, stemRadius: 0.003, stemSegs: 6, bend: 0.25, branchDepth: 1, branches: 2, leafArr: 'opposite', leafCount: 5, leafLen: 0.05, leafWid: 0.012, petals: 55, petalJitter: 6, budFrac: 0.15, petalLen: 0.018, petalWid: 0.012, petalProfile: 'round', spiralSpread: 1.2, innerScale: 0.5, cup: 0.6, innerCup: 1.2, curl: 0.2, innerCurl: 0.4, ruffle: 0.1, innerAngle: 12, closedAngle: 20, openAngle: 80, dome: 0.6, openMin: 0.5, openMax: 1, bulbMin: 0.01, bulbMax: 0.013, hueJitter: 12, petalColor: { h: 32, s: 0.95, l: 0.52 }, petalBase: { h: 22, s: 0.95, l: 0.42 }, centerColor: { h: 30, s: 0.8, l: 0.4 } },
  'Hyacinth': { ...base, skin: { veins: 3, midrib: 0.8, edge: 0.3, rough: 0.45, glossy: true }, count: 30, heightMin: 0.2, heightMax: 0.3, stemRadius: 0.004, stemSegs: 5, bend: 0.08, leafArr: 'basal', leafCount: 5, leafLen: 0.18, leafWid: 0.014, leafPitchMin: 55, leafPitchMax: 75, leafFold: 0.6, arrangement: 'spike', florets: 26, spikeFrac: 0.55, petals: 6, petalLen: 0.012, petalWid: 0.005, petalProfile: 'pointed', cup: 0.4, curl: 0.9, closedAngle: 12, openAngle: 50, openMin: 0.5, openMax: 1, bulbMin: 0.0022, bulbMax: 0.0026, bulbShape: 'sphere', hueJitter: 40, petalColor: { h: 290, s: 0.5, l: 0.65 }, petalBase: { h: 285, s: 0.45, l: 0.55 }, centerColor: { h: 290, s: 0.4, l: 0.5 } },
  // ---- Fermat-spiral heads (mattatz) ----
  'Dahlia': { ...base, skin: { veins: 6, vein: 0.3, groove: 0.8, grooves: 2, edge: 0.35, crinkle: 0.15 }, headMode: 'spiral', count: 30, heightMin: 0.55, heightMax: 0.85, stemRadius: 0.004, stemSegs: 8, bend: 0.2, nod: 0.15, branchDepth: 1, branches: 1, leafArr: 'opposite', leafCount: 4, leafLen: 0.08, leafWid: 0.03, petals: 70, petalJitter: 8, budFrac: 0.1, petalLen: 0.045, petalWid: 0.013, petalProfile: 'pointed', spiralSpread: 1.3, innerScale: 0.35, cup: 0.55, innerCup: 1.2, curl: -0.25, innerCurl: 0.4, innerAngle: 8, closedAngle: 20, openAngle: 88, dome: 0.5, openMin: 0.5, openMax: 1, bulbMin: 0.012, bulbMax: 0.016, hueJitter: 18, petalColor: { h: 335, s: 0.75, l: 0.55 }, petalBase: { h: 330, s: 0.7, l: 0.38 }, centerColor: { h: 50, s: 0.8, l: 0.5 } },
  'Peony': { ...base, belly: 0.45, skin: { veins: 9, vein: 0.18, crinkle: 0.35, edge: 0.15, rough: 0.6, glossy: true }, headMode: 'spiral', count: 25, heightMin: 0.55, heightMax: 0.8, stemRadius: 0.005, stemSegs: 7, bend: 0.25, nod: 0.25, leafArr: 'alternate', leafCount: 5, leafLen: 0.11, leafWid: 0.035, petals: 48, petalJitter: 6, budFrac: 0.3, petalLen: 0.045, petalWid: 0.026, petalProfile: 'round', spiralSpread: 1.15, innerScale: 0.5, cup: 0.55, innerCup: 0.9, curl: 0.15, innerCurl: 0.35, ruffle: 0.04, innerAngle: 6, closedAngle: 12, openAngle: 72, dome: 0.6, openMin: 0.3, openMax: 1, bulbMin: 0.016, bulbMax: 0.02, hueJitter: 12, petalColor: { h: 340, s: 0.55, l: 0.78 }, petalBase: { h: 345, s: 0.55, l: 0.62 }, centerColor: { h: 50, s: 0.7, l: 0.6 } },
  'Chrysanthemum': { ...base, skin: { groove: 1, grooves: 2, vein: 0.15, crinkle: 0.1 }, headMode: 'spiral', count: 40, heightMin: 0.35, heightMax: 0.55, stemRadius: 0.003, stemSegs: 7, bend: 0.3, branchDepth: 1, branches: 1, leafArr: 'alternate', leafCount: 6, leafLen: 0.05, leafWid: 0.02, petals: 80, petalJitter: 10, budFrac: 0.15, petalLen: 0.035, petalWid: 0.005, petalProfile: 'strap', spiralSpread: 1.2, innerScale: 0.4, cup: 0.6, innerCup: 1, curl: 0.5, innerCurl: 1.0, innerAngle: 10, closedAngle: 25, openAngle: 95, dome: 0.6, openMin: 0.5, openMax: 1, bulbMin: 0.01, bulbMax: 0.013, hueJitter: 25, petalColor: { h: 42, s: 0.85, l: 0.58 }, petalBase: { h: 30, s: 0.8, l: 0.45 }, centerColor: { h: 70, s: 0.5, l: 0.4 } },
  'Zinnia': { ...base, skin: { veins: 7, vein: 0.4, groove: 0.4, edge: 0.3, florets: 70 }, headMode: 'spiral', count: 35, heightMin: 0.4, heightMax: 0.6, stemRadius: 0.003, stemSegs: 7, bend: 0.25, leafArr: 'opposite', leafCount: 4, leafLen: 0.06, leafWid: 0.022, petals: 45, petalJitter: 6, budFrac: 0.08, petalLen: 0.028, petalWid: 0.014, petalProfile: 'round', spiralSpread: 1.4, innerScale: 0.6, cup: 0.2, innerCup: 0.6, curl: 0.05, innerAngle: 40, closedAngle: 30, openAngle: 92, dome: 0.25, centerDisc: 0.35, openMin: 0.6, openMax: 1, bulbMin: 0.012, bulbMax: 0.015, hueJitter: 40, petalColor: { h: 15, s: 0.85, l: 0.55 }, petalBase: { h: 5, s: 0.8, l: 0.45 }, centerColor: { h: 45, s: 0.8, l: 0.45 } },
  'Camellia': { ...base, belly: 0.25, skin: { veins: 7, vein: 0.25, crinkle: 0.12, rough: 0.5, glossy: true, florets: 90 }, headMode: 'spiral', count: 25, heightMin: 0.4, heightMax: 0.6, stemRadius: 0.004, stemSegs: 6, bend: 0.2, leafArr: 'alternate', leafCount: 6, leafLen: 0.07, leafWid: 0.035, leafFold: 0.2, petals: 24, petalJitter: 3, budFrac: 0.12, petalLen: 0.038, petalWid: 0.022, petalProfile: 'round', spiralSpread: 1.15, innerScale: 0.5, cup: 0.3, innerCup: 0.6, curl: 0.05, innerCurl: 0.15, innerAngle: 22, closedAngle: 15, openAngle: 82, dome: 0.15, centerDisc: 0.25, openMin: 0.4, openMax: 1, bulbMin: 0.012, bulbMax: 0.015, hueJitter: 8, petalColor: { h: 352, s: 0.75, l: 0.5 }, petalBase: { h: 350, s: 0.7, l: 0.38 }, centerColor: { h: 50, s: 0.85, l: 0.55 }, leafColor: { h: 120, s: 0.5, l: 0.2 } },
  'Allium': { ...base, skin: { midrib: 1, veins: 3, edge: 0.3 }, count: 25, heightMin: 0.5, heightMax: 0.8, stemRadius: 0.0035, stemSegs: 6, bend: 0.12, leafArr: 'basal', leafCount: 3, leafLen: 0.28, leafWid: 0.018, leafPitchMin: 15, leafPitchMax: 40, leafDroop: 1, arrangement: 'umbel', florets: 80, umbelRadius: 0.05, petals: 6, petalLen: 0.011, petalWid: 0.0035, petalProfile: 'pointed', cup: 0.1, closedAngle: 20, openAngle: 75, openMin: 0.4, openMax: 1, bulbMin: 0.0012, bulbMax: 0.0016, bulbShape: 'sphere', hueJitter: 10, petalColor: { h: 285, s: 0.55, l: 0.62 }, petalBase: { h: 280, s: 0.45, l: 0.45 }, centerColor: { h: 280, s: 0.4, l: 0.4 } },
};
