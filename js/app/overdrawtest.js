// Overdraw test (v40). Console: await __foundry.overdraw() → leaf fragments shaded per crown pixel for eight plants, each
// from eight sides. Options: { presets: [['trees', 'Conifer'], …], a: {}, b: { … } } builds every plant twice, with the
// settings a and b laid over the preset, and compares them. { shadow: true } measures the shadow mesh instead. size: pixels; draw: { order, occluder } uses those outputs in b.
import { TABS } from './panels.js';
import { alphaMips, viewFrom, target, draw } from '../core/overdraw.js';

export const OVERDRAW_PRESETS = [['trees', 'Conifer'], ['trees', 'Broadleaf (oak)'], ['trees', 'Weeping willow'], ['trees', 'Coconut palm'], ['trees', 'Birch (tall)'], ['bushes', 'Rounded shrub'], ['trees', 'Ash (recursive)'], ['trees', 'Spruce (whorled)']]; // the last two: the sparse one and the dense one;
const mips = new WeakMap();
function mipsOf(mat) { // the texture's own mip levels when it has them (v40 step 7), else plain averages, as the driver makes
  const c = mat.map.image; if (mips.has(mat.map)) return mips.get(mat.map); const W = c.width, lv = mat.map.mipmaps?.length > 1 ? mat.map.mipmaps.map((m) => { const d = m.data || m.getContext('2d').getImageData(0, 0, m.width, m.width).data, A = new Uint8Array(m.width * m.width); for (let i = 0; i < A.length; i++) A[i] = d[i * 4 + 3]; return { A, W: m.width }; }) : null;
  let r = lv; if (!r) { const D = c.getContext('2d').getImageData(0, 0, W, W).data, A = new Uint8Array(W * W); for (let i = 0; i < A.length; i++) A[i] = D[i * 4 + 3]; r = alphaMips(A, W); } mips.set(mat.map, r); return r;
}
/** One plant from `sides` directions. → { shaded, crown, masks, perPixel } */
export function measure(asset, { size = 384, sides = 8, order = false, occluder = false, far = 1, box = null } = {}) {
  const parts = asset.lods[0], L = parts.filter((p) => p.name === 'leaves'), wood = parts.filter((p) => p.name !== 'leaves' && p.role !== 'cards'); const lo = box?.lo || [1e9, 1e9, 1e9], hi = box?.hi || [-1e9, -1e9, -1e9]; // box: the camera of an earlier run, so that two plants can be compared pixel by pixel
  if (!box) for (const p of parts) for (let i = 0; i < p.geom.position.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.geom.position[i]); hi[i % 3] = Math.max(hi[i % 3], p.geom.position[i]); }
  const c = lo.map((x, k) => (x + hi[k]) / 2), R = Math.hypot(...lo.map((x, k) => (hi[k] - x) / 2)), fov = 0.7, d = (R / Math.sin(fov / 2)) * 0.86 * far, out = { tris: L.reduce((q, p) => q + p.geom.index.length / 3, 0), shaded: 0, blocks: 0, crown: 0, masks: [], tops: [], box: { lo, hi } };
  for (let s = 0; s < sides; s++) {
    const a = ((s + 0.25) / sides) * Math.PI * 2, V = viewFrom([c[0] + Math.cos(a) * d, c[1] - 0.05 * R, c[2] + Math.sin(a) * d], c, fov, size), T = target(V); for (const p of wood) draw(T, p.geom.position, p.geom.index);
    for (const p of L) { const g = p.geom, m = [].concat(p.materials)[0]; if (occluder && asset.occluder) draw(T, asset.occluder.position, asset.occluder.index, null, true); const I = order && g.leafOrder ? g.leafOrder[sideOf(V.f)] : g.index; draw(T, g.position, I, { uv: g.uv, mips: m.alphaTest ? mipsOf(m) : null, test: m.alphaTest, solid: g.solid || !m.alphaTest }); }
    out.shaded += T.shaded; out.blocks += T.blocks; let n = 0; const M = new Uint8Array(size * size); for (let i = 0; i < M.length; i++) { if (T.leaf[i]) n++; M[i] = T.leaf[i] | T.solid[i]; } out.crown += n; out.masks.push(M); out.tops.push(T.top);
  }
  out.perPixel = out.shaded / Math.max(1, out.crown); return out;
}
// which of the six leaf orders suits a view along f: +x −x +y −y +z −z, by the side the camera is on
export const sideOf = (f) => { const a = f.map(Math.abs), k = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2; return k * 2 + (f[k] < 0 ? 0 : 1); };
/** The sun's pass: the visible meshes against asset.shadow, in a shadow map of 3 cm texels from four sun heights. */
export function measureShadow(asset) {
  const parts = asset.lods[0], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of parts) for (let i = 0; i < p.geom.position.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p.geom.position[i]); hi[i % 3] = Math.max(hi[i % 3], p.geom.position[i]); }
  const c = lo.map((x, k) => (x + hi[k]) / 2), R = Math.hypot(...lo.map((x, k) => (hi[k] - x) / 2)), S = Math.min(900, Math.round((2 * R) / 0.03)), r = { before: 0, after: 0, ba: 0, bb: 0, soft: 0, a: 0, b: 0, out: 0, oa: 0, nudge: 0 }, area = (g) => { let s = 0; const P = g.position, I = g.index; for (let t = 0; t < I.length; t += 3) { const [a, b, d] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[d + k] - P[a + k]); s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return s; };
  const blur = (T) => { const o = new Float32Array(S * S); for (let y = 2; y < S - 2; y++) for (let x = 2; x < S - 2; x++) { let s = 0; for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) s += T.leaf[(y + j) * S + x + i] | T.solid[(y + j) * S + x + i]; o[y * S + x] = s / 25; } return o; };
  const near = (M, w, on) => { const H = new Uint8Array(S * S), o = new Uint8Array(S * S); for (let y = 0; y < S; y++) { let l = -1e9; const nx = new Int32Array(S); let z = 1e9; for (let x = S - 1; x >= 0; x--) { if (M[y * S + x] === on) z = x; nx[x] = z; } for (let x = 0; x < S; x++) { if (M[y * S + x] === on) l = x; if (x - l <= w || nx[x] - x <= w) H[y * S + x] = 1; } } for (let x = 0; x < S; x++) { let l = -1e9; for (let y = 0; y < S; y++) { if (H[y * S + x]) l = y; if (y - l <= w) o[y * S + x] = 1; } l = 1e9; for (let y = S - 1; y >= 0; y--) { if (H[y * S + x]) l = y; if (l - y <= w) o[y * S + x] = 1; } } return o; }, closed = (T) => { const w = 5, M = T.leaf.map((x, i) => x | T.solid[i]), d = near(M, w, 1), e = near(d, w, 0); return e.map((x) => 1 - x); }; // the outline with gaps under 30 cm filled
  for (const [a, e] of [[0.3, 0.6], [2, 0.8], [4, 1], [5.3, 1.3]]) {
    const D = R * 40, V = viewFrom([c[0] + Math.cos(a) * Math.cos(e) * D, c[1] + Math.sin(e) * D, c[2] + Math.sin(a) * Math.cos(e) * D], c, 2 * Math.atan(1 / 40), S), A = target(V), B = target(V), X = asset.shadow;
    for (const p of parts) if (p.role !== 'cards') draw(A, p.geom.position, p.geom.index); for (const p of parts) if (p.role === 'cards' && p.name === 'leaves') draw(A, p.geom.position, p.geom.index, { uv: p.geom.uv, mips: [mipsOf(p.materials)[0]], test: 0.45 });
    draw(B, X.bark.position, X.bark.index); draw(B, X.leaves.position, X.leaves.index, { solid: true }); r.before += A.shaded; r.ba += A.blocks; r.bb += B.blocks; r.after += B.shaded; const P = blur(A), Q = blur(B); for (let i = 0; i < P.length; i++) { r.a += P[i]; r.b += Q[i]; r.soft += Math.abs(P[i] - Q[i]); } const C = target(V), by = (g) => g.position.map((x, i) => x + 0.0075 * [1, 0.3, -0.8][i % 3]); for (const p of parts) if (p.role !== 'cards') draw(C, by(p.geom), p.geom.index); else if (p.name === 'leaves') draw(C, by(p.geom), p.geom.index, { uv: p.geom.uv, mips: [mipsOf(p.materials)[0]], test: 0.45 }); // the same cards moved by 1 cm: what the shadow map itself makes of nothing
    const O = closed(A), N = closed(B), K = closed(C); for (let i = 0; i < O.length; i++) { r.oa += O[i]; r.out += O[i] ^ N[i]; r.nudge += O[i] ^ K[i]; }
  }
  const card = parts.find((p) => p.name === 'leaves').geom; return { 'shadow fragments %': +((r.after / r.before - 1) * 100).toFixed(1), 'in 2×2 blocks %': +((r.bb / r.ba - 1) * 100).toFixed(1), 'leaf area % of trimmed cards': +((area(asset.shadow.leaves) / area(card)) * 100).toFixed(0), '% of full cards': +((asset.shadow.area.leaves / asset.shadow.area.cards) * 100).toFixed(0), 'outline %': +((r.out / r.oa) * 100).toFixed(2), 'outline % of a 1 cm nudge': +((r.nudge / r.oa) * 100).toFixed(2), 'shadow size %': +((r.b / r.a - 1) * 100).toFixed(2), 'filtered difference %': +((r.soft / r.a) * 100).toFixed(1), tris: `${parts.reduce((s, p) => s + p.geom.index.length / 3, 0)} → ${(asset.shadow.leaves.index.length + asset.shadow.bark.index.length) / 3}` };
}
export async function overdraw({ presets = OVERDRAW_PRESETS, a = {}, b = null, size = 384, sides = 8, draw: dr = {}, far = 1, shadow = false } = {}) {
  const rows = []; if (shadow) { for (const [tab, name] of presets) rows.push({ plant: name, ...measureShadow(TABS[tab].build(name, { ...a, shadowMesh: true })) }); console.table(rows); return rows; } for (const [tab, name] of presets) {
    await TABS[tab].ready?.(); const A = measure(TABS[tab].build(name, a), { size, sides, far }), r = { plant: name, 'fragments / crown px': +A.perPixel.toFixed(2) };
    if (b) { const t = performance.now(), B = measure(TABS[tab].build(name, b), { size, sides, far, box: A.box, ...dr }); let x = 0, n = 0, w = 0; A.masks.forEach((M, s) => { const N = B.masks[s], P = A.tops[s], Q = B.tops[s]; for (let i = 0; i < M.length; i++) { n += M[i]; x += M[i] ^ N[i]; if (P[i] === 1 && Q[i] === 2) w++; } }); Object.assign(r, { after: +(B.shaded / Math.max(1, A.crown)).toFixed(2), 'fragments %': +((B.shaded / Math.max(1, A.shaded) - 1) * 100).toFixed(1), 'in 2×2 blocks %': +((B.blocks / Math.max(1, A.blocks) - 1) * 100).toFixed(1), 'outline changed %': +((x / n) * 100).toFixed(2), 'wood laid bare %': +((w / n) * 100).toFixed(2), 'leaf tris': `${A.tris} → ${B.tris}`, ms: Math.round(performance.now() - t) }); }
    rows.push(r); await new Promise((q) => setTimeout(q, 0));
  }
  console.table(rows); return rows;
}
