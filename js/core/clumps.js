// Clumped canopies (v16): the leaf cards of a tree are grouped into clumps, and each clump becomes a low-poly
// shell (a lumpy, bottom-flattened icosphere) fringed with a few cards that break its silhouette. Shading normals
// blend each clump's own sphere with one sphere around the whole crown, so the crown lights as a few soft masses
// instead of thousands of cards (the trick behind Genshin / Ghibli-style trees, and a cheap far LOD for realistic
// ones). Two looks:
//  - 'clumps': realistic. The shell carries a tiling leaf-mass texture (alpha-cut), the fringe uses the tree's own
//    leaf (or branch-card) atlas; COLOR_0 = crown AO like the leaf cards.
//  - 'anime': painted. COLOR_0 is a hand-painted-style gradient from a fixed key light: cool blue-green in shadow,
//    the leaf colour in the mid-tones, warm yellow-green where lit, a pale rim on top. The shell samples a solid
//    white atlas cell and the fringe cards are white leaf-cluster silhouettes, so the colour is all in COLOR_0 and
//    any engine shader (lit, unlit or toon) shows the painted look.
// Pure JS: geometry in, geometry out.
import { makeRng, v3 } from './rng.js';

// card centres (one per quad) → clumps: farthest-point seeds at `size` spacing, then three Lloyd passes
export function clusterCards(leaves, { size = 0, maxClumps = 60, seed = 1 } = {}) {
  const P = leaves.position, nq = Math.floor(P.length / 12);
  if (!nq) return { clumps: [], center: [0, 0, 0], extent: [1, 1, 1] };
  const C = [], cs = [];
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let q = 0; q < nq; q++) {
    const o = q * 12, c = [0, 1, 2].map((k) => (P[o + k] + P[o + 3 + k] + P[o + 6 + k] + P[o + 9 + k]) / 4);
    C.push(c); cs.push(Math.hypot(P[o + 9] - P[o], P[o + 10] - P[o + 1], P[o + 11] - P[o + 2]) * 0.5);
    for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], c[k]); mx[k] = Math.max(mx[k], c[k]); }
  }
  const center = mn.map((v, k) => (v + mx[k]) / 2), extent = mn.map((v, k) => Math.max(0.1, (mx[k] - v) / 2));
  const S = size > 0 ? size : 0.55 * Math.max(...extent);
  const rng = makeRng(seed * 13 + 3);
  const seeds = [C[Math.floor(rng() * nq)]], dmin = new Float32Array(nq).fill(Infinity);
  for (;;) {
    const last = seeds[seeds.length - 1];
    let best = -1, bd = 0;
    for (let i = 0; i < nq; i++) { const d = v3.dist(C[i], last); if (d < dmin[i]) dmin[i] = d; if (dmin[i] > bd) { bd = dmin[i]; best = i; } }
    if (bd < S || seeds.length >= maxClumps) break;
    seeds.push(C[best]);
  }
  let cen = seeds.map((s) => s.slice()), asg = new Int32Array(nq);
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < nq; i++) { let b = 0, bd = Infinity; for (let k = 0; k < cen.length; k++) { const d = v3.dist(C[i], cen[k]); if (d < bd) { bd = d; b = k; } } asg[i] = b; }
    const sum = cen.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < nq; i++) { const s = sum[asg[i]]; s[0] += C[i][0]; s[1] += C[i][1]; s[2] += C[i][2]; s[3]++; }
    cen = sum.map((s, k) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cen[k]));
  }
  const acc = cen.map(() => ({ n: 0, v: [0, 0, 0], card: 0 }));
  for (let i = 0; i < nq; i++) { const a = acc[asg[i]], c = cen[asg[i]]; a.n++; a.card += cs[i]; for (let k = 0; k < 3; k++) a.v[k] += (C[i][k] - c[k]) ** 2; }
  const clumps = [];
  cen.forEach((c, k) => {
    const a = acc[k]; if (a.n < 2) return;
    const card = a.card / a.n, r = a.v.map((v) => Math.sqrt(v / a.n) * 1.5 + card * 0.7);
    const rr = Math.max(...r);
    clumps.push({ c, r: r.map((x) => Math.max(x, rr * 0.55)), n: a.n, card });
  });
  return { clumps, center, extent };
}

