// Leaf skins (v45): the painted sheet for leaves that are real geometry (Ferns, Crops, Tropical, Climbers, Leaves). Colour (it
// multiplies the vertex colours), normal, height, shade, roughness and light-through. The leaf fills three quarters of the sheet;
// on the right a stem rolled out and a plain patch for everything else. The veins are those of the close-up sheet (leafpaint.js).
import { bake, materialArrays, ss, mixv, rgb, shade, hash } from './texgen.js';
import { n3 } from './produce.js';
import { veinLines } from './leafpaint.js';
import { smoothGrid } from './flowertex.js';

export const LEAF_DEPTH = 0.012, LCELL = { leaf: [0.006, 0.006, 0.734, 0.988], stem: [0.758, 0.508, 0.234, 0.484], plain: [0.758, 0.008, 0.234, 0.484] };
/** What a leaf skin depends on, from a leaf design. */
export function leafSkinSpec(spec, P = {}) {
  const a = spec?.aspect ?? 0.5, cut = spec && (spec.form || spec.margin === 'lobed'), kind = cut ? 'proc' : a < 0.2 ? 'parallel' : a < 0.36 ? 'lance' : 'pinnate', o = { kind, gloss: P.leafGloss ?? 0.35, quilt: P.leafQuilt ?? 0.5 };
  if (cut) { o.shape = { ...spec }; for (const k of ['compound', 'leaflets', 'leafletLen', 'leafletAngle', 'petiole', 'taper', 'spread']) delete o.shape[k]; } return o;
}
export function leafSkinArrays(K, size = 1024) {
  const R = LCELL.leaf, W = Math.ceil(size * R[2]), H = Math.ceil(size * R[3]), vein = new Float32Array(W * H), far = new Float32Array(W * H).fill(1); // vein strength, and how far off the nearest vein is
  for (const [x0, y0, x1, y1, w] of veinLines(K.kind, K.shape)) { // drawn by distance, so no canvas is needed
    const ax = x0 * W, ay = y0 * H, dx = (x1 - x0) * W, dy = (y1 - y0) * H, L2 = dx * dx + dy * dy || 1e-9, half = Math.max(0.7, (w * size) / 1350), reach = size * (w > 5 ? 0.07 : 0.035), k = Math.min(1, 0.55 + w / 9), ya = Math.max(0, Math.floor(Math.min(ay, ay + dy) - reach)), yb = Math.min(H - 1, Math.ceil(Math.max(ay, ay + dy) + reach)), xa = Math.max(0, Math.floor(Math.min(ax, ax + dx) - reach)), xb = Math.min(W - 1, Math.ceil(Math.max(ax, ax + dx) + reach));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) { const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)), d = Math.hypot(x - ax - t * dx, y - ay - t * dy), i = y * W + x, v = k * ss(half + 0.8, half * 0.35, d); if (v > vein[i]) vein[i] = v; const f = d / reach; if (f < far[i]) far[i] = f; }
  }
  const T = new Uint8ClampedArray(size * size); let tr = 1, C1 = 9, C2 = 9, id = 0; const par = K.kind === 'parallel', q0 = K.quilt ?? 0.5, ro = 0.74 - 0.42 * (K.gloss ?? 0.35);
  const vor = (x, y, s) => { const X = Math.floor(x), Y = Math.floor(y); let a = 9, b = 9; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const h = hash(X + i, Y + j, s), ex = X + i + h - x, ey = Y + j + hash(X + i, Y + j, s + 7) - y, d = ex * ex + ey * ey; if (d < a) { b = a; a = d; id = h; } else if (d < b) b = d; } C1 = Math.sqrt(a); C2 = Math.sqrt(b); };
  const leaf = (s, u, e) => { const i = Math.min(H - 1, Math.floor(s * H)) * W + Math.min(W - 1, Math.floor(u * W)), L = vein[i], far1 = far[i], t = u * 2 - 1, at = Math.abs(t), m = n3(s * 4, t * 2.4, 5, 61), m2 = n3(s * 13, t * 7, 5, 62), f = n3(s * 60, t * (par ? 90 : 34), 5, 63); let h = 0.45;
    rgb(e, 0.74, 0.8, 0.68); shade(e, 0.9 + 0.3 * (m - 0.5) + 0.14 * (m2 - 0.5) + 0.07 * (f - 0.5));
    if (par) { const x = (t + 1) * 26, d = Math.abs(x - Math.floor(x) - 0.5) * 2; h += 0.05 * d + 0.02 * (f - 0.5); shade(e, 0.95 + 0.07 * d); } else { vor(t * 17 + 40, s * 46, 64); const net = ss(0.13, 0.02, C2 - C1); h += q0 * 0.2 * ss(0, 1, far1) + 0.05 * ss(0, 0.5, C2 - C1); shade(e, 1 + 0.07 * (id - 0.5)); mixv(e, 0.92, 0.95, 0.74, 0.16 * net); h -= 0.025 * net; }
    shade(e, 0.9 + 0.13 * ss(0, 0.7, far1)); mixv(e, 1, 1, 0.86, L * 0.85); h -= 0.05 * L; const rib = ss(0.022, 0.006, at) * (1 - ss(0.9, 1, s)); if (K.kind !== 'proc') h += 0.1 * rib;
    shade(e, 1 - 0.14 * ss(0.9, 1, at)); mixv(e, 0.86, 0.7, 0.42, 0.28 * ss(0.95, 1, s + 0.03 * (m2 - 0.5))); vor(t * 9 + 70, s * 15, 65); mixv(e, 0.6, 0.5, 0.3, 0.45 * ss(0.11, 0.05, C1) * (id > 0.9 ? 1 : 0)); // the tip dries first; here and there a speck
    e.h = h; e.ro = ro + 0.12 * (f - 0.5) + 0.12 * L - 0.06 * ss(0.3, 0.8, far1); tr = 0.92 - 0.55 * L - 0.1 * (m2 - 0.5); };
  const stem = (s, u, e) => { const a = u * 6.2832, ca = Math.cos(a), sa = Math.sin(a), r = 0.5 + 0.5 * Math.cos(a * 9 + 0.8 * (n3(ca, s * 5, sa, 66) - 0.5)), f = n3(ca * 9, s * 12, sa * 9, 67), g = n3(ca * 26, s * 90, sa * 26, 68); rgb(e, 0.9, 0.92, 0.87); shade(e, 0.84 + 0.1 * r + 0.16 * (f - 0.5) + 0.1 * (g - 0.5)); e.h = 0.42 + 0.16 * r + 0.08 * (f - 0.5) + 0.05 * (g - 0.5); e.ro = 0.62; tr = 0.24; };
  const M = bake(size, size, (u, y, e) => { const v = 1 - y; tr = 0.25; const Q = u < 0.749 ? LCELL.leaf : v > 0.5 ? LCELL.stem : LCELL.plain, a = Math.max(0, Math.min(1, (u - Q[0]) / Q[2])), b = Math.max(0, Math.min(1, (v - Q[1]) / Q[3])); if (Q === LCELL.leaf) leaf(b, a, e); else if (Q === LCELL.stem) stem(b, (((u - Q[0]) / Q[2]) + 1) % 1, e); else { rgb(e, 0.94, 0.94, 0.94); e.h = 0.5; e.ro = 0.68; } T[Math.round(y * size) * size + Math.round(u * size)] = tr * 255; });
  const A = materialArrays(M, LEAF_DEPTH, { aoMix: 0 }), orm = new Uint8ClampedArray(size * size * 4); for (let i = 0; i < T.length; i++) { orm[i * 4] = 255 - (255 - A.ao[i * 4]) * 0.4; orm[i * 4 + 1] = A.roughness[i * 4]; orm[i * 4 + 2] = T[i]; orm[i * 4 + 3] = 255; } return { ...A, orm };
}
/** Lays a finished plant mesh onto its leaf sheet, with smooth normals from every surface's own curve. In place; → g. */
export function dressLeaves(g) {
  const n = g.position.length / 3, uv = new Float32Array(n * 2), lc = g.extra?.leafc?.[0], G = g.grids || [], put = (v, R, a, b) => { uv[v * 2] = R[0] + Math.max(0, Math.min(1, a)) * R[2]; uv[v * 2 + 1] = R[1] + Math.max(0, Math.min(1, b)) * R[3]; };
  for (let i = 0; i < n; i++) put(i, LCELL.plain, 0.5, 0.5);
  for (let q = 0; q < G.length; q += 5) { const { id, rows, cols } = smoothGrid(g, q); if (G[q + 4] === 3) for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) put(id[i * cols + j], LCELL.stem, j / (cols - 1), i / (rows - 1)); }
  if (lc) for (let i = 0; i < n; i++) if (lc[i * 2] >= 0) put(i, LCELL.leaf, lc[i * 2 + 1], lc[i * 2]);
  g.uv = uv; return g;
}
