// Mushroom skins (v41): one 1:1 atlas per species, painted from its settings. Top left the cap seen from above, top right the
// underside, bottom left the stem rolled out, bottom right bark, end grain, a gill's side and plain flesh (where: fungi.js).
import { bake, materialArrays, ss, cl, mixv, rgb, shade, hash } from './texgen.js';
import { hslRgb } from './producetex.js';
import { n3 } from './produce.js';
import { spotList, pitAt } from './fungi.js';

const TAU = Math.PI * 2, f3 = (x, y, z, s) => n3(x, y, z, s) * 0.55 + n3(x * 2.1, y * 2.1, z * 2.1, s + 1) * 0.29 + n3(x * 4.3, y * 4.3, z * 4.3, s + 2) * 0.16;
const V = [0, 0, 0]; // flat cells: nearest, second, id
function vor(x, y, s) { const X = Math.floor(x), Y = Math.floor(y); let a = 9, b = 9, id = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const h = hash(X + i, Y + j, s), dx = X + i + h - x, dy = Y + j + hash(X + i, Y + j, s + 7) - y, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; id = h; } else if (d < b) b = d; } V[0] = Math.sqrt(a); V[1] = Math.sqrt(b); V[2] = id; }
// cells round a stem: u wraps
function vorU(u, y, n, s) { const x = u * n, X = Math.floor(x), Y = Math.floor(y); let a = 9, b = 9, id = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = (((X + i) % n) + n) % n, h = hash(q, Y + j, s), dx = X + i + h - x, dy = Y + j + hash(q, Y + j, s + 7) - y, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; id = h; } else if (d < b) b = d; } V[0] = Math.sqrt(a); V[1] = Math.sqrt(b); V[2] = id; }

/** The settings a skin depends on. */
export const SKIN_KEYS = ['color', 'tipColor', 'stemColor', 'stemBase', 'gillColor', 'spotColor', 'eyeColor', 'hostColor', 'skin', 'under', 'gills', 'shortGills', 'spots', 'spotSize', 'spotSeed', 'flakes', 'flakeSize', 'body', 'pits', 'hostStyle', 'mossy', 'place', 'tone'];
export const fungusSpec = (P) => Object.fromEntries(SKIN_KEYS.filter((k) => P[k] !== undefined).map((k) => [k, P[k]]));
export const FUNGUS_DEPTH = 0.014;

