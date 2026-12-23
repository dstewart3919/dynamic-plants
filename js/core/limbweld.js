// Limb joints built as one surface (v21 "sockets"; v19.11 cut whole quads and zipped to the limb, which could not join
// thin limbs, limbs side by side, or shallow ones). The idea is still Modular Tree's manifold mesher (GPL-3, method only):
// the parent leaves an opening and the limb grows out of its edge. Here the opening is made to fit the limb:
//   foot ring — one point per limb side, on the parent's own surface just outside where the limb's skin leaves it
//               (found by casting the skin lines against the parent's real triangles), plus a point wherever that
//               outline crosses one of the parent's rings or columns.
//   patch     — every parent quad the foot touches is dropped and what is left of it outside the foot is re-triangulated,
//               quad by quad. Each patch triangle lies inside one parent quad, so the patch is exactly the parent's
//               surface, texture and wind — no dent where a triangle would otherwise span a column of a round tube.
//               Limbs side by side, and whorls right round a stem, simply share quads.
//   strip     — foot ring → knee ring (a Bézier fillet through the true intersection, one knee point per foot point, so
//               the collar follows a round parent between a coarse limb's corners) → the limb's first ring. Limbs with
//               few sides get the light joint instead: foot ring straight to the first ring.
//               A strip that would fold inside out (a coarse limb nearly along its parent) is not built: that limb
//               keeps its overlap.
// Texture: the limb's UV chart continues the parent's — same texel scale, anchored where the parent's bark runs straight
// on along the limb (its underside for a rising limb), turned 180° for a drooping one — and the strip blends from the
// parent's chart to the limb's, so bark flows across the joint. A branching surface cannot be tiled without a break
// somewhere: it is one short edge in the crotch, where a real tree has its branch-bark ridge.
// Wind: foot vertices carry the parent's wind data and the strip blends to the limb's, so nothing tears (see meshTree).
import { v3 } from './rng.js';

const TAU = Math.PI * 2;
// why the last planLimb / tryWeld call gave up (debug: meshTree copies it into `jointLog`)
export const weldWhy = { r: '' };
const no = (reason) => { weldWhy.r = reason; return null; };
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// rotation-minimising frames, exactly as tubeMesh builds its rings (ring vertex j sits at angle TAU*j/segs from N
// toward B = T × N)
export function tubeFrames(pts) {
  const n = pts.length, T = [], N = [], B = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    T.push(v3.norm(v3.sub(b, a)));
  }
  let Nc = v3.perp(T[0]);
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const ax = v3.cross(T[i - 1], T[i]);
      const l = v3.len(ax);
      if (l > 1e-6) Nc = v3.rot(Nc, v3.mul(ax, 1 / l), Math.atan2(l, v3.dot(T[i - 1], T[i])));
      Nc = v3.norm(v3.sub(Nc, v3.mul(T[i], v3.dot(Nc, T[i]))));
    }
    N.push(Nc); B.push(v3.cross(T[i], Nc));
  }
  return { T, N, B };
}

export const arcLen = (pts) => { const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + v3.dist(pts[i - 1], pts[i])); return S; };

// closest point to X on polyline segments ia..ib-1 → { i, f, d, Q, s }
function nearestSeg(pts, S, X, ia = 0, ib = pts.length - 1) {
  let best = null;
  for (let i = Math.max(0, ia); i < Math.min(pts.length - 1, ib); i++) {
    const A = pts[i], AB = v3.sub(pts[i + 1], A), L2 = v3.dot(AB, AB);
    const f = L2 > 1e-12 ? Math.max(0, Math.min(1, v3.dot(v3.sub(X, A), AB) / L2)) : 0;
    const Q = v3.add(A, v3.mul(AB, f)), d = v3.dist(X, Q);
    if (!best || d < best.d) best = { i, f, d, Q, s: S[i] + f * Math.sqrt(L2) };
  }
  return best;
}
// point at arc length t (clamped to the ends)
function atArc(pts, S, t) {
  let i = 0;
  while (i < pts.length - 2 && S[i + 1] < t) i++;
  const L = S[i + 1] - S[i], f = L > 1e-9 ? Math.max(0, Math.min(1, (t - S[i]) / L)) : 0;
  return { i, f, P: v3.lerp(pts[i], pts[i + 1], f) };
}
// ---------- 2D helpers (the parent's unrolled surface: x = angle × radius, y = arc length) ----------
const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const polyArea = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const inPoly = (p, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L > 1e-18 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
const segsCross = (p, q, a, b, eps) => { // proper crossing, or one touching the other's inside
  const d1 = cross2(p, q, a), d2 = cross2(p, q, b), d3 = cross2(a, b, p), d4 = cross2(a, b, q);
  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) return true;
  const on = (r, u, w, d) => Math.abs(d) <= eps && Math.min(u[0], w[0]) - 1e-12 <= r[0] && r[0] <= Math.max(u[0], w[0]) + 1e-12 && Math.min(u[1], w[1]) - 1e-12 <= r[1] && r[1] <= Math.max(u[1], w[1]) + 1e-12;
  return on(a, p, q, d1) || on(b, p, q, d2) || on(p, a, b, d3) || on(q, a, b, d4);
};

// one hole inside one outline, both counter-clockwise and seen in order from the hole's centre: joined by walking round
// the two together, so every triangle stays local (ear clipping can fan across several columns of a curved parent)
function zipRings(pts, outer, hole) {
  let cx = 0, cy = 0; for (const i of hole) { cx += pts[i][0] / hole.length; cy += pts[i][1] / hole.length; }
  const angOf = (i) => Math.atan2(pts[i][1] - cy, pts[i][0] - cx), M = outer.length, N = hole.length;
  let o0 = 0, bd = Infinity; const a0 = angOf(hole[0]);
  for (let k = 0; k < M; k++) { const d = Math.abs(wrapA(angOf(outer[k]) - a0)); if (d < bd) { bd = d; o0 = k; } }
  const aO = [wrapA(angOf(outer[o0]) - a0)], aF = [0];
  for (let k = 1; k <= M; k++) { const st = wrapA(angOf(outer[(o0 + k) % M]) - angOf(outer[(o0 + k - 1) % M])); if (st <= 1e-6) return null; aO.push(aO[k - 1] + st); }
  for (let m = 1; m <= N; m++) { const st = wrapA(angOf(hole[m % N]) - angOf(hole[m - 1])); if (st <= 1e-6) return null; aF.push(aF[m - 1] + st); }
  if (Math.abs(aO[M] - aO[0] - TAU) > 0.01 || Math.abs(aF[N] - TAU) > 0.01) return null;
  const out = []; let k = 0, m = 0;
  while (k < M || m < N) {
    const stepO = m >= N || (k < M && aO[k + 1] <= aF[m + 1]);
    const t = stepO ? [outer[(o0 + k) % M], outer[(o0 + k + 1) % M], hole[m % N]] : [outer[(o0 + k) % M], hole[(m + 1) % N], hole[m % N]];
    if (cross2(pts[t[0]], pts[t[1]], pts[t[2]]) <= 0) return null;
    out.push(...t);
    if (stepO) k++; else m++;
  }
  return out;
}

