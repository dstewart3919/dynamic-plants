// Grass: clumps of tapered, gravity-bent, twisted blades with optional flowering stalks
// (seed tufts, wheat ears, cattails, pampas plumes). Clumps are variants, scattered as instances like flowers.
import { makeRng, v3 } from './rng.js';
import { lerp, MeshB, C, mixc, scalec, tube } from './mesh.js';


// ---- one blade: a cubic Bezier (Jahrmann & Wimmer / Ghost of Tsushima / sward) ----
// p0 root · p1 tilt · p2/p3 bend with gravity sag (∝ bend²); arc length is rescaled to the blade's length so
// bending never stretches it. Cross-section is 2 verts (flat) or 3 (V-fold with a midrib, Tsushima-style);
// normals are "rounded" across the width so a flat strip shades like a curved leaf. Returns tip + direction.
const bez = (t, a, b, c, d) => { const u = 1 - t; return [0, 1, 2].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]); };
const bezT = (t, a, b, c, d) => { const u = 1 - t; return [0, 1, 2].map((k) => 3 * u * u * (b[k] - a[k]) + 6 * u * t * (c[k] - b[k]) + 3 * t * t * (d[k] - c[k])); };
function blade(M, base, out, len, wid, P, rng, lod, ph, cBase, cTip, isStalk, NO, heavy = 0) {
  const segs0 = Math.max(P.bladeSegs ?? 5, Math.ceil(3 + (P.bend ?? 0.4) * 4)); // strongly bent blades need rows to stay smooth
  const segs = lod >= 2 ? 1 : lod ? Math.max(2, Math.ceil(segs0 / 2)) : segs0;
  const up = [0, 1, 0], outH = v3.norm([out[0], 0, out[2]]);
  const spread = ((P.spread ?? 25) * Math.PI) / 180 * rng.range(0.5, 1.1);
  const lean = P.lean ?? 0, leanJ = rng.signed() * 0.4;
  // bend direction: outward + a shared clump lean along local +X (aligned per Voronoi clump at scatter time)
  const bdir = v3.norm(v3.add(v3.mul(outH, 1 - Math.min(1, lean) * 0.8), [lean * Math.cos(leanJ), 0, lean * Math.sin(leanJ)]));
  const tall = Math.sqrt(len / Math.max(0.01, P.heightMax ?? len)); // taller blades bend more (Tsushima)
  const bendAmt = Math.min(1.05, (P.bend ?? 0.4) * rng.range(0.6, 1.3) * (isStalk ? 0.35 : 1) * (0.6 + 0.4 * tall));
  const bendV = v3.mul(bdir, bendAmt * 0.75), sag = Math.min(0.7, bendAmt * bendAmt * (P.sag ?? 1) * 0.5);
  const tilt = v3.mul(outH, Math.sin(spread) * 0.9);
  const H = len;
  const p0 = base;
  const p1 = v3.add(p0, v3.add(v3.mul(v3.add(tilt, v3.mul(bendV, 0.12)), H), v3.mul(up, H * 0.36)));
  const p2 = v3.add(p0, v3.add(v3.mul(v3.add(v3.mul(tilt, 0.6), v3.mul(bendV, 0.62)), H), [0, H * (0.8 - sag * 0.22), 0]));
  const p3 = v3.add(p0, v3.add(v3.mul(v3.add(v3.mul(tilt, 0.7), v3.mul(bendV, 0.95)), H), [0, H * (0.92 - sag * 0.48 - heavy * 0.2), 0]));
  p2[1] = Math.max(p2[1], p0[1] + H * 0.32); p3[1] = Math.max(p3[1], p0[1] + H * 0.18);
  // rescale to arc length = len
  let L = 0, prev = p0; for (let i = 1; i <= 12; i++) { const q = bez(i / 12, p0, p1, p2, p3); L += v3.len(v3.sub(q, prev)); prev = q; }
  const k = len / Math.max(1e-5, L), C3 = [p1, p2, p3].map((q) => v3.add(p0, v3.mul(v3.sub(q, p0), k)));
  const [q1, q2, q3] = C3;
  const twist = rng.signed() * (P.twist ?? 0.8);
  const fold = lod >= 2 || isStalk ? 0 : P.fold ?? 0, three = fold > 0.01;
  const round = P.roundNormals ?? 0.6, ao = P.ao ?? 0.5;
  const dryC = C(P.dryColor || { h: 42, s: 0.45, l: 0.62 });
  let side0 = v3.norm(v3.cross(up, outH)); if (!Number.isFinite(side0[0])) side0 = [1, 0, 0];
  const rows = [];
  for (let i = 0; i <= segs; i++) {
    const s = i / segs, p = lod >= 2 ? v3.add(p0, v3.mul(v3.sub(q3, p0), s)) : bez(s, p0, q1, q2, q3);
    let T = v3.norm(lod >= 2 ? v3.sub(q3, p0) : bezT(Math.min(0.98, Math.max(0.02, s)), p0, q1, q2, q3));
    let sd = v3.rot(side0, T, twist * s); sd = v3.norm(v3.sub(sd, v3.mul(T, v3.dot(sd, T))));
    let n = v3.norm(v3.cross(sd, T)); if (v3.dot(n, outH) < -0.2 && v3.dot(n, up) < 0) n = v3.mul(n, -1);
    const w = wid * (isStalk ? 0.35 : 1) * (1 - Math.pow(s, P.taper ?? 1.6)) * (i === segs ? 0 : 1);
    const dry = Math.max(0, (s - (1 - (P.dryTips ?? 0))) / Math.max(0.01, P.dryTips ?? 0));
    let col = mixc(mixc(cBase, cTip, Math.pow(s, 0.8)), dryC, Math.min(1, dry) * 0.85);
    col = scalec(col, 1 - ao * 0.64 * (1 - Math.min(1, s / 0.58) ** 1.5)); // fake AO toward the root
    const g = Math.min(1, s * 1.1);
    const vtx = (q, c, nn) => { const id = M.v(q, c, 0.75, g, ph); NO.push(id, nn); return id; };
    const nL = v3.norm(v3.sub(n, v3.mul(sd, round))), nR = v3.norm(v3.add(n, v3.mul(sd, round)));
    if (i === segs) { rows.push([vtx(p, col, n)]); continue; }
    const L0 = v3.add(p, v3.mul(sd, -w / 2)), R0 = v3.add(p, v3.mul(sd, w / 2));
    if (three) {
      const mid = v3.add(p, v3.mul(n, -fold * w * 0.35)); // crease behind the face → V cross-section
      rows.push([vtx(L0, scalec(col, 1.07), nL), vtx(mid, mixc(col, scalec(col, 0.8), 0.6), n), vtx(R0, scalec(col, 1.07), nR)]);
    } else rows.push([vtx(L0, scalec(col, 0.97), nL), vtx(R0, col, nR)]);
  }
  M.sheet(segs, rows[0].length, 1);
  for (let i = 0; i < segs - 1; i++) {
    const A = rows[i], B = rows[i + 1];
    for (let j = 0; j < A.length - 1; j++) M.idx.push(A[j], A[j + 1], B[j], A[j + 1], B[j + 1], B[j]);
  }
  const A = rows[segs - 1], tip = rows[segs][0];
  for (let j = 0; j < A.length - 1; j++) M.idx.push(A[j], A[j + 1], tip);
  return { tip: q3, dir: v3.norm(lod >= 2 ? v3.sub(q3, p0) : bezT(0.98, p0, q1, q2, q3)) };
}

