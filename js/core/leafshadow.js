// What the sun's shadow pass needs of a plant (v40): solid leaf shapes instead of see-through cards (no texture to read, no
// alpha test, no empty corners) and the coarse wood of LOD2. Draw it into the shadow map in place of the visible meshes.
import { coarseCells, shapeCards } from './leaftrace.js';

const memo = new WeakMap(); // one set of shapes per atlas and number of teeth
/** → { leaves: { position, index, wind, extra? }, bark: { same }, area: { leaves, cards } } or null without p.leafMask. */
export function shadowOf(leaves, p, wood) {
  const M = p.leafMask; if (!M?.grey || ['clumps', 'anime', 'puff'].includes(p.canopy)) return null; const n = leaves.index.length / 6, k = n > 4000 ? 3 : 4; if (!memo.has(M)) memo.set(M, {}); const S = (memo.get(M)[k] ??= coarseCells(M.grey, 30, k)); // thousands of needle sprays: fewer teeth each
  const only = ({ position, index, wind, extra, elem }) => ({ position, index, wind, ...(elem ? { elem } : {}), ...(extra?.pivA ? { extra: { pivA: extra.pivA, pivB: extra.pivB } } : {}) }), area = (g) => { let s = 0; const P = g.position, I = g.index; for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), v = [0, 1, 2].map((k) => P[c + k] - P[a + k]); s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return s; };
  const L = leaves.index.length ? only(shapeCards(leaves, S, { cup: leaves.strandOf ? null : M.outlines })) : null; return { leaves: L, bark: only(wood()), area: { leaves: L ? area(L) : 0, cards: area(leaves) } };
}