export function fungusArrays(P, size = 1024) {
  const c3 = (o, d) => hslRgb([(o || d).h, (o || d).s, (o || d).l]), C = { cap: c3(P.color), edge: c3(P.tipColor, P.color), stem: c3(P.stemColor, P.color), gill: c3(P.gillColor, P.stemColor || P.color), spot: c3(P.spotColor, { h: 48, s: 0.25, l: 0.9 }), eye: P.eyeColor && c3(P.eyeColor), base: P.stemBase && c3(P.stemBase), host: c3(P.hostColor, { h: 28, s: 0.3, l: 0.22 }) }, K = P.skin || {}, spots = P.spots ? spotList(P.spots, P.spotSeed) : [], flakes = P.flakes ? spotList(P.flakes, P.spotSeed) : [], zs = P.spotSize ?? 0.07, zf = P.flakeSize ?? 0.1;
  // the nearest marks only: sorted into a small grid
  const grid = (L, r) => { const n = 24, G = Array.from({ length: n * n }, () => []); for (const q of L) { const x = Math.cos(q[0]) * q[1], z = Math.sin(q[0]) * q[1]; q[3] = x; q[4] = z; const at = (t) => cl(Math.floor((t * 0.5 + 0.5) * n), 0, n - 1); for (let j = at(z - r); j <= at(z + r); j++) for (let i = at(x - r); i <= at(x + r); i++) G[j * n + i].push(q); } return (x, z) => G[cl(Math.floor((z * 0.5 + 0.5) * n), 0, n - 1) * n + cl(Math.floor((x * 0.5 + 0.5) * n), 0, n - 1)]; };
  const Gs = spots.length && grid(spots, zs * 1.2), Gf = flakes.length && grid(flakes, zf * 1.3);
  const cap = (a, k, x, z, e) => {
    const m = f3(x * 3 + 5, 1, z * 3, 3), fine = n3(x * 60, 2, z * 60, 5), ca = Math.cos(a), sa = Math.sin(a); rgb(e, ...C.cap); mixv(e, ...C.edge, ss(0.1, 1.05, k + 0.35 * (m - 0.5))); shade(e, 0.9 + 0.2 * m); let h = 0.5 + 0.05 * (m - 0.5); e.ro = 0.55;
    if (C.eye) mixv(e, ...C.eye, 1 - ss((K.eye ?? 0.3) * 0.5, K.eye ?? 0.3, k + 0.12 * (m - 0.5)));
    if (K.zones) { const t = k * K.zones + 0.5 * (n3(ca * 2.2, k * 2, sa * 2.2, 7) - 0.5) + 0.12 * Math.sin(a * 9), i = Math.floor(t), f = t - i, r = hash(i, 3, 11); mixv(e, ...(r < 0.33 ? C.edge : r < 0.66 ? C.spot : C.cap), 0.85); shade(e, 0.72 + 0.5 * hash(i, 5, 12)); shade(e, 1 - 0.25 * (1 - ss(0, 0.12, f)) ); h += 0.1 * Math.sin(f * Math.PI) - 0.05; if (k > 0.93) mixv(e, ...C.edge, ss(0.93, 0.98, k)); }
    if (K.fibrils) { const t = n3(ca * 26 * (0.3 + k), k * 3.5, sa * 26 * (0.3 + k), 13) * 0.6 + n3(ca * 60 * (0.3 + k), k * 6, sa * 60 * (0.3 + k), 14) * 0.4; shade(e, 1 - K.fibrils * (t - 0.45) * 0.9); h += (t - 0.5) * 0.16 * K.fibrils; }
    if (K.streak) { const t = ss(0.5, 0.8, n3(ca * 9, k * 1.5, sa * 9, 17)); mixv(e, ...C.edge, t * K.streak * ss(0.15, 0.5, k)); }
    if (K.mottle) { const t = f3(x * 9, 3, z * 9, 19) - 0.5; shade(e, 1 + t * K.mottle); h += t * 0.08; }
    if (K.velvet) { shade(e, 1 + (fine - 0.5) * 0.35 * K.velvet); h += (fine - 0.5) * 0.14 * K.velvet; e.ro = 0.85; }
    if (K.wrinkle) { const t = Math.abs(n3(x * 13 + 3 * m, 4, z * 13, 23) - 0.5) * 2; shade(e, 1 - K.wrinkle * 0.5 * (1 - ss(0, 0.4, t))); h += (ss(0, 0.4, t) - 0.6) * 0.3 * K.wrinkle; }
    if (K.cracks) { const w = 0.5 + 0.6 * k; vor(x * 7 * w + m, z * 7 * w, 29); const d = V[1] - V[0], t = (1 - ss(0.04, 0.16, d)) * ss(K.crackFrom ?? 0.15, (K.crackFrom ?? 0.15) + 0.35, k); mixv(e, ...C.spot, t * K.cracks); h -= t * 0.22 * K.cracks; shade(e, 1 + 0.12 * (V[2] - 0.5)); }
    if (K.plates) { const t = k * K.plates, i = Math.floor(t), n = Math.max(5, Math.round(6.28 * (i + 0.6) * 0.8)), u = (a / TAU) * n + hash(i, 1, 31) * 3, j = Math.floor(u), dx = u - j - 0.5, dy = t - i - 0.5, sz = 0.52 * (1.1 - 0.45 * k) * (0.7 + 0.5 * hash(((j % n) + n) % n, i, 33)), d = Math.hypot(dx, dy * 1.15) / sz + 0.35 * (fine - 0.5), on = k < 0.16 ? 1 : 1 - ss(0.85, 1.05, d); mixv(e, ...C.spot, on); shade(e, 1 - 0.14 * on * (fine - 0.3)); h += 0.2 * on * (0.6 + 0.4 * dy); }
    if (Gf) { let best = 0, tip = 0; for (const q of Gf(x, z)) { const s = zf * q[2], dx = x - q[3], dz = z - q[4], al = (dx * Math.cos(q[0]) + dz * Math.sin(q[0])) / s, ac = (-dx * Math.sin(q[0]) + dz * Math.cos(q[0])) / s, d = Math.abs(ac) / 0.42 + Math.abs(al) / 0.56; if (d < 1 && 1 - d > best) { best = 1 - d; tip = al; } } const t = ss(0, 0.25, best + 0.1 * (fine - 0.5)); mixv(e, ...C.spot, t); shade(e, 1 - 0.25 * t * ss(0.1, -0.5, tip)); h += t * (0.14 + 0.16 * tip); }
    if (Gs) { let best = 9; for (const q of Gs(x, z)) { const d = Math.hypot(x - q[3], z - q[4]) / (zs * 0.55 * q[2]) + 0.5 * (n3(x * 22, 5, z * 22, 37) - 0.5); if (d < best) best = d; } const t = 1 - ss(0.8, 1.05, best); mixv(e, ...C.spot, t); shade(e, 1 - t * 0.16 * (fine - 0.2)); h += t * 0.3 * (1 - 0.4 * cl(best, 0, 1)); shade(e, 1 - 0.18 * ss(1.35, 1.0, best) * (1 - t)); e.ro = lerp1(e.ro, 0.9, t); }
    if (K.striate) { const n = K.striateN || 46, t = Math.abs(Math.sin(a * n * 0.5)), w = ss(1 - K.striate, 1, k); shade(e, 1 - 0.28 * w * (1 - ss(0, 0.5, t))); h += (t - 0.5) * 0.2 * w; }
    if (K.pits) { const p = pitAt(a, k, P.pits || 12); shade(e, 0.9 + 0.25 * fine); mixv(e, ...C.cap, p); mixv(e, ...C.edge, 1 - p); shade(e, 1 - 0.45 * p); h = 0.75 - 0.5 * p; }
    if (K.inkEdge) { const t = ss(0.72, 0.98, k + 0.14 * (n3(ca * 7, k, sa * 7, 41) - 0.5)); mixv(e, 0.07, 0.06, 0.07, t * K.inkEdge); }
    if (K.stains) { const t = ss(0.58, 0.72, f3(x * 4 + 9, 7, z * 4, 43)); mixv(e, ...(C.eye || [0.35, 0.22, 0.12]), t * K.stains); }
    shade(e, 1 + (fine - 0.5) * 0.08); e.h = h; e.ro = K.wet ? 0.18 + 0.2 * fine : e.ro;
  };
  const under = (a, k, x, z, e) => {
    const m = f3(x * 4, 11, z * 4, 47), fine = n3(x * 70, 12, z * 70, 48), t = P.under || 'gills'; rgb(e, ...C.gill); shade(e, 0.92 + 0.16 * m); let h = 0.5; e.ro = 0.8;
    if (t === 'pores') { const f = K.poreN || 30; vor(x * f, z * f, 51); const d = V[1] - V[0], p = ss(0.1, 0.42, d); shade(e, 1.06 - 0.55 * p); h = 0.7 - 0.4 * p; }
    else if (t === 'teeth') { vor(x * 20, z * 20, 53); const p = 1 - ss(0.05, 0.55, V[0]); shade(e, 0.72 + 0.34 * p); h = 0.25 + 0.6 * p; }
    else if (t === 'gills' || t === 'ridges') { const n = P.gills || 60, sh = P.shortGills ?? 1, s = (a / TAU) * n * (1 + (k > 0.55 ? sh : 0)) + 0.15 * (m - 0.5), f = Math.abs(s - Math.floor(s) - 0.5) * 2, w = ss(0.35, 0.85, f); shade(e, 0.66 + 0.4 * w); h = 0.2 + 0.6 * w; if (t === 'ridges') { const v = Math.abs(n3(x * 9, 13, z * 9, 55) - 0.5); shade(e, 0.85 + 0.3 * ss(0, 0.1, v)); } }
    else { shade(e, 0.95 + 0.1 * fine); h += 0.06 * (fine - 0.5); } if (K.zones && t !== 'pores') shade(e, 0.95); e.h = h;
  };
  const stem = (u, t, e) => {
    const a = u * TAU, ca = Math.cos(a), sa = Math.sin(a), m = f3(ca * 1.4, t * 4, sa * 1.4, 57), str = n3(ca * 9, t * 2.6, sa * 9, 58) * 0.55 + n3(ca * 22, t * 5, sa * 22, 59) * 0.45, fine = n3(ca * 30, t * 60, sa * 30, 60); rgb(e, ...C.stem); if (C.base) mixv(e, ...C.base, 1 - ss(0.1, K.baseUp ?? 0.75, t + 0.2 * (m - 0.5))); shade(e, 0.9 + 0.18 * m); let h = 0.5; e.ro = 0.75;
    const fb = K.stemFibre ?? 0.5; shade(e, 1 - fb * 0.4 * (str - 0.45)); h += (str - 0.5) * 0.3 * fb;
    if (K.stemNet) { vorU(u, t * 11, 11, 61); const d = V[1] - V[0], w = (1 - ss(0.05, 0.2, d)) * ss(0.25, 0.7, t); mixv(e, 0.97, 0.94, 0.86, w * K.stemNet); shade(e, 1 - 0.12 * (1 - w) * ss(0.25, 0.7, t)); h += 0.2 * w; }
    if (K.stemScales) { vorU(u, t * 16, 9, 63); const on = (1 - ss(0.28, 0.5, V[0])) * (1 - ss(0.62, 0.74, t)) * (V[2] > 0.2 ? 1 : 0); mixv(e, ...C.spot, on * K.stemScales); h += 0.25 * on; }
    if (K.snake) { const w = ss(0.5, 0.62, n3(ca * 3, t * 13 + 1.2 * n3(ca * 4, t * 4, sa * 4, 65), sa * 3, 64)); mixv(e, ...C.cap, w * K.snake); h += 0.1 * w; }
    if (K.warty) { const r = Math.abs(((t * 26) % 1) - 0.5) * 2, w = (1 - ss(0.02, 0.2, t)) * ss(0.3, 0.8, r + 0.4 * (fine - 0.5)); mixv(e, ...C.spot, w); h += 0.3 * w; }
    if (K.holes) { vorU(u, t * 18, 10, 67); const d = ss(0.15, 0.4, V[1] - V[0]); shade(e, 1 - 0.35 * d); h -= 0.3 * d; }
    shade(e, 0.97 + 0.07 * fine); e.h = h;
  };
  const moss = P.mossy ?? 0.5, birch = P.hostStyle === 'birch', wood = (u, t, e) => {
    const a = u * TAU, ca = Math.cos(a), sa = Math.sin(a); if (birch) { const m = f3(ca * 2, t * 3, sa * 2, 71), l = ss(0.62, 0.72, n3(ca * 2.5, t * 46, sa * 2.5, 72)) * ss(0.45, 0.6, n3(ca * 4, t * 5, sa * 4, 73)); rgb(e, 0.83, 0.8, 0.74); shade(e, 0.85 + 0.25 * m); mixv(e, 0.13, 0.11, 0.1, Math.max(l, ss(0.74, 0.8, m)) * 0.85); e.h = 0.55 - 0.25 * l; } else { const r1 = Math.abs(n3(ca * 6, t * 5 + n3(ca * 3, t * 3, sa * 3, 74), sa * 6, 75) - 0.5) * 2, r2 = n3(ca * 20, t * 24, sa * 20, 76), d = ss(0.02, 0.45, r1); rgb(e, ...C.host); shade(e, 0.45 + 0.75 * d + 0.35 * (r2 - 0.5)); e.h = 0.2 + 0.55 * d + 0.15 * r2; }
    const up = P.place === 'log' ? Math.max(0, sa) : 0.35 + 0.65 * ss(0.45, 0, t), g = ss(1.05 - moss, 1.25 - moss, up * 0.75 + 0.55 * f3(ca * 4, t * 7, sa * 4, 77)); if (g > 0) { const f = n3(ca * 46, t * 60, sa * 46, 78); mixv(e, 0.2 + 0.16 * f, 0.3 + 0.2 * f, 0.07, g * 0.92); e.h = e.h * (1 - g) + (0.55 + 0.35 * f) * g; }
  };
  const M = bake(size, size, (u, y, e) => {
    const v = 1 - y; e.ro = 0.8; if (v >= 0.5) { const un = u >= 0.5, x = (u - (un ? 0.75 : 0.25)) / 0.235, z = (v - 0.75) / 0.235, k = Math.hypot(x, z), a = Math.atan2(z, x), q = Math.min(1, k), s = k > 1 ? 1 / k : 1; (un ? under : cap)(a < 0 ? a + TAU : a, q, x * s, z * s, e); return; }
    if (u < 0.5) { stem((((u - 0.01) / 0.48) % 1 + 1) % 1, cl((v - 0.01) / 0.48, 0, 1), e); return; } if (v < 0.335) { wood((((u - 0.51) / 0.48) % 1 + 1) % 1, cl((v - 0.01) / 0.31, 0, 1), e); return; }
    if (u < 0.665) { if (u < 0.524 && v < 0.358) { rgb(e, 0.86, 0.86, 0.86); e.h = 0.5; return; } /* plain, for leaf litter */ const x = (u - 0.585) / 0.065, z = (v - 0.415) / 0.065, r = Math.hypot(x, z), n = n3(x * 3, 1, z * 3, 81), w = Math.sin((r + 0.12 * n) * 42), cr = ss(0.06, 0, Math.abs(Math.atan2(z, x) - 0.8 - 0.3 * n)) * ss(0.2, 0.5, r); rgb(e, 0.62, 0.47, 0.3); shade(e, 0.8 + 0.12 * w + 0.25 * (n - 0.5)); mixv(e, ...C.host, ss(0.9, 0.97, r)); mixv(e, 0.16, 0.1, 0.06, cr * 0.8); e.h = 0.5 + 0.06 * w - 0.2 * cr; return; }
    if (u < 0.835) { const s = (u - 0.69) / 0.13, d = (v - 0.36) / 0.12; rgb(e, ...C.gill); shade(e, 0.93 + 0.14 * n3(s * 5, d * 24, 3, 83)); e.h = 0.5; return; }
    const s = (u - 0.85) / 0.13, d = (v - 0.36) / 0.12; rgb(e, ...(P.body === 'earthstar' ? C.edge : P.body === 'mane' ? C.cap : C.stem)); shade(e, 0.9 + 0.16 * n3(s * 14, d * 4, 5, 85)); e.h = 0.5 + 0.08 * (n3(s * 20, d * 5, 6, 86) - 0.5);
  });
  const t = P.tone ?? 1; if (t !== 1) for (let i = 0; i < M.alb.length; i++) M.alb[i] *= t; return materialArrays(M, FUNGUS_DEPTH, { aoMix: 0.4 });
}
const lerp1 = (a, b, t) => a + (b - a) * t;