// flowering heads on stalk tips
function seedHead(M, tip, dir, P, rng, lod, ph, V) {
  const t = P.headType, col = C(P.headColor || { h: 40, s: 0.4, l: 0.6 }, V.hue * 0.3);
  const spheroid = (c, a, R, Hh, col2, rings = 3, segs = 6) => {
    const b1 = v3.perp(a), b2 = v3.cross(a, b1), rows = [];
    for (let i = 0; i <= rings; i++) {
      const phi = (i / rings) * Math.PI, row = [];
      for (let j = 0; j <= segs; j++) { const th = (j / segs) * Math.PI * 2, r = Math.sin(phi) * R; row.push(M.v(v3.add(v3.add(c, v3.mul(a, Math.cos(phi) * Hh)), v3.add(v3.mul(b1, Math.cos(th) * r), v3.mul(b2, Math.sin(th) * r))), scalec(col2, 0.8 + 0.3 * (1 - i / rings)), 0.9, 1, ph)); }
      rows.push(row);
    }
    M.grid(rings + 1, segs + 1, (i, j) => rows[i][j]);
  };
  const a = v3.norm(dir), L = (P.headLen ?? 0.05) * V.headScale;
  if (t === 'cattail') { spheroid(v3.add(tip, v3.mul(a, -L * 0.6)), a, L * 0.12, L * 0.5, col, lod ? 3 : 4, lod ? 6 : 8); return; }
  if (t === 'plume') { // pampas: a few overlapping feathery puffs
    const n = lod >= 2 ? 2 : 4; for (let k = 0; k < n; k++) { const c = v3.add(tip, v3.mul(a, -L * (0.15 + 0.22 * k))); spheroid(v3.add(c, [rng.signed() * L * 0.06, 0, rng.signed() * L * 0.06]), a, L * (0.2 - k * 0.025), L * 0.3, scalec(col, 1 + rng.signed() * 0.06), 3, lod ? 5 : 7); }
    return;
  }
  if (t === 'wheat') { // ear: two rows of grains along the tip
    const n = lod >= 2 ? 4 : lod ? 7 : 11, b1 = v3.perp(a);
    for (let k = 0; k < n; k++) { const s = k / (n - 1), c = v3.add(tip, v3.mul(a, -L * (1 - s))), side = (k % 2 ? 1 : -1); spheroid(v3.add(c, v3.mul(b1, side * L * 0.06)), v3.norm(v3.add(a, v3.mul(b1, side * 0.5))), L * 0.05, L * 0.09, scalec(col, 0.9 + 0.2 * s), 2, 5); }
    if (lod < 2 && P.awns) for (let k = 0; k < n; k += 2) { const c = v3.add(tip, v3.mul(a, -L * (1 - k / n))); tube(M, [c, v3.add(c, v3.mul(v3.norm(v3.add(a, v3.mul(b1, (k % 4 ? 0.3 : -0.3)))), L * 0.9))], [0.0006, 0.0002], 2, col, () => 1, ph); }
    return;
  }
  // 'seed': loose tuft of tiny puffs (meadow grasses)
  const n = lod >= 2 ? 2 : lod ? 4 : 7;
  for (let k = 0; k < n; k++) { const c = v3.add(tip, v3.add(v3.mul(a, -L * rng() * 0.8), [rng.signed() * L * 0.18, 0, rng.signed() * L * 0.18])); spheroid(c, a, L * 0.05, L * 0.1, col, 2, 4); }
}

