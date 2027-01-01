// Palms: curved ringed trunk + a crown of fronds (rachis + paired leaflet cards), optional fruit cluster.
// Output matches meshTree(): { bark, leaves (cardStride 4), height, crownCenter, stats }.
import { leafOrders } from './crown.js';
import { shadowOf } from './leafshadow.js';
import { packMesh } from './packverts.js';
import { makeRng, v3, Buf } from './rng.js';
import { MeshB } from './mesh.js';
import { bunch } from './produce.js';

const newOut = () => ({ pos: new Buf(), nrm: new Buf(), uv: new Buf(), wind: new Buf(), col: new Buf(), idx: new Buf(Uint32Array), n: 0 });
function vtx(o, p, n, u, v, w, c) { o.pos.push(p[0], p[1], p[2]); o.nrm.push(n[0], n[1], n[2]); o.uv.push(u, v); o.wind.push(w[0], w[1], w[2], 0); o.col.push(c[0], c[1], c[2]); return o.n++; }
function done(o, H) {
  const P = o.pos.out(), W = o.wind.out();
  for (let i = 0; i < o.n; i++) { const h = Math.max(0, P[i * 3 + 1]) / H; W[i * 4 + 3] = Math.min(1, h * h); }
  return { position: P, normal: o.nrm.out(), uv: o.uv.out(), wind: W, color: o.col.out(), index: o.idx.out() };
}
function tubeOut(o, pts, rads, segs, uRep, texW, wFn, cFn) {
  const n = pts.length;
  const T = pts.map((_, i) => v3.norm(v3.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let N = v3.perp(T[0]), vAcc = 0; const rows = [];
  for (let i = 0; i < n; i++) {
    if (i) { const ax = v3.cross(T[i - 1], T[i]), l = v3.len(ax); if (l > 1e-6) N = v3.rot(N, v3.mul(ax, 1 / l), Math.atan2(l, v3.dot(T[i - 1], T[i]))); N = v3.norm(v3.sub(N, v3.mul(T[i], v3.dot(N, T[i])))); vAcc += v3.dist(pts[i], pts[i - 1]); }
    const B = v3.cross(T[i], N), row = [];
    for (let j = 0; j <= segs; j++) { const a = (j / segs) * Math.PI * 2, d = v3.add(v3.mul(N, Math.cos(a)), v3.mul(B, Math.sin(a))); row.push(vtx(o, v3.add(pts[i], v3.mul(d, rads[i])), d, (j / segs) * uRep, vAcc / texW, wFn(i / (n - 1)), cFn(i / (n - 1)))); }
    rows.push(row);
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < segs; j++) { const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j], d = rows[i + 1][j + 1]; o.idx.push(a, b, c, b, d, c); }
}

export function generatePalm(p, lod = 0) {
  const rng = makeRng(p.seed);
  const H = p.trunkHeight, bark = newOut(), leaves = newOut();
  // trunk: lean curve + ring bulges
  const nRows = lod >= 2 ? 8 : lod ? 14 : 26, segs = lod >= 2 ? 6 : lod ? 8 : 12;
  const az = rng() * Math.PI * 2, lean = p.lean ?? 0.25, pts = [], rads = [];
  for (let i = 0; i <= nRows; i++) {
    const t = i / nRows;
    pts.push([Math.cos(az) * lean * H * t * t + Math.sin(t * 5 + az) * (p.gnarl || 0) * 0.1 * H * t, H * t, Math.sin(az) * lean * H * t * t]);
    const ring = 1 + (p.ringBulge ?? 0.06) * Math.pow(Math.abs(Math.sin(t * (p.rings ?? 30) * Math.PI)), 6);
    rads.push((p.trunkRadius ?? 0.16) * (1 - (1 - (p.topRatio ?? 0.65)) * t) * (1 + (p.flare ?? 0.5) * Math.pow(Math.max(0, 1 - t * 8), 2)) * ring);
  }
  tubeOut(bark, pts, rads, segs, 2, p.barkTexWorld || 0.6, () => [0, 0, 0], (t) => { const a = 0.62 + 0.38 * Math.min(1, t * 4); return [a, a, a]; });
  const top = pts[nRows], up = v3.norm(v3.sub(pts[nRows], pts[nRows - 1]));
  // crown
  const fronds = Math.max(3, Math.round(p.fronds ?? 16)), GOLD = 2.39996;
  const perSide = Math.max(3, Math.round((p.leaflets ?? 22) * ([1, 0.6, 0.35, 0.25][lod] ?? 0.25)));
  const cc = v3.add(top, [0, -0.15 * (p.frondLen ?? 2.5), 0]);
  let cards = 0;
  for (let f = 0; f < fronds; f++) {
    const age = f / Math.max(1, fronds - 1); // 0 young (upright) .. 1 old (drooping)
    const a = f * GOLD + rng.signed() * 0.2;
    const el = ((1 - age) * (p.elevTop ?? 65) + age * (p.elevLow ?? -15)) * Math.PI / 180;
    const d0 = v3.norm(v3.add([Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)], v3.mul(up, 0.15)));
    const L = (p.frondLen ?? 2.5) * rng.range(0.85, 1.1) * (1 - 0.25 * (1 - age));
    const droop = (p.frondDroop ?? 0.6) * (0.6 + 0.6 * age);
    const ph = rng(), spine = [], ns = lod >= 2 ? 4 : 8;
    for (let i = 0; i <= ns; i++) { const s = i / ns; spine.push(v3.add(v3.add(top, v3.mul(d0, L * s)), [0, -droop * L * s * s, 0])); }
    const rr = spine.map((_, i) => (p.rachis ?? 0.025) * (1 - 0.8 * i / ns));
    tubeOut(bark, spine, rr, lod >= 2 ? 3 : 4, 1, 0.5, (s) => [0.66, s, ph], () => [0.55, 0.6, 0.4]);
    const shade = 0.7 + 0.3 * (1 - age);
    for (let j = 1; j <= perSide; j++) {
      const s = 0.06 + 0.92 * (j / perSide), fi = s * ns, i0 = Math.min(ns - 1, Math.floor(fi));
      const P0 = v3.lerp(spine[i0], spine[i0 + 1], fi - i0), tau = v3.norm(v3.sub(spine[i0 + 1], spine[i0]));
      let side = v3.cross(tau, [0, 1, 0]); if (v3.len(side) < 1e-3) side = v3.perp(tau); side = v3.norm(side);
      const ll = (p.leafletLen ?? 0.7) * Math.pow(Math.sin(Math.PI * Math.min(0.98, s * 0.95 + 0.04)), 0.6) * rng.range(0.9, 1.1);
      for (const sg of [-1, 1]) {
        const fwd = ((p.leafletAngle ?? 40) * Math.PI) / 180;
        const dirL = v3.norm(v3.add(v3.add(v3.mul(side, sg * Math.cos(fwd)), v3.mul(tau, Math.sin(fwd))), [0, -(p.leafletDroop ?? 0.45) * (0.4 + s), 0]));
        let wdir = v3.sub(tau, v3.mul(dirL, v3.dot(tau, dirL))); wdir = v3.len(wdir) < 1e-3 ? v3.perp(dirL) : v3.norm(wdir);
        wdir = v3.norm(v3.rot(wdir, dirL, sg * (p.fold ?? 0.35)));
        const w = ll * (p.leafletAspect ?? 0.16), nrm = v3.norm(v3.add(v3.cross(dirL, wdir), [0, 0.8, 0]));
        const variant = Math.floor(rng() * 4), cu = (variant % 2) * 0.5, cv = Math.floor(variant / 2) * 0.5;
        const tint = Math.min(1, rng.range(0.88, 1.08) * shade), col = [tint, tint, tint * 0.95]; // COLOR_0 must stay in 0..1
        const base = leaves.n;
        for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const q = v3.add(v3.add(P0, v3.mul(wdir, (u - 0.5) * w * (v ? 0.4 : 1))), v3.mul(dirL, v * ll));
          vtx(leaves, q, nrm, cu + 0.008 + u * 0.484, cv + 0.008 + v * 0.484, [1, Math.min(1, s * 1.1), ph], col);
        }
        leaves.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
        cards++;
      }
    }
  }
  // v37 fruit: bunches hanging from the crown on their own stalks, each nut a real one (core/produce.js)
  const nf = Math.round((p.fruit ?? 0) * (p.fruitType === 'Date' ? [1, 0.25, 0, 0][lod] : lod >= 2 ? 0.6 : 1)), hang = [], FM = new MeshB(), type = p.fruitType || 'Coconut (green)', dates = type === 'Date', L = (p.fruitSize ?? 0.08) * (dates ? 1 : 2.6), nb = Math.max(1, Math.round(dates ? nf / 45 : nf / 5)), r2 = makeRng(p.seed * 7 + 3);
  if (nf) for (let k = 0; k < nb; k++) { const a = k * GOLD + 0.6, out = v3.norm([Math.cos(a), 0.15, Math.sin(a)]), at = v3.add(top, v3.add(v3.mul(out, (p.trunkRadius ?? 0.16) * (p.topRatio ?? 0.65) * 0.7), [0, 0.02 - 0.05 * (k % 2), 0])), ripeB = r2() < (p.fruitRipe ?? 0.35), B = bunch(dates ? 'strands' : 'palm', type, Math.max(1, Math.round(nf / nb)), at, L, p.seed * 13 + k, out); B.draw(FM, Math.min(1, lod) || (dates ? 1 : 0), { g: 0.35, ph: 0 }); for (const it of B.items) hang.push({ ...it, type: ripeB && p.fruitRipeType ? p.fruitRipeType : type, ripe: dates ? r2() < 0.8 : true, g: 0.35, ph: 0 }); }
  const fruit = nf ? FM.finish() : null; if (fruit) for (let i = 0; i < fruit.position.length / 3; i++) fruit.wind[i * 4 + 3] = Math.min(1, (Math.max(0, fruit.position[i * 3 + 1]) / (H * 1.15)) ** 2);
  const b = done(bark, H * 1.15), l = done(leaves, H * 1.15);
  l.cardStride = 4; if (p.leafOrder) l.leafOrder = leafOrders(l); // v40
  return { ...(p.packed ? { packed: { bark: packMesh(b), leaves: packMesh(l) } } : {}), ...(p.shadowMesh ? { shadow: shadowOf(l, p, () => b) } : {}), hang, fruit, bark: b, leaves: l, height: H + 0.3 * (p.frondLen ?? 2.5), crownCenter: cc, stats: { nodes: fronds, chains: fronds + 1, barkTris: b.index.length / 3, leafCards: cards, leafTris: l.index.length / 3 } };
}

