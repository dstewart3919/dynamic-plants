// Limbs that hang under their own weight (v34): each piece of wood bends by the load it carries × how far out that load sits
// ÷ how stiff it is (r⁴), and everything beyond turns with it. Done once on the growth graph, so nothing runs per frame.
import { v3 } from './rng.js';

const qMul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qRot = (q, v) => { const u = [q[0], q[1], q[2]], t = v3.mul(v3.cross(u, v), 2); return v3.add(v3.add(v, v3.mul(t, q[3])), v3.cross(u, t)); };
/** nodes: { pos, parent, children, leaf? }, parents first; r: radius per node; amount 0–1+. Moves nodes in place. */
export function sagLimbs(nodes, r, amount) {
  const n = nodes.length; if (!(amount > 0) || n < 3) return nodes; const m = new Float64Array(n), c = Array.from({ length: n }, () => [0, 0, 0]), rootR = Math.max(r[0], r[Math.min(1, n - 1)]);
  for (let i = n - 1; i > 0; i--) { // weight beyond each node and where it balances
    const a = nodes[i], b = nodes[a.parent], L = v3.dist(a.pos, b.pos), w = 2800 * r[i] * r[i] * L + (a.leaf || !a.children.length ? 0.05 : 0), mid = v3.lerp(a.pos, b.pos, 0.5); m[i] += w; for (let k = 0; k < 3; k++) c[i][k] += mid[k] * w; if (a.parent > 0) { m[a.parent] += m[i]; for (let k = 0; k < 3; k++) c[a.parent][k] += c[i][k]; }
  }
  const Q = new Array(n), old = nodes.map((q) => q.pos.slice()), turned = new Float32Array(n); Q[0] = [0, 0, 0, 1];
  for (let i = 1; i < n; i++) {
    const p = nodes[i].parent, d = v3.sub(old[i], old[p]); Q[i] = Q[p]; turned[i] = turned[p];
    if (r[i] < rootR * 0.55 && p > 0) {
      const arm = v3.sub(v3.mul(c[i], 1 / Math.max(1e-9, m[i])), old[p]), now = qRot(Q[p], arm), h = Math.hypot(now[0], now[2]);
      if (h > 0.01) { const bend = (m[i] * 9.81 * h) / (8e9 * 0.785 * Math.max(r[i], 0.003) ** 4), a = Math.min(0.11, bend * v3.len(d) * 9 * amount, Math.max(0, 0.62 * Math.min(1.5, amount + 0.3) - turned[p])); if (a > 1e-4) { const ax = [now[2] / h, 0, -now[0] / h], s = Math.sin(a / 2); Q[i] = qMul([ax[0] * s, 0, ax[2] * s, Math.cos(a / 2)], Q[p]); turned[i] += a; } }
    }
    const q = v3.add(nodes[p].pos, qRot(Q[i], d)); if (old[i][1] > 0.15) q[1] = Math.max(0.15, q[1]); else q[1] = old[i][1]; nodes[i].pos = q;
  }
  return nodes;
}