/**
 * Triangulate a polygon with holes. pts: [[x, y]]; outer: point indices (any winding); holes: arrays of point indices.
 * Every listed point becomes a triangle corner (no T-junctions). → flat [a, b, c, …] with counter-clockwise triangles,
 * or null if it could not finish (the caller then leaves the surface as it was).
 */
export function triangulate(pts, outer, holes) {
  const ringOf = (idx, ccw) => { const P = idx.map((i) => pts[i]); return (polyArea(P) > 0) === ccw ? idx.slice() : idx.slice().reverse(); };
  let poly = ringOf(outer, true), scale = 0;
  for (const i of poly) scale = Math.max(scale, Math.abs(pts[i][0]), Math.abs(pts[i][1]));
  const eps = 1e-10 * Math.max(1e-6, scale * scale);
  const rest = holes.map((h) => ringOf(h, false));
  const same = (i, j) => i === j || (pts[i][0] === pts[j][0] && pts[i][1] === pts[j][1]);
  while (rest.length) { // bridge the hole nearest the outline first
    let best = null;
    for (let hk = 0; hk < rest.length; hk++) for (let hi = 0; hi < rest[hk].length; hi++) for (let pi = 0; pi < poly.length; pi++) {
      const a = pts[rest[hk][hi]], b = pts[poly[pi]], d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
      if (!best || d < best.d) {
        let ok = true;
        const hit = (ring) => { for (let q = 0; q < ring.length && ok; q++) { const u = ring[q], w = ring[(q + 1) % ring.length]; if (same(u, rest[hk][hi]) || same(w, rest[hk][hi]) || same(u, poly[pi]) || same(w, poly[pi])) { // edges at the ends: only a pass through their other end counts
          const o = same(u, rest[hk][hi]) || same(u, poly[pi]) ? w : u; if (!same(o, rest[hk][hi]) && !same(o, poly[pi]) && segDist(pts[o], a, b) < Math.sqrt(eps)) ok = false; continue; } if (segsCross(a, b, pts[u], pts[w], eps)) ok = false; } };
        hit(poly); for (const r of rest) hit(r);
        if (ok) { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (!inPoly(m, poly.map((i) => pts[i]))) ok = false; }
        if (ok) best = { d, hk, hi, pi };
      }
    }
    if (!best) return null;
    const H = rest.splice(best.hk, 1)[0], loop = [...H.slice(best.hi), ...H.slice(0, best.hi), H[best.hi]];
    poly = [...poly.slice(0, best.pi + 1), ...loop, ...poly.slice(best.pi)];
  }
  const out = [], V = poly;
  while (V.length > 3) { // clip the ear with the shortest new edge
    let bi = -1, bd = Infinity;
    for (let i = 0; i < V.length; i++) {
      const ia = V[(i + V.length - 1) % V.length], ib = V[i], ic = V[(i + 1) % V.length], a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross2(a, b, c) <= eps) continue;
      const d = (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2;
      if (d >= bd) continue;
      let clear = true;
      for (let q = 0; q < V.length && clear; q++) { const iq = V[q]; if (same(iq, ia) || same(iq, ib) || same(iq, ic)) continue; const r = pts[iq]; if (cross2(a, b, r) >= -eps && cross2(b, c, r) >= -eps && cross2(c, a, r) >= -eps) clear = false; }
      if (clear) { bi = i; bd = d; }
    }
    if (bi < 0) return null;
    out.push(V[(bi + V.length - 1) % V.length], V[bi], V[(bi + 1) % V.length]);
    V.splice(bi, 1);
  }
  if (cross2(pts[V[0]], pts[V[1]], pts[V[2]]) <= eps) return null;
  out.push(V[0], V[1], V[2]);
  return out;
}

// how close a new ring may come to ring i: tubeMesh tilts a ring at a bend (central-difference tangent), so a new
// ring nearer than ~ r·tan(bend) would cross it and fold the surface
const foldGap = (pts, rad, i) => {
  if (i <= 0 || i >= pts.length - 1) return 1e-3;
  const c = v3.dot(v3.norm(v3.sub(pts[i], pts[i - 1])), v3.norm(v3.sub(pts[i + 1], pts[i])));
  return rad[i] * Math.tan(Math.min(1.2, Math.acos(Math.max(-1, Math.min(1, c))))) * 1.2 + 1e-3;
};

// the limb from arc length t0 on, with two short extra rings (so the fillet has close neighbours to bend over)
function trimFrom(wb, ks, t0, rc) {
  const tEnd = ks[ks.length - 1], ts = [t0], gap = ks.map((_, i) => foldGap(wb.pts, wb.rad, i));
  const clear = (t) => ks.every((s, i) => i === 0 || i === ks.length - 1 || Math.abs(t - s) > gap[i]);
  const nextOrig = (t) => ks.find((s) => s > t + 1e-6);
  { const t = t0 + 0.6 * rc, nx = nextOrig(t0); if (nx !== undefined && t < nx - 0.25 * rc && t < tEnd - 0.5 * rc && clear(t)) ts.push(t); }
  const pts = [], rad = [], attr = [];
  for (const t of ts) { const a = atArc(wb.pts, ks, t); pts.push(a.P); rad.push(wb.rad[a.i] + (wb.rad[a.i + 1] - wb.rad[a.i]) * a.f); attr.push(wb.attr[a.i]); }
  let tl = ts[ts.length - 1];
  for (let i = 0; i < ks.length; i++) {
    const last = i === ks.length - 1;
    if ((ks[i] > tl + Math.max(0.15 * rc, gap[i]) && !last) || (last && ks[i] > tl + 1e-4)) { pts.push(wb.pts[i]); rad.push(wb.rad[i]); attr.push(wb.attr[i]); tl = ks[i]; }
  }
  return { pts, rad, attr };
}