const PB = { mode: 'palm', leafStyle: 'palm', barkStyle: 'palm', leafHue: 108, leaves: true, crossedCards: false, ao: 0.6, canopy: 'cards', puffLod: false };
export const PALM_PRESETS = {
  'Coconut palm': { ...PB, seed: 4, trunkHeight: 6.5, lean: 0.32, trunkRadius: 0.16, topRatio: 0.7, rings: 34, ringBulge: 0.06, flare: 0.6, fronds: 16, frondLen: 2.7, frondDroop: 0.65, leaflets: 24, leafletLen: 0.75, leafletAngle: 40, leafletDroop: 0.5, fold: 0.35, fruit: 14, fruitSize: 0.09, fruitType: 'Coconut (green)', fruitRipeType: 'Coconut (ripe, in the husk)', elevTop: 70, elevLow: -20 },
  'Date palm': { ...PB, seed: 12, trunkHeight: 5, lean: 0.05, trunkRadius: 0.24, topRatio: 0.85, rings: 40, ringBulge: 0.12, flare: 0.3, fronds: 26, frondLen: 2.4, frondDroop: 0.35, leaflets: 26, leafletLen: 0.5, leafletAngle: 55, leafletDroop: 0.2, fold: 0.6, fruit: 180, fruitSize: 0.045, fruitType: 'Date', elevTop: 80, elevLow: 0, leafHue: 115 },
  'Fan palm (short)': { ...PB, seed: 31, trunkHeight: 2.2, lean: 0.12, trunkRadius: 0.13, topRatio: 0.8, rings: 24, ringBulge: 0.1, flare: 0.4, fronds: 18, frondLen: 1.3, frondDroop: 0.25, leaflets: 14, leafletLen: 0.55, leafletAngle: 75, leafletDroop: 0.1, fold: 0.2, fruit: 0, elevTop: 75, elevLow: 10, leafHue: 118 },
};
