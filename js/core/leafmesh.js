// 3D leaves from the procedural leaf specs (core/procleaf.js): the outline the tree atlas draws, as a mesh a plant can
// carry. Simple blades, and compound leaves — pinnate, twice and three times pinnate ("fractal"), palmate — laid out
// by leafLayout, which the atlas uses too, so a leaf designed once looks the same on a card and as geometry.
import { v3 } from './rng.js';
import { lerp, mixc, scalec, tube } from './mesh.js';
import { procLeaf, LEAF_SHAPES } from './procleaf.js';
import { triangulate } from './limbweld.js';

const SHAPE_KEYS = ['m', 'n1', 'n2', 'n3', 'aspect', 'tip', 'base', 'margin', 'teeth', 'toothDepth', 'lobes', 'lobeDepth', 'veins', 'curl', 'form', 'cuts'];
// the single-blade part of a spec (what procLeaf understands; compound fields dropped so its cache is shared)
export const leafShapeOf = (spec) => { const o = {}; for (const k of SHAPE_KEYS) if (spec[k] !== undefined) o[k] = spec[k]; return o; };

const profs = new Map();
// half-widths left and right of the midrib at `rows` stations from base to tip, in leaf lengths
export function leafProfile(spec, rows) {
  const sh = leafShapeOf(spec), key = JSON.stringify(sh) + '|' + rows;
  if (profs.has(key)) return profs.get(key);
  const O = procLeaf(sh, 1).outline, out = [];
  for (let i = 0; i < rows; i++) {
    const y = -(0.02 + 0.96 * (i / (rows - 1))); let L = 0, R = 0;
    for (let k = 0; k < O.length; k++) { const a = O[k], b = O[(k + 1) % O.length]; if ((a[1] - y) * (b[1] - y) > 0) continue; const t = Math.abs(b[1] - a[1]) < 1e-9 ? 0 : (y - a[1]) / (b[1] - a[1]), x = a[0] + (b[0] - a[0]) * t; if (x > R) R = x; if (-x > L) L = -x; }
    out.push([L, R]);
  }
  out[rows - 1] = [out[rows - 1][0] * 0.3, out[rows - 1][1] * 0.3];
  if (profs.size > 400) profs.clear();
  profs.set(key, out);
  return out;
}

