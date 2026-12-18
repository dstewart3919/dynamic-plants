// Limb joints built as one surface (v19.11). After the technique in Modular Tree's ManifoldMesher (m_tree, GPL-3 —
// re-implemented from the method, no code taken): instead of a limb tube poking into its parent, the parent tube
// leaves out the block of quads the limb covers, the edge of that hole becomes the limb's first loop, and a band of
// triangles joins it to the limb's own first ring. Nothing is cut or intersected, so the result is closed by
// construction. A light smoothing pass across the band then rounds the joint into a fillet.
//
// Per limb, at build time only:
//   planLimb   — where the limb leaves the parent's surface (12 lines along the limb's skin, marched out of the
//                parent), giving the footprint's span along the parent and the rings the parent needs there
//   insertRings— adds those rings to the parent before it is meshed (snapping to rings it already has)
//   tryWeld    — after the parent is meshed: picks the quads (rows = the new rings, columns = the footprint's
//                angles), checks the hole's edge winds once around the limb and lies behind the limb's first ring,
//                and trims the limb to start just outside the parent. Any failed check keeps the old overlap+collar.
//   bridgeWeld — hole edge → fillet row (a Bézier knee per limb side) → ring 0; trunk UVs up to the knee, limb
//                UVs after it, so the one texture seam sits on the knee
//   smoothWelds— light smoothing across the joint's layers, along the normal only (parent vertices only rise), then
//                normals recomputed from faces around the joints
import { v3 } from './rng.js';

const TAU = Math.PI * 2;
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
// angle of X around the tube at a segment hit, in the tube's own ring frame
function frameAngle(F, h, X) {
  const N = v3.lerp(F.N[h.i], F.N[h.i + 1], h.f), B = v3.lerp(F.B[h.i], F.B[h.i + 1], h.f), q = v3.sub(X, h.Q);
  return Math.atan2(v3.dot(q, B), v3.dot(q, N));
}

/**
 * par = { pts, rad, S, F, shape(y, a) | null, segs } — the parent before its joint rings are added.
 * wb  = { pts, rad } — the limb's centreline from the parent node, without a collar.
 * → plan { rc, Rp, cross[{X, s, t}], tMax, wantLo, wantHi } or null (thin twig, fork, too shallow, near an end…)
 */
