// Procedural leaves (v19), after Modular Tree's leaf generator (GPL — re-implemented from the published methods, no
// code copied): the outline is a superformula (Gielis 2003) bent into a leaf — `m` folds, n1–n3 roundness, a pointed
// tip and an optional heart-shaped base — then the margin is cut: serrate (forward-leaning saw teeth), dentate
// (straight teeth), crenate (rounded scallops), doubly serrate, or lobed (deep rounded lobes). Veins are grown inside
// the outline by 2D space colonisation (Runions et al. 2005, "Modeling and visualization of leaf venation patterns"):
// auxin points scattered over the blade attract the vein tips; thickness follows the pipe model, so the midrib is
// thickest. `curl` is painted (the tip rolls toward the viewer: shading only, cards stay flat for the engine).
// Output is pure data in leaf space: base (petiole) at (0, 0), tip at (0, −1), width ≈ ±aspect/2. Cached per spec.
import { makeRng } from './rng.js';

export const LEAF_SHAPES = {
  ovate: { m: 2, n1: 2.2, n2: 2, n3: 2, aspect: 0.55, tip: 0.5, base: 0, margin: 'entire', veins: 0.6 },
  elliptic: { m: 2, n1: 2.6, n2: 2, n3: 2, aspect: 0.42, tip: 0.35, base: 0, margin: 'entire', veins: 0.6 },
  oak: { m: 2, n1: 2, n2: 2, n3: 2, aspect: 0.55, tip: 0.1, base: 0.1, margin: 'lobed', lobes: 9, lobeDepth: 0.42, veins: 0.7 },
  beech: { m: 2, n1: 2.4, n2: 2, n3: 2, aspect: 0.55, tip: 0.55, base: 0, margin: 'serrate', teeth: 14, toothDepth: 0.025, veins: 0.9 },
  birch: { m: 2, n1: 1.8, n2: 2, n3: 2, aspect: 0.7, tip: 0.85, base: 0, margin: 'doubly', teeth: 22, toothDepth: 0.05, veins: 0.75 },
  linden: { m: 2, n1: 1.7, n2: 2, n3: 2, aspect: 0.85, tip: 0.6, base: 0.45, margin: 'serrate', teeth: 30, toothDepth: 0.04, veins: 0.7 },
  aspen: { m: 2, n1: 1.6, n2: 2, n3: 2, aspect: 0.95, tip: 0.3, base: 0.05, margin: 'crenate', teeth: 18, toothDepth: 0.06, veins: 0.6 },
  poplar: { m: 2, n1: 1.4, n2: 1.6, n3: 2, aspect: 0.9, tip: 0.85, base: 0, margin: 'crenate', teeth: 26, toothDepth: 0.035, veins: 0.6 },
  cherry: { m: 2, n1: 2.4, n2: 2, n3: 2, aspect: 0.45, tip: 0.8, base: 0, margin: 'serrate', teeth: 34, toothDepth: 0.03, veins: 0.7 },
  chestnut: { m: 2, n1: 2.8, n2: 2, n3: 2, aspect: 0.3, tip: 0.8, base: 0, margin: 'serrate', teeth: 26, toothDepth: 0.07, veins: 1 },
  elm: { m: 2, n1: 2.1, n2: 2, n3: 2, aspect: 0.55, tip: 0.65, base: 0.15, margin: 'doubly', teeth: 30, toothDepth: 0.05, veins: 1 },
  holly: { m: 2, n1: 2.4, n2: 2, n3: 2, aspect: 0.55, tip: 0.6, base: 0, margin: 'spiny', teeth: 7, toothDepth: 0.09, veins: 0.4, curl: 0.3 },
  sassafras: { m: 3, n1: 1.6, n2: 2.4, n3: 2.4, aspect: 0.85, tip: 0.2, base: 0, margin: 'lobed', lobes: 3, lobeDepth: 0.55, veins: 0.6 },
  willow: { m: 2, n1: 3, n2: 2, n3: 2, aspect: 0.16, tip: 0.9, base: 0, margin: 'serrate', teeth: 40, toothDepth: 0.01, veins: 0.3 },
  tupelo: { m: 2, n1: 2.8, n2: 2, n3: 2, aspect: 0.5, tip: 0.35, base: 0, margin: 'entire', veins: 0.6, curl: 0.15 },
};