// ---------- sockets ----------
/**
 * One limb's socket on its parent, before anything is cut.
 * P  = parent record { pts, rad, S, F, shape(y, a) | null, segs, row, v0, n } as meshed; PA = the mesh's positions.
 * wb = the limb's centreline from the parent node { pts, rad, attr }, without a collar; Nf = the limb's sides.
 * o  = { minR, flare (0..1 → how far outside the limb the foot ring sits) }.
 * The limb is fitted to the parent AS MESHED (its triangles), not to the round tube: on a coarse parent the facets lie
 * well inside the round surface, which is a lot for a thin limb. Each skin line of the limb is cast against the
 * parent's triangles; the hit's quad and place in it are the foot's coordinates (column + fraction, arc length).
 * → { kid, c0, T0, N0, B0, rc, Rp, ct, Tp, E: [3D exits], F: [[x, y]] foot ring unrolled (x = column × facet width), aC } or null
 */
function planSocket(P, wb, Nf, o, PA) {
  if (!wb || wb.pts.length < 2) return no('short');
  const PP = P.pts, PS = P.S, PR = P.rad, nP = PP.length, { segs, row, v0 } = P, D = TAU / segs;
  const ks = arcLen(wb.pts), total = ks[ks.length - 1];
  const h0 = nearestSeg(PP, PS, wb.pts[0]);
  if (!h0) return no('parent');
  const Rp = PR[h0.i] + (PR[h0.i + 1] - PR[h0.i]) * h0.f;
  const rAt = (t) => { const a = atArc(wb.pts, ks, t); return wb.rad[a.i] + (wb.rad[a.i + 1] - wb.rad[a.i]) * a.f; };
  const rc = rAt(Math.min(total, Rp));
  if (rc > 0.86 * Rp) return no('fork');
  if (rc < (o.minR ?? 0)) return no('thin');
  const d0 = v3.norm(v3.sub(atArc(wb.pts, ks, Math.min(total, Rp + 2 * rc)).P, wb.pts[0]));
  const Tp = v3.norm(v3.sub(PP[h0.i + 1], PP[h0.i]));
  const ct0 = v3.dot(d0, Tp), st = Math.sqrt(Math.max(0, 1 - ct0 * ct0));
  if (st < 0.24) return no('along'); // within ~14° of the parent: runs along inside it
  const tLim = Math.min(total - 1.2 * rc, (1.8 * Rp) / st + 3 * rc);
  if (tLim <= Rp * 0.5) return no('stub');
  // the parent's triangles the limb can leave through: rows near the joint, the half of the tube the limb points out of
  const reach = tLim * Math.abs(ct0) + 1.6 * Rp;
  let ia = h0.i, ib = h0.i + 1;
  while (ia > 0 && PS[ia] > h0.s - (ct0 < 0 ? reach : 1.6 * Rp)) ia--;
  while (ib < nP - 1 && PS[ib] < h0.s + (ct0 > 0 ? reach : 1.6 * Rp)) ib++;
  const vp = (i, j) => { const v = (v0 + i * row + j) * 3; return [PA[v], PA[v + 1], PA[v + 2]]; };
  const dR = v3.norm(v3.sub(d0, v3.mul(Tp, ct0)));
  const tri = [];
  for (let i = ia; i < ib; i++) for (let j = 0; j < segs; j++) {
    const a = vp(i, j), b = vp(i, j + 1), c = vp(i + 1, j), d = vp(i + 1, j + 1);
    if (v3.dot(v3.norm(v3.sub(v3.mul(v3.add(a, d), 0.5), v3.mul(v3.add(PP[i], PP[i + 1]), 0.5))), dR) < -0.35) continue; // faces away from the limb
    tri.push([a, v3.sub(b, a), v3.sub(c, a), i, j, 0], [b, v3.sub(d, b), v3.sub(c, b), i, j, 1]);
  }
  // first place a segment A→B leaves the mesh (outward-facing triangle) → { f, i, col, y, X }, or 'in' if it enters first
  const cast = (A, B) => {
    const dir = v3.sub(B, A); let best = null;
    for (const T of tri) {
      const pv = v3.cross(dir, T[2]), det = v3.dot(T[1], pv);
      if (Math.abs(det) < 1e-14) continue;
      const tv = v3.sub(A, T[0]), u = v3.dot(tv, pv) / det; if (u < -1e-6 || u > 1 + 1e-6) continue;
      const qv = v3.cross(tv, T[1]), w = v3.dot(dir, qv) / det; if (w < -1e-6 || u + w > 1 + 1e-6) continue;
      const f = v3.dot(T[2], qv) / det; if (f < 0 || f > 1 || (best && f >= best.f)) continue;
      best = { f, out: det < 0, T, u, w }; // det = −dir · (e1 × e2): negative when leaving through the front
    }
    if (!best) return null;
    if (!best.out) return 'in';
    const [, , , i, j, half] = best.T, fx = half ? 1 - best.w : best.u, fy = half ? best.u + best.w : best.w;
    return { f: best.f, i, col: j + fx, y: PS[i] + fy * (PS[i + 1] - PS[i]), X: v3.add(A, v3.mul(dir, best.f)) };
  };
  const exit = (dir) => { // along the limb's skin line at `dir`
    const X = (t) => v3.add(atArc(wb.pts, ks, t).P, v3.mul(dir, rAt(t))), step = Math.max(rc, Rp / 2);
    let A = v3.add(wb.pts[0], v3.mul(dir, 0.3 * rAt(0)));
    for (let t = step; ; t += step) { const tt = Math.min(t, tLim), B = X(tt), h = cast(A, B); if (h === 'in') return null; if (h) { h.t = Math.max(0, tt - step) + h.f * (tt - Math.max(0, tt - step)); return h; } if (tt >= tLim) return null; A = B; }
  };
  // first guess at where the limb is clear of the parent, then the limb's own first ring and its frame (as tubeMesh builds it)
  let t0 = 0;
  { const Nc = v3.perp(d0), Bc = v3.cross(d0, Nc); for (let k = 0; k < 6; k++) { const b = (TAU * k) / 6, e = exit(v3.add(v3.mul(Nc, Math.cos(b)), v3.mul(Bc, Math.sin(b)))); if (!e) return no('noexit'); t0 = Math.max(t0, e.t); } }
  let kid = null, c0, T0, N0, B0, E = null;
  for (let pass = 0; pass < 3; pass++) {
    const tr = t0 + 0.35 * rc;
    if (tr > total - 1.2 * rc) return no('shortLimb');
    kid = trimFrom(wb, ks, tr, rc);
    if (kid.pts.length < 2) return no('shortLimb');
    c0 = kid.pts[0]; T0 = v3.norm(v3.sub(kid.pts[1], c0)); N0 = v3.perp(T0); B0 = v3.cross(T0, N0);
    E = []; let tm = 0;
    for (let j = 0; j < Nf; j++) { const a = (TAU * j) / Nf, e = exit(v3.add(v3.mul(N0, Math.cos(a)), v3.mul(B0, Math.sin(a)))); if (!e) return no('noexit'); E.push(e); tm = Math.max(tm, e.t); }
    if (tm <= t0 + 0.1 * rc) break; // every side is out of the parent before the first ring
    if (pass === 2) return no('frame');
    t0 = tm;
  }
  // exits unrolled: columns unwrapped around the first one, x = column × facet width
  const wd = D * Rp, cRef = E[0].col;
  const Ep = E.map((e) => [(cRef + (((e.col - cRef) % segs) + segs + segs / 2) % segs - segs / 2) * wd, e.y]);
  let cx = 0, cy = 0;
  for (const q of Ep) { cx += q[0] / Nf; cy += q[1] / Nf; }
  const dl = rc * (0.2 + 0.35 * Math.max(0, Math.min(1, o.flare ?? 0.7)));
  const Fp = Ep.map((q) => { const dx = q[0] - cx, dy = q[1] - cy, l = Math.hypot(dx, dy) || 1; return [q[0] + (dx / l) * dl, q[1] + (dy / l) * dl]; });
  if (polyArea(Fp) <= 0) return no('order');
  { let tot = 0; const an = Fp.map((q) => Math.atan2(q[1] - cy, q[0] - cx)); for (let j = 0; j < Nf; j++) { const stp = wrapA(an[(j + 1) % Nf] - an[j]); if (stp <= 1e-3) return no('order'); tot += stp; } if (Math.abs(tot - TAU) > 0.01) return no('order'); }
  let xa = Infinity, xb = -Infinity, ya = Infinity, yb = -Infinity;
  for (const q of Fp) { xa = Math.min(xa, q[0]); xb = Math.max(xb, q[0]); ya = Math.min(ya, q[1]); yb = Math.max(yb, q[1]); }
  if ((xb - xa) / Rp > 2.9) return no('wide');
  if (ya <= PS[0] + 0.05 * rc) return no('endLo');
  if (yb >= PS[nP - 1] - 0.05 * rc) return no('endHi');
  return { kid, c0, T0, N0, B0, rc, Rp, Tp, ct: v3.dot(T0, Tp), E: E.map((e) => e.X), Eu: Ep.map((q) => [q[0] / wd, q[1]]), F: Fp, aC: (cx / wd) * D, box: [xa, xb, ya, yb] };
}