export function planLimb(par, wb) {
  if (!wb || wb.pts.length < 2) return null;
  const PP = par.pts, PS = par.S, PR = par.rad, nP = PP.length;
  if (nP < 2) return null;
  const ks = arcLen(wb.pts), total = ks[ks.length - 1];
  const h0 = nearestSeg(PP, PS, wb.pts[0]);
  if (!h0) return null;
  const Rp = PR[h0.i] + (PR[h0.i + 1] - PR[h0.i]) * h0.f;
  const rAt = (t) => { const a = atArc(wb.pts, ks, t); return wb.rad[a.i] + (wb.rad[a.i + 1] - wb.rad[a.i]) * a.f; };
  const rc = rAt(Math.min(total, Rp));
  // forks (limb nearly as thick as the parent) and twigs much thinner than one parent quad keep the overlap
  if (rc > 0.8 * Rp || rc < (par.minR ?? 0) || 2 * rc < (0.5 * TAU * Rp) / par.segs) return null;
  const d0 = v3.norm(v3.sub(atArc(wb.pts, ks, Math.min(total, Rp + 2 * rc)).P, wb.pts[0]));
  const Tp = v3.norm(v3.sub(PP[h0.i + 1], PP[h0.i]));
  const ct = v3.dot(d0, Tp), st = Math.sqrt(Math.max(0, 1 - ct * ct));
  if (st < 0.26) return null; // within ~15° of the parent: runs along inside it
  const tLim = Math.min(total - 1.5 * rc, (1.8 * Rp) / st + 3 * rc);
  if (tLim <= Rp * 0.5) return null;
  const Wd = tLim + 2.5 * Rp;
  let ia = h0.i, ib = h0.i + 1;
  while (ia > 0 && PS[ia] > h0.s - Wd) ia--;
  while (ib < nP - 1 && PS[ib] < h0.s + Wd) ib++;
  const probe = (X) => {
    const h = nearestSeg(PP, PS, X, ia, ib);
    let R = PR[h.i] + (PR[h.i + 1] - PR[h.i]) * h.f;
    if (par.shape) R *= par.shape(h.Q[1], frameAngle(par.F, h, X));
    return { inside: h.d < R, h };
  };
  const Nc = v3.perp(d0), Bc = v3.cross(d0, Nc), K = 12, step = Math.min(rc, Rp) / 3, cross = [];
  for (let k = 0; k < K; k++) {
    const b = (TAU * k) / K, off = v3.add(v3.mul(Nc, rc * Math.cos(b)), v3.mul(Bc, rc * Math.sin(b)));
    const X = (t) => v3.add(atArc(wb.pts, ks, t).P, off);
    if (!probe(X(0)).inside) return null;
    let prev = 0, hit = null;
    for (let t = step; t <= tLim + 1e-9; t += step) {
      if (!probe(X(t)).inside) {
        let lo = prev, hi = t;
        for (let q = 0; q < 7; q++) { const m = (lo + hi) / 2; if (probe(X(m)).inside) lo = m; else hi = m; }
        const P = X(hi); hit = { X: P, s: probe(P).h.s, t: hi };
        break;
      }
      prev = t;
    }
    if (!hit) return null;
    cross.push(hit);
  }
  let sMin = Infinity, sMax = -Infinity, tMax = 0;
  for (const c of cross) { sMin = Math.min(sMin, c.s); sMax = Math.max(sMax, c.s); tMax = Math.max(tMax, c.t); }
  // margins: a broad flare under the limb, a tight crotch above it (the side the limb leans toward)
  const up = ct > 0, mHi = (up ? 0.25 : 0.5) * rc, mLo = (up ? 0.5 : 0.25) * rc;
  const sEnd = PS[nP - 1], lastL = sEnd - PS[nP - 2];
  // how far a joint may reach for a ring the parent already has (saves adding one): wider where rings are sparse
  const segAt = (x) => { let i = 0; while (i < nP - 2 && PS[i + 1] < x) i++; return PS[i + 1] - PS[i]; };
  const xLo = Math.min(3 * rc, Math.max(1.2 * rc, 0.75 * segAt(sMin))), xHi = Math.min(3 * rc, Math.max(1.2 * rc, 0.75 * segAt(sMax)));
  if (sMin - mLo - xLo <= PS[0] + 1e-3 || sMax + mHi + xHi >= sEnd - 0.3 * lastL) return null;
  return {
    rc, Rp, cross, tMax,
    wantLo: { pref: sMin - mLo, lo: sMin - mLo - xLo, hi: sMin - 0.15 * rc },
    wantHi: { pref: sMax + mHi, lo: sMax + 0.1 * rc, hi: sMax + mHi + xHi },
  };
}

// how close a new ring may come to ring i: tubeMesh tilts a ring at a bend (central-difference tangent), so a new
// ring nearer than ~ r·tan(bend) would cross it and fold the surface
const foldGap = (pts, rad, i) => {
  if (i <= 0 || i >= pts.length - 1) return 1e-3;
  const c = v3.dot(v3.norm(v3.sub(pts[i], pts[i - 1])), v3.norm(v3.sub(pts[i + 1], pts[i])));
  return rad[i] * Math.tan(Math.min(1.2, Math.acos(Math.max(-1, Math.min(1, c))))) * 1.2 + 1e-3;
};