const superformula = (t, m, n1, n2, n3) => { const a = Math.abs(Math.cos((m * t) / 4)), b = Math.abs(Math.sin((m * t) / 4)); return Math.pow(Math.pow(a, n2) + Math.pow(b, n3), -1 / n1); };
// right halves of leaves whose shape a formula does not reach; a third number marks a notch and says how far out it
// moves as `lobeDepth` falls, so one drawing serves deep maples and shallow ivies
const HALVES = {
  maple: [[0, 0.1], [0.1, 0.045], [0.3, 0.05], [0.42, 0.02], [0.52, 0.1], [0.7, 0.13], [0.58, 0.2], [0.44, 0.25, 0.66], [0.66, 0.29], [0.9, 0.36], [0.85, 0.43], [1, 0.58], [0.8, 0.555], [0.72, 0.62], [0.56, 0.56], [0.23, 0.47, 0.62], [0.27, 0.62], [0.47, 0.72], [0.31, 0.765], [0.24, 0.87], [0.12, 0.885], [0, 1]],
  oak: [[0, 0], [0.16, 0.015], [0.3, 0.07], [0.44, 0.13], [0.5, 0.18], [0.42, 0.22], [0.26, 0.245, 0.6], [0.44, 0.28], [0.68, 0.34], [0.76, 0.4], [0.64, 0.445], [0.33, 0.465, 0.8], [0.6, 0.505], [0.93, 0.575], [1, 0.645], [0.84, 0.685], [0.42, 0.69, 0.85], [0.6, 0.735], [0.76, 0.8], [0.72, 0.86], [0.52, 0.875], [0.32, 0.87, 0.6], [0.36, 0.93], [0.26, 0.98], [0, 1]],
  ivy: [[0, 0.12], [0.14, 0.03], [0.36, 0], [0.62, 0.06], [0.8, 0.17], [0.72, 0.26], [0.62, 0.31, 0.76], [0.8, 0.4], [1, 0.52], [0.74, 0.57], [0.48, 0.6, 0.62], [0.36, 0.76], [0.18, 0.9], [0, 1]],
};
/** a heart-shaped blade slit from the margin in toward the midrib; the strips between the slits end round */
function slitHalf(S) {
  const n = Math.max(2, Math.round(S.cuts ?? 5)), dp = Math.min(0.88, S.lobeDepth || 0.55), lo = 0.2, hi = 0.86, out = [];
  // the heart itself: half-width (0…1) at f, and where the margin starts behind the stalk
  const w = (f) => Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, Math.max(0, f)), 0.62)), 0.72) * (1 - 0.12 * f);
  out.push([0, 0.13], [0.1, 0.05], [0.28, 0], [0.52, 0.015], [0.74, 0.07]);
  const step = (hi - lo) / n;
  for (let k = 0; k <= n; k++) {
    const a = k ? lo + step * (k - 1) + step * 0.6 : 0.12, b = k < n ? lo + step * k + step * 0.4 : 0.93; // this strip's stretch of margin
    for (const u of [0, 0.3, 0.7, 1]) { const f = a + (b - a) * u, end = (k && u === 0) || (k < n && u === 1); out.push([Math.min(1, w(f)) * (end ? 0.94 : 1), f]); }
    if (k < n) { const f = lo + step * (k + 0.5), W = Math.min(1, w(f)), x = W * (1 - dp * (0.78 + 0.22 * Math.sin(k * 2.3 + 1))), y = f - (W - x) * S.aspect * 0.5 * 0.5, g = step * 0.13; out.push([x + 0.05, y - g], [x, y], [x + 0.05, y + g]); } // slits run back toward the stalk, along the veins
  }
  out.push([0.1, 0.965], [0, 1]);
  return out;
}
const cache = new Map();
export function procLeaf(spec = LEAF_SHAPES.ovate, seed = 1) {
  const key = JSON.stringify(spec) + '|' + seed;
  if (cache.has(key)) return cache.get(key);
  const S = { m: 2, n1: 2, n2: 2, n3: 2, aspect: 0.55, tip: 0.5, base: 0, margin: 'entire', teeth: 16, toothDepth: 0.04, lobes: 0, lobeDepth: 0, veins: 0.6, curl: 0, ...spec };
  const rng = makeRng(seed * 7 + 1), N = 220, raw = [];
  // outline in polar form around the blade's centre; t = 0 at the tip, π at the base
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    let r = superformula(t, S.m, S.n1, S.n2, S.n3);
    const u = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) / Math.PI; // 0 tip … 1 base
    if (S.lobes > 0 && S.margin === 'lobed') { const ph = Math.abs(Math.cos((S.lobes * Math.PI * u) / 2 + 0.2)); r *= 1 - S.lobeDepth * (1 - ph) * Math.sin(Math.PI * Math.min(1, u * 1.15)); }
    raw.push([Math.sin(t) * r, -Math.cos(t) * r, u, t]);
  }
  // normalise: base at y = 0, tip at y = −1, width to aspect
  let mnY = Infinity, mxY = -Infinity, mxX = 0;
  for (const q of raw) { mnY = Math.min(mnY, q[1]); mxY = Math.max(mxY, q[1]); mxX = Math.max(mxX, Math.abs(q[0])); }
  const H = mxY - mnY;
  let pts = raw.map(([x, y, u, t]) => {
    let yy = (y - mxY) / H, xx = (x / mxX) * S.aspect * 0.5; // yy: 0 base … −1 tip
    const f = -yy; // 0 base … 1 tip
    xx *= 1 - S.tip * Math.pow(Math.max(0, f - 0.45) / 0.55, 1.3) * 0.85; // acuminate tip
    if (S.base > 0 && f < 0.3) yy -= S.base * 0.22 * Math.pow(Math.max(0, 1 - Math.abs(xx) / (S.aspect * 0.5)), 3); // heart notch: the middle of the base pulled up into the blade
    return [xx, yy, u, t];
  });
  // margin teeth along the arc length (not near the petiole)
  if (['serrate', 'dentate', 'crenate', 'doubly', 'spiny'].includes(S.margin)) {
    let L = 0; const acc = [0]; for (let i = 1; i <= pts.length; i++) { L += Math.hypot(pts[i % N][0] - pts[i - 1][0], pts[i % N][1] - pts[i - 1][1]); acc.push(L); }
    pts = pts.map((q, i) => {
      const s = (acc[i] / L) * S.teeth * 2 % 1, side = q[0] >= 0 ? 1 : -1, f = -q[1];
      let k;
      if (S.margin === 'serrate') k = side > 0 ? s : 1 - s; // saw teeth leaning to the tip
      else if (S.margin === 'dentate') k = 1 - Math.abs(2 * s - 1);
      else if (S.margin === 'crenate') k = Math.sin(Math.PI * s);
      else if (S.margin === 'doubly') { const s2 = (s * 3) % 1; k = 0.65 * (side > 0 ? s : 1 - s) + 0.35 * (side > 0 ? s2 : 1 - s2); }
      else k = Math.pow(1 - Math.abs(2 * s - 1), 3) * 1.2; // spiny: sharp points
      const amt = S.toothDepth * k * Math.min(1, f * 6) * Math.min(1, (1 - f) * 12);
      const n = Math.hypot(q[0], q[1] + 0.5) || 1;
      return [q[0] + (q[0] / n) * amt, q[1] + ((q[1] + 0.5) / n) * amt, q[2], q[3]];
    });
  }
  // v25 real cut leaves. Each is drawn as its right half, base to tip, [x, f, sinus?] with x in half-widths and f along the blade.
  const half = HALVES[S.form] ? HALVES[S.form].map(([x, f, sinus]) => (sinus ? [x + (sinus - x) * (1 - Math.min(1, S.lobeDepth || 0.6)) * 0.7, f] : [x, f])) : S.form === 'monstera' ? slitHalf(S) : null;
  if (half) { const hw = S.aspect * 0.5, R = half.map(([x, f]) => [x * hw, -f, 0, 0]); pts = [...R, ...R.slice(1, -1).reverse().filter((q) => q[0] > 1e-6).map(([x, y]) => [-x, y, 0, 0])]; }
  const outline = pts.map((q) => [q[0], q[1]]);
  // veins: space colonisation inside the outline
  const inside = (x, y) => { let c = false; for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) { const [xi, yi] = outline[i], [xj, yj] = outline[j]; if (((yi > y) !== (yj > y)) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const aux = [], nA = Math.round(60 + 220 * S.veins);
  for (let t = 0; aux.length < nA && t < nA * 20; t++) { const x = (rng() - 0.5) * S.aspect * 1.2, y = -rng(); if (inside(x, y)) aux.push([x, y]); }
  const nodes = [{ x: 0, y: 0.02, p: -1 }]; for (let i = 1; i <= 6; i++) nodes.push({ x: 0, y: -i * 0.1, p: i - 1 }); // midrib seed
  const step = 0.035, kill = 0.05, alive = aux.map(() => true);
  for (let it = 0; it < 60; it++) {
    const pull = new Map();
    aux.forEach((a, k) => { if (!alive[k]) return; let b = -1, bd = 0.35; nodes.forEach((n, i) => { const d = Math.hypot(a[0] - n.x, a[1] - n.y); if (d < bd) { bd = d; b = i; } }); if (b < 0) return; const v = pull.get(b) || [0, 0]; v[0] += (a[0] - nodes[b].x) / bd; v[1] += (a[1] - nodes[b].y) / bd; pull.set(b, v); });
    if (!pull.size) break;
    for (const [i, v] of pull) { const l = Math.hypot(v[0], v[1]) || 1; nodes.push({ x: nodes[i].x + (v[0] / l) * step, y: nodes[i].y + (v[1] / l) * step, p: i }); }
    aux.forEach((a, k) => { if (alive[k] && nodes.some((n) => Math.hypot(a[0] - n.x, a[1] - n.y) < kill)) alive[k] = false; });
  }
  // pipe-model widths (leaf count below each node)
  const w = new Float32Array(nodes.length).fill(1); for (let i = nodes.length - 1; i > 0; i--) w[nodes[i].p] += w[i];
  const veins = []; for (let i = 1; i < nodes.length; i++) { const n = nodes[i], q = nodes[n.p]; veins.push([q.x, q.y, n.x, n.y, Math.pow(w[i] / nodes.length, 0.45)]); }
  const out = { outline, veins, aspect: S.aspect, curl: S.curl };
  cache.set(key, out);
  return out;
}