// icosphere directions (subdivision 0 = 20 tris, 1 = 80, 2 = 320)
const ICO = {};
function ico(sub) {
  if (ICO[sub]) return ICO[sub];
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(v3.norm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < sub; s++) {
    const mid = new Map(), m = (a, b) => { const k = a < b ? a * 1e5 + b : b * 1e5 + a; if (!mid.has(k)) { mid.set(k, V.length); V.push(v3.norm(v3.lerp(V[a], V[b], 0.5))); } return mid.get(k); };
    const F2 = [];
    for (const [a, b, c] of F) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = F2;
  }
  return (ICO[sub] = { V, F });
}

// sRGB hsl → linear rgb (vertex colours are linear)
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function hslLin(h, s, l) { const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return [lin(f(0)), lin(f(8)), lin(f(4))]; }
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * Build one LOD of a clumped canopy.
 * cl: clusterCards() result. opts: { look: 'clumps'|'anime', lod, H, hue (leaf hue°), seed, lump, crownBlend,
 * fringe (cards per clump at LOD0), cardSize (m), ao, light [x,y,z], palette { shadowHue, lightHue, sat } }
 * Returns { shell, fringe, stats } — each geometry { position, normal, uv, color, wind, index } (fringe may be null).
 */
export function buildClumps(cl, opts = {}) {
  const { look = 'clumps', lod = 0, H = 1, hue = 105, seed = 1, lump = 0.22, crownBlend = 0.45, ao = 0.75, squash = 1 } = opts;
  const anime = look === 'anime', rng = makeRng(seed * 31 + lod * 7 + 1);
  const sub = [1, 1, 0, 0][lod] ?? 0; // the fringe hides the shell's silhouette, so 80 triangles a clump is enough
  const fringeN = Math.round((opts.fringe ?? (anime ? 22 : 26)) * ([1, 0.5, 0, 0][lod] ?? 0));
  const L = v3.norm(opts.light || [0.35, 0.85, 0.4]);
  const sat = opts.sat ?? 0.55, shadowHue = hue + (opts.shadowShift ?? 38), lightHue = hue - (opts.lightShift ?? 22);
  // anime ramp: shadow (cool, dark) → mid (leaf colour) → lit (warm) → rim (pale)
  const lift = opts.lift ?? 1, Lt = (l) => Math.min(0.92, l * lift);
  const ramp = [hslLin(shadowHue, sat * 0.9, Lt(0.085)), hslLin(hue, sat, Lt(0.17)), hslLin(lightHue, Math.min(1, sat * 1.1), Lt(0.27)), hslLin(lightHue - 6, sat * 0.9, Lt(0.37))];
  const paint = (nC, depth, y) => {
    const d = v3.dot(nC, L), occ = 0.55 + 0.45 * sm(0.2, 1, depth);
    let t = (0.5 + 0.5 * d) * (0.65 + 0.35 * occ) + 0.08 * (y / H - 0.5);
    t = Math.max(0, Math.min(1, t));
    let c = t < 0.42 ? mixc(ramp[0], ramp[1], sm(0.2, 0.42, t)) : t < 0.7 ? mixc(ramp[1], ramp[2], sm(0.5, 0.7, t)) : mixc(ramp[2], ramp[3], sm(0.82, 1, t) * 0.7);
    return c.map((x) => Math.min(1, x));
  };
  const occOf = (depth, y) => { const occ = (0.28 + 0.72 * sm(0.1, 1, depth)) * (0.85 + 0.15 * Math.min(1, Math.max(0, y) / H)); const a = 1 - ao * (1 - occ); return [a, a, a]; };
  const cc = cl.center, ce = cl.extent;
  const crownN = (p) => v3.norm(v3.sub(p, cc)), depthOf = (p) => Math.hypot((p[0] - cc[0]) / ce[0], (p[1] - cc[1]) / ce[1], (p[2] - cc[2]) / ce[2]);
  const mk = () => ({ pos: [], nrm: [], uv: [], col: [], wind: [], idx: [] });
  const sh = mk(), fr = mk();
  const { V, F } = ico(sub);
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const lumpN = (d, k) => 0.55 * Math.sin(3.1 * d[0] + 2.3 * d[1] + ph[0] + k) + 0.3 * Math.sin(5.3 * d[1] - 3.7 * d[2] + ph[1] + k * 1.7) + 0.15 * Math.sin(7.9 * d[2] + 4.1 * d[0] + ph[2]);
  let ci = 0;
  for (const c of cl.clumps) {
    const phase = rng(), k = ci++ * 1.37, sq = squash * rng.range(0.78, 1);
    const base = sh.pos.length / 3;
    const at = (d) => { const s = 1 + lump * lumpN(d, k), y = (d[1] < 0 ? d[1] * 0.6 : d[1]) * sq; return [c.c[0] + d[0] * c.r[0] * s, c.c[1] + y * c.r[1] * s, c.c[2] + d[2] * c.r[2] * s]; };
    for (const d of V) {
      const p = at(d), n = v3.norm(v3.lerp(v3.norm([d[0] / c.r[0], d[1] / c.r[1], d[2] / c.r[2]]), crownN(p), crownBlend));
      sh.pos.push(...p); sh.nrm.push(...n);
      if (anime) sh.uv.push(0.75, 0.75); // solid white cell
      else { const u = 0.5 + Math.atan2(d[2], d[0]) / (2 * Math.PI), v = 0.5 + Math.asin(Math.max(-1, Math.min(1, d[1]))) / Math.PI, rep = Math.max(1, Math.round((2 * Math.PI * Math.max(c.r[0], c.r[2])) / (opts.texWorld ?? 1.2))); sh.uv.push(u * rep, v * rep * 0.5); }
      sh.col.push(...(anime ? paint(n, depthOf(p), p[1]) : occOf(depthOf(p), p[1]).map((x) => x * (0.92 + 0.08 * d[1]))));
      sh.wind.push(0.8, 0.85, phase, 0);
    }
    for (const [a, b, cc2] of F) sh.idx.push(base + a, base + b, base + cc2);
    // fringe cards: on the shell, root inside, tip outward and up, facing out; same normals/colours as the shell there
    const nf = Math.max(0, Math.round(fringeN * Math.min(1.6, Math.sqrt(c.n / 18))));
    const rMean = (c.r[0] + c.r[1] + c.r[2]) / 3, s0 = opts.cardSize ?? Math.max(c.card * 2.2, rMean * (anime ? 0.42 : 0.34));
    for (let f = 0; f < nf; f++) {
      let d = rng.unitVec(); if (d[1] < -0.35) d = [d[0], -d[1] * 0.4, d[2]]; d = v3.norm(d);
      const p0 = at(d), out = v3.norm([d[0] / c.r[0], d[1] / c.r[1], d[2] / c.r[2]]);
      let up = v3.sub(v3.add([0, 1, 0], v3.mul(out, 1.2)), v3.mul(out, v3.dot(v3.add([0, 1, 0], v3.mul(out, 1.2)), out)));
      up = v3.len(up) < 1e-3 ? v3.perp(out) : v3.norm(up);
      up = v3.norm(v3.lerp(up, out, 0.45));
      const right = v3.norm(v3.rot(v3.norm(v3.cross(up, out)), out, rng.signed() * 0.4));
      const s = s0 * rng.range(0.8, 1.2), w = s * (anime ? 1 : 0.95), root = v3.sub(p0, v3.mul(up, s * 0.3));
      const nn = v3.norm(v3.lerp(out, crownN(p0), crownBlend));
      const col = anime ? paint(nn, depthOf(p0), p0[1]).map((x) => Math.min(1, x * rng.range(0.97, 1.08))) : occOf(depthOf(p0), p0[1]).map((x) => Math.min(1, x * rng.range(0.9, 1.08)));
      const variant = Math.floor(rng() * 3), cu = (variant % 2) * 0.5, cv = Math.floor(variant / 2) * 0.5, b = fr.pos.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const p = v3.add(v3.add(root, v3.mul(right, (u - 0.5) * w)), v3.mul(up, v * s));
        fr.pos.push(...p); fr.nrm.push(...nn); fr.uv.push(cu + 0.008 + u * 0.484, cv + 0.008 + v * 0.484); fr.col.push(...col); fr.wind.push(1, 0.9, phase, 0);
      }
      fr.idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  }
  const fin = (o) => {
    if (!o.idx.length) return null;
    const position = Float32Array.from(o.pos), wind = Float32Array.from(o.wind);
    for (let v = 0; v < position.length / 3; v++) { const h = Math.max(0, position[v * 3 + 1]) / H; wind[v * 4 + 3] = Math.min(1, h * h); }
    return { position, normal: Float32Array.from(o.nrm), uv: Float32Array.from(o.uv), color: Float32Array.from(o.col), wind, index: Uint32Array.from(o.idx) };
  };
  const shell = fin(sh), fringe = fin(fr);
  return { shell, fringe, stats: { clumps: cl.clumps.length, shellTris: sh.idx.length / 3, fringeCards: fr.idx.length / 6 } };
}
