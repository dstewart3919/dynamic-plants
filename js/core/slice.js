// Cutting trees up (v31). A "body" is a tree or a loose piece of one: its wood as one mesh, foliage as groups that hang on a
// wood vertex, and capsules for physics. `sliceBody` cuts the wood by a plane, closes both ends with a face that carries
// solid-wood coordinates (so growth rings show on a cross-cut and grain on a lengthwise one), and `splitBody` finds
// what is still holding together. No three.js here; the live slicer and the baked chop sets both use it.
import { v3, makeRng } from './rng.js';
import { triangulate } from './limbweld.js';

const find = (U, a) => { while (U[a] !== a) { U[a] = U[U[a]]; a = U[a]; } return a; };
const join = (U, a, b) => { a = find(U, a); b = find(U, b); if (a !== b) U[a] = b; };
const range = (n) => { const a = new Int32Array(n); for (let i = 0; i < n; i++) a[i] = i; return a; };
// nearest-point lookup over some of the points: a k-d tree (v33; a grid searched shell by shell took seconds when the wood was far off)
function nearest(P, list) {
  const I = Int32Array.from(list), swap = (a, b) => { const t = I[a]; I[a] = I[b]; I[b] = t; };
  (function sort(lo, hi, ax) { if (hi - lo < 9) return; const m = (lo + hi) >> 1; let l = lo, r = hi - 1; while (l < r) { const pv = P[I[(l + r) >> 1] * 3 + ax]; let a = l, b = r; while (a <= b) { while (P[I[a] * 3 + ax] < pv) a++; while (P[I[b] * 3 + ax] > pv) b--; if (a <= b) swap(a++, b--); } if (m <= b) r = b; else if (m >= a) l = a; else break; } sort(lo, m, (ax + 1) % 3); sort(m + 1, hi, (ax + 1) % 3); })(0, I.length, 0);
  return (x, y, z) => { const q = [x, y, z]; let best = -1, bd = Infinity; const look = (i) => { const k = I[i] * 3, d = (P[k] - x) ** 2 + (P[k + 1] - y) ** 2 + (P[k + 2] - z) ** 2; if (d < bd) { bd = d; best = I[i]; } };
    (function go(lo, hi, ax) { if (hi - lo < 9) { for (let i = lo; i < hi; i++) look(i); return; } const m = (lo + hi) >> 1, d = q[ax] - P[I[m] * 3 + ax], nx = (ax + 1) % 3; look(m); if (d < 0) { go(lo, m, nx); if (d * d < bd) go(m + 1, hi, nx); } else { go(m + 1, hi, nx); if (d * d < bd) go(lo, m, nx); } })(0, I.length, 0); return best; };
}
/**
 * wood: { position, normal, uv, color, index, elem?, extra.bage? }; foliage: [{ geom, strandOf? }] (cards, shells);
 * skeleton: [{ elem, level, pts, rad }], pivots: [{ pivot, parent, level }] (both optional: palms have none)
 */