/**
 * Cut the sockets of one parent chain into its freshly meshed tube and work out each joined limb's strip.
 * out = bark buffers; P = parent record { pts, rad, S, F, shape, segs, row, v0, idx0, n, uRep, uvT: { s, du, dv } };
 * kids = [{ id, wb, segs, uRep }]; o = { minR, flare, texWorld, log(id, why) }.
 * → { socks: Map id → sock (kid, uvT for the limb's tube, strip data), dead: [index offsets of dropped quads] }
 */
export function cutSockets(out, P, kids, o) {
  const { segs, row, v0, S } = P, D = TAU / segs, res = { socks: new Map(), dead: [] };
  let socks = [];
  for (const k of kids) { const s = planSocket(P, k.wb, k.segs, o, out.pos.a); if (s) { s.id = k.id; s.uRep = k.uRep; s.Nf = k.segs; s.knee = k.knee !== false; socks.push(s); } else o.log?.(k.id, weldWhy.r); }
  if (!socks.length) return res;
  // feet that touch or cross: the thinner limb keeps the overlap
  socks.sort((a, b) => b.rc - a.rc);
  const near = (A, B) => { // compared in angle (radii differ along a tapering parent), B brought to A's side of the seam
    const turn = Math.round((A.aC - B.aC) / TAU) * TAU, Bx = B.F.map((q) => [(q[0] / B.Rp + turn) * A.Rp, q[1]]), gap = 0.08 * Math.min(A.rc, B.rc);
    for (const p of A.F) { if (inPoly(p, Bx)) return true; for (let q = 0; q < Bx.length; q++) if (segDist(p, Bx[q], Bx[(q + 1) % Bx.length]) < gap) return true; }
    for (const p of Bx) { if (inPoly(p, A.F)) return true; for (let q = 0; q < A.F.length; q++) if (segDist(p, A.F[q], A.F[(q + 1) % A.F.length]) < gap) return true; }
    return false;
  };
  // v31: a limb whose foot runs into a thicker neighbour is slid along the parent until it fits (at most a few of its own
  // radii), and eases back onto its old course further out; only if there is no room does it keep the overlap
  const slide = (k, s, d) => {
    const W = k.wb.pts, L = [0]; for (let i = 1; i < W.length; i++) L.push(L[i - 1] + v3.dist(W[i], W[i - 1])); const reach = Math.max(7 * s.rc, Math.abs(d) * 3, Math.min(0.4 * L[L.length - 1], 12 * s.rc));
    const wb = { ...k.wb, pts: W.map((p, i) => { const t = Math.min(1, L[i] / reach), w = 1 - t * t * (3 - 2 * t); return v3.add(p, v3.mul(s.Tp, d * w)); }) }, q = planSocket(P, wb, k.segs, o, out.pos.a); if (q) { q.id = k.id; q.uRep = k.uRep; q.Nf = k.segs; q.knee = k.knee !== false; } return q;
  };
  { const keep = [], by = new Map(kids.map((k) => [k.id, k])); for (let s of socks) { if (keep.some((k) => near(k, s))) { let r = null; for (const m of [0.8, -0.8, 1.6, -1.6, 2.4, -2.4, 3.3, -3.3, 4.4, -4.4]) { const q = slide(by.get(s.id), s, m * s.rc); if (q && !keep.some((k) => near(k, q))) { r = q; break; } } if (!r) { o.log?.(s.id, 'overlap'); continue; } s = r; } keep.push(s); } socks = keep; }
  const md = (j) => ((j % segs) + segs) % segs, rowOf = (y) => { let i = 0; while (i < P.n - 2 && S[i + 1] <= y) i++; return i; };
  // a point of the parent's own surface at column gx, arc length y: on the two triangles of the quad it falls in
  const surf = (gx, y) => {
    const A = out.pos.a, NA = out.nrm.a, WA = out.wind.a, i = rowOf(y), j = Math.floor(gx), fx = gx - j, fy = Math.max(0, Math.min(1, (y - S[i]) / Math.max(1e-9, S[i + 1] - S[i])));
    const c = [v0 + i * row + md(j), v0 + i * row + md(j) + 1, v0 + (i + 1) * row + md(j), v0 + (i + 1) * row + md(j) + 1], w = fx + fy <= 1 ? [1 - fx - fy, fx, fy, 0] : [0, 1 - fy, 1 - fx, fx + fy - 1];
    const mix = (B, n, k) => w[0] * B[c[0] * n + k] + w[1] * B[c[1] * n + k] + w[2] * B[c[2] * n + k] + w[3] * B[c[3] * n + k];
    return { p: [mix(A, 3, 0), mix(A, 3, 1), mix(A, 3, 2)], n: v3.norm([mix(NA, 3, 0), mix(NA, 3, 1), mix(NA, 3, 2)]), wd: [mix(WA, 4, 0), mix(WA, 4, 1), WA[c[0] * 4 + 2]] };
  };
  // A foot's outline is split wherever it crosses one of the parent's rings or columns, and the patch is then cut quad
  // by quad: every patch triangle lies inside one parent quad, so the patch is exactly the parent's surface (a triangle
  // laid across a column would dent the tube). Here: the split outline, in columns (gx) and arc length (y), as chains —
  // the pieces of outline inside one quad, from where they enter it to where they leave.
  const prepFoot = (s) => {
    const cw = D * s.Rp, n = s.Nf, ex = Math.min(0.04, (0.08 * s.rc) / cw);
    const G = s.F.map(([x, y]) => { // kept a little off the grid lines: no slivers, and no point exactly on a line
      let gx = x / cw; const r = Math.round(gx); if (Math.abs(gx - r) < ex) gx = r + (gx < r ? -ex : ex);
      const i = rowOf(y);
      for (const q of [i, i + 1]) { const ey = Math.min(0.08 * s.rc, 0.04 * Math.min(q > 0 ? S[q] - S[q - 1] : Infinity, q < P.n - 1 ? S[q + 1] - S[q] : Infinity)); if (Math.abs(y - S[q]) < ey) y = S[q] + (y < S[q] ? -ey : ey); }
      return [gx, y];
    });
    if (G.some(([, y]) => !(y > S[0] && y < S[P.n - 1]))) return false;
    const ring = [];
    for (let k = 0; k < n; k++) {
      const p = G[k], q = G[(k + 1) % n], X = [];
      ring.push({ k, gx: p[0], y: p[1] });
      for (let c = Math.floor(Math.min(p[0], q[0])) + 1; c <= Math.ceil(Math.max(p[0], q[0])) - 1; c++) { const t = (c - p[0]) / (q[0] - p[0]); X.push({ t, gx: c, y: p[1] + t * (q[1] - p[1]), col: c }); }
      for (let r = rowOf(Math.min(p[1], q[1])) + 1; r <= rowOf(Math.max(p[1], q[1])); r++) { const t = (S[r] - p[1]) / (q[1] - p[1]); X.push({ t, gx: p[0] + t * (q[0] - p[0]), y: S[r], row: r }); }
      X.sort((u, w) => u.t - w.t);
      for (let e = 1; e < X.length; e++) if (X[e].t - X[e - 1].t < 1e-7) return false; // straight through a grid corner
      for (const x of X) { x.k = k; x.cross = true; ring.push(x); }
    }
    const m = ring.length, cellOf = (e) => { const u = ring[e], w = ring[(e + 1) % m]; return [rowOf((u.y + w.y) / 2), Math.floor((u.gx + w.gx) / 2)]; };
    s.ring = ring; s.chains = []; s.hole = null; s.inside = [];
    const first = ring.findIndex((v) => v.cross);
    if (first < 0) s.hole = cellOf(0); // the whole foot stands in one quad
    else { let cur = null; for (let e = 0; e < m; e++) { const at = (first + e) % m, w = ring[(at + 1) % m]; if (!cur) { const [i, j] = cellOf(at); cur = { s, i, j, verts: [ring[at]] }; } cur.verts.push(w); if (w.cross) { s.chains.push(cur); cur = null; } } }
    let lo = Infinity, hi = -Infinity, ya = Infinity, yb = -Infinity; for (const [gx, y] of G) { lo = Math.min(lo, gx); hi = Math.max(hi, gx); ya = Math.min(ya, y); yb = Math.max(yb, y); }
    const has = new Set(s.chains.map((c) => c.i * 4096 + c.j + 2048)); // quads with no outline in them are wholly in or out
    if (!s.hole) for (let i = rowOf(ya); i <= rowOf(yb); i++) for (let j = Math.floor(lo); j <= Math.floor(hi); j++) if (!has.has(i * 4096 + j + 2048) && inPoly([j + 0.5, (S[i] + S[i + 1]) / 2], G)) s.inside.push([i, j]);
    s.cells = [...new Set([...s.chains.map((c) => c.i * segs + md(c.j)), ...s.inside.map(([i, j]) => i * segs + md(j)), ...(s.hole ? [s.hole[0] * segs + md(s.hole[1])] : [])])];
    return true;
  };
  socks = socks.filter((s) => prepFoot(s) || (o.log?.(s.id, 'patch'), false));
  // the foot's points on the parent (on the quad each falls in, on its own two triangles: position, normal, wind and UV
  // exactly the parent's there, the u running on from the foot's own side of the tube's seam), then the limb's strip,
  // worked out and checked before anything is written
  const uvT = P.uvT || { s: 1, du: 0, dv: 0 };
  const uOf = (gx) => uvT.s * (gx / segs) * P.uRep + uvT.du, vOf = (y) => (uvT.s * y) / o.texWorld + uvT.dv;
  socks = socks.filter((s) => {
    s.foot = []; s.footX = s.F.map(() => []);
    for (const u of s.ring) { const q = surf(u.gx, u.y); u.rec = { p: q.p, n: q.n, wd: q.wd, uv: [uOf(u.gx), vOf(u.y)], t: u.t }; if (u.cross) s.footX[u.k].push(u.rec); else s.foot[u.k] = u.rec; }
    finishSocket(s, uvT.s, o.texWorld, surf);
    if (stripFold(s) <= 0.03) return true;
    o.log?.(s.id, 'fold'); return false; // part of the strip would lie inside out: this limb keeps its overlap
  });
  // feet standing in the same quad are cut together
  const split = (list) => {
    const owner = new Map(), par = list.map((_, i) => i), find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
    list.forEach((s, si) => { for (const k of s.cells) { const w = owner.get(k); if (w === undefined) owner.set(k, si); else par[find(si)] = find(w); } });
    const groups = new Map();
    list.forEach((s, si) => { const rt = find(si); if (!groups.has(rt)) groups.set(rt, []); groups.get(rt).push(s); });
    return [...groups.values()];
  };
  // Each quad is cut in the tube's own columns (0 … segs), whatever side of the seam its feet were unrolled on; `off`
  // is the whole turns between the two. A foot across the seam so gets its points beyond it twice: once for the strip
  // (u running on), once for the patch (u as the tube has it there).
  const cutGroup = (g) => {
    const cells = new Map(), cellAt = (i, j) => { const k = i * segs + md(j); let c = cells.get(k); if (!c) cells.set(k, (c = { i, j: md(j), chains: [], holes: [], inside: false })); return c; };
    const Rg = g[0].Rp, pts = [], vid = [], tris = [], gridIx = new Map(), ringIxs = new Map();
    const gridPt = (i, q) => { const k = i * 4096 + q; let ix = gridIx.get(k); if (ix === undefined) { ix = pts.length; pts.push([q * D * Rg, S[i]]); vid.push({ grid: v0 + i * row + q }); gridIx.set(k, ix); } return ix; };
    const ringPt = (u, off) => { let m = ringIxs.get(u); if (!m) ringIxs.set(u, (m = new Map())); let ix = m.get(off); if (ix === undefined) { ix = pts.length; pts.push([(u.gx + off) * D * Rg, u.y]); vid.push({ u, off }); m.set(off, ix); } return ix; };
    for (const s of g) {
      for (const c of s.chains) { c.used = false; cellAt(c.i, c.j).chains.push(c); }
      if (s.hole) cellAt(s.hole[0], s.hole[1]).holes.push(s.ring.map((u) => ringPt(u, md(s.hole[1]) - s.hole[1])));
      for (const [i, j] of s.inside) cellAt(i, j).inside = true;
    }
    for (const c of cells.values()) {
      if (c.inside) { if (c.chains.length || c.holes.length) return false; continue; }
      // the quad's edge as one line round it: 0 bottom-left corner, 1 bottom-right, 2 top-right, 3 top-left
      const h = S[c.i + 1] - S[c.i], corner = (k) => gridPt(c.i + (k > 1 ? 1 : 0), c.j + (k === 1 || k === 2 ? 1 : 0));
      const per = (u, off) => (u.row === c.i ? u.gx + off - c.j : u.col + off === c.j + 1 ? 1 + (u.y - S[c.i]) / h : u.row === c.i + 1 ? 2 + (c.j + 1 - u.gx - off) : u.col + off === c.j ? 3 + (S[c.i + 1] - u.y) / h : NaN);
      const ev = [], loops = [];
      for (const ch of c.chains) { ch.off = c.j - ch.j; const a = per(ch.verts[0], ch.off), b = per(ch.verts[ch.verts.length - 1], ch.off); if (!(a >= 0 && b >= 0)) return false; ev.push({ t: a, ch, entry: true }, { t: b, ch, entry: false }); }
      ev.sort((x, y) => x.t - y.t);
      for (let e = 1; e < ev.length; e++) if (ev[e].t - ev[e - 1].t < 1e-9) return false;
      // what is left of the quad: along its edge to where an outline leaves it, back along that outline to where it
      // came in, on along the edge …
      for (const start of c.chains) {
        if (start.used) continue;
        const loop = []; let ch = start;
        for (let guard = 0; ; guard++) {
          if (guard > 64 || ch.used) return false;
          ch.used = true;
          for (let q = ch.verts.length - 1; q >= 0; q--) loop.push(ringPt(ch.verts[q], ch.off));
          const at = ev.findIndex((e) => e.ch === ch && e.entry), nx = ev[(at + 1) % ev.length];
          if (nx.entry) return false; // two outlines tangled
          for (let k = Math.floor(ev[at].t) + 1, end = nx.t + (nx.t < ev[at].t ? 4 : 0); k <= end; k++) loop.push(corner(k % 4));
          ch = nx.ch;
          if (ch === start) break;
        }
        loops.push({ loop, holes: [] });
      }
      if (!loops.length) loops.push({ loop: [corner(0), corner(1), corner(2), corner(3)], holes: [], plain: true });
      for (const hole of c.holes) { const L = loops.length === 1 ? loops[0] : loops.find((l) => inPoly(pts[hole[0]], l.loop.map((i) => pts[i]))); if (!L) return false; L.holes.push(hole); }
      for (const L of loops) {
        const t = (L.plain && L.holes.length === 1 && zipRings(pts, L.loop, L.holes[0])) || triangulate(pts, L.loop, L.holes);
        if (!t) return false;
        for (const x of t) tris.push(x);
      }
    }
    const put = (r, u) => { out.pos.push(r.p[0], r.p[1], r.p[2]); out.nrm.push(r.n[0], r.n[1], r.n[2]); out.uv.push(u, r.uv[1]); out.wind.push(r.wd[0], r.wd[1], r.wd[2], 0); return out.vcount++; };
    for (const s of g) for (const u of s.ring) u.rec.v = put(u.rec, u.rec.uv[0]);
    const ids = vid.map((d) => (d.u ? (d.off ? put(d.u.rec, uOf(d.u.gx + d.off)) : d.u.rec.v) : d.grid)); // grid corners are the tube's own vertices
    for (const t of tris) out.idx.push(ids[t]);
    for (const c of cells.values()) res.dead.push(P.idx0 + (c.i * segs + c.j) * 6);
    for (const s of g) res.socks.set(s.id, s);
    return true;
  };
  const work = split(socks);
  while (work.length) {
    const g = work.pop();
    if (cutGroup(g)) continue;
    o.log?.(g.pop().id, 'patch'); // the thinnest of them keeps its overlap (socks are sorted by size)
    if (g.length) work.push(...split(g));
  }
  return res;
}

