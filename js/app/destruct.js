// Destructible trees (v31), on top of core/slice.js. Everything in the scene is a cluster: one rigid body made of one or more
// wood pieces with their foliage. Live slicing cuts pieces in two; a baked chop set starts as pieces held together by
// bonds that hard landings break at random. The physics is small on purpose: ground, stump tops, piece against piece.
import * as THREE from 'three';
import { el, $, toast, busy } from './dom.js';
import { state } from './state.js';
import { scene, camera, controls, canvas, view, assetRoot, frameHooks, shadowsNow } from './viewport.js';
import { windU, windify, setCrown, windPoseCPU } from './shading.js';
import { toGeometry } from './geometry.js';
import { showHooks } from './view.js';
import { makeBody, sliceBody, splitBody, dropCrumbs, bodyMass, stiffness, chopPlan, chopBody } from '../core/slice.js';
import { v3, makeRng } from '../core/rng.js';
import { skinMaterial, fleshMaterial, fleshTint } from './produce.js';
import { hangMesh, shapeOf, produceType, unframe, frameOf, cutPlan } from '../core/produce.js';
import { blastFx, leafFall, clearFx } from './blastfx.js';

export const destructOpt = { storm: true, fade: 5, snap: true, variant: 1, rounds: 1, variants: 3 };
const D = { ready: null, root: null, on: false, slicing: false, clusters: [], src: null, rng: null, ignore: new Set(), id: 0, still: 0 };
window.__destruct = D;
// ---- solid wood: rings round the pith, darker heart, pale sapwood, a rim of inner bark; the same field cut any way
const TINT = { pine: [0.86, 0.63, 0.36, 0.72, 0.42, 0.2], redwood: [0.8, 0.52, 0.34, 0.55, 0.2, 0.12], cherry: [0.82, 0.58, 0.4, 0.58, 0.28, 0.17], birch: [0.88, 0.76, 0.56, 0.78, 0.6, 0.4], beech: [0.86, 0.7, 0.5, 0.74, 0.52, 0.34], palm: [0.72, 0.58, 0.4, 0.62, 0.46, 0.3] };
export const woodTint = (style) => TINT[style] || [0.83, 0.67, 0.44, 0.56, 0.36, 0.2];
let wood = null;
export function woodMaterial(style) {
  if (!wood) {
    wood = windify(new THREE.MeshStandardMaterial({ roughness: 0.82 })); wood.name = 'wood_core'; const U = { uSap: { value: new THREE.Color() }, uHeart: { value: new THREE.Color() } }, prev = wood.onBeforeCompile, key = wood.customProgramCacheKey; wood.userData.tint = U;
    wood.onBeforeCompile = (sh, r) => {
      prev.call(wood, sh, r); Object.assign(sh.uniforms, U);
      sh.vertexShader = 'attribute vec4 core;\nvarying vec4 vCore;\nvarying vec3 vRestP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCore = core; vRestP = position;');
      sh.fragmentShader = `varying vec4 vCore;\nvarying vec3 vRestP;\nuniform vec3 uSap, uHeart;
float wdH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float wdN(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(wdH(i), wdH(i + vec3(1, 0, 0)), f.x), mix(wdH(i + vec3(0, 1, 0)), wdH(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(wdH(i + vec3(0, 0, 1)), wdH(i + vec3(1, 0, 1)), f.x), mix(wdH(i + vec3(0, 1, 1)), wdH(i + 1.0), f.x), f.y), f.z); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { float R = max(vCore.w, 0.004), r = length(vCore.xyz), q = r / R, wob = wdN(vRestP * 7.0) - 0.5, step1 = clamp(R / 16.0, 0.0035, 0.011);
    float ph = r / step1 + wob * 1.6 + 0.8 * wdN(vCore.xyz * 26.0), w = fwidth(ph), t = fract(ph), late = smoothstep(0.45, 0.95, t) * (1.0 - smoothstep(0.96, 1.0, t)); late = mix(late, 0.28, clamp(w * 1.3 - 0.2, 0.0, 1.0));
    float heart = 1.0 - smoothstep(0.5, 0.64, q + wob * 0.12); vec3 wc = mix(uSap, uHeart, heart);
    wc *= 1.0 - 0.34 * late; wc *= 0.9 + 0.2 * wdN(vRestP * vec3(160.0, 40.0, 160.0)); // fibre
    vec3 n3 = normalize(vCore.xyz + 1e-5); float ray = smoothstep(0.82, 0.97, wdN(n3 * 16.0 + 3.0)) * smoothstep(0.75, 0.1, q); wc *= 1.0 - 0.4 * ray * heart; // drying cracks out from the pith
    wc = mix(wc, wc * 0.45, smoothstep(0.1, 0.02, q)); wc = mix(wc, vec3(0.16, 0.1, 0.06), smoothstep(0.91, 0.95, q)); // pith; inner bark
    diffuseColor.rgb = wc; }`);
    };
    wood.customProgramCacheKey = () => key.call(wood) + '-core';
  }
  const t = woodTint(style); wood.userData.tint.uSap.value.setRGB(t[0], t[1], t[2], THREE.SRGBColorSpace); wood.userData.tint.uHeart.value.setRGB(t[3], t[4], t[5], THREE.SRGBColorSpace); return wood;
}
// ---- the tree being shown → a body
export const canCut = (a = state.asset) => !!a && !a.grove && (a.produce ? !!a.produce.item : ['tree', 'bush'].includes(a.kind) && a.lods[0].some((p) => p.name === 'bark' && p.geom.uv));
// v37 a body for one fruit: its skin, a line of capsules through it, and its own frame for the picture inside
function fruitBody(spec, it, g, src) {
  const S = shapeOf(produceType(spec.name, spec.over), spec.seed || 1), F = frameOf(it), N = 7, pts = [], rad = [], lo = Math.max(0, S.lo), hi = Math.min(1, S.hi); for (let i = 0; i <= N; i++) { const s = lo + (hi - lo) * (0.06 + 0.88 * (i / N)); pts.push(F.X(S.bend([0, s, 0]))); rad.push(Math.max(0.02, S.Rof(s) * 0.93 * Math.sqrt(S.T.flat || 1)) * it.s); }
  const B = makeBody({ wood: g, foliage: src.foliage, skeleton: [{ elem: 0, level: 0, pts, rad }] }); B.frame = unframe(it); B.src = src; B.solid = it.s; B.V.rad.fill(S.Rmax * it.s * 0.6); return B;
}
export function sourceOf(a) {
  if (a.produce) { const L = a.lods[0], skin = L.find((p) => p.role === 'skin'), src = { a, bark: skin.materials, wood: fleshMaterial(a.produce.spec), foliage: L.filter((p) => p !== skin).map((p) => ({ geom: p.geom, mat: p.materials, clump: false })), loose: true, make() { return fruitBody(a.produce.spec, a.produce.item, skin.geom, this); } }; return src; }
  const L = a.lods[0], bark = L.find((p) => p.name === 'bark'), fol = L.filter((p) => p !== bark && (['cards', 'puff', 'fruit'].includes(p.role)));
  return { a, bark: bark.materials, wood: woodMaterial(a.info?.params?.barkStyle), foliage: fol.map((p) => ({ fruit: p.fruit, geom: p.geom, mat: p.materials, strandOf: p.geom.strandOf, clump: p.role !== 'cards' })), pivots: a.pivots, make() { return makeBody({ wood: bark.geom, foliage: this.foliage, skeleton: a.skeleton, pivots: a.pivots }); } };
}
const giveOf = (r, t) => { const k = Math.max(0, Math.min(1, (t - r) / (t * 0.5))); return k * k * (3 - 2 * k); };
export function pieceGeoms(B, src, live = true, stands = false) { // plain arrays: wood, inner wood, foliage per material
  const { of: stiff, bends } = stiffness(B), { V } = B, sub = (L, extra) => { const m = new Map(), ids = [], idx = new Uint32Array(L.length); L.forEach((v, i) => { let k = m.get(v); if (k === undefined) { m.set(v, k = ids.length); ids.push(v); } idx[i] = k; }); const t = (A, z) => { const o = new Float32Array(ids.length * z); ids.forEach((v, i) => { for (let c = 0; c < z; c++) o[i * z + c] = A[v * z + c]; }); return o; }; return { position: t(V.pos, 3), normal: t(V.nrm, 3), uv: t(V.uv, 2), color: t(V.col, 3), wind: (() => { const w = new Float32Array(ids.length * 4); if (stands) ids.forEach((v, i) => { for (let c = 0; c < 4; c++) w[i * 4 + c] = V.sway[v * 12 + c]; }); else if (live) ids.forEach((v, i) => { w[i * 4 + 3] = -giveOf(stiff(v), bends); }); return w; })(), index: idx, extra: { ...extra(t), ...(stands && src.pivots ? { pivA: [piv(ids, 4), 4], pivB: [piv(ids, 8), 4] } : {}) } }; }, piv = (ids, o) => { const A = new Float32Array(ids.length * 4); ids.forEach((v, i) => { for (let c = 0; c < 4; c++) A[i * 4 + c] = V.sway[v * 12 + o + c]; }); return A; };
  const out = { bark: B.bark.length ? sub(B.bark, (t) => ({ bage: [t(V.age, 1), 1] })) : null, core: B.cap.length ? sub(B.cap, (t) => ({ core: [t(V.core, 4), 4] })) : null, foliage: [] };
  src.foliage.forEach((f, fi) => {
    const G = B.groups.filter((g) => g.part === fi); if (!G.length) return; const g = f.geom, m = new Int32Array(g.position.length / 3).fill(-1), first = g.items ? new Map() : null; let n = 0; const ids = []; for (const q of G) { first?.set(q.verts[0], n); for (const v of q.verts) { m[v] = n++; ids.push(v); } }
    const idx = []; for (let t = 0; t < g.index.length; t += 3) if (m[g.index[t]] >= 0) idx.push(m[g.index[t]], m[g.index[t + 1]], m[g.index[t + 2]]);
    const t = (A, z) => { const o = new Float32Array(n * z); ids.forEach((v, i) => { for (let c = 0; c < z; c++) o[i * z + c] = A[v * z + c]; }); return o; }, w = t(g.wind, 4); if (!stands) for (let i = 0; i < n; i++) { w[i * 4 + 1] = 0; w[i * 4 + 3] = live ? -1 : 0; } // leaves still flutter; nothing else sways
    out.foliage.push({ first, part: fi, geom: { position: t(g.position, 3), normal: t(g.normal, 3), ...(g.uv ? { uv: t(g.uv, 2) } : {}), color: t(g.color, 3), wind: w, index: new Uint32Array(idx), ...(g.extra?.hroot ? { extra: { hroot: [t(g.extra.hroot[0], 3), 3] } } : {}), ...(stands && g.extra?.pivA ? { extra: { pivA: [t(g.extra.pivA[0], 4), 4], pivB: [t(g.extra.pivB[0], 4), 4] } } : {}) }, mat: f.mat });
  });
  return out;
}
const tmpM = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
function makePiece(B, fixed, geoms = null, mass = null) {
  const P = { B, fixed, ...(mass || bodyMass(B)), mesh: new THREE.Group() }, keep = P.keep = new THREE.InstancedBufferAttribute(new Float32Array(2), 2) /* one value for the whole piece: how far it has dissolved */, src = B.src || D.src, g = geoms || pieceGeoms(B, src, true, fixed), add = (geom, mat) => { const m = new THREE.Mesh(toGeometry(geom), mat); m.geometry.setAttribute('lodF', keep); m.castShadow = m.receiveShadow = true; m.customDepthMaterial = [].concat(mat)[0]?.userData?.depthMat; m.frustumCulled = false; P.mesh.add(m); };
  P.src = src; if (g.bark) add(g.bark, src.bark); if (g.core) add(g.core, src.wood); P.soft = P.give.slice(0, 14);
  for (const f of g.foliage) { add(f.geom, f.mat); if (f.first) { const m = P.mesh.children.at(-1); m.userData.first = f.first; (P.fol ??= new Map()).set(f.part, m); } if (src.loose) { P.mesh.children.at(-1).castShadow = f.mat.name !== 'hair'; continue; }  const A = f.geom.position; for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0, 0.7], [-0.7, 0, 0.7], [0.7, 0, -0.7], [-0.7, 0, -0.7]]) { let b = 0, bd = -Infinity; for (let i = 0; i < A.length; i += 3) { const q = A[i] * d[0] + A[i + 1] * d[1] + A[i + 2] * d[2]; if (q > bd) { bd = q; b = i; } } P.soft.push([A[b], A[b + 1], A[b + 2]]); } }
  P.caps = [...B.caps].sort((a, b) => b.r * b.r * v3.dist(b.a, b.b) - a.r * a.r * v3.dist(a.a, a.b)).slice(0, 7); return P;
}
function cluster(pieces, bonds, from = null) {
  const C = { id: ++D.id, pieces, bonds, fixed: pieces.some((p) => p.fixed), v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion(), pos: new THREE.Vector3(), group: new THREE.Group(), sleep: 0, tops: [], hits: 0, born: D.time || 0 };
  C.mass = pieces.reduce((s, p) => s + p.mass, 0); const c = [0, 1, 2].map((k) => pieces.reduce((s, p) => s + p.com[k] * p.mass, 0) / C.mass), I = new THREE.Matrix3(), e = [0, 0, 0, 0, 0, 0];
  for (const p of pieces) { const [x, y, z] = v3.sub(p.com, c), m = p.mass; [p.inertia[0] + m * (y * y + z * z), p.inertia[1] + m * (x * x + z * z), p.inertia[2] + m * (x * x + y * y), p.inertia[3] - m * x * y, p.inertia[4] - m * x * z, p.inertia[5] - m * y * z].forEach((q, k) => { e[k] += q; }); }
  I.set(e[0], e[3], e[4], e[3], e[1], e[5], e[4], e[5], e[2]); C.Iinv = I.invert(); C.com = new THREE.Vector3(...c); C.pos.copy(C.com);
  C.pts = pieces.flatMap((p) => p.points).map((p) => new THREE.Vector3(...p).sub(C.com)); if (C.pts.length > 60) { const s = Math.ceil(C.pts.length / 60); C.pts = C.pts.filter((_, i) => i % s === 0); }
  C.soft = pieces.flatMap((p) => p.soft).map((p) => new THREE.Vector3(...p).sub(C.com)).slice(0, 40);
  C.caps = pieces.flatMap((p) => p.caps).sort((a, b) => b.r - a.r).slice(0, 12).map((k) => ({ a: new THREE.Vector3(...k.a).sub(C.com), b: new THREE.Vector3(...k.b).sub(C.com), r: k.r, elem: k.elem, level: k.level })); C.rad = Math.max(0.05, ...C.caps.map((k) => Math.max(k.a.length(), k.b.length()) + k.r), ...(C.caps.length ? [] : C.pts.map((p) => p.length())));
  if (pieces[0].src.loose) { C.rad = Math.max(0.004, ...C.pts.map((p) => p.length())); const N = []; for (const p of pieces) { const { nrm } = p.B.V; for (let t = 0; t < p.B.cap.length && N.length < 8; t += 3) { const i = p.B.cap[t] * 3, q = new THREE.Vector3(nrm[i], nrm[i + 1], nrm[i + 2]); if (!N.some((m) => m.dot(q) > 0.995)) N.push(q); } } C.faces = N; } if (from) { C.q.copy(from.q); C.pos.copy(C.com).sub(from.com).applyQuaternion(from.q).add(from.pos); C.w.copy(from.w); C.v.copy(from.v).add(new THREE.Vector3().crossVectors(from.w, C.pos.clone().sub(from.pos))); }
  for (const p of pieces) C.group.add(p.mesh); C.group.matrixAutoUpdate = false; D.root.add(C.group); D.clusters.push(C); place(C); return C;
}
const unit = () => (D.src?.loose ? Math.max(0.01, Math.min(1, D.src.a.produce.item.s)) : 1); // the scene's size against a tree's
const place = (C) => { C.group.matrix.compose(C.pos, C.q, one).multiply(tmpM.makeTranslation(-C.com.x, -C.com.y, -C.com.z)); C.group.matrixWorldNeedsUpdate = true; };
const remove = (C) => { D.clusters.splice(D.clusters.indexOf(C), 1); D.root.remove(C.group); };
const freeGeom = (p) => p.mesh.traverse((o) => o.geometry?.dispose());
// ---- v36 the rooted tree keeps swaying while it is cut. Bodies hold the tree at rest, so what the wind does to it right now
// is worked out for a few thousand of its points: at rest → where it is seen. Cuts and blasts are aimed with that, and a
// piece that comes off starts from where it was seen, not from where it would stand without wind.
function swayOf(C, most = 5000) { // → { r, p } (rest and swayed positions, xyz) or null when nothing sways
  if (!C.fixed || D.src.loose || !(windU.uWind.value > 1e-4)) return null; const m = D.src.bark, amp = m.userData?.windH ?? m.userData?.windAmp?.value; if (!amp) return null;
  const total = C.pieces.reduce((s, P) => s + P.B.V.pos.length / 3, 0), st = Math.max(1, Math.ceil(total / most)), body = m.userData.windBody?.value || 0, L = []; for (const P of C.pieces) for (let i = 0, n = P.B.V.pos.length / 3; i < n; i += st) L.push([P.B.V, i]);
  const n = L.length, r = new Float32Array(n * 3), w = new Float32Array(n * 4), a = new Float32Array(n * 4), b = new Float32Array(n * 4); L.forEach(([V, i], k) => { for (let c = 0; c < 3; c++) r[k * 3 + c] = V.pos[i * 3 + c]; for (let c = 0; c < 4; c++) { w[k * 4 + c] = V.sway[i * 12 + c]; a[k * 4 + c] = V.sway[i * 12 + 4 + c]; b[k * 4 + c] = V.sway[i * 12 + 8 + c]; } });
  return { r, p: windPoseCPU(r, w, amp, windU.uTime.value, null, 0, body, m.userData.windPivot?.value && D.src.pivots ? { a, b } : null) };
}
function shiftAt(S, x, y, z, from = S.r) { let b = 0, bd = Infinity; for (let i = 0; i < from.length; i += 3) { const d = (from[i] - x) ** 2 + (from[i + 1] - y) ** 2 + (from[i + 2] - z) ** 2; if (d < bd) { bd = d; b = i; } } return new THREE.Vector3(S.p[b] - S.r[b], S.p[b + 1] - S.r[b + 1], S.p[b + 2] - S.r[b + 2]); } // how far the nearest point has moved
function solve4(M, y) { for (let i = 0; i < 4; i++) { let p = i; for (let k = i + 1; k < 4; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; [M[i], M[p]] = [M[p], M[i]]; [y[i], y[p]] = [y[p], y[i]]; for (let k = i + 1; k < 4; k++) { const f = M[k][i] / M[i][i]; for (let c = i; c < 4; c++) M[k][c] -= f * M[i][c]; y[k] -= f * y[i]; } } for (let i = 3; i >= 0; i--) { for (let c = i + 1; c < 4; c++) y[i] -= M[i][c] * y[c]; y[i] /= M[i][i]; } return y; }
function restPlane(S, n, d, on) { // the plane that cuts the tree at rest where n·x = d cuts it as seen (least squares, points on the line count most)
  const M = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((k) => (i === k ? 1e-3 : 0))), y = [0, 0, 0, 0], { r, p } = S, near = 0.03 * Math.max(1, state.asset.height || 1); let any = 0; const c = [0, 0, 0]; let cw = 0;
  const wt = new Float32Array(r.length / 3); for (let i = 0; i < wt.length; i++) { const s = n.x * p[i * 3] + n.y * p[i * 3 + 1] + n.z * p[i * 3 + 2] - d; if (!on(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])) continue; const w = wt[i] = 1 / (1 + (s / near) ** 4); any += w; for (let k = 0; k < 3; k++) c[k] += w * r[i * 3 + k]; cw += w; }
  if (any < 3) return [n, d]; for (let k = 0; k < 3; k++) c[k] /= cw;
  for (let i = 0; i < wt.length; i++) if (wt[i]) { const q = [r[i * 3] - c[0], r[i * 3 + 1] - c[1], r[i * 3 + 2] - c[2], 1], e = n.x * (p[i * 3] - r[i * 3]) + n.y * (p[i * 3 + 1] - r[i * 3 + 1]) + n.z * (p[i * 3 + 2] - r[i * 3 + 2]); for (let u = 0; u < 4; u++) { y[u] += wt[i] * q[u] * e; for (let v = 0; v < 4; v++) M[u][v] += wt[i] * q[u] * q[v]; } }
  for (let u = 0; u < 3; u++) M[u][u] += 0.002 * cw; const g = solve4(M, y), m = new THREE.Vector3(n.x + g[0], n.y + g[1], n.z + g[2]), e = n.x * c[0] + n.y * c[1] + n.z * c[2] - d + g[3], l = m.length(), dd = m.x * c[0] + m.y * c[1] + m.z * c[2] - e; return [m.divideScalar(l), dd / l];
}
function startSwayed(C, from) { // a piece that has just come off the rooted tree: moved and turned to where the wind had it
  C.fixed = true; const S = swayOf(C, 1200); C.fixed = false; if (!S) return; const n = S.r.length / 3, a = new THREE.Vector3(), b = new THREE.Vector3(); for (let i = 0; i < n; i++) { a.x += S.r[i * 3]; a.y += S.r[i * 3 + 1]; a.z += S.r[i * 3 + 2]; b.x += S.p[i * 3]; b.y += S.p[i * 3 + 1]; b.z += S.p[i * 3 + 2]; } a.divideScalar(n); b.divideScalar(n);
  const q = new THREE.Quaternion(), u = new THREE.Vector3(), v = new THREE.Vector3(), T = new THREE.Vector3(), t = new THREE.Vector3(), dq = new THREE.Quaternion();
  for (let it = 0; it < 6; it++) { T.set(0, 0, 0); let xx = 1e-9, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0; for (let i = 0; i < n; i++) { u.set(S.r[i * 3], S.r[i * 3 + 1], S.r[i * 3 + 2]).sub(a).applyQuaternion(q); v.set(S.p[i * 3], S.p[i * 3 + 1], S.p[i * 3 + 2]).sub(b); T.add(t.crossVectors(u, v)); xx += u.y * u.y + u.z * u.z; yy += u.x * u.x + u.z * u.z; zz += u.x * u.x + u.y * u.y; xy -= u.x * u.y; xz -= u.x * u.z; yz -= u.y * u.z; } const e = (xx + yy + zz) * 1e-3; T.applyMatrix3(new THREE.Matrix3().set(xx + e, xy, xz, xy, yy + e, yz, xz, yz, zz + e).invert()); const w = T.length(); if (w < 1e-5) break; q.premultiply(dq.setFromAxisAngle(T.divideScalar(w), Math.min(w, 0.5))).normalize(); }
  C.q.copy(q); C.pos.copy(C.com).sub(a).applyQuaternion(q).add(b); C.pos.applyMatrix4(from); place(C);
}
// pieces + bonds → one cluster per connected set
function regroup(from, pieces, bonds) {
  const U = pieces.map((_, i) => i), f = (a) => { while (U[a] !== a) a = U[a]; return a; }; for (const b of bonds) U[f(b.a)] = f(b.b);
  const sets = new Map(); pieces.forEach((p, i) => { const r = f(i); if (!sets.has(r)) sets.set(r, []); sets.get(r).push(i); }); remove(from); const out = [];
  for (const L of sets.values()) { const at = new Map(L.map((i, k) => [i, k])); out.push(cluster(L.map((i) => pieces[i]), bonds.filter((b) => at.has(b.a)).map((b) => ({ ...b, a: at.get(b.a), b: at.get(b.b) })), from)); }
  if (from.fixed && !D.src.loose) for (const o of out) if (!o.fixed) startSwayed(o, from.group.matrix);
  for (const a of out) for (const b of out) if (a.id < b.id) D.ignore.add(a.id + ':' + b.id); // touching where they were cut: no push until they have parted
  for (const o of D.clusters) if (!out.includes(o)) for (const a of out) if (D.ignore.has(Math.min(o.id, from.id) + ':' + Math.max(o.id, from.id))) D.ignore.add(Math.min(o.id, a.id) + ':' + Math.max(o.id, a.id));
  shadowsNow(); return out;
}
const toWorld = (C, p) => new THREE.Vector3(...p).applyMatrix4(C.group.matrix);
function nudge(C, cut, from) { if (D.src.loose) return; // a sawn tree does not balance: it goes the way it leans, or the way the cut slopes
  if (C.fixed) return; const c = toWorld(C, cut.c), lean = C.pos.clone().sub(c).setY(0), n = new THREE.Vector3(...cut.n).applyQuaternion(from.q); if (n.y < 0) n.negate(); lean.addScaledVector(n.setY(0), Math.max(0.3, C.pos.y - c.y) * 0.6); if (lean.length() < 0.04) { const a = D.rng() * 6.283; lean.set(Math.cos(a), 0, Math.sin(a)); } lean.normalize();
  const ax = new THREE.Vector3(0, 1, 0).cross(lean); C.w.add(ax.clone().multiplyScalar(0.25)); if (Math.abs(cut.n[1]) > 0.5 && C.pos.y > c.y + 0.3) C.tip = { ax, q: C.q.clone(), t: 0 }; // keeps leaning until it is really going over
}
/** Cut one cluster by a world plane. accept gets world positions. */
function cutCluster(C, n, d, accept, push = true, rough = null) {
  const inv = C.group.matrix.clone().invert(), N = n.clone().transformDirection(inv), p0 = n.clone().multiplyScalar(d).applyMatrix4(inv), nn = [N.x, N.y, N.z], dd = N.dot(p0); let pieces = [], bonds = C.bonds.map((b) => ({ ...b })), made = [];
  const map = []; C.pieces.forEach((P, i) => {
    const cuts = sliceBody(P.B, nn, dd, (l) => accept({ ...l, w: toWorld(C, l.c) }), rough); if (!cuts.length) { map[i] = [pieces.length]; pieces.push(P); return; }
    const parts = splitBody(P.B), low = parts.map((B) => { let k = 0; if (P.fixed) for (let q = 1; q < B.V.pos.length; q += 3) if (B.V.pos[q] < 0.06) k++; return k; }), root = P.src.loose ? -1 : low.indexOf(Math.max(...low)); freeGeom(P);
    map[i] = parts.map((B, q) => { pieces.push(makePiece(B, P.fixed && q === root && low[q] > 2)); return pieces.length - 1; }); made.push(...cuts); // split down the middle, one half stays rooted and the other falls away
  });
  if (!made.length) return []; const near = (i, p) => { let b = map[i][0], bd = Infinity; if (map[i].length > 1) for (const k of map[i]) { const A = pieces[k].B.V.pos; for (let v = 0; v < A.length; v += 9) { const q = (A[v] - p[0]) ** 2 + (A[v + 1] - p[1]) ** 2 + (A[v + 2] - p[2]) ** 2; if (q < bd) { bd = q; b = k; } } } return b; };
  bonds = bonds.map((b) => ({ ...b, a: near(b.a, b.p), b: near(b.b, b.p) })).filter((b) => b.a !== b.b);
  const out = regroup(C, pieces, bonds), big = made.reduce((a, b) => (b.r > a.r ? b : a));
  for (const o of out) { if (o.fixed) for (const k of made) if (Math.abs(k.n[1]) > 0.5) { const s = Math.sign(k.n[1]); o.tops.push({ c: toWorld(o, k.c), n: new THREE.Vector3(...k.n).multiplyScalar(s), r: k.r }); } if (push) nudge(o, big, C); o.sleep = 0; }
  if (push) for (const o of out) if (!o.fixed) { const s = Math.sign(o.pos.clone().sub(toWorld(o, big.c)).dot(n)) || 1; o.v.addScaledVector(n, s * (o.pieces[0].src.loose ? 0.3 * Math.sqrt(unit()) : 0.45)); } // halves part a little, so the cut shows
  for (const o of D.clusters) o.sleep = Math.min(o.sleep, 0); return out;
}
// v33: the slow part (body, capsules, meshes) is done when a cutting mode is switched on, in small steps, not at the first cut
const later = () => new Promise((r) => setTimeout(r, 12));
export async function prepare() {
  const a = state.asset; if (D.on || D.ready?.a === a || !canCut(a)) return; const job = D.ready = { a, src: sourceOf(a) }, alive = () => D.ready === job && !D.on; await later(); if (!alive()) return;
  const B = job.src.make(); await later(); if (!alive()) return; job.geoms = pieceGeoms(B, job.src, true, true); await later(); if (!alive()) return; job.mass = bodyMass(B); job.B = B; await later(); if (!alive()) return;
  const m = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), job.src.wood); m.geometry.setAttribute('normal', m.geometry.attributes.position); m.geometry.setAttribute('core', new THREE.BufferAttribute(new Float32Array(12), 4)); m.geometry.setAttribute('wind', m.geometry.attributes.core); m.receiveShadow = true; m.frustumCulled = false; scene.add(m); setTimeout(() => { scene.remove(m); m.geometry.dispose(); }, 120); // one empty triangle: the inner-wood shader is built now
}
function begin(quiet) {
  if (D.on) return true; if (!canCut()) { toast(state.asset?.grove ? 'Turn the grove off first: slicing works on one tree.' : 'Slicing works on trees and bushes with wood.', true); return false; }
  const got = !quiet && D.ready?.a === state.asset && D.ready.B ? D.ready : null; D.ready = null; D.on = true; D.src = got ? got.src : sourceOf(state.asset); D.rng = makeRng((Math.random() * 1e9) | 0); D.time = 0; D.root = new THREE.Group(); D.root.name = 'destruct'; scene.add(D.root); windU.uLodKeep.value.set(0, 2); D.ignore.clear(); D.clusters = []; D.gone = new Set(); setCrown(null);
  if (!quiet) cluster([got ? makePiece(got.B, true, got.geoms, got.mass) : makePiece(D.src.make(), true)], []); assetRoot.visible = false; return true;
}
export function resetTree() { clearFx(); Object.assign(ST, { in: 2.5, stripped: 0, n: 0 }); if (!D.on) return; D.on = false; for (const C of D.clusters) for (const p of C.pieces) freeGeom(p); scene.remove(D.root); D.clusters = []; assetRoot.visible = true; const c = D.src?.a?.crown; if (c && D.src.a === state.asset) setCrown(c.centre, c.radii, c.k); D.src = null; shadowsNow(); if (D.slicing || D.blast) prepare(); }
showHooks.push(() => { if (D.on) resetTree(); if (D.ready && D.ready.a !== state.asset) D.ready = null; if (D.slicing || D.blast) setTimeout(prepare, 60); });
// ---- the baked set: cut ahead of time (seeded), broken at random when it lands
const baked = new WeakMap();
export function bakeChop(a, seed, rounds = 1) { const src = sourceOf(a), B = src.make(), plan = chopPlan(B, a.pivots, seed, { rounds }); return { src, ...chopBody(B, plan, seed), seed }; }
export function fell() {
  const a = state.asset; if (D.on) resetTree(); if (!canCut(a)) return begin(); if (!a.skeleton) { if (!begin()) return false; const r = Math.random() * 6.283, n = new THREE.Vector3(Math.cos(r) * 0.3, 1, Math.sin(r) * 0.3).normalize(), h = Math.min(0.5, (a.height || 1) * 0.12); for (const C of [...D.clusters]) cutCluster(C, n, n.y * h, () => true); return true; } // palms: no branches to pre-cut, so one real cut
  const M = baked.get(a) || new Map(); baked.set(a, M); const k = 1 + Math.floor(Math.random() * destructOpt.variants), key = `${k}:${destructOpt.rounds}`; if (!M.has(key)) M.set(key, bakeChop(a, (a.seed || 1) * 10 + k, destructOpt.rounds));
  const S = M.get(key); begin(true); D.src = S.src; const P = S.pieces.map((B, i) => makePiece(B, S.stumps.includes(i))), all = cluster(P, S.bonds), fells = S.bonds.filter((b) => b.stump), cut = fells[0] || S.bonds[0]; const out = regroup(all, P, S.bonds.filter((b) => !b.stump)); destructOpt.variant = k;
  if (cut) for (const o of out) { if (o.fixed) { for (const f of fells) if (o.pieces.some((p) => p === P[f.a] || p === P[f.b])) { const s = Math.sign(f.n[1]) || 1; o.tops.push({ c: new THREE.Vector3(...f.p), n: new THREE.Vector3(...f.n).multiplyScalar(s), r: f.r }); } } else { const f = fells.find((q) => o.pieces.includes(P[q.a]) || o.pieces.includes(P[q.b])) || cut; nudge(o, { c: f.p, n: f.n }, all); } } return true;
}
function shatter(C, dv, at) { // hard landing: weak bonds near the hit go first, but which ones is chance
  const keep = C.bonds.filter((b) => { const d = toWorld(C, b.p).distanceTo(at), p = Math.min(0.95, (dv / 5) * (0.25 + 0.03 / Math.max(0.004, b.r)) * (1.4 / (0.7 + d * 0.5))); return D.rng() > p; }); if (keep.length === C.bonds.length) return; for (const o of regroup(C, C.pieces, keep)) o.v.add(new THREE.Vector3(D.rng() - 0.5, D.rng() * 0.6, D.rng() - 0.5).multiplyScalar(0.7));
}
function snapLimb(C, dv, at) { // live mode: the limb that took the hit breaks off near where it grows
  if (C.pieces.length !== 1 || D.clusters.length > 50) return; let best = null, bd = 1.2; for (const k of C.caps) if (k.level > 0 && k.r < 0.16) { const a = k.a.clone().applyQuaternion(C.q).add(C.pos), b = k.b.clone().applyQuaternion(C.q).add(C.pos), d = new THREE.Line3(a, b).closestPointToPoint(at, true, new THREE.Vector3()).distanceTo(at); if (d < bd) { bd = d; best = k; } }
  if (!best || dv < 2.4 + 14 * best.r) return; const s = C.pieces[0].B.skeleton?.find((q) => q.elem === best.elem); if (!s || s.pts.length < 3) return; const i = 1 + Math.floor(D.rng() * Math.min(3, s.pts.length - 2)), dir = v3.norm(v3.add(v3.norm(v3.sub(s.pts[i + 1] || s.pts[i], s.pts[i])), [D.rng() * 0.6 - 0.3, D.rng() * 0.6 - 0.3, D.rng() * 0.6 - 0.3])), p = toWorld(C, s.pts[i]), n = new THREE.Vector3(...dir).transformDirection(C.group.matrix);
  cutCluster(C, n, n.dot(p), (l) => l.elems?.has(best.elem) && l.w.distanceTo(p) < Math.max(l.r, s.rad[i]) * 1.8 + 0.02, false, { rng: D.rng });
}
// ---- physics
const G = 9.81, A = new THREE.Vector3(), Bv = new THREE.Vector3(), T1 = new THREE.Vector3(), T2 = new THREE.Vector3();
const invI = (C, v, o) => { const q = C.q; o.copy(v); T2.copy(o).applyQuaternion(qi.copy(q).invert()).applyMatrix3(C.Iinv).applyQuaternion(q); return o.copy(T2); }, qi = new THREE.Quaternion(), dq = new THREE.Quaternion();
const velAt = (C, r, o) => o.crossVectors(C.w, r).add(C.v), kick = (C, j, r, s) => { if (C.fixed || C.still) return; C.v.addScaledVector(j, s / C.mass); invI(C, T1.crossVectors(r, j).multiplyScalar(s), T1); C.w.add(T1); };
const massAt = (C, r, n) => { if (C.fixed || C.still) return 0; const c = new THREE.Vector3().crossVectors(r, n); return 1 / C.mass + invI(C, c, new THREE.Vector3()).cross(r).dot(n); };
let SL = 0.004; // how deep a contact may rest
function solve(c, h) { // one contact: { a, b?, ra, rb, n (toward a), pen, jn, jt, soft }
  const { a, b, n } = c; velAt(a, c.ra, A); if (b) A.sub(velAt(b, c.rb, Bv)); const vn = A.dot(n), bias = c.soft ? 0 : Math.min(2.5, Math.max(0, c.pen - SL) * 0.18 / h); let j = -(vn - bias + (c.vn0 < -1.2 ? 0.12 * c.vn0 : 0)) * c.mn; if (c.soft) { const cap = (a.mass * G * h * (0.24 * Math.min(1, c.pen) + Math.min(1.8, Math.max(0, -vn - 0.4) * 0.32))) / a.press; j = Math.min(Math.max(0, -vn * 0.25 * c.mn), cap); if (c.jn + j > cap) j = 0; } // leaves and thin limbs brake the fall together, then let the crown down onto its thick wood
  const j0 = c.jn; c.jn = Math.max(0, j0 + j); j = c.jn - j0; if (j) { kick(a, n, c.ra, j); if (b) kick(b, n, c.rb, -j); }
  velAt(a, c.ra, A); if (b) A.sub(velAt(b, c.rb, Bv)); A.addScaledVector(n, -A.dot(n)); const s = A.length(); if (s > 1e-5) { A.multiplyScalar(-1 / s); const jt = Math.min(s * c.mt, Math.max(0, (c.soft ? 0.5 : 0.75) * c.jn - c.jt)); c.jt += jt; const t = A.clone(); kick(a, t, c.ra, jt); if (b) kick(b, t, c.rb, -jt); }
}
function segSeg(p1, q1, p2, q2) { // closest points of two segments
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2), a = d1.dot(d1) || 1e-9, e = d2.dot(d2) || 1e-9, f = d2.dot(r), c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b, cl = (x) => Math.max(0, Math.min(1, x)); let s = den > 1e-9 ? cl((b * f - c * e) / den) : 0.5, t = (b * s + f) / e; if (t < 0) { t = 0; s = cl(-c / a); } else if (t > 1) { t = 1; s = cl((b - c) / a); } return [p1.clone().addScaledVector(d1, s), p2.clone().addScaledVector(d2, t)];
}
// pieces of cut fruit are flat-sided and convex: two of them touch along the direction in which they overlap least (their
// cut faces, the line between them, straight up), at the points of each that reach into the other
function flatContacts(L, add) {
  const W = (C) => { if (C.wt === D.time) return C; C.wt = D.time; C.wp = C.pts.map((p) => p.clone().applyQuaternion(C.q).add(C.pos)); C.wn = C.faces.map((n) => n.clone().applyQuaternion(C.q)); return C; }, span = (P, n) => { let lo = Infinity, hi = -Infinity; for (const p of P) { const d = p.dot(n); if (d < lo) lo = d; if (d > hi) hi = d; } return [lo, hi]; }, up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i], b = L[j]; if (!a.faces || !b.faces || (a.sleep >= 40 && b.sleep >= 40) || a.pos.distanceTo(b.pos) > a.rad + b.rad) continue; const bump = 0.35 * Math.sqrt(unit()); if (a.still && b.v.length() > bump) { a.sleep = 0; a.still = false; } if (b.still && a.v.length() > bump) { b.sleep = 0; b.still = false; } W(a); W(b);
    const dc = a.pos.clone().sub(b.pos), axes = [...a.wn.map((x) => x.clone().negate()), ...b.wn, dc.clone().normalize(), dc.y < 0 ? up.clone().negate() : up]; let best = Infinity, n = null; const S = []; // each axis points from b to a: out of b's cut face, into a's
    for (const x of axes) { const [al, ah] = span(a.wp, x), [bl, bh] = span(b.wp, x), p1 = bh - al; S.push([x, al, ah, bl, bh]); if (p1 <= 0 || ah <= bl) { n = null; best = -1; break; } if (p1 < best && x.dot(dc) > 0) { best = p1; n = x.clone(); } }
    if (!n || best < 0) continue; const tol = best + 0.03 * Math.min(a.rad, b.rad), hit = [], put = (P, low, k, lo, hi) => { for (const p of P) { const d = p.dot(n); if (low ? d > k + tol : d < k - tol) continue; if (S.some((s) => { const q = p.dot(s[0]); return q < s[lo] - SL || q > s[hi] + SL; })) continue; hit.push(p); } }, [al] = span(a.wp, n), [, bh] = span(b.wp, n); put(a.wp, true, al, 3, 4); put(b.wp, false, bh, 1, 2);
    if (!hit.length) hit.push(a.pos.clone().add(b.pos).multiplyScalar(0.5)); const st = Math.max(1, Math.floor(hit.length / 5)); for (let q = 0; q < hit.length; q += st) add(a, b, hit[q].clone(), n.clone(), best);
  }
}
function step(h) {
  SL = 0.004 * unit(); const slow = D.src?.loose ? Math.max(0.02, unit()) : 1;
  D.time += h; const L = D.clusters, K = [], add = (a, b, p, n, pen, soft = false) => { const ra = p.clone().sub(a.pos), rb = b ? p.clone().sub(b.pos) : null, t = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), m = massAt(a, ra, n) + (b ? massAt(b, rb, n) : 0); if (!(m > 0)) return; t.cross(n).normalize(); const mt = massAt(a, ra, t) + (b ? massAt(b, rb, t) : 0); velAt(a, ra, A); if (b) A.sub(velAt(b, rb, Bv)); K.push({ a, b, ra, rb, n, pen, soft, jn: 0, jt: 0, mn: 1 / m, mt: 1 / mt, vn0: A.dot(n), p }); };
  for (const C of L) if (C.faces) C.still = C.sleep >= 40; // a piece at rest holds up what lies on it, until something knocks it
  for (const C of L) if (!C.fixed && C.sleep < 40) { C.v.y -= G * h; C.v.multiplyScalar(1 - (C.faces ? (slow < 1 ? 1.5 : 0.1) : 0.04) * h); C.w.multiplyScalar(1 - (C.faces ? 4 : 0.15 + (C.soft.length ? 0.25 : 0)) * h); }
  for (const C of L) if (C.tip) { C.tip.t += h; const g = 2 * Math.acos(Math.min(1, Math.abs(C.q.dot(C.tip.q)))); if (g > 0.5 || C.tip.t > 3 || C.fixed) C.tip = null; else if (C.w.dot(C.tip.ax) < 0.55) C.w.addScaledVector(C.tip.ax, 2.6 * h); }
  const up = new THREE.Vector3(0, 1, 0), live = L.filter((C) => !C.fixed && C.sleep < 40);
  for (const C of live) {
    for (const p of C.pts) { const w = p.clone().applyQuaternion(C.q).add(C.pos); if (w.y < SL) add(C, null, w, up, -w.y); for (const F of L) for (const t of F.tops) { if (F === C) continue; const d = w.clone().sub(t.c), s = d.dot(t.n); if (s < 0.004 && s > -0.12 && d.addScaledVector(t.n, -s).length() < t.r * 1.08) add(C, F, w, t.n, -s); } }
    C.press = 0; for (const p of C.soft) { const w = p.clone().applyQuaternion(C.q).add(C.pos); if (w.y < 0) { add(C, null, w, up, -w.y, true); C.press++; } }
  }
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (a.faces && b.faces) continue; if ((a.fixed || a.sleep >= 40) && (b.fixed || b.sleep >= 40)) continue; const key = Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id); if (a.pos.distanceTo(b.pos) > a.rad + b.rad) { D.ignore.delete(key); continue; } let hit = false; const ig = D.ignore.has(key);
    for (const u of a.caps) { const ua = u.a.clone().applyQuaternion(a.q).add(a.pos), ub = u.b.clone().applyQuaternion(a.q).add(a.pos); for (const v of b.caps) { const [p, q] = segSeg(ua, ub, v.a.clone().applyQuaternion(b.q).add(b.pos), v.b.clone().applyQuaternion(b.q).add(b.pos)), d = p.clone().sub(q), l = d.length(), pen = u.r + v.r - l; if (pen <= 0) continue; hit = true; if (ig || l < 1e-4) continue; d.multiplyScalar(1 / l); if (a.fixed) add(b, a, q.addScaledVector(d, v.r), d.clone().negate(), Math.min(pen, 0.1)); else add(a, b, q.addScaledVector(d, v.r), d, Math.min(pen, 0.1)); } } if (ig && !hit) D.ignore.delete(key); }
  flatContacts(L, add);
  for (let it = 0; it < (slow < 1 ? 10 : 7); it++) for (const c of K) solve(c, h);
  const hard = new Map(); for (const c of K) if (!c.soft && c.vn0 < -2.2) for (const C of [c.a, c.b]) if (C && !C.fixed && !(hard.get(C)?.dv > -c.vn0)) hard.set(C, { dv: -c.vn0, at: c.p });
  for (const C of live) { C.pos.addScaledVector(C.v, h); const w = C.w.length(); if (w > 12) C.w.multiplyScalar(12 / w); if (w > 1e-6) { dq.setFromAxisAngle(T1.copy(C.w).multiplyScalar(1 / w), Math.min(w, 12) * h); C.q.premultiply(dq).normalize(); } C.sleep = C.v.lengthSq() < 0.012 * slow && C.w.lengthSq() < (slow < 1 ? 0.3 : 0.02) && D.time - C.born > 0.6 ? C.sleep + 1 : 0; if (C.sleep >= 40) { C.v.set(0, 0, 0); C.w.set(0, 0, 0); } place(C); }
  if (destructOpt.snap) for (const [C, k] of hard) if (D.clusters.includes(C) && D.time - C.born > 0.12) { if (C.bonds.length) shatter(C, k.dv, k.at); else if (D.rng() < 0.5) snapLimb(C, k.dv, k.at); }
}
// ---- storms (v35): over strength 1.8 the wind tears off limbs, long thin ones first, and strips leaves; the rest sways on
const S0 = 1.8, ST = { in: 3, stripped: 0, n: 0, of: null };
const downwind = () => windU.uDir.value.clone().setY(0).normalize();
export function snapInWind() { // one limb; → true if something broke
  if (!begin()) return false; const F = D.clusters.filter((c) => c.fixed); if (!F.length) return false; const sk = D.src.a.skeleton || [], v = windU.uWind.value, cand = [];
  for (const s of sk) { const r = s.rad[0], L = s.pts.reduce((a, p, i) => (i ? a + v3.dist(p, s.pts[i - 1]) : 0), 0); if (r < 0.007 || L < 0.35 || D.gone.has(s.elem)) continue; const slim = L / r; if (s.level === 0) { if (v > 2.6 && slim > 55 && ST.n > 5) cand.push([s, 0.02 * slim]); } else cand.push([s, (slim / 40) ** 1.6 * (s.dead ? 4 : 1) * Math.min(1, r / 0.02) * (s.level === 1 ? 0.8 : 1)]); }
  for (let tries = 0; tries < 6 && cand.length; tries++) {
    let x = D.rng() * cand.reduce((a, c) => a + c[1], 0), k = 0; while (k < cand.length - 1 && (x -= cand[k][1]) > 0) k++; const s = cand.splice(k, 1)[0][0]; D.gone.add(s.elem); const t = s.level === 0 ? 0.25 + 0.3 * D.rng() : 0.06 + 0.24 * D.rng(), i = Math.max(1, Math.min(s.pts.length - 2, Math.round(t * (s.pts.length - 1)))); if (s.pts.length < 3) continue;
    const dir = v3.norm(v3.add(v3.norm(v3.sub(s.pts[i + 1], s.pts[i])), [D.rng() * 0.5 - 0.25, D.rng() * 0.5 - 0.25, D.rng() * 0.5 - 0.25])), p = s.pts[i], before = new Set(D.clusters);
    for (const C of F) { const w = toWorld(C, p), n = new THREE.Vector3(...dir); if (!cutCluster(C, n, n.dot(w), (l) => l.elems?.has(s.elem) && l.w.distanceTo(w) < Math.max(l.r, s.rad[i]) * 1.8 + 0.02, false, { rng: D.rng }).length) continue;
      const wd = downwind(); for (const o of D.clusters) if (!before.has(o) && !o.fixed) { o.v.addScaledVector(wd, (0.8 + D.rng()) * v).add(new THREE.Vector3(0, 0.6 * D.rng(), 0)); o.w.addScaledVector(new THREE.Vector3(wd.z, 0, -wd.x), 0.6 + 1.2 * D.rng()); } ST.n++; return true; }
  }
  return false;
}
function storm(dt) {
  const a = state.asset, v = windU.uWind.value; if (ST.of !== a) Object.assign(ST, { of: a, in: 2.5, stripped: 0, n: 0 }); const blow = v - S0, can = destructOpt.storm && blow > 0 && canCut(a) && !a.produce && !D.slicing && !D.blast;
  if (can) { const ever = ['needle', 'holly', 'small', 'sage'].includes(a.info?.params?.leafStyle) ? 0.35 : 1; ST.stripped = Math.min(0.7, ST.stripped + dt * 0.02 * blow * ever); if (!D.on) prepare(); if ((ST.in -= dt * (0.6 + 0.8 * D.gust())) <= 0) { ST.in = (1.5 / blow) * (0.5 + Math.random()); if (ST.n < 60 && D.clusters.length < 90) { snapInWind(); if (D.on && D.src.foliage.some((f) => f.geom.items)) { const F = D.clusters.find((c) => c.fixed); if (F) shakeFruit(new THREE.Vector3(...F.pieces[0].B.V.pos.slice(-3)).setY((a.height || 4) * 0.75), (a.height || 4) * 0.5, 0.6, 2); } } } }
  windU.uStrip.value = ST.stripped;
  if (D.on && v > 0.3 && !D.src.loose) { const wd = downwind(), g = D.gust(); for (const C of D.clusters) if (!C.fixed && C.sleep < 40 && C.pos.y > 0.35 && C.v.dot(wd) < v * 3) C.v.addScaledVector(wd, dt * 1.6 * v * g * Math.min(1, (4 / C.mass) ** 0.5)); } // falling pieces are carried along
}
D.gust = () => 0.6 + 0.5 * Math.sin(D.t0 = performance.now() / 1300) + 0.3 * Math.sin(D.t0 * 2.7);
frameHooks.push((dt) => {
  storm(dt);
  if (!D.on) return; fadeWreck(dt); if (D.clusters.some((C) => !C.fixed && C.sleep < 40)) { const n = Math.max(1, Math.min(4, Math.ceil(dt / 0.009))); for (let i = 0; i < n; i++) step(Math.min(dt, 0.036) / n); shadowsNow(); }
});
// v33: loose pieces that have come to rest dissolve, so a long session does not fill up with wreckage; the stump stays
function crushWreck(dt) {
  for (const C of D.clusters) {
    if (C.fixed || C.pieces[0].src.loose) continue; if ((C.crush || 0) < 1) { C.crush = Math.min(1, (C.crush || 0) + dt * 5); for (const p of C.pieces) { p.keep.setY(0, C.crush); p.keep.needsUpdate = true; } }
    const v = C.v.length(), lost = (C.was || 0) - v; C.was = Math.max(v, (C.was || 0) - dt * 4); if (lost < 1.1 || D.time < (C.shook || 0)) continue; C.shook = D.time + 0.7; C.was = v; // it hit something: leaves come off
    const at = [], fol = C.pieces.flatMap((p) => p.mesh.children.filter((m) => m.material.userData?.foliage)); if (lost > 2) for (const P of C.pieces) if (hangers(P).length) shakeFruit(C.pos, C.rad * 1.2, 0.8, 8); if (!fol.length) continue; const n = Math.min(160, Math.round(26 * lost * Math.min(2, C.rad))); for (let i = 0; i < n; i++) { const g = fol[Math.floor(D.rng() * fol.length)].geometry.attributes.position, k = Math.floor(D.rng() * g.count); const w = toWorld(C, [g.getX(k), g.getY(k), g.getZ(k)]); w.y = Math.max(0.05, w.y); at.push(w.x, w.y, w.z); }
    leafFall(at, leafColour(), C.v);
  }
}
const leafColour = () => new THREE.Color().setHSL((((D.src.a.info?.params?.leafHue ?? 100) % 360) + 360) % 360 / 360, 0.5, 0.3, THREE.SRGBColorSpace);
function fadeWreck(dt) {
  crushWreck(dt);
  if (!(destructOpt.fade > 0) || D.src.loose) { for (const C of D.clusters) C.rest = 0; return; }
  for (const C of [...D.clusters]) {
    if (C.fixed) continue; if (C.sleep >= 40 || D.time - C.born > 14 || C.gone) C.rest = (C.rest || 0) + dt; if (C.rest < destructOpt.fade) continue;
    if (!C.gone) { C.gone = 0.001; C.group.traverse((o) => { o.castShadow = false; }); shadowsNow(); } C.gone += dt / 1.8; for (const p of C.pieces) { p.keep.setX(0, Math.min(1.01, C.gone)); p.keep.needsUpdate = true; } if (C.gone < 1) continue;
    remove(C); for (const p of C.pieces) freeGeom(p); for (const o of D.clusters) if (!o.fixed && o.pos.distanceTo(C.pos) < o.rad + C.rad) o.sleep = 0; // whatever lay on it settles again
  }
}
export const wreck = fadeWreck; export { storm as stormStep };
export const simulate = (sec) => { for (let t = 0; t < sec; t += 1 / 110) step(1 / 110); }; // for the tests
/** Slice along a line on the screen (NDC). Cuts every cross-section the line crosses. */
export function sliceScreen(x0, y0, x1, y1) {
  if (Math.hypot(x1 - x0, y1 - y0) < 0.02 || !begin()) return 0; camera.updateMatrixWorld(); const ray = (x, y) => new THREE.Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize(), n = ray(x0, y0).cross(ray(x1, y1)).normalize(), d = n.dot(camera.position), dx = x1 - x0, dy = y1 - y0, LL = dx * dx + dy * dy; let k = 0;
  const v = new THREE.Vector3(), on = (x, y, z) => { v.set(x, y, z).project(camera); if (v.z > 1) return false; const t = ((v.x - x0) * dx + (v.y - y0) * dy) / LL; return t > -0.02 && t < 1.02; };
  for (const C of [...D.clusters]) { const S = swayOf(C), [m, e] = S ? restPlane(S, n, d, on) : [n, d], r = cutCluster(C, m, e, (l) => { const h = S ? l.w.clone().add(shiftAt(S, l.w.x, l.w.y, l.w.z)) : l.w; return on(h.x, h.y, h.z); }); if (r.length) k += r.length - 1; } return k;
}
// ---- blasts (v32): everything inside the radius is really cut to bits, everything near it is thrown outward
export const BLAST = { small: { r: 0.2, v: 4.5, limbs: 8, step: 0.8, heavy: 0.06 }, large: { r: 0.66, v: 10, limbs: 26, step: 0.5, heavy: 0.24 } };
export const blastRadius = (kind) => D.src?.loose || state.asset?.produce ? BLAST[kind].r * 1.5 * state.asset.produce.size : BLAST[kind].r * Math.max(1, Math.min(20, state.asset?.height || 5)) ** 0.6;
const spin = () => new THREE.Vector3(D.rng() - 0.5, D.rng() - 0.5, D.rng() - 0.5).normalize();
function fracture(C, at, R, K) { // → the clusters C became
  const inv = C.group.matrix.clone().invert(), sway = swayOf(C), c = at.clone().sub(sway ? shiftAt(sway, at.x, at.y, at.z, sway.p) : new THREE.Vector3()).applyMatrix4(inv).toArray() /* where that spot is when the tree is at rest */, pieces = [], map = [], cutsAt = []; let made = false, up = false;
  const loose = C.pieces[0].src.loose; if (C.fixed && !loose) { let top = 0, d = Infinity; for (const P of C.pieces) for (let q = 0; q < P.B.V.pos.length; q += 3) { const A = P.B.V.pos; top = Math.max(top, A[q + 1]); d = Math.min(d, Math.hypot(A[q] - c[0], A[q + 1] - c[1], A[q + 2] - c[2])); } up = top < Math.max(0.4, (state.asset?.height || 5) * 0.35) && d < R * 0.55; } // only a stump is left and it is hit close: it goes too
  C.pieces.forEach((P, i) => {
    const plan = [], sk = P.B.skeleton; let hit = false; for (let q = 0; q < P.B.V.pos.length && !hit; q += 3) hit = (P.B.V.pos[q] - c[0]) ** 2 + (P.B.V.pos[q + 1] - c[1]) ** 2 + (P.B.V.pos[q + 2] - c[2]) ** 2 < R * R * 1.4;
    if (hit && D.clusters.length < 110) {
      if (sk?.length) for (const s of sk) { // across each limb inside the blast, a little unevenly
        let wait = R * K.step * D.rng(); for (let k = 0; k + 1 < s.pts.length; k++) { const a = s.pts[k], b = s.pts[k + 1], L = v3.dist(a, b), d = v3.norm(v3.sub(b, a)); for (let t = wait; ; t += Math.max(loose ? R * 0.3 : 0.12, R * K.step * (0.7 + 0.6 * D.rng()))) { if (t > L) { wait = t - L; break; } const p = v3.lerp(a, b, t / L), r = s.rad[k] + (s.rad[k + 1] - s.rad[k]) * (t / L); if (v3.dist(p, c) - 0.85 * r < R && (loose || (r > 0.006 && (up || toWorld(C, p).y > 0.12)))) plan.push({ p, r, n: v3.norm(v3.add(d, [D.rng() - 0.5, D.rng() - 0.5, D.rng() - 0.5].map((x) => x * 0.9))), elem: s.elem }); } } }
      else for (const h of [-0.6, 0, 0.6]) plan.push({ p: [c[0], c[1] + h * R, c[2]], r: R, near: true, n: v3.norm([D.rng() * 0.5 - 0.25, 1, D.rng() * 0.5 - 0.25]) });
    }
    plan.sort((a, b) => b.r - a.r); plan.length = Math.min(plan.length, K.limbs); let any = false;
    for (const k of plan) { const got = sliceBody(P.B, k.n, v3.dot(k.n, k.p), (l) => (k.elem === undefined || l.elems?.has(k.elem)) && v3.dist(l.c, k.p) < Math.max(l.r, k.r) * 1.8 + 0.02, loose ? null : { rng: D.rng }); if (got.length) any = true; cutsAt.push(...got); }
    if (!any && !up) { map[i] = [pieces.length]; pieces.push(P); return; } made = true; const wasFixed = P.fixed && !up && !loose; freeGeom(P); let parts = splitBody(P.B);
    // split the chunks at the centre along the grain
    parts = parts.flatMap((B) => { const m = bodyMass(B); let far = 0, wide = 0; for (const p of m.points) far = Math.max(far, v3.dist(p, m.com)); for (const k of B.caps) wide = Math.max(wide, k.r); if (far > R * (loose ? 1.6 : 1) || wide < (loose ? R * 0.15 : 0.035) || v3.dist(m.com, c) > R * 0.75 || (wasFixed && m.lo < 0.05)) return [B]; let n = v3.norm([D.rng() - 0.5, 0, D.rng() - 0.5]); const ax = B.caps.reduce((a, b) => (b.r > a.r ? b : a)), g = v3.norm(v3.sub(ax.b, ax.a)); n = v3.sub(n, v3.mul(g, v3.dot(n, g))); if (v3.len(n) < 0.1) n = v3.perp(g); n = v3.norm(n); sliceBody(B, n, v3.dot(n, v3.lerp(ax.a, ax.b, 0.5)), () => true); return splitBody(B); });
    if (up) { // the stump splits into wedges; the smallest crumbs are lost in the smoke
      const by = (L) => L.map((B) => [bodyMass(B), B]).sort((x, y) => y[0].mass - x[0].mass), big = by(parts), most = big[0][0].mass; parts = big.flatMap(([m, B], q) => { if (q > 5 || m.mass < Math.max(0.3, most * 0.04)) return [B]; const a = D.rng() * 3.1416; let L = [B]; for (const t of [a, a + 1.2 + 0.7 * D.rng()]) L = L.flatMap((w) => { const o = bodyMass(w).com, n = v3.norm([Math.cos(t), 0.25 * (D.rng() - 0.5), Math.sin(t)]); return sliceBody(w, n, v3.dot(n, o), () => true).length ? splitBody(w) : [w]; }); return L; });
      if (parts.length > 40) parts = by(parts).slice(0, 40).map((q) => q[1]);
    }
    const stems = sk?.length ? new Set(sk.filter((s) => s.level === 0).map((s) => s.elem)) : null, low = parts.map((B) => { let k = 0; if (wasFixed) for (let q = 1; q < B.V.pos.length; q += 3) if (B.V.pos[q] < 0.06 && (!stems || stems.has(B.V.elem[(q - 1) / 3]))) k++; return k; }) /* rooted by a stem, not by a low branch that touches the ground */; map[i] = parts.map((B, q) => { pieces.push(makePiece(B, wasFixed && low[q] > 2)); if (up) pieces[pieces.length - 1].torn = D.time; return pieces.length - 1; });
  });
  const near = (i, p) => map[i].length < 2 ? map[i][0] : map[i].map((k) => { const A = pieces[k].B.V.pos; let d = Infinity; for (let v = 0; v < A.length; v += 9) d = Math.min(d, (A[v] - p[0]) ** 2 + (A[v + 1] - p[1]) ** 2 + (A[v + 2] - p[2]) ** 2); return [d, k]; }).sort((a, b) => a[0] - b[0])[0][1];
  const bonds = C.bonds.filter((b) => v3.dist(b.p, c) > R).map((b) => ({ ...b, a: near(b.a, b.p), b: near(b.b, b.p) })).filter((b) => b.a !== b.b); if (!made && bonds.length === C.bonds.length) return [C];
  const tops = [...C.tops.map((t) => ({ ...t, l: t.c.clone().applyMatrix4(inv).toArray() })), ...cutsAt.filter((k) => Math.abs(k.n[1]) > 0.5).map((k) => ({ l: k.c, c: toWorld(C, k.c), n: new THREE.Vector3(...k.n).multiplyScalar(Math.sign(k.n[1])), r: k.r }))], out = regroup(C, pieces, bonds);
  for (const o of out) if (o.fixed) for (const t of tops) { let d = Infinity, up = -Infinity; for (const p of o.pieces) for (let v = 0; v < p.B.V.pos.length; v += 3) { const A = p.B.V.pos, q = Math.hypot(A[v] - t.l[0], A[v + 1] - t.l[1], A[v + 2] - t.l[2]); if (q < t.r * 1.5 + 0.02) { d = Math.min(d, q); up = Math.max(up, A[v + 1]); } } if (d < Infinity && up < t.l[1] + t.r) o.tops.push(t); } // only the cuts this stump still ends in
  return out;
}
export function blast(at, kind) {
  const K = BLAST[kind]; if (!K || !begin()) return 0; const R = blastRadius(kind), n0 = D.clusters.length, reach = R * 2.6, p = new THREE.Vector3(), q = new THREE.Vector3();
  for (const C of [...D.clusters]) if (C.pos.distanceTo(at) < C.rad + R) for (const o of fracture(C, at, R, K)) if (o !== C && !o.fixed && o.mass > 15 && o.pos.y > at.y + R * 0.5) nudge(o, { c: at.clone().applyMatrix4(o.group.matrix.clone().invert()).toArray(), n: [0, 1, 0] }, o); // what stood above it comes down
  shakeFruit(at, reach, K.v * 0.35);
  for (const C of D.clusters) { C.sleep = 0; if (!C.gone) C.rest = 0; if (C.fixed && C.pieces[0].src.loose) { C.fixed = false; for (const p of C.pieces) p.fixed = false; } if (C.fixed) continue; let d = Infinity; for (const k of C.caps) { const w = new THREE.Line3(k.a.clone().applyQuaternion(C.q).add(C.pos), k.b.clone().applyQuaternion(C.q).add(C.pos)).closestPointToPoint(at, true, q), l = w.distanceTo(at) - k.r; if (l < d) { d = l; p.copy(w); } } if (d === Infinity) { p.copy(C.pos); d = p.distanceTo(at); } if (d > reach) continue; C.born = D.time;
    const torn = C.pieces.some((P) => P.torn === D.time), inside = torn || C.pos.distanceTo(at) < R * 1.3, dir = (inside ? C.pos : p).clone().sub(at); if (dir.length() < 0.02) dir.copy(spin()); dir.normalize(); dir.y += 0.35; if (at.y < 0.4 && dir.y < 0.1) dir.y = 0.1; dir.normalize();
    const f = Math.max(torn ? 0.7 : 0, 1 - Math.max(0, d) / reach) ** 1.3, dv = K.v * (D.src.loose ? 1.1 * Math.sqrt(unit()) : 1) * f * Math.min(1.3, Math.max(torn ? 0.75 : K.heavy, (5 / C.mass) ** 0.38)) * (0.75 + 0.5 * D.rng()); kick(C, dir.multiplyScalar(dv * C.mass), inside ? new THREE.Vector3() : p.sub(C.pos), 1); if (inside) C.w.addScaledVector(spin(), 9 * f * Math.min(1, (2 / C.mass) ** 0.5)); }
  const t = D.src.loose ? fleshTint(D.src.a.produce.spec) : woodTint(D.src.a.info?.params?.barkStyle), leafy = D.src.foliage.length > 0; blastFx(at, D.src.loose ? R * 0.4 : R, kind === 'large', new THREE.Color().setRGB(t[0], t[1], t[2], THREE.SRGBColorSpace), D.src.loose ? new THREE.Color().setRGB(t[0], t[1], t[2], THREE.SRGBColorSpace) : leafy ? new THREE.Color().setHSL((((D.src.a.info?.params?.leafHue ?? 100) % 360) + 360) % 360 / 360, 0.5, 0.3, THREE.SRGBColorSpace) : new THREE.Color(0.1, 0.06, 0.03)); shadowsNow(); return D.clusters.length - n0;
}
/** The wood nearest to a point on the screen (NDC), or the ground if the tap is well clear of it. */
export function blastAt(x, y, kind) {
  if (!begin()) return 0; camera.updateMatrixWorld(); const o = camera.position, d = new THREE.Vector3(x, y, 0.5).unproject(camera).sub(o).normalize(); let best = null, bs = Infinity, gap = 0;
  const v = new THREE.Vector3(), nn = new THREE.Vector3();
  for (const C of D.clusters) { const m = C.group.matrix, S = swayOf(C); if (S) { for (let i = 0; i < S.p.length; i += 3) { v.set(S.p[i], S.p[i + 1], S.p[i + 2]).sub(o); const t = v.dot(d); if (t < 0.05) continue; const g = Math.sqrt(Math.max(0, v.lengthSq() - t * t)), s = g + 0.03 * t; if (s < bs) { bs = s; gap = g; (best ??= new THREE.Vector3()).copy(v).add(o).addScaledVector(d, 0.18 * blastRadius(kind)); } } continue; } for (const P of C.pieces) { const { pos, nrm } = P.B.V, st = pos.length > 60000 ? 6 : 3; for (let i = 0; i < pos.length; i += st) { v.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(m).sub(o); const t = v.dot(d); if (t < 0.05) continue; const g = Math.sqrt(Math.max(0, v.lengthSq() - t * t)), s = g + 0.03 * t; if (s < bs) { bs = s; gap = g; nn.set(nrm[i], nrm[i + 1], nrm[i + 2]).transformDirection(m); (best ??= new THREE.Vector3()).copy(v).add(o).addScaledVector(nn, -0.18 * blastRadius(kind)); } } } }
  if ((!best || gap > blastRadius(kind)) && d.y < -0.02) { const t = -(o.y - 0.08) / d.y, g = o.clone().addScaledVector(d, t); if (t < 200) best = g; } return best ? blast(best, kind) : 0;
}
// ---- v37 fruit that comes off: a hanging fruit turns into a body of its own, with its own skin and inside
const hangers = (P) => (P.src.loose ? [] : P.src.foliage.map((f, fi) => [f, fi]).filter(([f]) => f.geom.items));
/** One fruit off a piece. → its cluster, or null */
function dropFruit(C, P, fi, g) {
  const f = P.src.foliage[fi], each = f.geom.each, k = Math.floor(g.verts[0] / each), it = f.geom.items[k], spec = f.fruit; if (!it || D.clusters.length > 130) return null;
  const m = P.fol?.get(fi); if (m) { const G = m.geometry.attributes.position, a = m.userData.first.get(g.verts[0]); if (a !== undefined) { for (let i = 0; i < g.verts.length; i++) G.setXYZ(a + i, G.getX(a), G.getY(a), G.getZ(a)); G.needsUpdate = true; } }
  for (const q of P.B.groups.filter((q) => q.part === fi && Math.floor(q.verts[0] / each) === k)) { P.B.groups.splice(P.B.groups.indexOf(q), 1); if (q !== g && m) { const G = m.geometry.attributes.position, a = m.userData.first.get(q.verts[0]); if (a !== undefined) for (let i = 0; i < q.verts.length; i++) G.setXYZ(a + i, G.getX(a), G.getY(a), G.getZ(a)); } }
  const src = f.off ??= { a: P.src.a, bark: skinMaterial(spec), wood: fleshMaterial(spec), foliage: [], loose: true }, B = fruitBody(spec, it, hangMesh(spec.name, [it], it.s > 0.05 ? 1 : 2, 1), src); B.V.sway.fill(0); { const q = g.verts[0], w = f.geom.wind, X = f.geom.extra, n = B.V.weld.length; for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) { B.V.sway[i * 12 + c] = w[q * 4 + c]; B.V.sway[i * 12 + 4 + c] = X?.pivA ? X.pivA[0][q * 4 + c] : c === 3 ? 1 : 0; B.V.sway[i * 12 + 8 + c] = X?.pivB ? X.pivB[0][q * 4 + c] : c === 3 ? 1 : 0; } }
  const O = cluster([makePiece(B, false)], [], C); if (C.fixed) startSwayed(O, C.group.matrix); D.ignore.add(Math.min(O.id, C.id) + ':' + Math.max(O.id, C.id)); shadowsNow(); return O;
}
/** Knocks fruit loose near a point: the closer, the likelier. */
export function shakeFruit(at, reach, v, max = 24) {
  let n = 0; for (const C of [...D.clusters]) for (const P of C.pieces) for (const [f, fi] of hangers(P)) for (const g of P.B.groups.filter((q) => q.part === fi)) { if (n >= max || !P.B.groups.includes(g)) continue; const it = f.geom.items[Math.floor(g.verts[0] / f.geom.each)], w = toWorld(C, it.o), d = w.distanceTo(at) / reach; if (d > 1.3 || D.rng() < d * 0.75) continue; const O = dropFruit(C, P, fi, g); if (!O) return n; n++; const dir = O.pos.clone().sub(at).normalize(); O.v.addScaledVector(dir, v * Math.max(0.1, 1.2 - d) * (0.6 + 0.8 * D.rng())); O.w.set(D.rng() - 0.5, D.rng() - 0.5, D.rng() - 0.5).multiplyScalar(6); }
  return n;
}
/** The chopping buttons: a whole set of cuts at once, in the fruit's own directions. */
export function chopFruit(how, n) {
  const a = state.asset; if (!a?.produce?.item) { toast('Set "How many" to 1 and pick a single fruit first.', true); return 0; } if (D.on) resetTree(); if (!begin()) return 0; const { spec, item } = a.produce, S = shapeOf(produceType(spec.name, spec.over), spec.seed || 1), F = frameOf(item), C = D.clusters[0], P = C.pieces[0]; let k = 0; // all the cuts first, then the pieces are built once
  for (const c of cutPlan(S, how, n)) { const N = v3.norm(F.D(c.n)); k += sliceBody(P.B, N, v3.dot(N, F.X(c.p)), () => true).length; } if (!k) return 0; freeGeom(P);
  const mid = C.pos.clone(), out = regroup(C, dropCrumbs(splitBody(P.B), item.s * 0.03).map((B) => makePiece(B, false)), []); for (const o of out) { const d = o.pos.clone().sub(mid), l = d.length(); if (l > 1e-5) o.v.addScaledVector(d, (0.32 * Math.sqrt(unit()) * Math.min(1, l / (0.25 * item.s))) / l); } return k;
}
let boom = null, tap = null;
export function toggleBlast(kind) {
  const on = boom !== kind; if (on && !D.on && !canCut()) { begin(); return; } if (on && D.slicing) toggleSlice(false); boom = on ? kind : null; D.blast = boom; if (boom) prepare(); canvas.style.cursor = boom ? 'crosshair' : ''; for (const k of ['small', 'large']) $(`#btnBlast${k}`)?.classList.toggle('on', boom === k); if (boom) toast(`Tap the tree where you want the ${kind} blast. Dragging still turns the view.`);
}
canvas.addEventListener('pointerdown', (e) => { tap = boom && e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
canvas.addEventListener('pointerup', (e) => { const s = tap; tap = null; if (!s || !boom || !e.isPrimary || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8 || performance.now() - s.t > 600) return; const p = at(e); blastAt(p.nx, p.ny, boom); });
canvas.addEventListener('pointercancel', () => { tap = null; });
// ---- slice mode: orbit off, a drag is a blade
let line = null, start = null;
export function toggleSlice(on = !D.slicing) {
  if (on && !D.on && !canCut()) { begin(); return false; } if (on && boom) toggleBlast(boom); D.slicing = on; if (on) prepare(); controls.enabled = !on; canvas.style.cursor = on ? 'crosshair' : ''; $('#btnSlice')?.classList.toggle('on', on); start = null; line?.remove(); line = null; if (on) toast('Slice mode: draw a line across the tree. Orbit is off until you press Slice again.'); return on;
}
const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, nx: ((e.clientX - r.left) / r.width) * 2 - 1, ny: 1 - ((e.clientY - r.top) / r.height) * 2 }; };
canvas.addEventListener('pointerdown', (e) => { if (!D.slicing || !e.isPrimary) return; start = at(e); canvas.setPointerCapture?.(e.pointerId); line?.remove(); line = el('div', { class: 'blade' }); view.append(line); });
canvas.addEventListener('pointermove', (e) => { if (!start || !line) return; const p = at(e), dx = p.x - start.x, dy = p.y - start.y; line.style.cssText = `left:${start.x}px;top:${start.y}px;width:${Math.hypot(dx, dy)}px;transform:rotate(${Math.atan2(dy, dx)}rad)`; });
canvas.addEventListener('pointerup', (e) => { if (!start) return; const p = at(e), s = start; start = null; const l = line; line = null; if (l) { l.classList.add('cut'); setTimeout(() => l.remove(), 260); } if (Math.hypot(p.x - s.x, p.y - s.y) > 8) sliceScreen(s.nx, s.ny, p.nx, p.ny); });
canvas.addEventListener('pointercancel', () => { start = null; line?.remove(); line = null; });
export function destructSection(B) {
  const S = B.section('Destruction', false); S.buttons(['✂ Slice mode', () => toggleSlice()], ['🪓 Fell it (pre-cut)', () => busy('Cutting…', fell)], ['↺ Put it back', resetTree]); S.buttons(['💥 Small blast', () => toggleBlast('small')], ['💥 Large blast', () => toggleBlast('large')]);
  S.check('Limbs snap and pieces break on hard landings', destructOpt, 'snap', () => {}); S.check('Strong wind snaps limbs and strips leaves (Wind strength over 1.8)', destructOpt, 'storm', () => {}); S.slider('Loose pieces dissolve after (s, 0 = they stay)', destructOpt, 'fade', 0, 30, 1, () => {}); S.slider('Pre-cut: sets to choose from at random', destructOpt, 'variants', 1, 6, 1, () => {}); S.slider('Pre-cut: finer pieces ×', destructOpt, 'rounds', 0.5, 3, 0.1, () => {});
  S.note('<b>Slice mode</b> turns orbit off: draw a line and everything it crosses is really cut, as often as you like, showing the wood inside. <b>Blast</b>: tap the tree and everything in the radius is cut to bits and thrown outward; tap again for another. <b>Fell it</b> uses pieces cut ahead of time (cheap in a game); which set you get and where it breaks when it lands is random. Export has "Chop sets" for the pre-cut version.');
}
