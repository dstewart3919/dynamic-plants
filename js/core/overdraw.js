// Overdraw test (v40): a small software rasteriser that counts what a graphics card has to shade. Triangles are drawn in
// the order given, as the card would: a pixel of a leaf card costs a shaded fragment when it passes the depth test at that
// moment, also where the leaf picture turns out to be empty; only painted pixels then write depth. No three.js, no DOM.

/** Alpha mip chain from one byte per texel, row 0 at the top (v = 1). */
export function alphaMips(A, W) {
  const L = [{ A, W }]; while (L[L.length - 1].W > 4) { const p = L[L.length - 1], w = p.W >> 1, B = new Uint8Array(w * w); for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) B[y * w + x] = (p.A[2 * y * p.W + 2 * x] + p.A[2 * y * p.W + 2 * x + 1] + p.A[(2 * y + 1) * p.W + 2 * x] + p.A[(2 * y + 1) * p.W + 2 * x + 1] + 2) >> 2; L.push({ A: B, W: w }); }
  return L;
}
const sample = ({ A, W }, u, v) => { const x = u * W - 0.5, y = (1 - v) * W - 0.5, i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, c = (a) => (a < 0 ? 0 : a >= W ? W - 1 : a), i0 = c(i), i1 = c(i + 1), j0 = c(j) * W, j1 = c(j + 1) * W; return (A[j0 + i0] * (1 - f) + A[j0 + i1] * f) * (1 - g) + (A[j1 + i0] * (1 - f) + A[j1 + i1] * f) * g; };

/** A pinhole camera: eye → at, vertical field of view in radians, size × size pixels. */
export function viewFrom(eye, at, fov, size) {
  const n = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); }, x = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const f = n(at.map((q, k) => q - eye[k])), r = n(x(f, Math.abs(f[1]) > 0.999 ? [1, 0, 0] : [0, 1, 0])), u = x(r, f); return { eye, f, r, u, k: size / 2 / Math.tan(fov / 2), size };
}
/** Draw into T = target(view). leaf: null for solid things (they only lay down depth), else { uv, mips, test, solid }.
 *  Adds to T.shaded (leaf fragments), T.leaf / T.solid (coverage masks), T.top (what is seen: 1 leaf, 2 wood),
 *  T.blocks (the same work counted as a card does it: in blocks of 2 × 2 pixels per triangle, so that small triangles cost what they cost). depthOnly: counts nothing and marks nothing. */
export const target = (V) => ({ V, Z: new Float32Array(V.size * V.size), leaf: new Uint8Array(V.size * V.size), solid: new Uint8Array(V.size * V.size), layers: new Uint8Array(V.size * V.size), top: new Uint8Array(V.size * V.size), shaded: 0, blocks: 0, tag: new Int32Array(V.size * V.size), tri: 0 });
export function draw(T, P, I, leaf = null, depthOnly = false) {
  const { V, Z } = T, S = V.size, n = P.length / 3, X = new Float32Array(n), Y = new Float32Array(n), Q = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = P[i * 3] - V.eye[0], b = P[i * 3 + 1] - V.eye[1], c = P[i * 3 + 2] - V.eye[2], w = a * V.f[0] + b * V.f[1] + c * V.f[2]; Q[i] = w > 0.01 ? 1 / w : 0; X[i] = S / 2 + (a * V.r[0] + b * V.r[1] + c * V.r[2]) * V.k * Q[i]; Y[i] = S / 2 - (a * V.u[0] + b * V.u[1] + c * V.u[2]) * V.k * Q[i]; }
  for (let t = 0; t < I.length; t += 3) {
    T.tri++; let a = I[t], b = I[t + 1]; const c = I[t + 2]; if (!Q[a] || !Q[b] || !Q[c]) continue; let D = (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]); if (Math.abs(D) < 1e-9) continue; if (D < 0) { const q = a; a = b; b = q; D = -D; }
    const x0 = Math.max(0, Math.ceil(Math.min(X[a], X[b], X[c]) - 0.5)), x1 = Math.min(S - 1, Math.floor(Math.max(X[a], X[b], X[c]) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(Y[a], Y[b], Y[c]) - 0.5)), y1 = Math.min(S - 1, Math.floor(Math.max(Y[a], Y[b], Y[c]) - 0.5)); let m = null, U = null;
    if (leaf && !leaf.solid) { U = leaf.uv; const du = (U[b * 2] - U[a * 2]) * (U[c * 2 + 1] - U[a * 2 + 1]) - (U[b * 2 + 1] - U[a * 2 + 1]) * (U[c * 2] - U[a * 2]), tx = Math.sqrt(Math.abs(du) / D) * leaf.mips[0].W; m = leaf.mips[Math.max(0, Math.min(leaf.mips.length - 1, Math.round(Math.log2(Math.max(tx, 1e-6)))))]; }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5, wa = (X[b] - px) * (Y[c] - py) - (Y[b] - py) * (X[c] - px), wb = (X[c] - px) * (Y[a] - py) - (Y[c] - py) * (X[a] - px), wc = D - wa - wb; if (wa < 0 || wb < 0 || wc < 0) continue;
      const q = (wa * Q[a] + wb * Q[b] + wc * Q[c]) / D, i = y * S + x, on = q > Z[i]; let hit = true;
      if (m) { const k = 1 / (q * D), ia = wa * Q[a] * k, ib = wb * Q[b] * k, ic = wc * Q[c] * k; if (on || !T.leaf[i]) hit = sample(m, ia * U[a * 2] + ib * U[b * 2] + ic * U[c * 2], ia * U[a * 2 + 1] + ib * U[b * 2 + 1] + ic * U[c * 2 + 1]) > leaf.test * 255; else hit = false; }
      if (leaf) { if (on && !depthOnly) { T.shaded++; const h = (y >> 1) * S + (x >> 1); if (T.tag[h] !== T.tri) { T.tag[h] = T.tri; T.blocks += 4; } if (T.layers[i] < 255) T.layers[i]++; } if (hit && !depthOnly) T.leaf[i] = 1; } else if (!depthOnly) T.solid[i] = 1;
      if (on && hit) { Z[i] = q; T.top[i] = leaf ? 1 : 2; }
    }
  }
  return T;
}