// v25 the leaf's real outline as a flat mesh: x across, f = 0 base … 1 tip. The outline is thinned to `tol`, holes are
// cut, and every triangle is split along the midrib and along `rows` lines across, so the sheet can bend and fold with
// no gaps. → { P: [[x, f, rim]], T: [a, b, c, …] } or null if it could not be cut (the caller falls back to the profile)
const cuts = new Map();
export function cutLeaf(spec, rows, tol, holes = 0, rib = 0) {
  const sh = leafShapeOf(spec), key = JSON.stringify(sh) + `|${rows}|${tol}|${holes}|${rib}`; if (cuts.has(key)) return cuts.get(key);
  const O = procLeaf(sh, 1).outline.map(([x, y]) => [x, -y]), pts = []; let area = 0; O.forEach((a, i) => { const b = O[(i + 1) % O.length]; area += a[0] * b[1] - a[1] * b[0]; }); if (area < 0) O.reverse();
  const keep = new Uint8Array(O.length), far = O.reduce((b, q, i) => (q[1] > O[b][1] ? i : b), 0), near = O.reduce((b, q, i) => (q[1] < O[b][1] ? i : b), 0), at = (i) => O[i % O.length];
  const dp = (a, b) => { let m = -1, md = tol; const A = at(a), B = at(b), L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1e-9; for (let i = a + 1; i < b; i++) { const q = at(i), d = Math.abs((B[0] - A[0]) * (q[1] - A[1]) - (B[1] - A[1]) * (q[0] - A[0])) / L; if (d > md) { md = d; m = i; } } if (m > 0) { keep[m % O.length] = 1; dp(a, m); dp(m, b); } };
  keep[near] = keep[far] = 1; const f1 = far > near ? far : far + O.length; dp(near, f1); dp(f1, near + O.length);
  const outer = []; O.forEach((q, i) => { if (keep[i]) { outer.push(pts.length); pts.push(q); } });
  const inside = (x, y) => { let c = false; for (let i = 0, j = O.length - 1; i < O.length; j = i++) if ((O[i][1] > y) !== (O[j][1] > y) && x < ((O[j][0] - O[i][0]) * (y - O[i][1])) / (O[j][1] - O[i][1]) + O[i][0]) c = !c; return c; }, HL = [], nh = Math.round(holes * 20);
  for (let k = 0; k < nh; k++) { // small ovals beside the midrib, slanting along the veins, only where the blade surrounds them
    const s = k % 2 ? 1 : -1, cy = 0.24 + 0.5 * ((Math.floor(k / 2) + 0.5) / Math.ceil(nh / 2)), cx = s * spec.aspect * (0.085 + 0.02 * Math.sin(k * 3.1)), a = spec.aspect * 0.045, b = 0.018, E = [];
    for (let j = 0; j < 6; j++) { const t = (j / 6) * Math.PI * 2, u = Math.cos(t) * a, v = Math.sin(t) * b; E.push([cx + u, cy + v + s * u * 0.5]); }
    if (!E.every(([x, y]) => inside(cx + (x - cx) * 1.7, cy + (y - cy) * 1.7))) continue;
    HL.push(E.map((q) => { pts.push(q); return pts.length - 1; }));
  }
  const flat = triangulate(pts, outer, HL); let out = null;
  if (flat) {
    const nRim = pts.length, P = [], T = [], ids = new Map(), id = (x, y, rim) => { const k = Math.round(x * 1e5) + ',' + Math.round(y * 1e5); let i = ids.get(k); if (i === undefined) { i = P.length; ids.set(k, i); P.push([x, y, rim]); } else P[i][2] = Math.max(P[i][2], rim); return i; };
    for (let i = 0; i < nRim; i++) id(pts[i][0], pts[i][1], 1);
    const split = (poly, ax, c) => { const A = [], B = []; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], d = p[ax] - c, e = q[ax] - c; if (d <= 1e-7) A.push(p); if (d >= -1e-7) B.push(p); if ((d < -1e-7 && e > 1e-7) || (d > 1e-7 && e < -1e-7)) { const lo = d < e ? p : q, hi = d < e ? q : p, t = (c - lo[ax]) / (hi[ax] - lo[ax]), m = [lo[0] + (hi[0] - lo[0]) * t, lo[1] + (hi[1] - lo[1]) * t]; m[ax] = c; A.push(m); B.push(m); } }); return [A, B].filter((x) => x.length > 2); };
    for (let t = 0; t < flat.length; t += 3) { let L = [[pts[flat[t]], pts[flat[t + 1]], pts[flat[t + 2]]]]; L = L.flatMap((q) => split(q, 0, 0)); if (rib) for (const c of [-rib, rib]) L = L.flatMap((q) => split(q, 0, c)); for (let r = 1; r < rows; r++) L = L.flatMap((q) => split(q, 1, r / rows)); for (const q of L) { const v = q.map((p) => id(p[0], p[1], 0)); for (let k = 1; k + 1 < v.length; k++) if (v[0] !== v[k] && v[k] !== v[k + 1] && v[0] !== v[k + 1]) T.push(v[0], v[k], v[k + 1]); } }
    // the stalk joins at the bottom of the notch, so that is where the blade starts; the lobes beside it hang behind
    let y0 = 1; for (const [x, y] of P) if (Math.abs(x) < 1e-6) y0 = Math.min(y0, y);
    if (y0 < 0.4) for (const q of P) q[1] -= y0;
    out = { P, T, y0: y0 < 0.4 ? y0 : 0 };
  }
  if (cuts.size > 200) cuts.clear();
  cuts.set(key, out); return out;
}
const isCut = (spec) => !!spec.form || (spec.margin === 'lobed' && (spec.lobes ?? 0) > 0);
function cutBlade(M, o, C) {
  const { base, len, fine = false, droop = 0, fold = 0.2, ruffle = 0, twist = 0, width = 1, c0, c1 = c0, vein = null, edge = null, r = 0.8, g0 = 0.3, g1 = 1, ph = 0, spec } = o, K = 14, fr = [];
  let t = v3.norm(o.T), n = v3.sub(o.N, v3.mul(t, v3.dot(o.N, t))); n = v3.len(n) < 1e-6 ? v3.perp(t) : v3.norm(n); let p = base; const T0 = t;
  for (let i = 0; i <= K; i++) { const f = i / K; if (i) { const S0 = v3.cross(t, n), a = -(droop / K) * (0.4 + 1.2 * f); t = v3.rot(t, S0, a); n = v3.rot(n, S0, a); p = v3.add(p, v3.mul(t, len / K)); } fr.push([p, v3.rot(v3.cross(t, n), t, twist * f), v3.rot(n, t, twist * f), t]); }
  const hw = (spec.aspect ?? 0.6) * 0.5, ids = C.P.map(([x, y, rim]) => {
    const f = Math.max(0, Math.min(1, y)), q = Math.min(K - 1e-6, f * K), i = Math.floor(q), k = q - i, [A, B] = [fr[i], fr[i + 1]], S = v3.norm(v3.lerp(A[1], B[1], k)), nn = v3.norm(v3.lerp(A[2], B[2], k)), w = x * len * width, au = Math.min(1, Math.abs(x) / hw);
    const col = mixc(c0, c1, f), cc = Math.abs(x) < 1e-6 && vein ? (fine ? vein : mixc(col, vein, 0.45)) : edge && rim ? mixc(col, edge, 0.55) : scalec(col, 0.92 + 0.12 * au);
    const sg = Math.sign(x), ang = f * 9 * Math.PI + ph * 10 + sg * 2.1 * au, v = M.v(v3.add(v3.add(v3.add(v3.lerp(A[0], B[0], k), v3.mul(T0, Math.min(0, y) * len)), v3.mul(S, w)), v3.mul(nn, Math.abs(w) * fold + ruffle * Math.abs(w) * Math.pow(au, 0.5) * Math.sin(ang))), cc, r, lerp(g0, g1, f), ph, Math.max(0, y + C.y0), 0.5 + Math.max(-1, Math.min(1, x / hw)) * 0.5);
    if (M.skin) { const up = v3.norm(v3.cross(S, v3.norm(v3.lerp(A[3], B[3], k)))), face = v3.dot(up, nn) < 0 ? v3.mul(up, -1) : up, sl = sg * (fold + ruffle * 1.5 * Math.sqrt(au) * Math.sin(ang)) + ruffle * Math.abs(w) * Math.sqrt(au) * Math.cos(ang) * 2.1 / (hw * len * width), al = (ruffle * Math.abs(w) * Math.sqrt(au) * Math.cos(ang) * 9 * Math.PI) / len; (M.given ??= []).push([v, v3.norm(v3.sub(v3.sub(face, v3.mul(S, sl)), v3.mul(v3.norm(v3.lerp(A[3], B[3], k)), al)))]); }
    return v;
  });
  for (const i of C.T) M.idx.push(ids[i]);
  return fr[K][0];
}

