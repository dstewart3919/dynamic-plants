// Overdraw test (v40). Console: await __foundry.overdraw() → leaf fragments shaded per crown pixel for eight plants, each
// from eight sides. Options: { presets: [['trees', 'Conifer'], …], a: {}, b: { … } } builds every plant twice, with the
// settings a and b laid over the preset, and compares them. size: pixels; draw: { order, occluder } uses those outputs in b.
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
  const c = lo.map((x, k) => (x + hi[k]) / 2), R = Math.hypot(...lo.map((x, k) => (hi[k] - x) / 2)), fov = 0.7, d = (R / Math.sin(fov / 2)) * 0.86 * far, out = { shaded: 0, crown: 0, masks: [], tops: [], box: { lo, hi } };
  for (let s = 0; s < sides; s++) {
    const a = ((s + 0.25) / sides) * Math.PI * 2, V = viewFrom([c[0] + Math.cos(a) * d, c[1] - 0.05 * R, c[2] + Math.sin(a) * d], c, fov, size), T = target(V); for (const p of wood) draw(T, p.geom.position, p.geom.index);
    for (const p of L) { const g = p.geom, m = [].concat(p.materials)[0]; if (occluder && asset.occluder) draw(T, asset.occluder.position, asset.occluder.index, null, true); const I = order && g.leafOrder ? g.leafOrder[sideOf(V.f)] : g.index; draw(T, g.position, I, { uv: g.uv, mips: m.alphaTest ? mipsOf(m) : null, test: m.alphaTest, solid: !m.alphaTest }); }
    out.shaded += T.shaded; let n = 0; const M = new Uint8Array(size * size); for (let i = 0; i < M.length; i++) { if (T.leaf[i]) n++; M[i] = T.leaf[i] | T.solid[i]; } out.crown += n; out.masks.push(M); out.tops.push(T.top);
  }
  out.perPixel = out.shaded / Math.max(1, out.crown); return out;
}
// which of the six leaf orders suits a view along f: +x −x +y −y +z −z, by the side the camera is on
export const sideOf = (f) => { const a = f.map(Math.abs), k = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2; return k * 2 + (f[k] < 0 ? 0 : 1); };
export async function overdraw({ presets = OVERDRAW_PRESETS, a = {}, b = null, size = 384, sides = 8, draw: dr = {}, far = 1 } = {}) {
  const rows = []; for (const [tab, name] of presets) {
    await TABS[tab].ready?.(); const A = measure(TABS[tab].build(name, a), { size, sides, far }), r = { plant: name, 'fragments / crown px': +A.perPixel.toFixed(2) };
    if (b) { const t = performance.now(), B = measure(TABS[tab].build(name, b), { size, sides, far, box: A.box, ...dr }); let x = 0, n = 0, w = 0; A.masks.forEach((M, s) => { const N = B.masks[s], P = A.tops[s], Q = B.tops[s]; for (let i = 0; i < M.length; i++) { n += M[i]; x += M[i] ^ N[i]; if (P[i] === 1 && Q[i] === 2) w++; } }); Object.assign(r, { after: +(B.shaded / Math.max(1, A.crown)).toFixed(2), 'fragments %': +((B.shaded / Math.max(1, A.shaded) - 1) * 100).toFixed(1), 'outline changed %': +((x / n) * 100).toFixed(2), 'wood laid bare %': +((w / n) * 100).toFixed(2), ms: Math.round(performance.now() - t) }); }
    rows.push(r); await new Promise((q) => setTimeout(q, 0));
  }
  console.table(rows); return rows;
}