// the limb's UV chart (continuing the parent's from the anchor side) and the knee ring of its strip
function finishSocket(s, sP, texWorld, surf) {
  const { Nf, c0, N0, B0, kid, E, Eu, foot } = s, R0 = kid.rad[0], lerp = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t);
  const dirOf = (j) => { const a = (TAU * j) / Nf; return v3.add(v3.mul(N0, Math.cos(a)), v3.mul(B0, Math.sin(a))); };
  s.Q = []; s.K = []; s.Kn = []; const len = [], wK = [];
  for (let j = 0; j < Nf; j++) {
    const Fj = foot[j].p, Qj = v3.add(c0, v3.mul(dirOf(j), R0));
    s.Q.push(Qj);
    if (!s.knee) { len.push(v3.dist(Fj, Qj)); continue; }
    const K = v3.add(v3.add(v3.mul(Fj, 0.25), v3.mul(E[j], 0.5)), v3.mul(Qj, 0.25)); // quadratic Bézier round the true corner (foot → exit → ring), at ½
    s.K.push(K); len.push(v3.dist(Fj, K) + v3.dist(K, Qj)); wK.push(v3.dist(Fj, K) / Math.max(1e-9, len[j]));
  }
  if (s.knee) {
    for (let j = 0; j < Nf; j++) { // knee normals: around × along, outward
      const around = v3.sub(s.K[(j + 1) % Nf], s.K[(j + Nf - 1) % Nf]), along = v3.sub(s.Q[j], foot[j].p);
      let n = v3.norm(v3.cross(around, along));
      if (v3.dot(n, dirOf(j)) < 0 && v3.dot(n, v3.sub(s.K[j], c0)) < 0) n = v3.mul(n, -1);
      s.Kn.push(n);
    }
    // where the foot's outline crosses the parent's grid it has extra points; each gets a knee point of its own, worked
    // out the same way from the parent's surface, so the collar follows a round parent between a coarse limb's corners
    for (let j = 0; j < Nf; j++) {
      const j1 = (j + 1) % Nf, X = s.footX[j];
      for (const x of X) { const e = lerp(Eu[j], Eu[j1], x.t), Ex = surf(e[0], e[1]).p; x.Q = lerp(s.Q[j], s.Q[j1], x.t); x.K = v3.add(v3.add(v3.mul(x.p, 0.25), v3.mul(Ex, 0.5)), v3.mul(x.Q, 0.25)); }
      const line = [s.K[j], ...X.map((x) => x.K), s.K[j1]];
      X.forEach((x, a) => {
        const blend = v3.norm(lerp(s.Kn[j], s.Kn[j1], x.t)); let n = v3.cross(v3.sub(line[a + 2], line[a]), v3.sub(x.Q, x.p));
        n = v3.len(n) > 1e-12 ? v3.norm(n) : blend; if (v3.dot(n, blend) < 0) n = v3.mul(n, -1);
        x.Kn = n; x.w = v3.dist(x.p, x.K) / Math.max(1e-9, v3.dist(x.p, x.K) + v3.dist(x.K, x.Q));
      });
    }
  }
  // anchor: the side where the parent's bark runs straight on along the limb — facing the parent's base for a limb
  // that leans toward its tip, facing its tip (chart turned 180°) for one that leans back
  const sg = s.ct >= 0 ? 1 : -1, sc = sP * sg, an = v3.mul(s.Tp, -sg), th0 = Math.atan2(v3.dot(an, B0), v3.dot(an, N0));
  const phi = []; let ja = 0;
  for (let j = 0; j < Nf; j++) { phi.push(wrapA((TAU * j) / Nf - th0)); if (Math.abs(phi[j]) < Math.abs(phi[ja])) ja = j; }
  const uA = foot[ja].uv[0] - (sc * phi[ja] / TAU) * s.uRep, dv = foot[ja].uv[1] + (sc * len[ja]) / texWorld;
  s.uvT = { s: sc, du: uA - (sc * th0 / TAU) * s.uRep, dv };
  // strip columns from the crotch cut round to it again; the last repeats the first one period on
  let jc = 0; for (let j = 1; j < Nf; j++) if (phi[j] < phi[jc]) jc = j;
  s.cols = [];
  for (let c = 0; c <= Nf; c++) {
    const j = (jc + c) % Nf, ph = phi[j] + (c === Nf ? TAU : 0), ur = [uA + (sc * ph / TAU) * s.uRep, dv];
    s.cols.push({ j, uvRing: ur, uvKnee: s.knee ? [foot[j].uv[0] + (ur[0] - foot[j].uv[0]) * wK[j], foot[j].uv[1] + (ur[1] - foot[j].uv[1]) * wK[j]] : null });
  }
  if (s.knee) for (let c = 0; c < Nf; c++) for (const x of s.footX[s.cols[c].j]) { const ur = lerp(s.cols[c].uvRing, s.cols[c + 1].uvRing, x.t); x.uvKnee = [x.uv[0] + (ur[0] - x.uv[0]) * x.w, x.uv[1] + (ur[1] - x.uv[1]) * x.w]; }
}

