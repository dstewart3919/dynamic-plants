// The outlines the leaf cards are cut to (v24; moved here from the app in v40 so that a worker can have them). No three.js, no DOM.
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
export const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; };
function hullOf(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (L) => { const h = []; for (const p of L) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(pts), ...half([...pts].reverse())];
}
// drop edges one at a time (its neighbours are run on until they meet), cheapest first, never leaving the cell
function reduceTo(P, k, S) {
  P = P.slice();
  while (P.length > k) {
    let best = null; const n = P.length;
    for (let i = 0; i < n; i++) {
      const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n], d = P[(i + 2) % n], rx = b[0] - a[0], ry = b[1] - a[1], sx = c[0] - d[0], sy = c[1] - d[1], den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((d[0] - b[0]) * sy - (d[1] - b[1]) * sx) / den, u = ((d[0] - b[0]) * ry - (d[1] - b[1]) * rx) / den; if (t < 0 || u < 1) continue;
      const q = [b[0] + rx * t, b[1] + ry * t]; if (q[0] < 0 || q[1] < 0 || q[0] > S || q[1] > S) continue;
      const add = Math.abs(cross(b, c, q)) / 2; if (!best || add < best.add) best = { add, i, q };
    }
    if (!best) return null;
    P[best.i] = best.q; P.splice((best.i + 1) % P.length, 1);
  }
  return P;
}
/** The convex outline cards are cut to (v24): per cell (column + 2 × row counted from the bottom, as the cards number them) a polygon
 *  of 4–6 corners in 0..1 of the cell. alpha: W × W, rows from the top. */
export function cellOutlines(alpha, W) {
  const S = W / 2, step = Math.max(1, Math.round(S / 256)), pad = Math.max(2, S * 0.012), out = [];
  for (let c = 0; c < 4; c++) {
    const x0 = (c % 2) * S, y0 = (1 - Math.floor(c / 2)) * S, pts = [];
    for (let y = 0; y < S; y += step) {
      let lo = -1, hi = -1; for (let x = 0; x < S; x++) if (alpha[(y0 + y) * W + x0 + x] > 40) { if (lo < 0) lo = x; hi = x; }
      if (lo >= 0) for (const [px, py] of [[lo - pad, y - pad], [lo - pad, y + pad], [hi + pad, y - pad], [hi + pad, y + pad]]) pts.push([Math.max(0, Math.min(S, px)), Math.max(0, Math.min(S, S - py))]);
    }
    if (pts.length < 3) { out.push(null); continue; }
    const H = hullOf(pts), xs = H.map((p) => p[0]), ys = H.map((p) => p[1]), a = Math.min(...xs), b = Math.max(...xs), lo = Math.min(...ys), hi = Math.max(...ys);
    let best = [[a, lo], [b, lo], [b, hi], [a, hi]], cost = area(best) / (S * S);
    for (const k of [4, 5, 6]) { const P = H.length > k ? reduceTo(H, k, S) : H; if (!P) continue; const q = area(P) / (S * S) + 0.035 * (P.length - 4); if (q < cost) { cost = q; best = P; } } // an extra corner has to earn its triangle
    out.push(best.map(([x, y]) => [x / S, y / S]));
  }
  return out;
}
/** How far off its plane each point of a trimmed card lies: trimCards lifts the corners (cup) and bends the tip, and everything between
 *  follows. → (s, t) in the card → [share of its width, share of its
 *  height, weight of each of the card's four corners] (cards of a palm are twisted: what lies between follows the corners too) */
export function liftOf(poly, u0, v0, du, dv, cu, cv, cup = 0.1) {
  const Q = poly && Math.abs(du) > 0.3 && Math.abs(dv) > 0.3 ? poly.map(([x, y]) => [Math.max(0, Math.min(1, ((cu + x) / 2 - u0) / du)), Math.max(0, Math.min(1, ((cv + y) / 2 - v0) / dv))]) : [[0, 0], [1, 0], [1, 1], [0, 1]], A = Q.map(([s, t]) => [cup * (2 * s - 1) ** 2, cup * t * t, (1 - s) * (1 - t), s * (1 - t), (1 - s) * t, s * t]);
  return (s, t) => { let best = -1e9, r = A[0]; for (let k = 1; k + 1 < Q.length; k++) { const [a, b, c] = [Q[0], Q[k], Q[k + 1]], d = cross(a, b, c); if (Math.abs(d) < 1e-9) continue; const p = [s, t], y = cross(a, p, c) / d, z = cross(a, b, p) / d, x = 1 - y - z, m = Math.min(x, y, z); if (m > best) { best = m; r = A[0].map((_, e) => A[0][e] * x + A[k][e] * y + A[k + 1][e] * z); } } return r; };
}