export function makeBody({ wood, foliage = [], skeleton = null, pivots = null }) {
  const n = wood.position.length / 3, P = wood.position, V = { pos: Array.from(P), nrm: Array.from(wood.normal), uv: Array.from(wood.uv), col: Array.from(wood.color), age: wood.extra?.bage ? Array.from(wood.extra.bage[0]) : new Array(n).fill(0), elem: wood.elem ? Array.from(wood.elem, (e) => e | 0) : new Array(n).fill(0), core: new Array(n * 4).fill(0), weld: [], rad: new Array(n).fill(0.05), sway: new Array(n * 12).fill(0) };
  { const X = wood.extra, w = wood.wind; for (let i = 0; i < n; i++) { for (let c = 0; c < 4; c++) { V.sway[i * 12 + c] = w ? w[i * 4 + c] : 0; V.sway[i * 12 + 4 + c] = X?.pivA ? X.pivA[0][i * 4 + c] : c === 3 ? 1 : 0; V.sway[i * 12 + 8 + c] = X?.pivB ? X.pivB[0][i * 4 + c] : c === 3 ? 1 : 0; } } } // wind weights and limb joints, so what still stands goes on swaying (v35)
  const ids = new Map(); let H = 0; // vertices at the same place are one
  for (let i = 0; i < n; i++) { const k = `${Math.round(P[i * 3] * 2e4)},${Math.round(P[i * 3 + 1] * 2e4)},${Math.round(P[i * 3 + 2] * 2e4)}`; let w = ids.get(k); if (w === undefined) ids.set(k, w = ids.size); V.weld.push(w); H = Math.max(H, P[i * 3 + 1]); }
  const B = { V, bark: Array.from(wood.index), cap: [], welds: ids.size, bonds: [], groups: [], caps: [], skeleton, H };
  // centre line: nearest point of the limb's skeleton → offset from the pith, radius
  const by = new Map((skeleton || []).map((s) => [s.elem, s]));
  B.axis = (p, e) => { const s = by.get(e); if (!s) return null; let bd = Infinity, out = null; for (let i = 0; i + 1 < s.pts.length; i++) { const a = s.pts[i], b = s.pts[i + 1], d = v3.sub(b, a), L = v3.dot(d, d) || 1e-9, t = Math.max(0, Math.min(1, v3.dot(v3.sub(p, a), d) / L)), q = v3.add(a, v3.mul(d, t)), D = v3.len(v3.sub(p, q)); if (D < bd) { bd = D; out = { q, r: s.rad[i] + (s.rad[i + 1] - s.rad[i]) * t, d: v3.norm(d) }; } } return out; };
  if (by.size) for (let i = 0; i < n; i++) V.rad[i] = B.axis([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], V.elem[i])?.r ?? 0.05; // how thick the wood is here (v34: thin wood gives way when a crown lands)
  // limbs that only overlap their parent (and roots, ivy stems) are separate islands: bond each to the wood it grows from
  const U = range(B.welds); for (let t = 0; t < B.bark.length; t += 3) { join(U, V.weld[B.bark[t]], V.weld[B.bark[t + 1]]); join(U, V.weld[B.bark[t]], V.weld[B.bark[t + 2]]); }
  const isl = new Map(); for (let i = 0; i < n; i++) { const r = find(U, V.weld[i]); let a = isl.get(r); if (!a) isl.set(r, a = []); a.push(i); }
  const main = [...isl.values()].reduce((a, b) => (b.length > a.length ? b : a), []), all = nearest(P, range(n)), mainRoot = find(U, V.weld[main[0]]), inMain = nearest(P, main), ofElem = new Map(); for (let i = 0; i < n; i++) { let a = ofElem.get(V.elem[i]); if (!a) ofElem.set(V.elem[i], a = []); a.push(i); }
  const onElem = (e, p, not = -1) => { let best = -1, bd = Infinity; for (const i of ofElem.get(e) || []) { const d = (P[i * 3] - p[0]) ** 2 + (P[i * 3 + 1] - p[1]) ** 2 + (P[i * 3 + 2] - p[2]) ** 2; if (d < bd && (not < 0 || find(U, V.weld[i]) !== not)) { bd = d; best = i; } } return best; };
  for (const [r, a] of isl) {
    if (r === mainRoot) continue; let lo = a[0], q = -1; for (const i of a) if (V.elem[i] < V.elem[lo]) lo = i;
    const e = V.elem[lo], pv = pivots?.[e];
    if (pv && pv.level > 0) for (let pe = pv.parent, g = 0; q < 0 && g < 12 && pivots[pe]; g++) { q = onElem(pe, pv.pivot, r); if (pivots[pe].parent === pe) break; pe = pivots[pe].parent; }
    if (q < 0) q = inMain(P[a[0] * 3], P[a[0] * 3 + 1], P[a[0] * 3 + 2]);
    if (q >= 0) B.bonds.push([V.weld[a[0]], V.weld[q]]);
  }
  // foliage: one group per card, strand or clump, hung on the nearest wood
  foliage.forEach((f, fi) => {
    const g = f.geom, m = g.position.length / 3, W = range(m); for (let t = 0; t < g.index.length; t += 3) { join(W, g.index[t], g.index[t + 1]); join(W, g.index[t], g.index[t + 2]); }
    const S = f.strandOf, O = g.cardOf, G = new Map(); for (let i = 0; i < m; i++) { const k = O ? O[i] : S ? S[Math.floor(i / 4)] : find(W, i); let a = G.get(k); if (!a) G.set(k, a = []); a.push(i); }
    for (const a of G.values()) { let x = 0, y = 0, z = 0; const base = f.clump ? a : a.slice(0, 2); for (const i of base) { x += g.position[i * 3]; y += g.position[i * 3 + 1]; z += g.position[i * 3 + 2]; } const k = base.length, q = all(x / k, y / k, z / k); if (q >= 0) B.groups.push({ part: fi, verts: a, weld: V.weld[q] }); }
  });
  for (const s of skeleton || []) for (let i = 0; i + 1 < s.pts.length; i++) if (s.rad[i] > 0.012) { const m = v3.lerp(s.pts[i], s.pts[i + 1], 0.5), q = onElem(s.elem, m); if (q >= 0) B.caps.push({ a: s.pts[i], b: s.pts[i + 1], r: (s.rad[i] + s.rad[i + 1]) / 2, elem: s.elem, level: s.level, weld: V.weld[q] }); }
  return B;
}
/** rough: null = a clean saw cut; { rng, rim } = torn wood: jagged faces with splinters (rim 0 keeps the bark edge straight, for pieces that still sit together).
 * Cut by the plane n·p = d. accept({ c, r, elems }) says whether one cross-section is really cut. → the cuts made ([] = nothing) */