// add rings at the wanted arc lengths: reuse a ring already inside a want's interval (or one another want added);
// otherwise insert at the point of the interval nearest the preferred spot that keeps clear of bends; failing that,
// snap to the nearest ring within one interval-width. → { pts, rad, attr, rings: [{ s, ring }] } in the wants' order
// (ring −1: no usable ring)
export function insertRings(pts, rad, attr, wants) {
  const S = arcLen(pts), cuts = [], res = new Array(wants.length), gap = S.map((_, i) => foldGap(pts, rad, i));
  const order = wants.map((_, k) => k).sort((a, b) => wants[a].pref - wants[b].pref);
  for (const k of order) {
    const w = wants[k];
    let best = -1, bd = Infinity;
    for (let i = 0; i < S.length; i++) if (S[i] >= w.lo && S[i] <= w.hi && Math.abs(S[i] - w.pref) < bd) { bd = Math.abs(S[i] - w.pref); best = i; }
    if (best >= 0) { res[k] = { s: S[best] }; continue; }
    let c = cuts.find((x) => x >= w.lo && x <= w.hi);
    if (c === undefined) {
      // allowed = [lo, hi] minus each ring's fold gap: try pref, then the edges of the blocked spans
      const ok = (x) => x >= w.lo && x <= w.hi && x > S[0] && x < S[S.length - 1] && S.every((s, i) => Math.abs(x - s) > gap[i]);
      const cand = [w.pref, w.lo, w.hi];
      for (let i = 0; i < S.length; i++) cand.push(S[i] - gap[i] - 1e-4, S[i] + gap[i] + 1e-4);
      let bx, bdd = Infinity;
      for (const x of cand) if (ok(x) && Math.abs(x - w.pref) < bdd) { bdd = Math.abs(x - w.pref); bx = x; }
      if (bx !== undefined) { c = bx; cuts.push(c); }
      else { // no clear spot: use the nearest ring if it is not far outside the interval
        const span = w.hi - w.lo;
        let bi = -1, bdist = Infinity;
        for (let i = 0; i < S.length; i++) { const d = S[i] < w.lo ? w.lo - S[i] : S[i] > w.hi ? S[i] - w.hi : 0; if (d < bdist) { bdist = d; bi = i; } }
        res[k] = bdist <= span ? { s: S[bi] } : { s: NaN };
        continue;
      }
    }
    res[k] = { s: c };
  }
  cuts.sort((a, b) => a - b);
  const P2 = [pts[0]], R2 = [rad[0]], A2 = [attr[0]];
  let ci = 0;
  for (let i = 1; i < pts.length; i++) {
    while (ci < cuts.length && cuts[ci] < S[i]) {
      const L = S[i] - S[i - 1], f = L > 1e-9 ? (cuts[ci] - S[i - 1]) / L : 0;
      if (f > 0 && f < 1) { P2.push(v3.lerp(pts[i - 1], pts[i], f)); R2.push(rad[i - 1] + (rad[i] - rad[i - 1]) * f); A2.push(attr[i - 1]); }
      ci++;
    }
    P2.push(pts[i]); R2.push(rad[i]); A2.push(attr[i]);
  }
  const S2 = arcLen(P2);
  for (const r of res) {
    if (!Number.isFinite(r.s)) { r.ring = -1; continue; }
    let bi = 0;
    for (let i = 1; i < S2.length; i++) if (Math.abs(S2[i] - r.s) < Math.abs(S2[bi] - r.s)) bi = i;
    r.ring = bi;
  }
  return { pts: P2, rad: R2, attr: A2, rings: res };
}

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

/**
 * P  = parent record { pts, S, F, segs, row, v0, idx0, n, claimed }, after it was meshed (PA = bark positions).
 * pl = plan with ringLo / ringHi (ring indices after insertRings); wb = the limb without a collar.
 * → { kid: {pts, rad, attr}, loop: [{v, a}], c0, T0, N0, B0, rc, dead: [index offsets] } or null
 */