/**
 * One blade into MeshB M. o: base, T (along), N (the face the upper side looks to), len, spec, rows, cols (odd → has a
 * midrib column), droop (rad the tip bends away from N), fold (tan of the V), ruffle, twist, width (× the spec's),
 * c0 → c1 (base → tip colour), vein (midrib colour), edge (margin colour), r / g0 / g1 / ph (wind), holes (0–1: share
 * of the inner quads left out — fenestrated leaves; needs cols ≥ 5), tears (0–1: share of rows notched to the midrib).
 */
export function blade(M, o) {
  const { base, len, spec, droop = 0, fold = 0.2, ruffle = 0, twist = 0, width = 1, c0, c1 = c0, vein = null, edge = null, r = 0.8, g0 = 0.3, g1 = 1, ph = 0, holes = 0, tears = 0 } = o; let { cols = 3, rows = 8 } = o; if (M.skin && rows >= 8) rows = Math.round(rows * (ruffle > 0.05 ? 1.3 : 1.1)); const waves = (M.skin ? 5.6 : 9) * Math.PI; // v46 fewer, broader waves: a wavy edge needs a few rows to each wave
  const XS = M.skin && cols >= 5 && !(holes > 0) ? (edge ? [-1, -0.84, 0, 0.84, 1] : vein ? [-1, -0.12, 0, 0.12, 1] : null) : null; if (XS) cols = XS.length; // the midrib's colour stays on the midrib
  const prof = leafProfile(spec, rows), ids = [];
  let t = v3.norm(o.T), n = v3.sub(o.N, v3.mul(t, v3.dot(o.N, t))); n = v3.len(n) < 1e-6 ? v3.perp(t) : v3.norm(n);
  let p = base;
  const hash = (i, j) => { const x = Math.sin(i * 127.1 + j * 311.7 + ph * 74.7) * 43758.5453; return x - Math.floor(x); };
  for (let i = 0; i < rows; i++) {
    const f = i / (rows - 1);
    if (i) { const S0 = v3.cross(t, n), a = -(droop / (rows - 1)) * (0.4 + 1.2 * f); t = v3.rot(t, S0, a); n = v3.rot(n, S0, a); p = v3.add(p, v3.mul(t, len / (rows - 1))); }
    const S = v3.rot(v3.cross(t, n), t, twist * f), nn = v3.rot(n, t, twist * f), row = [], col = mixc(c0, c1, f);
    const torn = tears > 0 && i > 1 && i < rows - 2 && hash(i, 9) < tears ? 0.45 : 1;
    for (let j = 0; j < cols; j++) {
      const u = XS ? XS[j] : cols === 1 ? 0 : (j / (cols - 1)) * 2 - 1, au = Math.abs(u), w = (u < 0 ? prof[i][0] : prof[i][1]) * len * width * (au > 0.9 ? torn : 1);
      const lift = au * w * fold + ruffle * w * Math.pow(au, 1.5) * Math.sin(f * waves + ph * 10 + u * 2.1);
      const cc = au < 0.01 && vein ? (M.skin && (!XS || edge) ? mixc(col, vein, 0.35) : vein) : edge && au > 0.9 ? mixc(col, edge, 0.55) : scalec(col, 0.92 + 0.12 * au);
      row.push(M.v(v3.add(v3.add(p, v3.mul(S, u * w)), v3.mul(nn, lift)), cc, r, lerp(g0, g1, f), ph, f, 0.5 + u * 0.5));
    }
    ids.push(row);
  }
  if (!(holes > 0 && cols >= 5)) M.sheet?.(rows, cols);
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) {
    if (holes > 0 && cols >= 5 && j > 0 && j < cols - 2 && i > 0 && i < rows - 2 && hash(i, j) < holes) continue;
    M.idx.push(ids[i][j], ids[i][j + 1], ids[i + 1][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]);
  }
  return p; // the tip
}

