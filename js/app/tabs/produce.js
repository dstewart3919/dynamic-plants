// Produce tab (v37): one tomato, grape, potato, coconut, pine cone … at a time, close up, with what is inside. The same
// fruit hangs on the crops, trees and palms. Slice mode, the chopping buttons and the ready-cut export make it a starting
// point for a chopping game.
import * as THREE from 'three';
import { busy, debounce, slug, toast } from '../dom.js';
import { state } from '../state.js';
import { grownParams } from '../../core/growth.js';
import { setLook, setWindHeight } from '../shading.js';
import { setAsset, frameAsset } from '../view.js';
import { instanceArrays, toGeometry } from '../geometry.js';
import { renderPanel, regenIfStale, refill } from '../panels.js';
import { skinMaterial, hairMaterial, topMaterial, hangParts, fleshMaterial } from '../produce.js';
import { chopFruit, toggleSlice, resetTree, sourceOf, pieceGeoms } from '../destruct.js';
import { PRODUCE, produceType, shapeOf, hangMesh, hairMesh, addTop, frameOf, bunch, cutPlan, CUTS, unframe } from '../../core/produce.js';
import { fleshArrays, flatBox, fleshColour } from '../../core/producetex.js';
import { sliceBody, splitBody, dropCrumbs, bodyMass } from '../../core/slice.js';
import { MeshB } from '../../core/mesh.js';
import { makeRng, v3 } from '../../core/rng.js';