export function tryWeld(P, pl, wb, PA, segsC) {
  const { segs, row, v0 } = P, D = TAU / segs;
  if (pl.ringLo < 0 || pl.ringHi < 0) return null;
  const i0 = Math.min(pl.ringLo, pl.ringHi), i1 = Math.max(pl.ringLo, pl.ringHi);
  if (i1 - i0 < 1 || i1 > P.n - 1) return null;
  // footprint angles in the parent's final ring frames
  const ang = pl.cross.map((c) => frameAngle(P.F, nearestSeg(P.pts, P.S, c.X, i0 - 1, i1 + 1), c.X));
  let sx = 0, sy = 0;
  for (const a of ang) { sx += Math.cos(a); sy += Math.sin(a); }
  const aE = Math.atan2(sy, sx);
  let lo = Infinity, hi = -Infinity;
  for (const a of ang) { const r = wrapA(a - aE); lo = Math.min(lo, r); hi = Math.max(hi, r); }
  const mu = (0.3 * pl.rc) / pl.Rp;
  const j0 = Math.floor((aE + lo - mu) / D), j1 = Math.ceil((aE + hi + mu) / D), k = j1 - j0;
  if (k < 1 || k > segs - 2 || k * D > 2.7) return null;
  const md = (j) => ((j % segs) + segs) % segs;
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) if (P.claimed[i * segs + md(j)]) return null;
  const vid = (i, j) => v0 + i * row + md(j);
  const loop = [], col = []; // col: the vertex's column unwrapped around the hole (for seam-free parent UVs)
  for (let j = j0; j <= j1; j++) { loop.push(vid(i0, j)); col.push(j); }
  for (let i = i0 + 1; i <= i1; i++) { loop.push(vid(i, j1)); col.push(j1); }
  for (let j = j1 - 1; j >= j0; j--) { loop.push(vid(i1, j)); col.push(j); }
  for (let i = i1 - 1; i > i0; i--) { loop.push(vid(i, j0)); col.push(j0); }
  const LP = loop.map((v) => [PA[v * 3], PA[v * 3 + 1], PA[v * 3 + 2]]);
  // the limb's own tube starts past its last exit from the parent and past every vertex of the hole's edge
  const ks = arcLen(wb.pts), rc = pl.rc;
  let t0 = pl.tMax + 0.4 * rc;
  for (const q of LP) t0 = Math.max(t0, nearestSeg(wb.pts, ks, q).s + 0.3 * rc);
  if (t0 > pl.tMax + 2.5 * rc || t0 > ks[ks.length - 1] - 1.5 * rc) return null;
  const kid = trimFrom(wb, ks, t0, rc);
  if (kid.pts.length < 2) return null;
  const c0 = kid.pts[0], T0 = v3.norm(v3.sub(kid.pts[1], c0)), N0 = v3.perp(T0), B0 = v3.cross(T0, N0);
  // the edge must wind once around the limb, strictly in order, all of it behind ring 0 and outside the limb
  const psi = [];
  for (const q of LP) {
    const d = v3.sub(q, c0), ax = v3.dot(d, T0);
    if (ax > -0.05 * rc) return null;
    const pr = v3.sub(d, v3.mul(T0, ax));
    if (v3.len(pr) < 0.6 * kid.rad[0]) return null;
    psi.push(Math.atan2(v3.dot(pr, B0), v3.dot(pr, N0)));
  }
  let tot = 0;
  const steps = psi.map((a, q) => { const s = wrapA(psi[(q + 1) % psi.length] - a); tot += s; return s; });
  if (Math.abs(Math.abs(tot) - TAU) > 0.01) return null;
  const dir = Math.sign(tot);
  for (const s of steps) if (s * dir <= 1e-4) return null;
  let L = loop.map((v, q) => ({ v, j: col[q], a: (psi[q] + TAU) % TAU }));
  if (dir < 0) L.reverse();
  let s0 = 0;
  for (let q = 1; q < L.length; q++) if (L[q].a < L[s0].a) s0 = q;
  L = [...L.slice(s0), ...L.slice(0, s0)];
  for (let q = 1; q < L.length; q++) while (L[q].a <= L[q - 1].a) L[q].a += TAU;
  // fillet row: for each edge vertex, a quadratic Bézier from it (on the parent) through the point where the limb's
  // skin at that angle leaves the parent, to ring 0 — tangent to the parent at one end and to the limb at the other.
  // Its point at ½ (the knee) is kept on or outside the parent, ahead of its edge vertex along the limb and behind
  // ring 0, so the edge → row quads never fold.
  const R0 = kid.rad[0], rAt = (t) => { const a = atArc(wb.pts, ks, t); return wb.rad[a.i] + (wb.rad[a.i + 1] - wb.rad[a.i]) * a.f; };
  const probe = (X) => {
    const h = nearestSeg(P.pts, P.S, X, i0 - 2, i1 + 2);
    let R = P.rad[h.i] + (P.rad[h.i + 1] - P.rad[h.i]) * h.f;
    if (P.shape) R *= P.shape(h.Q[1], frameAngle(P.F, h, X));
    return { inside: h.d < R, h, R };
  };
  for (const e of L) {
    const dir = v3.add(v3.mul(N0, Math.cos(e.a)), v3.mul(B0, Math.sin(e.a)));
    const E = [PA[e.v * 3], PA[e.v * 3 + 1], PA[e.v * 3 + 2]], Q = v3.add(c0, v3.mul(dir, R0));
    const X = (t) => v3.add(atArc(wb.pts, ks, t).P, v3.mul(dir, rAt(t)));
    let F = null;
    if (probe(X(0)).inside) {
      let prev = 0;
      for (let t = rc / 4; t <= t0 + 1e-9; t += rc / 4) {
        if (!probe(X(t)).inside) { let lo = prev, hi = t; for (let q = 0; q < 6; q++) { const m = (lo + hi) / 2; if (probe(X(m)).inside) lo = m; else hi = m; } F = X(hi); break; }
        prev = t;
      }
    }
    if (!F) F = v3.lerp(E, Q, 0.5);
    let A = v3.add(v3.add(v3.mul(E, 0.16), v3.mul(F, 0.48)), v3.mul(Q, 0.36)); // Bézier at 0.6: rounder row
    const pr = probe(A);
    if (pr.inside) A = v3.add(pr.h.Q, v3.mul(v3.norm(v3.sub(A, pr.h.Q)), pr.R + 0.03 * rc));
    const eAx = v3.dot(v3.sub(E, c0), T0), lo = Math.min(eAx + 0.12 * rc, -0.1 * rc), ax = v3.dot(v3.sub(A, c0), T0);
    if (ax < lo) A = v3.add(A, v3.mul(T0, lo - ax));
    else if (ax > -0.08 * rc) A = v3.sub(A, v3.mul(T0, ax + 0.08 * rc));
    e.A = A;
  }
  { // the row must wind once around the limb, in order; keep its actual angles for zipping to ring 0
    let tot2 = 0;
    const ang2 = L.map((e) => { const d = v3.sub(e.A, c0), pr = v3.sub(d, v3.mul(T0, v3.dot(d, T0))); return Math.atan2(v3.dot(pr, B0), v3.dot(pr, N0)); });
    for (let q = 0; q < ang2.length; q++) { const st = wrapA(ang2[(q + 1) % ang2.length] - ang2[q]); if (st <= 1e-4) return null; tot2 += st; }
    if (Math.abs(tot2 - TAU) > 0.01) return null;
    L.forEach((e, q) => { e.ap = e.a + wrapA(ang2[q] - e.a); });
    for (let q = 1; q < L.length; q++) if (L[q].ap <= L[q - 1].ap) return null;
  }
  // plan the row → ring 0 zip: shorter diagonal by angle, but every triangle must face away from the limb's axis (the knee row can
  // bulge out where the hole's edge runs radially); take the other step when one would face in, give up if both do
  const zip = [];
  {
    const M = L.length, Ar = L.map((e) => e.A), Aa = L.map((e) => e.ap);
    Ar.push(L[0].A); Aa.push(L[0].ap + TAU);
    const Qp = (j) => { const a = (TAU * j) / segsC; return v3.add(c0, v3.mul(v3.add(v3.mul(N0, Math.cos(a)), v3.mul(B0, Math.sin(a))), R0)); };
    const faces = (a, b, c) => { const n = v3.cross(v3.sub(b, a), v3.sub(c, a)), m = v3.mul(v3.add(v3.add(a, b), c), 1 / 3), r = v3.sub(m, c0), rad = v3.sub(r, v3.mul(T0, v3.dot(r, T0))); return v3.dot(n, rad) > 1e-9 * rc * rc * rc; };
    let k = 0, j = 0;
    while (k < M || j < segsC) {
      const okR = k < M && faces(Ar[k], Ar[k + 1], Qp(j)), okG = j < segsC && faces(Ar[k], Qp(j + 1), Qp(j));
      const preferR = j >= segsC || (k < M && Aa[k + 1] - (TAU * j) / segsC <= (TAU * (j + 1)) / segsC - Aa[k]); // shorter diagonal
      let stepR;
      if (preferR) stepR = okR ? true : okG ? false : null;
      else stepR = okG ? false : okR ? true : null;
      if (stepR === null) return null;
      zip.push(stepR ? 1 : 0);
      if (stepR) k++; else j++;
    }
  }
  const dead = [];
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) { P.claimed[i * segs + md(j)] = 1; dead.push(P.idx0 + (i * segs + md(j)) * 6); }
  return { kid, loop: L, zip, c0, T0, N0, B0, rc, dead, P, i0, i1, aC: ((j0 + j1) / 2) * D };
}

