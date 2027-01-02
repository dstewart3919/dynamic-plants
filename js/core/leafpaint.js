// The close-up sheets (v36; painters from v27/v28): one leaf's surface, the fine bark tile, and the clean-up of the leaf
// coordinates. No DOM and no three.js, so they run in the worker (leafworker.js); where there is none they run on the page,
// and `rest` lets a frame through every few milliseconds.
import { procLeaf } from './procleaf.js';
import { makeRng } from './rng.js';

const go = () => {}, cv = (w, h) => { if (typeof document === 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// a soft blur (three box passes, close to a Gaussian of that sigma); the canvas blur filter does not exist in Safari
async function soft(src, W, H, sigma, rest) {
  let a = src, b = new Float32Array(src.length); const w0 = Math.sqrt(4 * sigma * sigma + 1), lo = Math.floor((w0 - 1) / 2) * 2 + 1, m = Math.round((12 * sigma * sigma - 3 * lo * lo - 12 * lo - 9) / (-4 * lo - 4));
  const pass = (I, O, r, n, len, step, jump) => { const k = 1 / (2 * r + 1); for (let y = 0; y < n; y++) { const o = y * jump; let s = 0; for (let x = 0; x < r; x++) s += I[o + x * step]; for (let x = 0; x < len; x++) { if (x + r < len) s += I[o + (x + r) * step]; if (x - r - 1 >= 0) s -= I[o + (x - r - 1) * step]; O[o + x * step] = s * k; } } };
  for (let i = 0; i < 3; i++) { const r = ((i < m ? lo : lo + 2) - 1) / 2; if (!r) continue; const t = new Float32Array(src.length); pass(a, b, r, H, W, 1, W); await rest(); pass(b, t, r, W, H, W, 1); a = t; await rest(); }
  return a;
}
/** The veins of a kind of leaf as lines: [across, along, across, along, width]. */
export function veinLines(kind, shape) {
  const V = [];
  const fan = kind === 'proc' && { maple: [[0, 1], [1, 0.58], [-1, 0.58], [0.7, 0.13], [-0.7, 0.13]], ivy: [[0, 1], [1, 0.52], [-1, 0.52], [0.72, 0.15], [-0.72, 0.15]] }[shape.form];
  if (fan) for (const [tx, tf] of fan) { // palmate: a main vein to every lobe from the stalk, each with its own side veins
    const bx = 0.5, bf = 0.1, dx = tx * 0.5, df = tf - bf, L = Math.hypot(dx, df); V.push([bx, bf, bx + dx * 0.95, bf + df * 0.95, 8 * (0.5 + 0.5 * L)]);
    const m = Math.max(3, Math.round(L * 9)); for (let k = 1; k < m; k++) for (const s of [-1, 1]) { const t = (k + (s > 0 ? 0.25 : 0)) / m, r = 0.26 * L * (1.05 - t), a = Math.atan2(dx, df) + s * 0.8, x = bx + dx * t, f = bf + df * t; V.push([x, f, x + Math.sin(a) * r, f + Math.cos(a) * r, 2.6]); }
  } else if (kind === 'proc') { const a = Math.max(0.1, shape.aspect); for (const [x0, y0, x1, y1, w] of procLeaf(shape, 1).veins) V.push([x0 / a + 0.5, -y0, x1 / a + 0.5, -y1, 1.4 + 9 * Math.pow(w, 0.7)]); }
  else if (kind === 'parallel') { V.push([0.5, 0, 0.5, 1, 10]); for (let k = 1; k < 13; k++) for (const s of [-1, 1]) V.push([0.5 + s * 0.02 * k, 0, 0.5 + s * 0.037 * k, 1, k % 3 ? 1.6 : 3]); }
  else { const n = kind === 'lance' ? 15 : 13, up = kind === 'lance' ? 0.16 : 0.13; V.push([0.5, 0, 0.5, 0.97, 9]); for (let k = 1; k < n; k++) for (const s of [-1, 1]) { const f = (k / n) * 0.94 - (s > 0 ? 0 : 0.012); let x = 0.5, y = f; for (let j = 1; j <= 6; j++) { const t = j / 6, X = 0.5 + s * 0.47 * t, Y = f + up * t * (0.55 + 0.45 * t); V.push([x, y, X, Y, 4.6 - 3.2 * t]); x = X; y = Y; } } }
  return V;
}
// ---- one leaf's surface: R height, G colour (0.5 = unchanged). Across = x (0…1, midrib at 0.5), along = y (0 base) ----
export async function leafDetail(kind, shape, rest = go) {
  const W = 512, H = 1024, FW = 640, c = cv(W, H), g = c.getContext('2d', { willReadFrequently: true }), at = (x, f) => [x * W, (1 - f) * H], V = veinLines(kind, shape);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.strokeStyle = '#fff'; g.lineCap = 'round';
  for (const [x0, y0, x1, y1, w] of V) { g.lineWidth = w; g.beginPath(); g.moveTo(...at(x0, y0)); g.lineTo(...at(x1, y1)); g.stroke(); }
  const ink = g.getImageData(0, 0, W, H).data, base = new Float32Array(W * H); for (let i = 0; i < base.length; i++) base[i] = ink[i * 4]; await rest();
  const fine = await soft(base, W, H, 1.6, rest), wide = await soft(base, W, H, 13, rest), rng = makeRng(77), full = cv(FW, H), fg = full.getContext('2d'), im = fg.createImageData(FW, H);
  // the net of small veins: distance to the borders of a jittered cell pattern, at two sizes
  const net = (nx, ny) => { const P = new Float32Array(nx * ny * 2).map(() => rng()); return (x, y) => { const X = x * nx, Y = y * ny, i = Math.floor(X), j = Math.floor(Y); let a = 9, b = 9; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const o = ((((j + v) % ny) + ny) % ny * nx + (((i + u) % nx) + nx) % nx) * 2, dx = i + u + P[o] - X, dy = j + v + P[o + 1] - Y, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; } else if (d < b) b = d; } return Math.min(1, (Math.sqrt(b) - Math.sqrt(a)) * 3.2); }; };
  const n1 = net(30, 66), n2 = net(84, 190);
  for (let y = 0; y < H; y++) { if (y % 32 === 0) await rest(); for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, O = (y * FW + x) * 4;
    const u = x / W, v = y / H, ve = fine[o >> 2] / 255, wd = Math.min(1, wide[o >> 2] / 120), a = n1(u, v), b = n2(u, v), gr = rng();
    const h = 0.66 * (1 - wd) + 0.075 * a + 0.05 * b + 0.006 * gr - 0.32 * ve + 0.26, al = 0.475 + 0.2 * ve - 0.035 * a + 0.035 * (b - 0.5) + 0.04 * (gr - 0.5) + (1 - a) * 0.03 + 0.05 * wd;
    im.data[O] = 255 * Math.max(0, Math.min(1, h)); im.data[O + 1] = 255 * Math.max(0, Math.min(1, al)); im.data[O + 2] = 255 * Math.min(1, ve + 0.35 * (1 - a) + 0.12 * (1 - b)); im.data[O + 3] = 255;
  } }
  const n3 = net(5, 60), n4 = net(16, 210); // the last fifth: a twig, edge to middle — round, with fine cracks and buds' scars
  for (let y = 0; y < H; y++) for (let x = W; x < FW; x++) { const O = (y * FW + x) * 4, t = Math.max(0, ((x / FW - 0.82) / 0.18)), v = y / H, a = n3(t * 0.5, v), b = n4(t, v), ring = Math.exp(-900 * (((v * 14) % 1) - 0.5) ** 2), rd = Math.sqrt(Math.max(0, 1 - (1 - t) ** 2));
    im.data[O] = 255 * Math.min(1, 0.72 * rd + 0.1 * a + 0.05 * b + 0.1 * ring); im.data[O + 1] = 255 * (0.36 + 0.14 * rd + 0.1 * a + 0.07 * b - 0.08 * ring + 0.05 * rng()); im.data[O + 2] = 0; im.data[O + 3] = 255; }
  fg.putImageData(im, 0, 0); return full;
}
export async function barkFineCanvas(rest = go) {
  const W = 512, c = cv(W, W), g = c.getContext('2d'), im = g.createImageData(W, W), rng = makeRng(5);
  const cells = (nx, ny) => { const P = new Float32Array(nx * ny * 2).map(() => rng()); return (x, y) => { const X = x * nx, Y = y * ny, i = Math.floor(X), j = Math.floor(Y); let a = 9, b = 9; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const o = ((((j + v) % ny) + ny) % ny * nx + (((i + u) % nx) + nx) % nx) * 2, dx = i + u + P[o] - X, dy = j + v + P[o + 1] - Y, d = Math.sqrt(dx * dx + dy * dy); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return [a, b - a]; }; };
  const plate = cells(9, 5), flake = cells(26, 13), grain = cells(90, 40), crust = cells(7, 7), dots = cells(46, 46), T = Math.PI * 2;
  for (let y = 0, o = 0; y < W; y++) { if (y % 16 === 0) await rest(); for (let x = 0; x < W; x++, o += 4) {
    const u = x / W, v = y / W, wu = u + 0.018 * Math.sin(T * (v * 3 + 0.3 * Math.sin(T * u * 2))), wv = v + 0.02 * Math.sin(T * (u * 2 + 0.2)), [, p] = plate(wu, wv), [f0, f] = flake(wu, wv), [gr] = grain(u, v), [c0] = crust(wu, wv), [d0, d1] = dots(u, v), n = rng();
    const crack = 1 - Math.min(1, p * 5), fine = 1 - Math.min(1, f * 4.5), L = Math.max(0, Math.min(1, (0.42 - c0 + 0.05 * Math.sin(T * (u * 11 + v * 7))) * 9)) * (0.6 + 0.4 * Math.min(1, d1 * 4));
    im.data[o] = 255 * Math.max(0, Math.min(1, 0.6 - 0.5 * crack - 0.2 * fine + 0.12 * (1 - f0) - 0.1 * gr + 0.1 * L * (1 - d0) + 0.03 * n)); im.data[o + 1] = 255 * Math.max(0, Math.min(1, 0.55 - 0.26 * crack - 0.12 * fine + 0.1 * (0.5 - gr) + 0.08 * (n - 0.5))); im.data[o + 2] = 255 * L; im.data[o + 3] = 255;
  } }
  g.putImageData(im, 0, 0); return c;
}
// the canvas blends leaves along their edges, which means nothing for numbers: such a texel takes the values of the
// neighbour nearest to it in depth, and a leaf is either there or not
export async function oneLeafEach(c, rest = go) {
  const W = c.width, H = c.height, g = c.getContext('2d'), im = g.getImageData(0, 0, W, H), P = new Uint32Array(im.data.buffer), S = P.slice(), z = (p) => (p >>> 16) & 255, on = (p) => p >>> 24 > 127, near = [1, -1, W, -W, W + 1, W - 1, 1 - W, -1 - W];
  const clean = (i) => { const p = S[i]; if (p >>> 24 < 255) return false; let n = 0; for (let k = 0; k < 4; k++) { const q = S[i + near[k]]; if (q >>> 24 === 255 && z(q) === z(p)) n++; } return n >= 2; };
  for (let y = 1; y < H - 1; y++) { if (y % 128 === 0) await rest(); for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
    const p = S[i]; if (!p) continue; if (!on(p)) { P[i] = 0; continue; } if (clean(i)) continue;
    let best = 0, bd = 999; for (const o of near) { const j = i + o; if (j > W && j < W * (H - 1) && clean(j)) { const d = Math.abs(z(S[j]) - z(p)); if (d < bd) { bd = d; best = S[j]; } } }
    P[i] = best || (p | 0xff000000) >>> 0;
  } }
  g.putImageData(im, 0, 0); return c;
}