// A band between a line of points pa (in order) and an edge q0 → q1 is two fans, from q0 and from q1, with one
// triangle between. → the point where they change over, chosen so the triangles all face the same way (a steep line
// would turn a fixed split inside out).
function fanSplit(pa, q0, q1) {
  const n = pa.length - 1;
  const ref = v3.norm(v3.add(v3.cross(v3.sub(pa[n], pa[0]), v3.sub(q0, pa[0])), v3.cross(v3.sub(q1, pa[n]), v3.sub(q0, pa[n]))));
  const face = (a, b, c) => { const x = v3.cross(v3.sub(b, a), v3.sub(c, a)), l = v3.len(x); return l > 1e-14 ? v3.dot(x, ref) / l : 1; };
  const lo = [1], hi = new Array(n + 1).fill(1); // lo[h]: worst of the q0 fan before h; hi[h]: worst of the q1 fan from h on
  for (let q = 0; q < n; q++) lo.push(Math.min(lo[q], face(pa[q], pa[q + 1], q0)));
  for (let q = n - 1; q >= 0; q--) hi[q] = Math.min(hi[q + 1], face(pa[q], pa[q + 1], q1));
  let h = n >> 1, best = -Infinity;
  for (let k = 0; k <= n; k++) { const sc = Math.min(lo[k], hi[k], face(pa[k], q1, q0)) - 1e-3 * Math.abs(k - n / 2); if (sc > best) { best = sc; h = k; } }
  return h;
}

