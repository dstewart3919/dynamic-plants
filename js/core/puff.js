// "Puffing": inflate scattered foliage into one soft, low-triangle mesh.
// Leaf-card centres are splatted as gaussian metaballs into a coarse voxel field, the iso-surface is
// extracted with Surface Nets, relaxed with Taubin smoothing, given a little lumpiness, then QEM-decimated
// to a triangle budget. Used as a far-LOD canopy, as filler behind sparse cards, or as a stylized canopy.
import { makeGrid, surfaceNets, taubin } from './voxel.js';
import { decimate } from './meshops.js';

const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t, h = (i, j, k) => hash3(xi + i, yi + j, zi + k);
  return L(L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v), L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v), w);
}

export function computeNormals(P, I) {
  const N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    for (const q of [a, b, c]) { N[q] += nx; N[q + 1] += ny; N[q + 2] += nz; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

/**
 * centers: Float32Array xyz of foliage points; radii: Float32Array per point (metres).
 * opts: H (plant height), size (blob scale), shrink (0 = full canopy, 1 = small inner filler),
 *       res (voxels along longest side), smooth, lump, targetTris, color (linear rgb), ao, normalBlend.
 */
export function puffFromPoints(centers, radii, o = {}) {
  const n = centers.length / 3;
  if (!n) return null;
  const size = o.size ?? 1, shrink = o.shrink ?? 0;
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  let rmax = 0;
  for (let i = 0; i < n; i++) { const r = radii[i] * size; rmax = Math.max(rmax, r); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], centers[i * 3 + k] - r); mx[k] = Math.max(mx[k], centers[i * 3 + k] + r); } }
  // blobs must merge into masses: never smaller than ~6% of the canopy extent
  const ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  const minR = ext * 0.065 * size;
  for (let k = 0; k < 3; k++) { mn[k] -= minR; mx[k] += minR; }
  const g = makeGrid(mn, mx, o.res ?? 28, 2);
  const [nx, ny, nz] = g.dims, { origin, h } = g, F = g.field;
  for (let i = 0; i < n; i++) {
    const s = Math.max(radii[i] * size * 0.6, minR * 0.6), inv = 1 / (2 * s * s), R = s * 3;
    const cx = centers[i * 3], cy = centers[i * 3 + 1], cz = centers[i * 3 + 2];
    const i0 = Math.max(0, Math.floor((cx - R - origin[0]) / h)), i1 = Math.min(nx - 1, Math.ceil((cx + R - origin[0]) / h));
    const j0 = Math.max(0, Math.floor((cy - R - origin[1]) / h)), j1 = Math.min(ny - 1, Math.ceil((cy + R - origin[1]) / h));
    const k0 = Math.max(0, Math.floor((cz - R - origin[2]) / h)), k1 = Math.min(nz - 1, Math.ceil((cz + R - origin[2]) / h));
    for (let k = k0; k <= k1; k++) { const dz = origin[2] + k * h - cz; for (let j = j0; j <= j1; j++) { const dy = origin[1] + j * h - cy; for (let ii = i0; ii <= i1; ii++) { const dx = origin[0] + ii * h - cx; F[ii + nx * (j + ny * k)] += Math.exp(-(dx * dx + dy * dy + dz * dz) * inv); } } }
  }
  const isoG = 0.55 + shrink * 1.4; // higher threshold -> smaller, inset blob
  for (let i = 0; i < F.length; i++) F[i] *= 0.5 / isoG;
  let m = dropSpecks(surfaceNets(g, 0.5));
  if (!m.index.length) return null;
  m.position = taubin(m.position, m.index, o.smooth ?? 2);
  // lumpiness: displace along normals with low-frequency noise (bumpy "cloud" silhouette)
  const lump = (o.lump ?? 0.15) * rmax;
  if (lump > 0) {
    const N = computeNormals(m.position, m.index), f = 1.6 / Math.max(0.05, rmax);
    for (let i = 0; i < m.position.length; i += 3) { const d = (vnoise(m.position[i] * f, m.position[i + 1] * f, m.position[i + 2] * f) - 0.4) * lump; m.position[i] += N[i] * d; m.position[i + 1] += N[i + 1] * d; m.position[i + 2] += N[i + 2] * d; }
  }
  const target = o.targetTris ?? 600;
  if (m.index.length / 3 > target) m = decimate(m.position, m.index, target);
  const P = m.position, I = m.index, nv = P.length / 3;
  // centre + extents for AO and soft "radial" normals
  const c = [0, 0, 0]; for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) c[k] += P[i * 3 + k] / nv;
  const e = [0, 1, 2].map((k) => { let a = 0; for (let i = 0; i < nv; i++) a = Math.max(a, Math.abs(P[i * 3 + k] - c[k])); return Math.max(0.05, a); });
  const N = computeNormals(P, I), nb = o.normalBlend ?? 0.35;
  const col = new Float32Array(nv * 3), wind = new Float32Array(nv * 4), base = o.color || [0.08, 0.2, 0.05], H = o.H || 1, ao = o.ao ?? 0.7;
  for (let i = 0; i < nv; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    let rx = (x - c[0]) / e[0], ry = (y - c[1]) / e[1], rz = (z - c[2]) / e[2]; const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    let qx = N[i * 3] * (1 - nb) + rx * nb, qy = N[i * 3 + 1] * (1 - nb) + ry * nb, qz = N[i * 3 + 2] * (1 - nb) + rz * nb; const ql = Math.hypot(qx, qy, qz) || 1;
    N[i * 3] = qx / ql; N[i * 3 + 1] = qy / ql; N[i * 3 + 2] = qz / ql;
    const up = 0.5 + 0.5 * N[i * 3 + 1]; // undersides darker
    const occ = 1 - ao * (1 - (0.45 + 0.55 * up));
    const vary = 0.85 + 0.3 * vnoise(x * 3.1, y * 3.1, z * 3.1);
    for (let k = 0; k < 3; k++) col[i * 3 + k] = Math.min(1, base[k] * occ * vary);
    const hh = Math.max(0, y) / H;
    wind[i * 4] = 0.8; wind[i * 4 + 1] = 0.55; wind[i * 4 + 2] = hash3(Math.round(x * 2), Math.round(y * 2), Math.round(z * 2)); wind[i * 4 + 3] = Math.min(1, hh * hh);
  }
  return { position: P, normal: N, color: col, wind, index: I };
}