// LODs (Tsushima rule): the same blades are generated at every LOD (one rng draw per blade, before any LOD
// decision), then a hashed subset is kept and widened — half the blades, ~1.7× the width — so the silhouette and
// coverage hold while triangles drop. Stalks/heads are kept preferentially.
const LOD_KEEP = [1, 0.55, 0.3];
export function buildGrass(P, V, lod = 0) {
  const rng = makeRng(V.seed), M = new MeshB(), ph = V.phase, NO = [];
  const n = Math.max(1, Math.round(P.blades * V.density));
  const nStalk = Math.round(n * (P.headType && P.headType !== 'none' ? P.headRatio ?? 0 : 0));
  const keep = Math.max(LOD_KEEP[Math.min(2, lod)], Math.min(1, 4 / n)), widen = Math.pow(1 / keep, P.lodWiden ?? 0.8);
  let built = 0, stalks = 0;
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * P.clumpRadius, hR = rng(), wR = rng(), tR = rng(), hueR = rng(), bseed = (rng() * 2 ** 31) | 0, kh = rng(), luR = rng();
    const stalk = i < nStalk;
    // low-discrepancy (golden-ratio) selection: keeps ≈ keep·n blades, evenly spread, identical across LODs
    if (((i + 1) * 0.6180339887 + kh * 0.05) % 1 > (stalk ? Math.min(1, keep * 1.6) : keep)) continue;
    const out = [Math.cos(a), 0, Math.sin(a)];
    const len = lerp(P.heightMin, P.heightMax, hR) * V.height * (stalk ? P.stalkHeight ?? 1.3 : 1);
    // RheaGrass: short blades sit in the shade of tall ones (height brightness); a few blades are darker (luma jitter)
    const hRel = hR, tint = (0.85 + 0.27 * tR) * (1 - (P.heightBright ?? 0.3) * (1 - hRel)) * (luR < (P.lumaJitter ?? 0.12) ? 0.72 : 1), hueJ = (hueR * 2 - 1) * (P.bladeHueJitter ?? 6);
    const brng = makeRng(bseed);
    const res = blade(M, [out[0] * r, 0, out[2] * r], out, len, P.width * (0.7 + 0.55 * wR) * (lod ? widen : 1), P, brng, lod, ph, scalec(C(P.baseColor, V.hue + hueJ), tint), scalec(C(P.tipColor, V.hue + hueJ), tint), stalk, NO, stalk ? (P.headWeight ?? 0.3) : 0);
    if (stalk) { seedHead(M, res.tip, res.dir, P, brng, lod, ph, V); stalks++; }
    built++;
  }
  const out = M.finish();
  // blade normals: rounded (set above), then bent toward up so blades never go black side-on
  const N = out.normal, nb = P.normalUp ?? 0.55;
  for (let k = 0; k < NO.length; k += 2) { const i = NO[k] * 3, q = NO[k + 1]; N[i] = q[0]; N[i + 1] = q[1]; N[i + 2] = q[2]; }
  for (let i = 0; i < N.length; i += 3) { const x = N[i] * (1 - nb), y = N[i + 1] * (1 - nb) + nb, z = N[i + 2] * (1 - nb), l = Math.hypot(x, y, z) || 1; N[i] = x / l; N[i + 1] = y / l; N[i + 2] = z / l; }
  out.stats = { blades: built, stalks, tris: out.index.length / 3 };
  return out;
}