// the strip's triangles as bridgeSocket will build them: tri(a, b, c, parentNormal) for each, by position
function stripTris(s, tri) {
  for (let c = 0; c < s.Nf; c++) {
    const j0 = s.cols[c].j, j1 = s.cols[c + 1].j, X = s.footX[j0], F = [s.foot[j0], ...X, s.foot[j1]], fp = F.map((x) => x.p);
    const fan = (line) => { const h = fanSplit(line, s.Q[j0], s.Q[j1]); for (let q = 0; q + 1 < line.length; q++) tri(line[q], line[q + 1], q < h ? s.Q[j0] : s.Q[j1], F[q].n); tri(line[h], s.Q[j1], s.Q[j0], F[h].n); };
    if (!s.knee) { fan(fp); continue; }
    const K = [s.K[j0], ...X.map((x) => x.K), s.K[j1]];
    for (let q = 0; q + 1 < F.length; q++) { tri(fp[q], fp[q + 1], K[q], F[q].n); tri(fp[q + 1], K[q + 1], K[q], F[q + 1].n); }
    fan(K);
  }
}

// how much of the strip would lie inside out — facing against both the parent's surface there and the limb's own
// outward direction — as area over the limb's radius squared (a coarse limb nearly along its parent folds its strip)
function stripFold(s) {
  let bad = 0;
  stripTris(s, (a, b, c, pn) => {
    const x = v3.cross(v3.sub(b, a), v3.sub(c, a)), A = v3.len(x) / 2; if (A < 1e-14) return;
    const f = v3.mul(x, 0.5 / A), r = v3.sub(v3.mul(v3.add(v3.add(a, b), c), 1 / 3), s.c0), rad = v3.sub(r, v3.mul(s.T0, v3.dot(r, s.T0)));
    if (v3.dot(f, v3.norm(rad)) < -0.05 && v3.dot(f, pn) < -0.05) bad += A;
  });
  return bad / (s.rc * s.rc);
}