/**
 * Where the leaflets of a compound leaf sit, flat, in leaf space (base (0, 0), tip (0, −1), like procLeaf).
 * spec.compound: 'pinnate' | 'bipinnate' | 'tripinnate' | 'palmate' | 'trifoliate'; leaflets (pairs, or the count for
 * palmate), leafletLen (× the rachis), leafletAngle°, petiole (share of the length before the first leaflet),
 * taper (0 = widest in the middle … 1 = widest at the base, fern-like), spread° (palmate).
 * → { leaves: [{ x, y, ang, len }], stems: [[x0, y0, x1, y1, order]], width } or null for a simple leaf.
 */
export function leafLayout(spec) {
  const type = spec.compound || 'none';
  if (type === 'none') return null;
  const n = Math.max(1, Math.round(spec.leaflets ?? 5)), A = ((spec.leafletAngle ?? 55) * Math.PI) / 180, pet = spec.petiole ?? 0.18, ll = spec.leafletLen ?? 0.3, taper = spec.taper ?? 0.3;
  const leaves = [], stems = [];
  const pinna = (x0, y0, ang, len, depth, pairs) => {
    const dx = Math.sin(ang), dy = -Math.cos(ang);
    stems.push([x0, y0, x0 + dx * len, y0 + dy * len, depth]);
    for (let k = 0; k < pairs; k++) {
      const tt = (k + 0.5) / pairs, f = pet + (1 - pet) * (k + 0.4) / (pairs + 0.2), size = lerp(0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, tt + 0.15)), 1.1 - 0.85 * tt, taper);
      const px = x0 + dx * len * f, py = y0 + dy * len * f;
      for (const sd of [1, -1]) {
        if (depth > 1) pinna(px, py, ang + sd * A, len * Math.min(0.62, ll * 1.7) * size, depth - 1, Math.max(2, Math.round(pairs * 0.7)));
        else leaves.push({ x: px, y: py, ang: ang + sd * A, len: len * ll * size });
      }
    }
    if (depth > 1) pinna(x0 + dx * len, y0 + dy * len, ang, len * ll * 0.9, depth - 1, Math.max(2, Math.round(pairs * 0.5)));
    else leaves.push({ x: x0 + dx * len, y: y0 + dy * len, ang, len: len * ll * (1 - 0.4 * taper) });
  };
  if (type === 'palmate' || type === 'trifoliate') {
    const k = type === 'trifoliate' ? 3 : n, sp = (((spec.spread ?? (type === 'trifoliate' ? 70 : 95)) * Math.PI) / 180);
    stems.push([0, 0, 0, -pet, 1]);
    for (let i = 0; i < k; i++) { const a = k === 1 ? 0 : -sp + (2 * sp * i) / (k - 1); leaves.push({ x: 0, y: -pet, ang: a, len: (1 - pet) * (0.55 + 0.45 * Math.cos(a * 0.85)) }); }
  } else pinna(0, 0, 0, 1 / (1 + ll * 0.75), type === 'tripinnate' ? 3 : type === 'bipinnate' ? 2 : 1, n);
  let width = 0; for (const q of leaves) width = Math.max(width, Math.abs(q.x), Math.abs(q.x + Math.sin(q.ang) * q.len));
  return { leaves, stems, width: width * 2 };
}