// joint surface: hole edge → fillet row (quads) in the PARENT's UV space, so the parent's bark runs on over the
// flatter part with no seam at the hole; fillet row → ring 0 (zipped) in the LIMB's UV space, so the limb's bark runs
// down its steep part. The one seam is the fillet row (the joint's knee). Copies share position / normal / wind.
// → { row: [canonical ids of the fillet row] }
export function bridgeWeld(out, W, childV0, uRepC, texWorld, canon) {
  const { loop: L, P, aC, c0, T0 } = W, D = TAU / P.segs, uRepP = P.uRep;
  const push = (q, nn, u, vv, wd, el, cn) => {
    out.pos.push(q[0], q[1], q[2]); out.nrm.push(nn[0], nn[1], nn[2]); out.uv.push(u, vv);
    out.wind.push(wd[0], wd[1], wd[2], 0); out.elem.push(el); canon.push(cn < 0 ? out.vcount : cn);
    return out.vcount++;
  };
  const src = (v) => { const PA = out.pos.a, NA = out.nrm.a, WA = out.wind.a; return { q: [PA[v * 3], PA[v * 3 + 1], PA[v * 3 + 2]], n: [NA[v * 3], NA[v * 3 + 1], NA[v * 3 + 2]], w: [WA[v * 4], WA[v * 4 + 1], WA[v * 4 + 2]], e: out.elem.a[v] }; };
  const M = L.length, uOf = (j) => (j * D / TAU) * uRepP;
  const Ld = [], Ap = [], Ac = [];
  for (const e of L) { const s0 = src(e.v); Ld.push(push(s0.q, s0.n, uOf(e.j), out.uv.a[e.v * 2 + 1], s0.w, s0.e, canon[e.v])); }
  for (const e of L) { // fillet row, twice: parent UVs, limb UVs
    const s0 = src(e.v), h = nearestSeg(P.pts, P.S, e.A, W.i0 - 2, W.i1 + 2);
    const ap = push(e.A, s0.n, ((aC + wrapA(frameAngle(P.F, h, e.A) - aC)) / TAU) * uRepP, h.s / texWorld, s0.w, s0.e, -1);
    Ap.push(ap);
    Ac.push(push(e.A, s0.n, (e.ap / TAU) * uRepC, v3.dot(v3.sub(e.A, c0), T0) / texWorld, s0.w, s0.e, ap));
  }
  { const e = L[0], s0 = src(e.v); Ac.push(push(e.A, s0.n, ((e.ap + TAU) / TAU) * uRepC, v3.dot(v3.sub(e.A, c0), T0) / texWorld, s0.w, s0.e, Ap[0])); }
  for (let k = 0; k < M; k++) { const a = Ld[k], b = Ld[(k + 1) % M], c = Ap[k], d = Ap[(k + 1) % M]; out.idx.push(a, b, c, b, d, c); }
  // row → ring 0: the zip planned in tryWeld
  let k = 0, j = 0;
  for (const st of W.zip) {
    if (st) { out.idx.push(Ac[k], Ac[k + 1], childV0 + j); k++; }
    else { out.idx.push(Ac[k], childV0 + j + 1, childV0 + j); j++; }
  }
  return { row: Ap };
}

