// Leaves of an atlas as solid geometry (v40): for broad leaves seen close, instead of see-through cards. No alpha test, no empty
// pixels, and the card can hide what is behind a leaf before shading it. No three.js, no DOM.
import { creased, shapeCards, traceCells } from './leaftrace.js';
import { area, cellOutlines } from './leafoutline.js';
import { leafOrders } from './crown.js';

/** What each atlas cell holds: [{ painted, cut }], shares of the cell that are leaf and that the trimmed cards cover. The rest of
 *  `cut` is shaded for nothing. alpha: W × W, rows from the top. */
export function cellReport(alpha, W) {
  const S = W / 2; return cellOutlines(alpha, W).map((P, c) => { const x0 = (c % 2) * S, y0 = (1 - (c >> 1)) * S; let n = 0; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (alpha[(y0 + y) * W + x0 + x] > 115) n++; return { painted: n / S / S, cut: P ? area(P) : 0 }; });
}
// the painted leaves, holes and all, cut along the folds of the trimmed card so that they lie where it does
function solidCells(alpha, W, tol) {
  const S = W / 2, n = Math.min(256, S), k = S / n, old = cellOutlines(alpha, W), cells = [0, 1, 2, 3].map((c) => { const x0 = (c % 2) * S, y0 = (1 - (c >> 1)) * S, M = new Uint8Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0, q = 0; for (let j = Math.floor((n - 1 - y) * k); j < (n - y) * k; j++) for (let i = Math.floor(x * k); i < (x + 1) * k; i++) { s += alpha[(y0 + j) * W + x0 + i]; q++; } M[y * n + x] = s / q; } return M; });
  return { old, cells: traceCells({ n, cells }, tol, { least: 0.0002 }) };
}
/** LOD0 cards (4 vertices each) as solid leaves, or null where that is no gain: needles, fine leaves and the thin leaflets of palms
 *  make triangles so narrow that the card shades more, not less. broad: least width of a leaf, as a share of the card's longer side; most:
 *  triangles in all. The result has solid: true (draw it without alpha test or discard) and cardOf: the card of every vertex. */
export function solidLeaves(g, alpha, W, { broad = 0.075, most = 125000, tol = 0.005 } = {}) {
  const n = g.position.length / 3; if (!g.uv || n % 4 || g.index.length !== (n / 4) * 6 || g.strandOf) return null; const { old, cells } = solidCells(alpha, W, tol); let A = 0, E = 0, t = 0; const G = g.position, side = (k) => { let s = 0; for (let c = 0; c < n; c += 4) s += Math.hypot(G[(c + k) * 3] - G[c * 3], G[(c + k) * 3 + 1] - G[c * 3 + 1], G[(c + k) * 3 + 2] - G[c * 3 + 2]); return s; }, sx = side(1), sy = side(2), m = Math.max(sx, sy) || 1, X = sx / m, Y = sy / m; // a card's shape: a palm leaflet fills its picture, but the card is long and thin
  for (const c of cells) { A += c.area * X * Y; t += c.T.length / 12; const edge = new Map(); for (let i = 0; i < c.T.length; i++) { const a = c.T[i], b = c.T[i % 3 === 2 ? i - 2 : i + 1], k = a < b ? a * 1e5 + b : b * 1e5 + a; edge.set(k, (edge.get(k) || 0) + 1); } for (const [k, q] of edge) if (q === 1) { const a = c.P[Math.floor(k / 1e5)], b = c.P[k % 1e5]; E += Math.hypot((a[0] - b[0]) * X, (a[1] - b[1]) * Y); } }
  if (!E || Math.min(X, Y) < 0.5 || (2 * A) / E < broad || (t * n) / 4 > most) return null;
  const { src, w, ...o } = shapeCards(g, cells.map((c, i) => creased(c, old[i])), { cup: old }), out = { ...g, ...o, solid: true, cardOf: Uint32Array.from(src, (v) => v / 4) }; if (g.leafOrder) out.leafOrder = leafOrders(out); return out; // eslint-disable-line no-unused-vars
}