// small value noise for edge breakup
const vhash = (x, y) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(vhash(xi, yi), vhash(xi + 1, yi), u), lerp(vhash(xi, yi + 1), vhash(xi + 1, yi + 1), u), v); };
// ---- scatter for grass: jittered-grid coverage + Voronoi clumps (Ghost of Tsushima / sward / Unity-Grass) ----
// Each Voronoi cell is a clump: it shares a lean direction (instance yaw), a height and a colour shift, and pulls
// its members toward its centre. With `tileable` the patch is a square and both the grid and the Voronoi cells
// wrap, so copies of the patch tile seamlessly on a (2R × 2R) grid.
export function scatterGrass(P, K) {
  const rng = makeRng(P.seed * 17 + 3), R = P.patchRadius, tile = !!P.tileable, S = 2 * R;
  const area = tile ? S * S : Math.PI * R * R, n = Math.max(1, Math.round(P.count));
  const cell = Math.max(0.05, P.clumpCell ?? 0.5);
  const ns = Math.max(1, Math.round(area / (cell * cell)));
  // random (not grid) sites: grid-aligned cells read as square blocks once height/colour vary per cell
  const sites = [];
  for (let i = 0; i < ns; i++) sites.push({ x: -R + rng() * S, z: -R + rng() * S, h: rng(), dir: rng() * Math.PI * 2, tint: rng.signed(), hue: rng.signed(), v: Math.floor(rng() * K) });
  const wrap = (d) => (tile ? d - S * Math.round(d / S) : d);
  const nearest = (x, z) => { let best = null, bd = 1e9; for (const s of sites) { const dx = wrap(s.x - x), dz = wrap(s.z - z), d = dx * dx + dz * dz; if (d < bd) { bd = d; best = s; } } return [best, Math.sqrt(bd)]; };
  const gn = Math.max(1, Math.round(Math.sqrt(n * (tile ? 1 : 4 / Math.PI)))), out = [];
  const pull = P.clumpPull ?? 0.25, align = P.clumpAlign ?? 0.6, hv = P.clumpHeight ?? 0.35, ct = P.clumpTint ?? 0.12, cv = P.clumpVariant ?? 0.4;
  for (let i = 0; i < gn; i++) for (let j = 0; j < gn; j++) {
    let x = -R + ((i + rng()) / gn) * S, z = -R + ((j + rng()) / gn) * S;
    const rr = rng(), ry = rng(), rs = rng(), rt = rng(), rv = rng(), rb = rng();
    if (!tile && x * x + z * z > R * R) continue;
    const [c, d] = nearest(x, z);
    // tussocks (SmartCore SmartGrass): a share of the clumps are fuller, longer and greener than the grass round them
    const tus = (P.tussocks ?? 0) > 0 && ((c.dir * 7.1347) % 1) < P.tussocks ? 1 : 0;
    x += wrap(c.x - x) * (pull + 0.35 * tus); z += wrap(c.z - z) * (pull + 0.35 * tus);
    if (tile) { x = ((x + R) % S + S) % S - R; z = ((z + R) % S + S) % S - R; }
    else { const rr2 = Math.hypot(x, z); if (rr2 > R) { x *= R / rr2; z *= R / rr2; } }
    const edge = Math.min(1, d / (cell * 0.75));
    let fade = 1; // soft patch edge (Terra): scale → 0 across a noise-perturbed band instead of a hard circle
    if (!tile && (P.edgeFade ?? 0) > 0) { const rr = Math.hypot(x, z) / R, nz = vnoise(x * 2.3 + P.seed, z * 2.3) - 0.5; fade = Math.min(1, Math.max(0, (1 - rr + nz * (P.edgeNoise ?? 0.5) * P.edgeFade) / P.edgeFade)); fade = fade * fade * (3 - 2 * fade); if (fade < 0.18) continue; }
    const base = lerp(P.scaleMin ?? 0.85, P.scaleMax ?? 1.15, lerp(rs, c.h, hv)) * (1 - hv * 0.35 * edge * edge);
    const yaw = c.dir + (ry * 2 - 1) * Math.PI * (1 - align);
    const tj = (rt * 2 - 1) * (P.tintJitter ?? 0.1) + c.tint * ct, b = 0.92 + 0.14 * rb;
    const tg = tus ? [0.92, 1.06, 0.9] : [1, 1, 1], tsc = tus ? 1 + 0.4 * (1 - edge) : 1;
    out.push({ variant: rv < cv ? c.v : Math.floor(rr * K), x, z, yaw, scale: base * fade * tsc, tint: [b * (1 + tj) * tg[0], b * (1 + tj * 0.3) * tg[1], b * (1 - tj * 0.6) * tg[2]] });
  }
  return out;
}

