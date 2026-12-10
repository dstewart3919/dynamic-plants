// Voxel helpers for the puffed canopy: a padded scalar grid, Surface Nets (quad-dominant iso-surface) and Taubin smoothing.

export function makeGrid(min, max, res, pad = 2) {
  const ext = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
  const h = ext / res;
  const origin = [min[0] - pad * h, min[1] - pad * h, min[2] - pad * h];
  const dims = [0, 1, 2].map((k) => Math.max(2, Math.ceil((max[k] - min[k]) / h) + 2 * pad + 1));
  return { origin, h, dims, field: new Float32Array(dims[0] * dims[1] * dims[2]) };
}

// Surface Nets: one vertex per surface cell, one quad per sign-changing grid edge.
export function surfaceNets(g, iso = 0.5) {
  const [nx, ny, nz] = g.dims, f = g.field, { origin, h } = g;
  const id = (i, j, k) => i + nx * (j + ny * k);
  const cellV = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const corners = []; for (let c = 0; c < 8; c++) corners.push([c & 1, (c >> 1) & 1, (c >> 2) & 1]);
  const edges = []; for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) { const d = (a ^ b); if (d === 1 || d === 2 || d === 4) edges.push([a, b]); }
  const val = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { const [x, y, z] = corners[c]; val[c] = f[id(i + x, j + y, k + z)]; if (val[c] > iso) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      const ia = (mask >> a) & 1, ib = (mask >> b) & 1; if (ia === ib) continue;
      const t = (iso - val[a]) / (val[b] - val[a]);
      sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t; sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t; sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t; n++;
    }
    cellV[id(i, j, k)] = pos.length / 3;
    pos.push(origin[0] + (i + sx / n) * h, origin[1] + (j + sy / n) * h, origin[2] + (k + sz / n) * h);
  }
  const idx = [];
  const P = pos;
  const quad = (a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const dac = (P[a * 3] - P[c * 3]) ** 2 + (P[a * 3 + 1] - P[c * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[c * 3 + 2]) ** 2;
    const dbd = (P[b * 3] - P[d * 3]) ** 2 + (P[b * 3 + 1] - P[d * 3 + 1]) ** 2 + (P[b * 3 + 2] - P[d * 3 + 2]) ** 2;
    if (dac <= dbd) idx.push(a, b, c, a, c, d); else idx.push(a, b, d, b, c, d);
  };
  const D = [1, nx, nx * ny];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = id(i, j, k), ijk = [i, j, k];
    const inP = f[p] > iso;
    for (let a = 0; a < 3; a++) {
      if (ijk[a] >= g.dims[a] - 1) continue;
      const inQ = f[p + D[a]] > iso; if (inP === inQ) continue;
      const b = (a + 1) % 3, c = (a + 2) % 3;
      if (ijk[b] < 1 || ijk[c] < 1) continue;
      const c0 = cellV[p - D[b] - D[c]], c1 = cellV[p - D[c]], c2 = cellV[p], c3 = cellV[p - D[b]];
      if (inP) quad(c0, c1, c2, c3); else quad(c0, c3, c2, c1);
    }
  }
  return { position: new Float32Array(pos), index: new Uint32Array(idx) };
}

// Taubin smoothing (shrink-free). pinned: optional Uint8Array of vertices to keep fixed
export function taubin(position, index, iters = 4, lambda = 0.5, mu = -0.53) {
  const n = position.length / 3; const adj = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < index.length; t += 3) for (let e = 0; e < 3; e++) { const a = index[t + e], b = index[t + (e + 1) % 3]; adj[a].add(b); adj[b].add(a); }
  const A = adj.map((s) => Int32Array.from(s));
  let p = Float32Array.from(position), q = new Float32Array(p.length);
  for (let it = 0; it < iters * 2; it++) {
    const w = it % 2 === 0 ? lambda : mu;
    for (let v = 0; v < n; v++) {
      const nb = A[v]; if (!nb.length) { q[v * 3] = p[v * 3]; q[v * 3 + 1] = p[v * 3 + 1]; q[v * 3 + 2] = p[v * 3 + 2]; continue; }
      let x = 0, y = 0, z = 0; for (const u of nb) { x += p[u * 3]; y += p[u * 3 + 1]; z += p[u * 3 + 2]; }
      const m = nb.length;
      q[v * 3] = p[v * 3] + w * (x / m - p[v * 3]); q[v * 3 + 1] = p[v * 3 + 1] + w * (y / m - p[v * 3 + 1]); q[v * 3 + 2] = p[v * 3 + 2] + w * (z / m - p[v * 3 + 2]);
    }
    [p, q] = [q, p];
  }
  return p;
}

/**
 * Field straight from 2.5D maps (image-to-3D). Sizes in metres; uv in 0..1 (v up).
 * front(u,v)/back(u,v) return z in metres; mask(u,v) 0..1.
 */