const BUNCHES = { 'Grape bunch (red)': ['grapes', 'Grape (red)', 62], 'Grape bunch (green)': ['grapes', 'Grape (green)', 62], 'Banana hand': ['hand', 'Banana', 12], 'Cherries (pair)': ['pair', 'Cherry', 2], 'Tomatoes on the vine': ['truss', 'Tomato', 5], 'Cherry tomatoes on the vine': ['truss', 'Cherry tomato', 9], 'Coconut bunch': ['palm', 'Coconut (green)', 9], 'Date strands': ['strands', 'Date', 90] };
const GROUPS = ['Fruit', 'Vegetables', 'Nuts & cones', 'Bunches'], names = (g) => (g === 'Bunches' ? Object.keys(BUNCHES) : Object.keys(PRODUCE).filter((n) => PRODUCE[n].g === g));
const base = (name) => { const b = BUNCHES[name], T = PRODUCE[b ? b[1] : name]; return { group: b ? 'Bunches' : T.g, species: name, seed: 1, size: T.len * 100, width: 1, bend: T.bend || 0, lump: T.lump?.[0] || 0, ribs: T.ribs?.[1] ?? 0, ripe: 1, hue: 0, relief: 1, hair: 1, top: true, count: 1, spread: 1, per: b ? b[2] : 0, cut: 'slices', cuts: 6 }; };
const P = base('Tomato');
function overOf(Q, T) { const o = {}; if (Math.abs(Q.width - 1) > 0.005) o.prof = T.prof.map(([r, s]) => [r * Q.width, s]); if (Math.abs(Q.bend - (T.bend || 0)) > 0.005) o.bend = Q.bend; if (Math.abs(Q.lump - (T.lump?.[0] || 0)) > 0.002) o.lump = [Q.lump, T.lump?.[1] || 2]; if (T.ribs && Math.abs(Q.ribs - T.ribs[1]) > 0.002) o.ribs = [T.ribs[0], Q.ribs]; if (Math.abs(Q.relief - 1) > 0.01) o.relief = Q.relief; return Object.keys(o).length ? o : null; }
// how it lies: standing on its end, or on its side with its bend flat on the ground
function restItem(S, s, seed) {
  const T = S.T, rng = makeRng(seed * 31 + 5), it = { o: [0, 0, 0], ax: T.lie ? [1, 0.0001, 0] : T.flip ? [0.0001, 1, 0] : [0.0001, -1, 0], spin: 0, s }; if (T.flip && !T.lie) it.ax = [0.0001, -1, 0];
  if (T.lie) { let best = -1; for (let i = 0; i < 32; i++) { const a = (i / 32) * 6.2832, F = frameOf({ ...it, spin: a }), q = Math.abs(F.Za[1]) + rng() * 0.002; if (q > best) { best = q; it.spin = a; } } } else it.spin = rng() * 6.28;
  let lo = Infinity, F = frameOf(it); for (let i = 0; i <= 24; i++) for (let j = 0; j < 24; j++) lo = Math.min(lo, F.X(S.at((j / 24) * 6.2832, i / 24))[1]);
  if (T.scales) lo -= s * T.scales.len * 0.6 * Math.sin(T.scales.open); it.o = [0, -lo, 0]; if (T.lie) it.o[0] = -s * 0.5; return it;
}
export function buildProduce(from) {
  const src = grownParams('produce', { ...base(from.species), ...from }), Q = { ...src }, b = BUNCHES[Q.species], name = b ? b[1] : Q.species, T0 = produceType(name), over = overOf(Q, T0), S = shapeOf(produceType(name, over), Q.seed), L = Q.size / 100, spec = { name, over, seed: Q.seed, ripe: Q.ripe, hue: Q.hue }, lift = 0.0;
  setLook({ trans: 0.2 });
  if (b) {
    const B0 = bunch(b[0], name, Math.max(2, Math.round(Q.per)), [0, 0, 0], L, Q.seed), y = -B0.low + L * 0.15, B = bunch(b[0], name, Math.max(2, Math.round(Q.per)), [0, y, 0], L, Q.seed), H = y;
    const parts = (lod) => { const M = new MeshB(); B.draw(M, lod); const g = M.finish(); g.wind.fill(0); setWindHeight(topMaterial, H); return [...hangParts(B.items.map((it) => ({ ...it, type: name, ripe: Q.grow ? Math.round(Q.ripe * 8) / 8 : Q.ripe > 0.5 })), [B.items.length > 20 ? 1 : 0, 2, 3][Math.min(2, lod)], H, { rigid: true, hue: Q.hue }).map((p, i) => ({ ...p, name: `fruit${i || ''}` })), { name: 'stalk', geom: g, materials: topMaterial, role: 'top', uvMode: 'none' }]; };
    const r = Math.max(...B.items.map((i) => Math.hypot(i.o[0], i.o[2]) + i.s * 0.8)); return { name: slug(Q.species), kind: 'produce', height: H, produce: { spec, item: null, size: L }, lods: [parts(0)], bounds: { min: [-r, 0, -r], max: [r, y, r] }, info: { generator: 'produce', species: Q.species, params: Q }, makeLod: (i) => parts(i), minLodTris: 0, optLog: `${B.items.length} × ${name}, one draw for the fruit, one for the stalks` };
  }
  const it = restItem(S, L, Q.seed), F = frameOf(it), H = Math.max(0.02, ...[0, 0.25, 0.5, 0.75, 1].flatMap((k) => [0, 1.57, 3.14, 4.71].map((a) => F.X(S.at(a, k))[1]))), n = Math.max(1, Math.round(Q.count)), rng = makeRng(Q.seed * 11 + 1);
  const inst = []; if (n > 1) { const gap = L * Math.max(S.Rmax * 2.15, S.T.lie ? 0.95 : 0) * Q.spread; for (let i = 0; i < n; i++) { const a = i * 2.39996, r = gap * 0.56 * Math.sqrt(i * 1.35); inst.push({ variant: 0, x: Math.cos(a) * r, z: Math.sin(a) * r, yaw: rng() * 6.28, scale: rng.range(0.88, 1.08), tint: [1, 1, 1].map(() => rng.range(0.9, 1.06)) }); } }
  const skin = skinMaterial(spec), hm = Q.hair > 0.01 && S.T.hair ? hairMaterial(spec) : null; setWindHeight(skin, H); setWindHeight(topMaterial, H); if (hm) setWindHeight(hm, H);
  const I = n > 1 ? { instances: instanceArrays(inst) } : {}, parts = (lod) => {
    const g = hangMesh(name, [{ ...it, rigid: true }], lod, H, null, over, Q.seed); delete g.items; const out = [{ name: 'skin', geom: g, materials: skin, role: 'skin', uvMode: 'unit', ...I, variant: { species: name, height: +H.toFixed(4) } }];
    if (Q.top && S.T.top?.[0] !== 'none') { const M = new MeshB(); addTop(M, S, F.X, F.D, L, lod, { g: 0, ph: 0 }, makeRng(Q.seed + 4)); if (M.pos.length) { const t = M.finish(); t.wind.fill(0); delete t.extra; out.push({ name: 'top', geom: t, materials: topMaterial, role: 'top', uvMode: 'none', of: 'skin', ...I }); } }
    if (hm && (lod === 0 || (lod === 1 && S.T.hair.always))) { const h = hairMesh(S, 1, S.T.hair, Q.hair * (lod ? 0.35 : 1) * (n > 1 ? 0.5 : 1), Q.seed), R = h.extra.hroot[0], N = R.length / 3; for (let i = 0; i < N; i++) { const p = F.X([h.position[i * 3], h.position[i * 3 + 1], h.position[i * 3 + 2]]), d = F.D([h.normal[i * 3], h.normal[i * 3 + 1], h.normal[i * 3 + 2]]), r = F.X([R[i * 3], R[i * 3 + 1], R[i * 3 + 2]]); if (p[1] < 0.0004) p[1] = 0.0004; h.position.set(p, i * 3); h.normal.set(d, i * 3); R.set(r, i * 3); } out.push({ name: 'hair', geom: h, materials: hm, role: 'hair', noShadow: !S.T.hair.always, uvMode: 'none', of: 'skin', ...I }); }
    return out;
  };
  let R = 0; const lod0 = parts(0); for (const p of lod0) { const q = p.geom.position; for (let i = 0; i < q.length; i += 3) R = Math.max(R, Math.abs(q[i]), Math.abs(q[i + 2])); } let top = 0; for (const p of lod0) for (let i = 1; i < p.geom.position.length; i += 3) top = Math.max(top, p.geom.position[i]); const far = n > 1 ? Math.max(...inst.map((q) => Math.hypot(q.x, q.z))) : 0; void lift;
  const a = { name: slug(Q.species), kind: 'produce', height: H, produce: { spec, item: n > 1 ? null : it, size: L }, lods: [lod0], ...(n > 1 ? { flowers: { instances: inst, variants: [{ species: name }] } } : {}), bounds: { min: [-R - far, 0, -R - far], max: [R + far, top, R + far] }, info: { generator: 'produce', species: Q.species, params: Q }, makeLod: (i) => parts(i), minLodTris: 0, optLog: `${hm ? 'hairs show up close · ' : ''}${n > 1 ? `${n} instances` : 'Slice mode and the chopping buttons work on it'}` };
  a.extraFiles = (file) => produceFiles(a, file, S, Q); return a;
}
// ---- export: the inside as two pictures, and the fruit ready cut (halves, slices, wedges …) in one GLB
export const cutOpt = { pieces: true };
const canvasOf = ({ W, H, data }) => { const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), W, H), 0, 0); return c; };
const png = async (c) => new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
async function produceFiles(a, file, S, Q) {
  const { spec } = a.produce, F2 = fleshArrays(spec, 512, true), F1 = fleshArrays(spec, 512), across = canvasOf(F1.across), along = canvasOf(F2.along), out = [{ name: `textures/${file}_inside_across.png`, data: await png(across) }, { name: `textures/${file}_inside_along.png`, data: await png(along) }];
  out.push({ name: `${file}_inside.json`, data: JSON.stringify({ units: 'metres', length: a.produce.item?.s ?? a.produce.size, across: { image: `textures/${file}_inside_across.png`, use: 'a cut across the fruit: centre of the picture = the axis, edge of the circle = the skin; scale it to the cut\'s own radius' }, along: { image: `textures/${file}_inside_along.png`, box: flatBox(S), use: 'a cut lengthwise through the middle: the picture covers this box (in lengths) in the plane of the fruit\'s bend' }, average: fleshColour(S.T).map((v) => +v.toFixed(3)), radiusAlong: Array.from(S.rad, (v) => +v.toFixed(4)) }, null, 1) });
  if (!cutOpt.pieces || !a.produce.item) return out;
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'), it = a.produce.item, fr = frameOf(it), un = unframe(it), box = flatBox(S), root = new THREE.Group(); root.name = `${file}_cut`; const plain = (m) => { const q = new THREE.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, vertexColors: !!m.vertexColors, side: m.side, roughness: m.roughness }); q.name = m.name; return q; }, mats = new Map(), mat = (m) => { if (!mats.has(m)) mats.set(m, plain(m)); return mats.get(m); };
  await skinMaterial(spec).userData.pom.ready; const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }, inA = new THREE.MeshStandardMaterial({ map: tex(across), roughness: 0.4 }), inL = new THREE.MeshStandardMaterial({ map: tex(along), roughness: 0.4 }); inA.name = 'inside_across'; inL.name = 'inside_along'; const list = [];
  for (const [how, n] of [['halves', 2], ['across', 2], ['slices', Math.max(3, Q.cuts)], ['wedges', Math.max(4, Q.cuts)], ['sticks', Math.max(4, Q.cuts)], ['dice', Math.max(4, Q.cuts)]]) {
    const src = sourceOf(a), B = src.make(), set = new THREE.Group(); set.name = `${file}_${how}`; root.add(set); for (const c of cutPlan(S, how, n)) { const N = v3.norm(fr.D(c.n)); sliceBody(B, N, v3.dot(N, fr.X(c.p)), () => true); } const L = dropCrumbs(splitBody(B), it.s * 0.03); list.push({ set: set.name, pieces: L.length });
    L.forEach((q, i) => { const M = bodyMass(q), node = new THREE.Group(); node.name = `${file}_${how}_${String(i).padStart(2, '0')}`; node.position.fromArray(M.com); set.add(node); const g = pieceGeoms(q, src, false), add = (geom, m, tag) => { const z = { ...geom }; delete z.extra; delete z.wind; const geo = toGeometry(z, { full: true }); geo.translate(-M.com[0], -M.com[1], -M.com[2]); const mesh = new THREE.Mesh(geo, m); mesh.name = `${node.name}_${tag}`; node.add(mesh); };
      if (g.bark) add(g.bark, mat(src.bark), 'skin'); if (g.core) for (const [m, tag, want] of [[inA, 'cut_across', true], [inL, 'cut_along', false]]) { const C = g.core, P3 = C.position, pos = [], nrm = [], uv = [], ix = []; for (let t = 0; t < C.index.length; t += 3) { const nn = C.normal.slice(C.index[t] * 3, C.index[t] * 3 + 3), l0 = [0, 1, 2].map((k) => un([P3[C.index[t + k] * 3], P3[C.index[t + k] * 3 + 1], P3[C.index[t + k] * 3 + 2]])), mid = S.unbend(l0[0]), th = mid[1] * (S.T.bend || 0), axis = v3.norm(fr.D([Math.sin(th), -Math.cos(th), 0])), cross = Math.abs(v3.dot(nn, axis)) > 0.6; if (cross !== want) continue; for (let k = 0; k < 3; k++) { const l = l0[k], u = S.unbend(l), v = C.index[t + k]; pos.push(P3[v * 3], P3[v * 3 + 1], P3[v * 3 + 2]); nrm.push(...nn); if (want) { const R = S.Rof(u[1]) * 2; uv.push(0.5 + u[0] / R, 0.5 - u[2] / (R * (S.T.flat || 1))); } else { const side = Math.hypot(l[0] - S.bend([0, u[1], 0])[0], l[2]) * (Math.abs(u[0]) > Math.abs(u[2]) ? Math.sign(u[0]) : Math.sign(u[2])), p = S.bend([side, u[1], 0]); uv.push((p[0] - box.x0) / (box.x1 - box.x0), (p[1] - box.y0) / (box.y1 - box.y0)); } ix.push(ix.length); } } if (ix.length) add({ position: new Float32Array(pos), normal: new Float32Array(nrm), uv: new Float32Array(uv), index: new Uint32Array(ix) }, m, tag); }
      g.foliage.forEach((f, k) => { if (f.mat.name !== 'hair' || S.T.hair?.always) add(f.geom, mat(f.mat), k ? `extra${k}` : 'top'); }); });
  }
  const glb = await new Promise((res, rej) => new GLTFExporter().parse(root, (r) => res(new Uint8Array(r)), rej, { binary: true })); out.push({ name: `${file}_cut.glb`, data: glb }, { name: `${file}_cut.json`, data: JSON.stringify({ note: 'One node per way of cutting, one child per piece; each piece\'s origin is its centre of mass. Show the whole fruit until the knife lands, then swap in a set.', sets: list }, null, 1) }); return out;
}
void fleshMaterial;
const regen = debounce(() => busy('Growing…', () => setAsset(buildProduce(P))), 140);
export const produceTab = {
  keep: { live: () => P, name: (p) => p.species, base: (n) => (BUNCHES[n] || PRODUCE[n] ? base(n) : null) },
  regen, stage: (g) => buildProduce({ ...P, growth: g }), presets: () => GROUPS.flatMap(names), build: (n) => buildProduce(base(n)),
  panel(B) {
    const re = () => regen(), pickS = (n) => { refill(P, base(n)); state.autoFrameKind = null; renderPanel(); re(); }, b = BUNCHES[P.species], T = PRODUCE[b ? b[1] : P.species];
    B.select('Kind', P, 'group', GROUPS, () => pickS(names(P.group)[0])); B.select('Which', P, 'species', names(P.group), () => pickS(P.species));
    B.buttons(['🎲 New seed', () => { P.seed = 1 + ((Math.random() * 9999) | 0); re(); }], ['Frame', () => frameAsset()]);
    B.note(b ? 'A bunch, built from the single fruit. Each one is the real thing up close.' : 'One, close up: painted skin with depth, hairs when you zoom right in, and an inside that shows when you cut it. The crops, trees, palms and vines carry these same ones.');
    if (!b) { const C = B.section('Chop it'); C.select('Cut into', P, 'cut', Object.entries(CUTS), () => renderPanel()); if (!['halves', 'across'].includes(P.cut)) C.slider(P.cut === 'slices' ? 'Slices' : P.cut === 'wedges' ? 'Wedges' : 'How fine', P, 'cuts', 2, 16, 1, () => {}); C.buttons(['🔪 Cut', () => { P.count = 1; if (!state.asset?.produce?.item) setAsset(buildProduce(P)); if (!chopFruit(P.cut, P.cuts)) toast('Nothing was cut', true); }], ['✂ By hand', () => toggleSlice()], ['↺ Whole again', resetTree]); C.note('By hand: draw a line across it, as many times as you like. Export adds it whole, ready cut every way above, and the inside as pictures.'); C.check('Export the ready-cut pieces', cutOpt, 'pieces', () => {}); }
    const S = B.section('Shape'); S.slider('Length (cm)', P, 'size', Math.max(0.5, T.len * 40), T.len * 250, 0.1, re); S.slider('Width ×', P, 'width', 0.6, 1.6, 0.01, re); S.slider('Bend', P, 'bend', 0, 2, 0.01, re); S.slider('Lumpiness', P, 'lump', 0, 0.25, 0.005, re); if (T.ribs) S.slider('Rib depth', P, 'ribs', 0, 0.3, 0.005, re); if (b) S.slider('In the bunch', P, 'per', 2, Math.max(16, b[2] * 2), 1, re);
    const K = B.section('Skin'); if (T.raw) K.slider('Ripeness', P, 'ripe', 0, 1, 0.05, re); K.slider('Hue shift°', P, 'hue', -60, 60, 1, re); if (!b) K.slider('Relief ×', P, 'relief', 0, 2.5, 0.05, re); if (T.hair && !b) K.slider('Hairs ×', P, 'hair', 0, 2, 0.05, re); if (T.top?.[0] !== 'none' && !b) K.check('Stalk, calyx, husk or crown', P, 'top', re);
    if (!b) { const N = B.section('How many', false); N.slider('Count', P, 'count', 1, 60, 1, re); N.slider('Spacing', P, 'spread', 0.8, 3, 0.05, re); N.note('Cutting works on a single one.'); }
    regenIfStale('produce', re);
  },
};