export function makeGrassVariants(P, K) {
  const rng = makeRng(P.seed * 211 + 5), out = [];
  for (let v = 0; v < K; v++) out.push({ seed: P.seed * 613 + v * 7177, phase: rng(), height: rng.range(0.85, 1.15), density: rng.range(0.8, 1.15), hue: rng.signed() * (P.hueJitter ?? 6), headScale: rng.range(0.85, 1.15) });
  return out;
}

const G = { h: 100, s: 0.55, l: 0.22 }, GT = { h: 85, s: 0.55, l: 0.45 };
const gbase = { seed: 5, variants: 6, count: 220, patchRadius: 1.6, tileable: false, clumpCell: 0.5, clumpPull: 0.12, clumpAlign: 0.6, clumpHeight: 0.25, clumpTint: 0.12, clumpVariant: 0.4, scaleMin: 0.8, scaleMax: 1.2, tintJitter: 0.1, hueJitter: 6, bladeSegs: 5, taper: 1.6, twist: 0.8, spread: 25, bend: 0.4, sag: 1, lean: 0.35, fold: 0.6, roundNormals: 0.6, ao: 0.5, normalUp: 0.55, lodWiden: 0.8, dryTips: 0, headType: 'none', headRatio: 0, headWeight: 0.3, stalkHeight: 1.3, headLen: 0.05, baseColor: G, tipColor: GT, translucency: 0.6, dew: 0, sheen: 0.15, heightBright: 0.3, lumaJitter: 0.12, edgeFade: 0.35, edgeNoise: 0.6, mixSpecies: 'none', mixCount: 0 };
export const GRASS_PRESETS = {
  'Lawn': { ...gbase, count: 420, patchRadius: 1.2, tileable: true, clumpCell: 0.25, clumpPull: 0.1, clumpAlign: 0.2, clumpHeight: 0.2, blades: 14, clumpRadius: 0.03, heightMin: 0.06, heightMax: 0.11, width: 0.004, bladeSegs: 3, bend: 0.25, lean: 0.1, fold: 0.4, spread: 18, translucency: 0.35, baseColor: { h: 105, s: 0.55, l: 0.2 }, tipColor: { h: 95, s: 0.6, l: 0.42 } },
  'Meadow grass': { ...gbase, blades: 18, clumpRadius: 0.05, heightMin: 0.25, heightMax: 0.5, width: 0.006, bend: 0.5, dryTips: 0.15, headType: 'seed', headRatio: 0.12, headLen: 0.05, headColor: { h: 38, s: 0.35, l: 0.6 }, translucency: 0.72, dew: 0.08, mixSpecies: 'Daisy', mixCount: 30 },
  'Wild tall grass': { ...gbase, tussocks: 0.3, count: 160, patchRadius: 1.8, blades: 22, clumpRadius: 0.06, heightMin: 0.55, heightMax: 1.0, width: 0.007, bend: 0.75, spread: 30, lean: 0.5, dryTips: 0.3, headType: 'seed', headRatio: 0.15, stalkHeight: 1.2, headLen: 0.08, headColor: { h: 35, s: 0.3, l: 0.55 } },
  'Golden field (Tsushima)': { ...gbase, count: 260, patchRadius: 2, clumpCell: 0.7, clumpPull: 0.35, clumpAlign: 0.85, clumpHeight: 0.55, clumpTint: 0.2, blades: 16, clumpRadius: 0.05, heightMin: 0.6, heightMax: 1.05, width: 0.008, bend: 0.85, lean: 0.7, sag: 1.2, spread: 18, fold: 0.8, dryTips: 0.45, headType: 'plume', headRatio: 0.08, stalkHeight: 1.12, headLen: 0.09, headWeight: 0.6, translucency: 0.5, baseColor: { h: 62, s: 0.4, l: 0.3 }, tipColor: { h: 46, s: 0.55, l: 0.62 }, dryColor: { h: 40, s: 0.5, l: 0.72 }, headColor: { h: 36, s: 0.35, l: 0.66 } },
  'Prairie': { ...gbase, count: 220, patchRadius: 1.8, clumpCell: 0.6, clumpAlign: 0.75, clumpHeight: 0.5, blades: 20, clumpRadius: 0.06, heightMin: 0.45, heightMax: 0.95, width: 0.006, bend: 0.9, lean: 0.6, dryTips: 0.55, headType: 'seed', headRatio: 0.18, headLen: 0.07, translucency: 0.42, headColor: { h: 40, s: 0.35, l: 0.82 }, baseColor: { h: 45, s: 0.45, l: 0.25 }, tipColor: { h: 48, s: 0.5, l: 0.6 }, dryColor: { h: 45, s: 0.55, l: 0.74 } },
  'Wheat field': { ...gbase, count: 200, patchRadius: 1.6, tileable: true, clumpCell: 0.8, clumpPull: 0.05, clumpAlign: 0.9, clumpHeight: 0.15, clumpVariant: 0.2, blades: 5, clumpRadius: 0.02, heightMin: 0.55, heightMax: 0.7, width: 0.008, bend: 0.15, lean: 0.2, spread: 8, twist: 0.4, headType: 'wheat', headRatio: 0.6, headWeight: 0.5, stalkHeight: 1.35, headLen: 0.08, awns: true, hueJitter: 3, translucency: 0.38, baseColor: { h: 48, s: 0.5, l: 0.42 }, tipColor: { h: 45, s: 0.6, l: 0.62 }, headColor: { h: 42, s: 0.65, l: 0.6 } },
  'Reeds & cattails': { ...gbase, count: 70, patchRadius: 1.4, clumpCell: 0.45, clumpPull: 0.5, clumpAlign: 0.3, blades: 14, clumpRadius: 0.08, heightMin: 1.1, heightMax: 1.7, width: 0.012, bend: 0.25, lean: 0.15, spread: 12, twist: 1.2, taper: 2.2, fold: 0.9, headType: 'cattail', headRatio: 0.2, stalkHeight: 1.05, headLen: 0.22, headWeight: 0.1, translucency: 0.45, dew: 0.15, baseColor: { h: 95, s: 0.45, l: 0.22 }, tipColor: { h: 80, s: 0.45, l: 0.42 }, headColor: { h: 25, s: 0.55, l: 0.22 } },
  'Savanna dry grass': { ...gbase, count: 200, patchRadius: 1.8, blades: 20, clumpRadius: 0.06, heightMin: 0.35, heightMax: 0.75, width: 0.005, bend: 0.65, spread: 35, dryTips: 0.8, headType: 'seed', headRatio: 0.1, translucency: 0.3, headColor: { h: 35, s: 0.4, l: 0.6 }, baseColor: { h: 70, s: 0.35, l: 0.32 }, tipColor: { h: 45, s: 0.45, l: 0.6 }, dryColor: { h: 40, s: 0.4, l: 0.7 } },
  'Tundra (windswept)': { ...gbase, tussocks: 0.35, count: 380, patchRadius: 1.4, tileable: true, clumpCell: 0.3, clumpAlign: 0.95, clumpHeight: 0.4, blades: 16, clumpRadius: 0.04, heightMin: 0.06, heightMax: 0.16, width: 0.004, bladeSegs: 4, bend: 0.85, lean: 0.9, sag: 0.5, spread: 30, dryTips: 0.5, headType: 'seed', headRatio: 0.06, headLen: 0.02, translucency: 0.25, dew: 0.2, baseColor: { h: 100, s: 0.15, l: 0.25 }, tipColor: { h: 80, s: 0.15, l: 0.6 }, dryColor: { h: 60, s: 0.12, l: 0.78 }, headColor: { h: 60, s: 0.1, l: 0.85 } },
  'Tropical broadleaf': { ...gbase, count: 90, patchRadius: 1.4, clumpCell: 0.5, clumpPull: 0.45, blades: 10, clumpRadius: 0.06, heightMin: 0.35, heightMax: 0.7, width: 0.03, bladeSegs: 6, taper: 2.4, bend: 0.65, sag: 0.8, spread: 28, twist: 0.5, fold: 1, roundNormals: 0.8, translucency: 0.85, dew: 0.25, baseColor: { h: 140, s: 0.65, l: 0.17 }, tipColor: { h: 120, s: 0.6, l: 0.45 } },
  'Dewy morning meadow': { ...gbase, count: 240, clumpAlign: 0.4, blades: 18, clumpRadius: 0.05, heightMin: 0.2, heightMax: 0.42, width: 0.006, bend: 0.45, translucency: 1, dew: 1, headType: 'seed', headRatio: 0.06, headColor: { h: 200, s: 0.3, l: 0.85 }, baseColor: { h: 160, s: 0.45, l: 0.15 }, tipColor: { h: 150, s: 0.35, l: 0.55 } },
  'Pampas grass': { ...gbase, count: 12, patchRadius: 1.6, clumpCell: 0.8, clumpPull: 0.1, clumpAlign: 0.3, variants: 4, blades: 70, clumpRadius: 0.18, heightMin: 0.8, heightMax: 1.3, width: 0.01, bend: 1.1, lean: 0.2, spread: 45, dryTips: 0.2, headType: 'plume', headRatio: 0.12, headWeight: 0.5, stalkHeight: 1.9, headLen: 0.45, headColor: { h: 38, s: 0.35, l: 0.82 }, baseColor: { h: 95, s: 0.3, l: 0.26 }, tipColor: { h: 80, s: 0.3, l: 0.48 } },
};