/**
 * A whole leaf — simple or compound — into M. Same options as blade, plus lod (0–2), stemColor. A compound leaf is
 * laid out flat by leafLayout and bent as one sheet (droop along its rachis); at LOD 2 it is one blade of the same
 * overall width.
 */
export function buildLeaf(M, o) {
  const lay = leafLayout(o.spec), lod = o.lod ?? 0;
  if (!lay && isCut(o.spec) && lod < 2) { const C = cutLeaf(o.spec, o.small ? 1 : lod ? 3 : o.fine ? 7 : 5, o.small ? 0.075 : lod ? 0.04 : o.fine ? 0.006 : 0.013, lod ? 0 : o.holes || 0, !lod && o.fine ? 0.012 : 0); if (C) return cutBlade(M, o, C); } // v25 lobes, slits and holes as they are drawn
  if (!lay) return blade(M, { ...o, rows: o.rows ?? [12, 7, 4][lod], cols: o.cols ?? [5, 3, 3][lod] });
  if (lod >= 2 || (lod === 1 && lay.leaves.length > 150)) return blade(M, { ...o, spec: { ...LEAF_SHAPES.elliptic, aspect: Math.min(1.2, Math.max(0.2, lay.width)), tip: 0.3 }, rows: 5, cols: 3, holes: 0, tears: 0 });
  const L = o.len, K = 9, fr = [];
  let t = v3.norm(o.T), n = v3.sub(o.N, v3.mul(t, v3.dot(o.N, t))); n = v3.len(n) < 1e-6 ? v3.perp(t) : v3.norm(n);
  let p = o.base;
  for (let i = 0; i <= K; i++) { const f = i / K; if (i) { const S0 = v3.cross(t, n), a = -((o.droop ?? 0) / K) * (0.4 + 1.2 * f); t = v3.rot(t, S0, a); n = v3.rot(n, S0, a); p = v3.add(p, v3.mul(t, (L * 1.08) / K)); } fr.push({ p, t, n, s: v3.cross(t, n) }); }
  const at = (x, y) => { const f = Math.max(0, Math.min(K - 1e-6, (-y / 1.08) * K)), i = Math.floor(f), a = fr[i], b = fr[i + 1], k = f - i, s = v3.norm(v3.lerp(a.s, b.s, k)), nn = v3.norm(v3.lerp(a.n, b.n, k)); return { p: v3.add(v3.add(v3.lerp(a.p, b.p, k), v3.mul(s, x * L)), v3.mul(nn, Math.abs(x) * L * (o.fold ?? 0.2) * 0.5)), t: v3.norm(v3.lerp(a.t, b.t, k)), n: nn, s }; };
  const sc = o.stemColor || scalec(o.c0, 0.75), gAt = (y) => lerp(o.g0 ?? 0.3, o.g1 ?? 1, Math.min(1, -y));
  if (lod < 2) for (const [x0, y0, x1, y1, d] of lay.stems) {
    const a = at(x0, y0), m = at((x0 + x1) / 2, (y0 + y1) / 2), b = at(x1, y1), rad = L * (d >= 2 ? 0.012 : 0.007) * (o.stemWidth ?? 1);
    tube(M, [a.p, m.p, b.p], [rad, rad * 0.8, rad * 0.5], 3, sc, () => gAt((y0 + y1) / 2), o.ph ?? 0);
  }
  const many = lay.leaves.length > 300, rows = lod ? 3 : many ? 3 : 4, cols = lod || many ? 2 : 3, sh = leafShapeOf(o.spec);
  for (const q of lay.leaves) {
    const F = at(q.x, q.y), dir = v3.add(v3.mul(F.t, Math.cos(q.ang)), v3.mul(F.s, Math.sin(q.ang)));
    blade(M, { ...o, base: F.p, T: dir, N: F.n, len: q.len * L, spec: sh, rows, cols, droop: (o.droop ?? 0) * 0.5, holes: 0, tears: 0, g0: gAt(q.y), g1: Math.min(1, gAt(q.y) + 0.15), ph: (o.ph ?? 0) + q.x * 3.1 + q.y * 1.7 });
  }
  return fr[K].p;
}
