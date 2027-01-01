// Mip levels for a leaf atlas that keep their cover (v40). Averaging thins alpha out: a small level passes the alpha test in fewer
// places, so a crown grows bald with distance. Here each level's alpha is scaled, cell by cell, until at least as much of the cell passes as
// in the full picture (Castaño's method). Colours are averaged by alpha, so no background bleeds in. No three.js, no DOM.

const at = (A, n, x, y) => A[Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))];
// share of an n × n cell that passes the test, sampled as the card does (bilinear), 4 × 4 per texel in the small levels
function cover(A, n, s, cut) {
  const q = n <= 32 ? 4 : n <= 128 ? 2 : 1; let c = 0; for (let y = 0; y < n * q; y++) for (let x = 0; x < n * q; x++) { const u = (x + 0.5) / q - 0.5, v = (y + 0.5) / q - 0.5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, a = (k, l) => Math.min(255, at(A, n, k, l) * s); if ((a(i, j) * (1 - f) + a(i + 1, j) * f) * (1 - g) + (a(i, j + 1) * (1 - f) + a(i + 1, j + 1) * f) * g > cut) c++; } return c / (n * q) ** 2;
}
/** rgba: W × W × 4 bytes (W a power of two), a 2 × 2 atlas. test: the material's alpha test, 0..1. grid: cells a side (1 for a single
 *  picture). → [{ data, width, height }], full size first. cover: share that passes, per level and cell. */
export function coverageMips(rgba, W, { test = 0.45, grid = 2 } = {}) {
  const cut = test * 255, out = [{ data: rgba, width: W, height: W }]; let F = new Float32Array(W * W * 4); for (let i = 0; i < W * W; i++) { const a = rgba[i * 4 + 3] / 255 + 1e-4; for (let k = 0; k < 3; k++) F[i * 4 + k] = rgba[i * 4 + k] * a; F[i * 4 + 3] = a; }
  const cellOf = (G, w, c) => { const n = w / grid, x0 = (c % grid) * n, y0 = Math.floor(c / grid) * n, A = new Float32Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) A[y * n + x] = (G[((y0 + y) * w + x0 + x) * 4 + 3] - 1e-4) * 255; return A; }, want = Array.from({ length: grid * grid }, (_, c) => cover(cellOf(F, W, c), W / grid, 1, cut)); out[0].cover = want;
  for (let w = W >> 1; w >= 1; w >>= 1) {
    const G = new Float32Array(w * w * 4), p = w * 2; for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) G[(y * w + x) * 4 + k] = (F[(2 * y * p + 2 * x) * 4 + k] + F[(2 * y * p + 2 * x + 1) * 4 + k] + F[((2 * y + 1) * p + 2 * x) * 4 + k] + F[((2 * y + 1) * p + 2 * x + 1) * 4 + k]) / 4; F = G;
    const D = new Uint8Array(w * w * 4), S = new Float32Array(w * w).fill(1), got = []; if (w >= grid * 2) for (let c = 0; c < grid * grid; c++) { const n = w / grid, A = cellOf(F, w, c); let lo = 0.25, hi = 8; for (let t = 0; t < 14; t++) { const m = (lo + hi) / 2; if (cover(A, n, m, cut) < want[c]) lo = m; else hi = m; } const a = cover(A, n, lo, cut), b = cover(A, n, hi, cut), s = want[c] === 0 ? 1 : Math.max(1, want[c] - a < b - want[c] ? lo : hi); got.push(cover(A, n, s, cut)); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) S[(Math.floor(c / grid) * n + y) * w + (c % grid) * n + x] = s; }
    for (let i = 0; i < w * w; i++) { for (let k = 0; k < 3; k++) D[i * 4 + k] = Math.round(F[i * 4 + k] / F[i * 4 + 3]); D[i * 4 + 3] = Math.round(Math.min(255, (F[i * 4 + 3] - 1e-4) * 255 * S[i])); } out.push({ data: D, width: w, height: w, cover: got });
  } return out;
}