/**
 * The strip of a joined limb, after its tube was meshed (ring 0 = childV0 … childV0 + Nf − 1): ring-0 copies carrying
 * the strip's UVs and, for a limb with a knee, the knee ring (plus a knee point for each of the foot's extra outline
 * points); then foot → knee → ring 0, or foot → ring 0. windOf(kind, footWind) → [r, g, phase] for 'knee' | 'ring'.
 */
export function bridgeSocket(out, s, childV0, windOf) {
  const NA = out.nrm.a, kv = [], rv = [];
  for (const c of s.cols) {
    const j = c.j, Q = s.Q[j], wr = windOf('ring', s.foot[j].wd), v = childV0 + j;
    if (s.knee) { const K = s.K[j], n = s.Kn[j], wk = windOf('knee', s.foot[j].wd); out.pos.push(K[0], K[1], K[2]); out.nrm.push(n[0], n[1], n[2]); out.uv.push(c.uvKnee[0], c.uvKnee[1]); out.wind.push(wk[0], wk[1], wk[2], 0); kv.push(out.vcount++); }
    out.pos.push(Q[0], Q[1], Q[2]); out.nrm.push(NA[v * 3], NA[v * 3 + 1], NA[v * 3 + 2]); out.uv.push(c.uvRing[0], c.uvRing[1]); out.wind.push(wr[0], wr[1], wr[2], 0); rv.push(out.vcount++);
  }
  for (let c = 0; c < s.Nf; c++) {
    const j0 = s.cols[c].j, j1 = s.cols[c + 1].j, X = s.footX[j0], F = [s.foot[j0].v, ...X.map((x) => x.v), s.foot[j1].v];
    const fan = (A, line) => { const h = fanSplit(line, s.Q[j0], s.Q[j1]); for (let q = 0; q + 1 < A.length; q++) out.idx.push(A[q], A[q + 1], q < h ? rv[c] : rv[c + 1]); out.idx.push(A[h], rv[c + 1], rv[c]); };
    if (!s.knee) { fan(F, [s.foot[j0].p, ...X.map((x) => x.p), s.foot[j1].p]); continue; }
    const K = [kv[c]];
    for (const x of X) { const wk = windOf('knee', x.wd); out.pos.push(x.K[0], x.K[1], x.K[2]); out.nrm.push(x.Kn[0], x.Kn[1], x.Kn[2]); out.uv.push(x.uvKnee[0], x.uvKnee[1]); out.wind.push(wk[0], wk[1], wk[2], 0); K.push(out.vcount++); }
    K.push(kv[c + 1]);
    for (let q = 0; q + 1 < F.length; q++) out.idx.push(F[q], F[q + 1], K[q], F[q + 1], K[q + 1], K[q]); // foot → knee, piece by piece
    fan(K, [s.K[j0], ...X.map((x) => x.K), s.K[j1]]); // knee → the limb's first ring
  }
}