// wmap: canonical vertex → { w, lim, g }. g = layer id; a vertex only averages neighbours of other layers.
export function smoothWelds(out, canon, wmap, triEnd, iters = 3) {
  if (!wmap.size) return;
  const I = out.idx.a, P = out.pos.a, NA = out.nrm.a, vEnd = canon.length;
  const nb = new Map();
  const gather = () => {
    for (const v of wmap.keys()) if (!nb.has(v)) nb.set(v, new Set());
    for (const s of nb.values()) s.clear();
    for (let t = 0; t < triEnd; t += 3) {
      const a = canon[I[t]], b = canon[I[t + 1]], c = canon[I[t + 2]];
      let s = nb.get(a); if (s) { s.add(b); s.add(c); }
      s = nb.get(b); if (s) { s.add(c); s.add(a); }
      s = nb.get(c); if (s) { s.add(a); s.add(b); }
    }
  };
  gather();
  // one ring of parent vertices around each hole joins in lightly
  for (const [v, e] of [...wmap]) if (e.g % 8 === 0) for (const u of nb.get(v)) if (!wmap.has(u)) wmap.set(u, { w: 0.15, lim: e.lim, g: e.g + 7 });
  gather();
  const pos = new Map();
  for (const v of wmap.keys()) pos.set(v, [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]);
  const at = (u) => pos.get(u) ?? [P[u * 3], P[u * 3 + 1], P[u * 3 + 2]];
  const faceNormals = () => { // area-weighted, at the current positions, for the smoothed vertices
    const acc = new Map();
    for (const v of wmap.keys()) acc.set(v, [0, 0, 0]);
    for (let t = 0; t < triEnd; t += 3) {
      const a = canon[I[t]], b = canon[I[t + 1]], c = canon[I[t + 2]], sa = acc.get(a), sb = acc.get(b), sc = acc.get(c);
      if (!sa && !sb && !sc) continue;
      const n = v3.cross(v3.sub(at(b), at(a)), v3.sub(at(c), at(a)));
      for (const s of [sa, sb, sc]) if (s) { s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; }
    }
    for (const [v, s] of acc) acc.set(v, v3.norm(s));
    return acc;
  };
  // each vertex moves only along its normal (no sliding across fins or rings); parent vertices only rise
  for (let it = 0; it < iters; it++) {
    const nrm = faceNormals(), nxt = [];
    for (const [v, e] of wmap) {
      const x = pos.get(v);
      let sx = 0, sy = 0, sz = 0, sw = 0;
      for (const u of nb.get(v)) {
        const eu = wmap.get(u);
        if (eu && eu.g === e.g) continue;
        const y = at(u), w = 1 / Math.max(1e-6, v3.dist(x, y));
        sx += y[0] * w; sy += y[1] * w; sz += y[2] * w; sw += w;
      }
      if (!sw) continue;
      const n = nrm.get(v);
      let d = ((sx / sw - x[0]) * n[0] + (sy / sw - x[1]) * n[1] + (sz / sw - x[2]) * n[2]) * e.w;
      if (e.g % 8 === 0 || e.g % 8 === 7) d = Math.max(0, d);
      d = Math.max(-e.lim, Math.min(e.lim, d));
      nxt.push([v, v3.add(x, v3.mul(n, d))]);
    }
    for (const [v, x] of nxt) pos.set(v, x);
  }
  for (let v = 0; v < vEnd; v++) { const x = pos.get(canon[v]); if (x) { P[v * 3] = x[0]; P[v * 3 + 1] = x[1]; P[v * 3 + 2] = x[2]; } }
  // normals from faces for everything that moved or touches something that moved
  const acc = new Map();
  for (const v of wmap.keys()) { acc.set(v, [0, 0, 0]); for (const u of nb.get(v)) acc.set(u, [0, 0, 0]); }
  for (let t = 0; t < triEnd; t += 3) {
    const ia = I[t], ib = I[t + 1], ic = I[t + 2], sa = acc.get(canon[ia]), sb = acc.get(canon[ib]), sc = acc.get(canon[ic]);
    if (!sa && !sb && !sc) continue;
    const ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2];
    const ux = P[ib * 3] - ax, uy = P[ib * 3 + 1] - ay, uz = P[ib * 3 + 2] - az, wx = P[ic * 3] - ax, wy = P[ic * 3 + 1] - ay, wz = P[ic * 3 + 2] - az;
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    for (const s of [sa, sb, sc]) if (s) { s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; }
  }
  for (let v = 0; v < vEnd; v++) {
    const s = acc.get(canon[v]);
    if (!s) continue;
    const l = Math.hypot(s[0], s[1], s[2]);
    if (l > 1e-12) { NA[v * 3] = s[0] / l; NA[v * 3 + 1] = s[1] / l; NA[v * 3 + 2] = s[2] / l; }
  }
}