export function sliceBody(B, n, d, accept = () => true, rough = null) {
  const { V } = B, N0 = V.weld.length, S = new Float64Array(N0);
  for (let i = 0; i < N0; i++) { const s = n[0] * V.pos[i * 3] + n[1] * V.pos[i * 3 + 1] + n[2] * V.pos[i * 3 + 2] - d; S[i] = Math.abs(s) < 1e-6 ? 1e-6 : s; }
  // one sign per welded point, or a seam would open
  const sg = new Map(); for (let i = 0; i < N0; i++) { const w = V.weld[i]; if (sg.has(w)) S[i] = sg.get(w); else sg.set(w, S[i]); }
  const pts = new Map(), next = new Map(), hit = [];
  const cutPt = (a, b) => { const wa = V.weld[a], wb = V.weld[b], k = wa < wb ? wa * 4194304 + wb : wb * 4194304 + wa; if (!pts.has(k)) { const t = S[a] / (S[a] - S[b]); pts.set(k, [0, 1, 2].map((q) => V.pos[a * 3 + q] + (V.pos[b * 3 + q] - V.pos[a * 3 + q]) * t)); } return k; };
  for (const [L, cap] of [[B.bark, false], [B.cap, true]]) for (let t = 0; t < L.length; t += 3) {
    const v = [L[t], L[t + 1], L[t + 2]], up = v.map((i) => S[i] > 0), c = up[0] + up[1] + up[2]; if (c === 0 || c === 3) continue;
    const one = c === 1 ? up.indexOf(true) : up.indexOf(false), A = v[one], b = v[(one + 1) % 3], e = v[(one + 2) % 3], k1 = cutPt(A, b), k2 = cutPt(A, e);
    hit.push({ L, t, cap, A, b, e, k1, k2, up: c === 1 }); if (k1 === k2) continue;
    for (const [x, y] of [[k1, k2], [k2, k1]]) { let a = next.get(x); if (!a) next.set(x, a = []); a.push(y); }
  }
  if (!hit.length) return [];
  // the cross-sections
  const loopOf = new Map(), loops = [];
  for (const k0 of next.keys()) {
    if (loopOf.has(k0)) continue; const id = loops.length, K = []; let k = k0, prev = null;
    for (const back of [false, true]) { k = back ? next.get(k0).find((q) => !loopOf.has(q)) : k0; if (k === undefined) break; prev = back ? k0 : null;
      while (k !== undefined && !loopOf.has(k)) { loopOf.set(k, id); if (back) K.unshift(k); else K.push(k); const q = next.get(k).find((x) => x !== prev && !loopOf.has(x)); prev = k; k = q; } }
    loops.push({ K });
  }
  for (const h of hit) for (const k of [h.k1, h.k2]) { const l = loops[loopOf.get(k)]; if (l) (l.elems ??= new Map()).set(V.elem[h.A], (l.elems.get(V.elem[h.A]) || 0) + 1); }
  const e1 = v3.perp(n), e2 = v3.cross(n, e1), cuts = [];
  for (const l of loops) {
    const P = l.K.map((k) => pts.get(k)), c = v3.mul(P.reduce((a, p) => v3.add(a, p), [0, 0, 0]), 1 / P.length); l.c = c; l.r = P.reduce((a, p) => a + v3.dist(p, c), 0) / P.length; l.P2 = P.map((p) => [v3.dot(v3.sub(p, c), e1), v3.dot(v3.sub(p, c), e2)]);
    l.elem = [...(l.elems || new Map([[0, 1]]))].sort((a, b) => b[1] - a[1])[0][0]; l.ok = accept({ c, r: l.r, elem: l.elem, elems: l.elems, P });
  }
  if (!loops.some((l) => l.ok)) return [];
  // split the triangles of the accepted cross-sections; each side gets its own copy of the cut line
  const addV = (a, b, side, k) => { const t = S[a] / (S[a] - S[b]), i = V.weld.length, mix = (A, z) => { for (let q = 0; q < z; q++) A.push(A[a * z + q] + (A[b * z + q] - A[a * z + q]) * t); }; mix(V.pos, 3); mix(V.nrm, 3); mix(V.uv, 2); mix(V.col, 3); mix(V.age, 1); mix(V.core, 4); mix(V.rad, 1); mix(V.sway, 12); V.elem.push(V.elem[a]); V.weld.push(weldOf(k, side)); return i; };
  const rimV = new Map(), wk = new Map(), weldOf = (k, side) => { const q = k * 2 + side; if (!wk.has(q)) wk.set(q, B.welds++); return wk.get(q); }, vk = new Map(), edge = new Map(), vert = (a, b, side, k) => { const q = `${a},${b},${side}`; if (!vk.has(q)) { const i = addV(a, b, side, k); vk.set(q, i); if (!rimV.has(k)) rimV.set(k, i); if (rough) { const e = `${k},${side}`; if (!edge.has(e)) edge.set(e, []); edge.get(e).push(i); } } return vk.get(q); };
  const drop = new Map([[B.bark, new Set()], [B.cap, new Set()]]), more = new Map([[B.bark, []], [B.cap, []]]);
  for (const h of hit) {
    if (!loops[loopOf.get(h.k1)]?.ok && h.k1 !== h.k2) continue; if (h.k1 === h.k2 && !loops[loopOf.get(h.k1)]?.ok) continue;
    const a = h.up ? 1 : 0, o = 1 - a, out = more.get(h.L); drop.get(h.L).add(h.t);
    out.push(h.A, vert(h.A, h.b, a, h.k1), vert(h.A, h.e, a, h.k2)); const p = vert(h.A, h.b, o, h.k1), q = vert(h.A, h.e, o, h.k2); out.push(p, h.b, h.e, p, h.e, q);
  }
  for (const key of ['bark', 'cap']) { const L = B[key], D = drop.get(L), out = []; for (let t = 0; t < L.length; t += 3) if (!D.has(t)) out.push(L[t], L[t + 1], L[t + 2]); for (const i of more.get(L)) out.push(i); B[key] = out; }
  // close the ends. A section inside another (a limb's foot sunk in the trunk) needs no face of its own
  const inside = (p, Q) => { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if ((Q[i][1] > p[1]) !== (Q[j][1] > p[1]) && p[0] < ((Q[j][0] - Q[i][0]) * (p[1] - Q[i][1])) / (Q[j][1] - Q[i][1]) + Q[i][0]) c = !c; return c; };
  for (const l of loops) {
    if (!l.ok || l.K.length < 3) continue; const O = l.K.map((k) => pts.get(k)), abs = (L) => L.K.map((k) => { const p = pts.get(k); return [v3.dot(p, e1), v3.dot(p, e2)]; }), me = [v3.dot(l.c, e1), v3.dot(l.c, e2)];
    if (loops.some((q) => q !== l && q.ok && q.r > l.r * 1.2 && inside(me, abs(q)))) continue;
    let T = triangulate(l.P2, l.P2.map((_, i) => i), []); const fan = !T; if (fan) { T = []; for (let i = 0; i < O.length; i++) T.push(O.length, i, (i + 1) % O.length); }
    const Q = fan ? [...O, l.c] : O; let ar = 0; for (let t = 0; t < T.length; t += 3) { const p = (i) => (i < l.P2.length ? l.P2[i] : [0, 0]), [a, b, c] = [p(T[t]), p(T[t + 1]), p(T[t + 2])]; ar += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; }
    const ccw = ar > 0, cut = { c: l.c, n, r: l.r, elem: l.elem, area: Math.abs(ar), welds: [weldOf(l.K[0], 0), weldOf(l.K[0], 1)], rim: O };
    for (const side of [0, 1]) { // side 1 lies on +n: its face looks along −n
      const s = side ? -1 : 1, base = V.weld.length; if (rough && T.length / 3 >= 3 && tear(B, l, O, l.K.map((k) => weldOf(k, side)), l.K.map((k) => edge.get(`${k},${side}`) || []), n, s, ccw, rough, rimV.get(l.K[0]))) continue;
      Q.forEach((p, i) => { const e = l.elem, ax = B.axis?.(p, e), off = ax ? v3.sub(p, ax.q) : v3.sub(p, l.c), far = v3.len(off), R = ax && far > ax.r * 1.06 ? far * 1.12 : Math.max(ax?.r || l.r, far); V.pos.push(...p); /* out in a root flare there is no bark edge: keep it wood */ V.nrm.push(n[0] * s, n[1] * s, n[2] * s); V.uv.push(0.5 + v3.dot(off, e1) / (2.1 * Math.max(R, l.r)), 0.5 + v3.dot(off, e2) / (2.1 * Math.max(R, l.r))); V.col.push(1, 1, 1); V.age.push(0); V.elem.push(e); V.rad.push(ax?.r ?? 0.05); swayAt(V, rimV.get(l.K[i] ?? l.K[0])); if (B.frame) V.core.push(...B.frame(p), 1); else V.core.push(...off, R); V.weld.push(i < l.K.length ? weldOf(l.K[i], side) : B.welds++); });
      for (let t = 0; t < T.length; t += 3) { const [a, b, c] = [T[t], T[t + 1], T[t + 2]].map((i) => base + i); if (ccw === (s > 0)) B.cap.push(a, b, c); else B.cap.push(a, c, b); }
    }
    cuts.push(cut);
  }
  // capsules: shortened to either side of the cut
  const caps = []; for (const q of B.caps) { const sa = v3.dot(q.a, n) - d, sb = v3.dot(q.b, n) - d, l = sa * sb < 0 && loops.find((x) => x.ok && x.elems?.has(q.elem) && v3.dist(x.c, v3.lerp(q.a, q.b, sa / (sa - sb))) < x.r * 2 + q.r); if (!l) { caps.push(q); continue; } const m = v3.lerp(q.a, q.b, sa / (sa - sb)), k = l.K[0]; caps.push({ ...q, b: m, weld: weldOf(k, sa > 0 ? 1 : 0) }, { ...q, a: m, weld: weldOf(k, sb > 0 ? 1 : 0) }); }
  B.caps = caps; return cuts;
}
// one torn face: rings of spikes from the rim to the middle, drawn out along the grain, and loose splinters standing in it
const swayAt = (V, i) => { for (let c = 0; c < 12; c++) V.sway.push(i === undefined ? (c === 7 || c === 11 ? 1 : 0) : V.sway[i * 12 + c]); }; // a cut face moves with its rim
function tear(B, l, O, welds, edges, n, s, ccw, { rng, rim = 1 }, like) {
  const { V } = B, c = l.c, r = l.r, N = O.length, ax = B.axis?.(c, l.elem); if (N < 4 || r < 0.004) return false;
  for (let i = 0; i < N; i++) { const a = v3.sub(O[i], c), b = v3.sub(O[(i + 1) % N], c); if (v3.dot(v3.cross(a, b), n) * (ccw ? 1 : -1) < -0.06 * r * r) return false; } // only sections the middle can see all of
  let g = ax ? ax.d : n; if (v3.dot(g, n) * s < 0) g = v3.mul(g, -1); if (Math.abs(v3.dot(g, n)) < 0.45) return false; // lengthwise splits stay as they are: that is how wood splits
  const amp = Math.min(0.32, r * 1.1), R = Math.max(ax?.r || r, r), spike = () => (0.06 + 0.94 * rng() ** 2.6) * amp, off = (p) => (ax ? v3.sub(v3.sub(p, ax.q), v3.mul(g, v3.dot(v3.sub(p, ax.q), g))) : v3.sub(p, c)), e1 = v3.perp(n), e2 = v3.cross(n, e1);
  const put = (p, o, nr, w) => { V.pos.push(...p); V.nrm.push(...nr); V.uv.push(0.5 + v3.dot(o, e1) / (2.1 * R), 0.5 + v3.dot(o, e2) / (2.1 * R)); V.col.push(1, 1, 1); V.age.push(0); V.elem.push(l.elem); V.rad.push(ax?.r ?? 0.05); swayAt(V, like); { const far = v3.len(o); V.core.push(...o, ax && far > ax.r * 1.06 ? far * 1.12 : Math.max(R, far)); } V.weld.push(w); return V.weld.length - 1; };
  const tri = (a, b, d) => { const f = v3.norm(v3.cross(v3.sub(b.p, a.p), v3.sub(d.p, a.p))); B.cap.push(put(a.p, a.o, f, a.w), put(b.p, b.o, f, b.w), put(d.p, d.o, f, d.w)); }, face = (a, b, d) => (ccw === (s > 0) ? tri(a, b, d) : tri(a, d, b));
  const K = r < 0.05 ? 2 : r < 0.25 ? 3 : 4, rings = []; let step = Math.max(1, Math.ceil(N / 26));
  rings.push(O.map((p, i) => { const h = rim * 0.5 * spike(), q = v3.add(p, v3.mul(g, h)); for (const k of edges[i]) for (let z = 0; z < 3; z++) V.pos[k * 3 + z] = q[z]; return { p: q, o: off(p), w: welds[i] }; }));
  for (let k = 1; k < K; k++) { const f = 1 - k / K, L = []; for (let i = 0; i < N; i += step) { const p = v3.lerp(c, v3.lerp(O[i], O[(i + 1) % N], 0.5 * (k % 2)), f * (0.9 + 0.2 * rng())); L.push({ p: v3.add(p, v3.mul(g, spike())), o: off(p), w: B.welds++ }); } rings.push(L); }
  for (let k = 0; k + 1 < K; k++) { const A = rings[k], C = rings[k + 1], a = A.length, m = C.length; let i = 0, j = 0; while (i < a || j < m) { if (j >= m || (i < a && (i + 1) / a <= (j + 1) / m)) { face(A[i % a], A[(i + 1) % a], C[j % m]); i++; } else { face(A[i % a], C[(j + 1) % m], C[j % m]); j++; } } }
  const last = rings[K - 1], mid = { p: v3.add(c, v3.mul(g, spike() * 0.6)), o: off(c), w: B.welds++ }; for (let i = 0; i < last.length; i++) face(last[i], last[(i + 1) % last.length], mid);
  const u = v3.perp(g), v = v3.cross(g, u); for (let k = Math.round(3 + Math.min(13, r * 45)); k > 0; k--) { // splinters
    const ti = Math.floor(rng() * N), t = O[ti], p = v3.lerp(c, t, 0.15 + 0.75 * rng()), len = amp * (0.45 + 0.75 * rng()), w = Math.min(0.03, r * (0.07 + 0.13 * rng())), a0 = rng() * 6.283, d = v3.norm(v3.add(g, v3.add(v3.mul(u, 0.3 * rng.signed()), v3.mul(v, 0.3 * rng.signed())))), o = off(p), foot = [0, 1, 2].map((q) => ({ p: v3.add(v3.sub(p, v3.mul(g, amp * 0.05)), v3.add(v3.mul(u, Math.cos(a0 + q * 2.094) * w), v3.mul(v, Math.sin(a0 + q * 2.094) * w * 0.4))), o, w: B.welds++ })), tip = { p: v3.add(p, v3.mul(d, len)), o, w: B.welds++ };
    for (let q = 0; q < 3; q++) tri(foot[q], foot[(q + 1) % 3], tip); B.bonds.push([foot[0].w, welds[ti]]); // held by the rim on its own side, so a later split does not leave it floating
  }
  return true;
}
/** What still holds together → [bodies] (one entry if nothing came loose) */
export function splitBody(B) {
  const { V } = B, U = range(B.welds); for (const L of [B.bark, B.cap]) for (let t = 0; t < L.length; t += 3) { join(U, V.weld[L[t]], V.weld[L[t + 1]]); join(U, V.weld[L[t]], V.weld[L[t + 2]]); } for (const [a, b] of B.bonds) join(U, a, b);
  const out = new Map(), of = (w) => { const r = find(U, w); let q = out.get(r); if (!q) out.set(r, q = { V: { pos: [], nrm: [], uv: [], col: [], age: [], elem: [], core: [], weld: [], rad: [], sway: [] }, bark: [], cap: [], welds: 0, bonds: [], groups: [], caps: [], skeleton: B.skeleton, H: B.H, axis: B.axis, frame: B.frame, src: B.src, solid: B.solid, m: new Map(), w: new Map() }); return q; };
  const W = (q, w) => { if (!q.w.has(w)) q.w.set(w, q.welds++); return q.w.get(w); };
  const copy = (q, i) => { if (q.m.has(i)) return q.m.get(i); const k = q.V.weld.length; q.m.set(i, k); for (const [f, z] of [['pos', 3], ['nrm', 3], ['uv', 2], ['col', 3], ['age', 1], ['elem', 1], ['core', 4], ['rad', 1], ['sway', 12]]) for (let c = 0; c < z; c++) q.V[f].push(V[f][i * z + c]); q.V.weld.push(W(q, V.weld[i])); return k; };
  for (const f of ['bark', 'cap']) { const L = B[f]; for (let t = 0; t < L.length; t++) { const q = of(V.weld[L[t]]); q[f].push(copy(q, L[t])); } }
  for (const [a, b] of B.bonds) { const q = of(a); q.bonds.push([W(q, a), W(q, b)]); } for (const g of B.groups) { const q = of(g.weld); q.groups.push({ ...g, weld: W(q, g.weld) }); } for (const c of B.caps) { const q = of(c.weld); q.caps.push({ ...c, weld: W(q, c.weld) }); }
  const R = [...out.values()].filter((q) => q.bark.length || q.cap.length > 36); /* a splinter cut off its face is gone, not a body of its own */ for (const q of R) { q.map = (w) => q.w.get(w); delete q.m; } return R;
}
/** Cuts that meet in one line leave a sliver there: drop pieces thinner than `size`; whatever hung on them goes to the nearest real piece. */
export function dropCrumbs(parts, size) {
  const thin = (B) => { const P = B.V.pos, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); } return [0, 1, 2].filter((k) => hi[k] - lo[k] < size).length >= 2; }, good = parts.filter((B) => !thin(B)); if (!good.length || good.length === parts.length) return parts;
  for (const B of parts) if (!good.includes(B)) for (const g of B.groups) { const p = B.V.pos; let best = null, bd = Infinity; for (const G of good) for (let i = 0; i < G.V.pos.length; i += 9) { const d = (G.V.pos[i] - p[0]) ** 2 + (G.V.pos[i + 1] - p[1]) ** 2 + (G.V.pos[i + 2] - p[2]) ** 2; if (d < bd) { bd = d; best = [G, G.V.weld[i / 3]]; } } best[0].groups.push({ ...g, weld: best[1] }); }
  return good;
}
/** How stiffly each vertex's wood stands up to being landed on: its radius, the stem's own line counting 2.5 times. → { of(vertex), bends: below this it gives } */
export function stiffness(B) {
  const { V } = B, stem = B.stems ??= new Set((B.skeleton || []).filter((s) => s.level === 0).map((s) => s.elem)); let maxR = 0; for (const i of B.bark.length ? B.bark : B.cap) maxR = Math.max(maxR, V.rad[i]);
  if (B.solid) return { of: () => 1, bends: 0.004 }; return { of: (i) => V.rad[i] * (stem.has(V.elem[i]) ? 2.5 : 1), bends: Math.max(0.004, Math.min(0.12, maxR * 0.42)) };
}
/** Mass, balance point, spin resistance, contact points. Thick wood weighs more: area × radius. */
export function bodyMass(B, density = 650) {
  const { V } = B, C = [0, 0, 0], S = []; let M = 0, lo = Infinity;
  const skin = B.bark.length ? B.bark : B.cap; for (let t = 0; t < skin.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => V.pos.slice(skin[t + k] * 3, skin[t + k] * 3 + 3)), m = v3.mul(v3.add(v3.add(a, b), c), 1 / 3), w = (v3.len(v3.cross(v3.sub(b, a), v3.sub(c, a))) / 2) * 0.5 * V.rad[skin[t]] * density; M += w; for (let k = 0; k < 3; k++) C[k] += m[k] * w; S.push([m, w]); lo = Math.min(lo, a[1], b[1], c[1]); }
  if (M > 0) for (let k = 0; k < 3; k++) C[k] /= M; const light = M < 0.05 ? 0.05 / Math.max(1e-6, M) : 1; M = Math.max(M, 0.05); const I = [0, 0, 0, 0, 0, 0]; // xx yy zz xy xz yz
  for (const [p, w] of S) { const [x, y, z] = v3.sub(p, C); I[0] += w * (y * y + z * z); I[1] += w * (x * x + z * z); I[2] += w * (x * x + y * y); I[3] -= w * x * y; I[4] -= w * x * z; I[5] -= w * y * z; }
  for (let k = 0; k < 6; k++) I[k] *= light; const eps = M * (B.solid ? B.solid * B.solid * 0.02 : 4e-4); I[0] += eps; I[1] += eps; I[2] += eps;
  const { of: stiff, bends } = stiffness(B), pick = new Set(), give = new Set(), dirs = []; /* under `bends` thick, wood gives instead of holding the piece up */ for (let i = 0; i < 26; i++) { const y = 1 - (2 * (i + 0.5)) / 26, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  const nV = V.weld.length; for (const D of dirs) { let b = -1, bd = -Infinity, e = -1, ed = -Infinity; for (let i = 0; i < nV; i++) { const q = V.pos[i * 3] * D[0] + V.pos[i * 3 + 1] * D[1] + V.pos[i * 3 + 2] * D[2]; if (stiff(i) >= bends * 0.8) { if (q > bd) { bd = q; b = i; } } else if (q > ed) { ed = q; e = i; } } if (b >= 0) pick.add(b); if (e >= 0 && ed > bd) give.add(e); }
  const capV = [...new Set(B.cap)], st = Math.max(1, Math.floor(capV.length / 24)); for (let i = 0; i < capV.length; i += st) pick.add(capV[i]);
  return { mass: M, com: C, inertia: I, lo, bends, give: [...give].map((i) => V.pos.slice(i * 3, i * 3 + 3)), points: [...pick].map((i) => V.pos.slice(i * 3, i * 3 + 3)) };
}
/** Baked chop: a random but repeatable set of cuts (seeded): stump, trunk rounds, limbs off at their base, long limbs halved. */
export function chopPlan(B, pivots, seed = 1, { rounds = 1, tilt = 0.22 } = {}) {
  const rng = makeRng(seed * 71 + 9), T = (B.skeleton || []).filter((s) => s.level === 0), cuts = [], tip = (d) => v3.norm(v3.add(d, [rng.signed() * tilt, rng.signed() * tilt, rng.signed() * tilt]));
  const at = (s, L) => { let acc = 0; for (let i = 0; i + 1 < s.pts.length; i++) { const l = v3.dist(s.pts[i], s.pts[i + 1]); if (acc + l >= L) return { p: v3.lerp(s.pts[i], s.pts[i + 1], (L - acc) / l), d: v3.norm(v3.sub(s.pts[i + 1], s.pts[i])), r: s.rad[i] }; acc += l; } return null; };
  for (const s of T) { const R = Math.max(...s.rad.slice(1)); let len = 0; for (let i = 1; i < s.pts.length; i++) len += v3.dist(s.pts[i], s.pts[i - 1]); let L = Math.min(len * 0.2, rng.range(0.3, 0.55) + R * 0.4) - Math.min(0, s.pts[0][1]), k = 0; const r0 = at(s, L)?.r || 0, thin = Math.max(0.003, Math.min(0.03, r0 * 0.6), r0 * 0.25); for (let q = at(s, L); q && q.r > thin && k < 14; q = at(s, L)) { cuts.push({ p: q.p, n: tip(k ? q.d : [0, 1, 0]), elem: s.elem, stump: !k, r: q.r }); L += (rng.range(0.8, 1.7) + R) / rounds; k++; } }
  const limbs = (B.skeleton || []).filter((s) => s.level === 1 && Math.max(...s.rad) > 0.022).sort((a, b) => Math.max(...b.rad) - Math.max(...a.rad)).slice(0, 14);
  for (const s of limbs) { const r = Math.max(...s.rad), q = at(s, Math.max(r * 2.2, 0.08) + (pivots?.[s.elem] ? B.axis(s.pts[0], pivots[s.elem].parent)?.r || 0 : 0)); if (q && rng() < 0.85) cuts.push({ p: q.p, n: tip(q.d), elem: s.elem, r: q.r }); let len = 0; for (let i = 1; i < s.pts.length; i++) len += v3.dist(s.pts[i], s.pts[i - 1]); if (len > 1.4 && rng() < 0.6) { const h = at(s, len * rng.range(0.4, 0.65)); if (h && h.r > 0.015) cuts.push({ p: h.p, n: tip(h.d), elem: s.elem, r: h.r }); } }
  return cuts;
}
/** Runs a chop plan. → { pieces: [body], bonds: [{ a, b, p, n, r, area }] }, piece 0 = the stump */
export function chopBody(B, plan, seed = 1) {
  const rough = { rng: makeRng(seed * 131 + 7), rim: 0 }, done = []; // the felling cut is sawn; everything else will break later, so it is torn inside
  for (const c of plan) for (const k of sliceBody(B, c.n, v3.dot(c.n, c.p), (l) => l.elems?.has(c.elem) && v3.dist(l.c, c.p) < Math.max(c.r, l.r) * 1.6 + 0.02, c.stump ? null : rough)) done.push({ ...k, stump: c.stump });
  const pieces = splitBody(B), home = (w) => pieces.findIndex((q) => q.map(w) !== undefined);
  const bonds = done.map((k) => ({ a: home(k.welds[0]), b: home(k.welds[1]), p: k.c, n: k.n, r: k.r, area: k.area, stump: !!k.stump })).filter((k) => k.a >= 0 && k.b >= 0 && k.a !== k.b);
  const low = pieces.map((q) => { let m = Infinity; for (let i = 1; i < q.V.pos.length; i += 3) m = Math.min(m, q.V.pos[i]); return m; }), st = low.indexOf(Math.min(...low)), stumps = [...new Set([st, ...bonds.filter((k) => k.stump).map((k) => (low[k.a] < low[k.b] ? k.a : k.b)).filter((i) => low[i] < 0.12)])]; return { pieces, bonds, stump: st, stumps }; // a bush has a stump per stem
}