// remove disconnected crumbs (< 3% of the largest piece)
function dropSpecks(m) {
  const nv = m.position.length / 3, par = new Int32Array(nv).map((_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < m.index.length; t += 3) { const a = find(m.index[t]), b = find(m.index[t + 1]), c = find(m.index[t + 2]); par[b] = a; par[find(c)] = a; }
  const cnt = new Map(); for (let t = 0; t < m.index.length; t += 3) { const r = find(m.index[t]); cnt.set(r, (cnt.get(r) || 0) + 1); }
  const maxC = Math.max(0, ...cnt.values()), keep = [];
  for (let t = 0; t < m.index.length; t += 3) if (cnt.get(find(m.index[t])) >= maxC * 0.03) keep.push(m.index[t], m.index[t + 1], m.index[t + 2]);
  return { position: m.position, index: Uint32Array.from(keep) };
}

/** Card centres + sizes from a leaf-card mesh (4 verts per quad). */
export function cardCenters(leaves) {
  const P = leaves.position, nq = P.length / 12, C = new Float32Array(nq * 3), R = new Float32Array(nq);
  for (let q = 0; q < nq; q++) {
    const o = q * 12;
    for (let k = 0; k < 3; k++) C[q * 3 + k] = (P[o + k] + P[o + 3 + k] + P[o + 6 + k] + P[o + 9 + k]) / 4;
    R[q] = Math.hypot(P[o + 9] - P[o], P[o + 10] - P[o + 1], P[o + 11] - P[o + 2]) * 0.5;
  }
  return { centers: C, radii: R };
}
