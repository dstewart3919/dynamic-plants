// Canvas textures: bark and grass-ground material sets (baked by core/texgen.js), leaf cards, UV checker.
import { makeRng } from './core/rng.js';

const cv = (w, h) => { if (typeof document === 'undefined') return new OffscreenCanvas(w, h); /* leafworker.js */ const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

import { bake, normalsFromHeight, occlusion, hueRotate, groundTexel, barkArrays, BARK_QUICK, BARK_DEPTH, GROUND_DEPTH, GROUND_STYLES } from './core/texgen.js';
import { png16 } from './core/png.js';
import { procLeaf, LEAF_SHAPES } from './core/procleaf.js';
import { leafLayout, leafShapeOf } from './core/leafmesh.js';
export { BARK_DEPTH, GROUND_DEPTH, GROUND_STYLES };

// ---------- material sets (albedo + normal + 16-bit height + AO + roughness) ----------
// Bark tiles are 256 × 512 (1 wide × 2 long: the trunk UVs wrap barkTexWorld/2 m around per barkTexWorld m along);
// ground tiles are 512². Heights are authored by the texel programs (not guessed from colour), normals come
// from the same height (Sobel) at the same depth the parallax uses, and AO is darkened into the albedo a little
// for engines without parallax.
// labels for the Bark select (v19.6: the old oak texture lives on as 'anime oak')
export const BARK_LABELS = { oak: 'oak', oak_thick: 'thick oak', oak_anime: 'anime oak' };
export const BARK_STYLES = ['oak', 'oak_thick', 'oak_anime', 'pine', 'birch', 'aspen', 'beech', 'cherry', 'plane', 'eucalyptus', 'redwood', 'shagbark', 'cork', 'mossy', 'smooth', 'palm'];
function canvasFrom(W, H, fill) { const c = cv(W, H), g = c.getContext('2d'), img = g.createImageData(W, H); fill(img.data); g.putImageData(img, 0, 0); return c; }
function materialSet(M, depth, { hue = 0, aoMix = 0.45 } = {}) {
  const { W, H, alb, h, ro } = M, n = W * H, ao = occlusion(h, W, H), o = { r: 0, g: 0, b: 0 };
  const albedo = canvasFrom(W, H, (d) => { for (let i = 0; i < n; i++) { o.r = alb[i * 3]; o.g = alb[i * 3 + 1]; o.b = alb[i * 3 + 2]; hueRotate(o, hue); const k = 1 - aoMix * (1 - ao[i]); d[i * 4] = o.r * k * 255; d[i * 4 + 1] = o.g * k * 255; d[i * 4 + 2] = o.b * k * 255; d[i * 4 + 3] = 255; } });
  const height = canvasFrom(W, H, (d) => { for (let i = 0; i < n; i++) { const v = Math.round(h[i] * 65535); d[i * 4] = v >> 8; d[i * 4 + 1] = v & 255; d[i * 4 + 2] = 0; d[i * 4 + 3] = 255; } }); // 16-bit, R = high byte
  const normal = canvasFrom(W, H, (d) => d.set(normalsFromHeight(h, W, H, depth)));
  const grey = (a, k = 1) => canvasFrom(W, H, (d) => { for (let i = 0; i < n; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = a[i] * k * 255; d[i * 4 + 3] = 255; } });
  return { albedo, normal, height, ao: grey(ao), roughness: grey(ro), height16: () => png16(h, W, H), depth, W, H };
}
// v17: bark is baked in two passes — a quick 128 × 256 set at once (barkMaps), then the full 512 × 1024 set in a
// Web Worker (barkMapsFull → Promise), cached by style + hue. Without workers the full set bakes on an idle tick.
const img = (W, H, a) => { const c = cv(W, H); c.getContext('2d').putImageData(new ImageData(a, W, H), 0, 0); return c; };
export function setFromArrays(A) { return { albedo: img(A.W, A.H, A.albedo), normal: img(A.W, A.H, A.normal), height: img(A.W, A.H, A.height), ao: img(A.W, A.H, A.ao), roughness: img(A.W, A.H, A.roughness), height16: () => png16(A.h, A.W, A.H), depth: A.depth, W: A.W, H: A.H }; }
export const barkMaps = (style = 'oak', hue = 28) => setFromArrays(barkArrays(style, hue, BARK_QUICK));
const fullCache = new Map(); let worker = null, wid = 0; const waiting = new Map();
function getWorker() {
  if (worker !== null) return worker;
  try { worker = new Worker(new URL('./barkworker.js', import.meta.url), { type: 'module' }); worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (!w) return; waiting.delete(e.data.id); e.data.error ? w.rej(new Error(e.data.error)) : w.res(e.data.A); }; worker.onerror = () => { for (const w of waiting.values()) w.rej(new Error('worker failed')); waiting.clear(); worker = false; }; }
  catch { worker = false; }
  return worker;
}
export function barkMapsFull(style = 'oak', hue = 28) {
  const key = `${style}|${hue}`;
  if (!fullCache.has(key)) {
    const w = getWorker();
    const viaIdle = () => new Promise((res) => setTimeout(() => res(barkArrays(style, hue)), 30));
    const p = (w ? new Promise((res, rej) => { const id = ++wid; waiting.set(id, { res, rej }); w.postMessage({ id, style, hue }); }).catch(viaIdle) : viaIdle()).then(setFromArrays);
    fullCache.set(key, p);
  }
  return fullCache.get(key);
}
// opts: { style, cg, ct, dry (sRGB 0..1 arrays), dryFrac, cover, short, seed } — see texgen groundTexel
export const groundMaps = (opts) => materialSet(bake(512, 512, groundTexel(opts)), GROUND_DEPTH[opts.style] ?? 0.05, { aoMix: 0.35 });
// species colours are { h, s (0..1), l (0..1) } → sRGB 0..1
export function hslRgb({ h, s, l }) { const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return [f(0), f(8), f(4)]; }

// v17 leaf maps from a leaf atlas: a normal map (each leaf domed from its outline, veins and midribs raised a
// little, from the painted lightness) and a translucency map (thin blade = bright, veins and edges dimmer, empty =
// black) for engines with subsurface / transmission. Same layout as the atlas.
export function leafMapsFrom(atlas) {
  const W = atlas.width, H = atlas.height, d = atlas.getContext('2d').getImageData(0, 0, W, H).data, n = W * H;
  const A = new Float32Array(n), Lu = new Float32Array(n);
  for (let i = 0; i < n; i++) { A[i] = d[i * 4 + 3] / 255; Lu[i] = (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) / 255; }
  const blur = (a, r) => { const t = new Float32Array(n), b = new Float32Array(n), w = 2 * r + 1;
    for (let y = 0; y < H; y++) { let s = 0; for (let k = -r; k <= r; k++) s += a[y * W + Math.min(W - 1, Math.max(0, k))]; for (let x = 0; x < W; x++) { t[y * W + x] = s / w; s += a[y * W + Math.min(W - 1, x + r + 1)] - a[y * W + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let s = 0; for (let k = -r; k <= r; k++) s += t[Math.min(H - 1, Math.max(0, k)) * W + x]; for (let y = 0; y < H; y++) { b[y * W + x] = s / w; s += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } }
    return b; };
  const r = Math.max(2, Math.round(W / 170)), dome = blur(blur(A, r), r), lb = blur(Lu, 1), hgt = new Float32Array(n);
  for (let i = 0; i < n; i++) hgt[i] = A[i] > 0.02 ? 0.5 * Math.sqrt(dome[i]) + 0.35 * Math.max(0, Lu[i] - lb[i] + 0.02) : 0;
  const normal = cv(W, H), tr = cv(W, H), gn = normal.getContext('2d'), gt = tr.getContext('2d');
  const ni = gn.createImageData(W, H), ti = gt.createImageData(W, H), nm = normalsFromHeight(hgt, W, H, 0.012);
  for (let i = 0; i < n; i++) {
    ni.data[i * 4] = nm[i * 4]; ni.data[i * 4 + 1] = nm[i * 4 + 1]; ni.data[i * 4 + 2] = nm[i * 4 + 2]; ni.data[i * 4 + 3] = 255;
    const v = A[i] > 0.5 ? 255 * Math.max(0, Math.min(1, 0.85 - 1.6 * Math.max(0, Lu[i] - lb[i]) - 0.35 * (1 - Math.sqrt(dome[i])))) : 0;
    ti.data[i * 4] = ti.data[i * 4 + 1] = ti.data[i * 4 + 2] = v; ti.data[i * 4 + 3] = 255;
  }
  gn.putImageData(ni, 0, 0); gt.putImageData(ti, 0, 0);
  return { normal, translucency: tr };
}
export function checkerCanvas() {
  const c = cv(512, 512), g = c.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#2b2f36' : '#d9dde3'; g.fillRect(x * 64, y * 64, 64, 64); }
  g.font = 'bold 20px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#ffb347' : '#d0461f'; g.fillText(String.fromCharCode(65 + x) + (8 - y), x * 64 + 32, y * 64 + 32); }
  g.strokeStyle = '#38d1ff'; g.lineWidth = 6; g.strokeRect(3, 3, 506, 506);
  return c;
}

export const MAPLE_LEAF = { ...LEAF_SHAPES.sassafras, form: 'maple', aspect: 1.15, lobeDepth: 0.75, margin: 'entire', base: 0 };
export const IVY_LEAF = { ...LEAF_SHAPES.sassafras, form: 'ivy', aspect: 0.98, lobeDepth: 0.9, margin: 'entire', base: 0 };
const SHAPE_OF = (style) => ({ proc: 'proc', maple: 'maple', willow: 'lance', sage: 'lance', needle: 'needle', small: 'small', fern: 'lance', palm: 'lance' }[style] || 'ovate');
// ======================= Foliage atlas (2x2 variants, 512px) =======================
// UV cell v -> (v%2, floor(v/2)) * 0.5 with v=0 at the bottom of the image (CanvasTexture flipY).
// Inside a cell the stem/attach point is at the bottom centre.
export function leafAtlasCanvas(style = 'broadleaf', hue = 105, seed = 3, flowerHue = 330, opts = {}) {
  const baseHue = hue;
  const S0 = opts.res || 1; // 2 = 1024² atlas (branch cards carry far more detail per card)
  const c = cv(512 * S0, 512 * S0), g = c.getContext('2d'), rng = makeRng(seed);
  // v27 close-up data (opts.near): the same leaves painted a second time as numbers — R how far along the leaf (0 base …
  // 1 tip), G across it (0.5 = midrib), B how far forward it sits in the card (0 back … 1 front), A = a leaf is here
  const M = opts.near ? cv(512 * S0, 512 * S0) : null, gm = M?.getContext('2d'); let Z = null, zN = 0;
  const record = (path, len, half) => {
    if (!gm) return; const z = Math.round(255 * (Z ?? 1 - Math.pow(0.9, ++zN))); gm.setTransform(g.getTransform());
    const a = gm.createLinearGradient(0, 0, 0, -len), b = gm.createLinearGradient(-half, 0, half, 0); a.addColorStop(0, `rgb(0,0,${z})`); a.addColorStop(1, `rgb(255,0,${z})`); b.addColorStop(0, 'rgb(0,0,0)'); b.addColorStop(1, 'rgb(0,204,0)'); // across: 0 … 0.8 is a leaf
    gm.beginPath(); path(gm); gm.closePath(); gm.fillStyle = a; gm.fill(); gm.globalCompositeOperation = 'lighter'; gm.fillStyle = b; gm.fill(); gm.globalCompositeOperation = 'source-over';
  };
  // v30 one needle from (x0, y0) to (x1, y1): a plain stroke in the far atlas; near, a tapered blade with a lit and a dark side
  const needle = (x0, y0, x1, y1, w, h, s, l, z) => {
    if (!M) { g.strokeStyle = hsl(h, s, l); g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); return; }
    const L = Math.hypot(x1 - x0, y1 - y0), q = w * 0.62, path = (c, a, b) => { c.moveTo(a * q * 0.5, 0); c.bezierCurveTo(a * q * 1.05, -L * 0.3, a * q * 0.95, -L * 0.8, 0, -L); c.bezierCurveTo(b * q * 0.95, -L * 0.8, b * q * 1.05, -L * 0.3, b * q * 0.5, 0); };
    g.save(); g.translate(x0, y0); g.rotate(Math.atan2(x1 - x0, y0 - y1));
    g.fillStyle = hsl(h, s, l + 4); g.beginPath(); path(g, 1, -1); g.fill(); g.fillStyle = hsl(h + 6, s, l - 4); g.beginPath(); path(g, 0, -1); g.fill();
    Z = z; record((c) => path(c, 1, -1), L, q * 1.02); Z = null; g.restore();
  };
  // v28 twigs: G 0.82 (edge) … 1 (middle), R along; they lie behind every leaf of the card
  const recordTwig = (P, w) => {
    if (!gm || P.length < 2) return; gm.setTransform(g.getTransform()); gm.lineCap = 'round'; const n = P.length - 1;
    for (let r = 0; r < 6; r++) for (let i = 0; i < n; i++) { const a = gm.createLinearGradient(...P[i], ...P[i + 1]), G = Math.round(209 + 46 * Math.sqrt(1 - ((6 - r) / 6.2) ** 2)); a.addColorStop(0, `rgb(${Math.round(255 * i / n)},${G},5)`); a.addColorStop(1, `rgb(${Math.round(255 * (i + 1) / n)},${G},5)`); gm.strokeStyle = a; gm.lineWidth = w * (6 - r) / 6; gm.beginPath(); gm.moveTo(...P[i]); gm.lineTo(...P[i + 1]); gm.stroke(); }
  };
  // v34 wear: a few leaves yellowed, spotted, browned at the tip or chewed. The choice comes from where the leaf sits, not
  // from the shared random row, so the close-up sheet repeats it and every other leaf stays as it was
  const wear = opts.wear ?? 0, chance = (x, y, a) => makeRng((Math.abs(Math.round(x * 97 + y * 1313 + a * 7919)) % 1e9) + seed), tone = (x, y, a, h, s, l) => { if (!wear || s < 1 || l < 6) return [h, s, l]; const q = chance(x, y, a), k = q(), d = q.signed(); return k < 0.07 * wear * 2 ? [h - 26 - 10 * q(), s + 6, l + 9] : [h + d * 5 * wear, s, l + d * 4 * wear]; };
  const damage = (x, y, ang, len, half, clip) => { // called with the leaf's own frame set: base at 0, tip at −len
    if (!wear || len < 0.5 && !clip) return; const px = Math.abs(g.getTransform().a) + Math.abs(g.getTransform().b); if (len * px / S0 < 13) return; const q = chance(x + 3.1, y, ang), k = q(), W = wear * 2;
    if (k < 0.09 * W) { g.save(); g.beginPath(); clip(g); g.clip(); const e = g.createLinearGradient(0, -len * (0.55 + 0.25 * q()), 0, -len); e.addColorStop(0, 'rgba(120,82,38,0)'); e.addColorStop(0.45, 'rgba(126,86,40,.75)'); e.addColorStop(1, 'rgba(84,56,28,.95)'); g.fillStyle = e; g.fillRect(-half * 2, -len * 1.1, half * 4, len * 1.2); g.restore(); }
    else if (k < 0.2 * W) { g.save(); g.beginPath(); clip(g); g.clip(); for (let i = 2 + Math.floor(q() * 5); i > 0; i--) { const sx = q.signed() * half * 0.7, sy = -len * (0.15 + 0.7 * q()), R = half * (0.07 + 0.12 * q()); g.fillStyle = 'rgba(196,170,84,.5)'; g.beginPath(); g.arc(sx, sy, R * 1.7, 0, 7); g.fill(); g.fillStyle = 'rgba(82,54,28,.85)'; g.beginPath(); g.arc(sx, sy, R, 0, 7); g.fill(); } g.restore(); }
    else if (k < 0.29 * W) { const n = 1 + Math.floor(q() * 3); for (let i = 0; i < n; i++) { const edge = q() < 0.6, sd = q() < 0.5 ? -1 : 1, sx = sd * half * (edge ? 0.85 : 0.35 * q()), sy = -len * (0.25 + 0.5 * q()), R = half * (edge ? 0.2 + 0.2 * q() : 0.1 + 0.1 * q()); for (const c of [g, gm]) { if (!c) continue; c.save(); if (c === g) { c.beginPath(); clip(c); c.clip(); c.fillStyle = 'rgba(110,76,40,.8)'; c.beginPath(); c.arc(sx, sy, R * 1.25, 0, 7); c.fill(); } else c.setTransform(g.getTransform()); c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.beginPath(); c.arc(sx, sy, R, 0, 7); c.fill(); c.restore(); } } }
  };
  const lensPath = (w, len) => (q) => { q.moveTo(0, 0); q.bezierCurveTo(w, -len * 0.22, w * 0.95, -len * 0.72, 0, -len); q.bezierCurveTo(-w * 0.95, -len * 0.72, -w, -len * 0.22, 0, 0); };
  const cellOrigin = (v) => [(v % 2) * 256 * S0, (1 - Math.floor(v / 2)) * 256 * S0]; // canvas y: UV row 0 is the lower half
  // v16 leaf: two halves shaded differently (the blade folds along the midrib), lighter yellow-green toward the base,
  // a darker rim, curved side veins, a soft sheen band and the odd brown blemish
  const leaf = (x, y, ang, len, wid, h, s, l, vein = true) => {
    [h, s, l] = tone(x, y, ang, h, s, l);
    g.save(); g.translate(x, y); g.rotate(ang);
    const half = (sd, dl) => {
      const grd = g.createLinearGradient(0, 0, 0, -len);
      grd.addColorStop(0, hsl(h - 6, s, l + 6 + dl)); grd.addColorStop(0.55, hsl(h + rng.signed() * 5, s + 3, l + dl)); grd.addColorStop(1, hsl(h + 4, s, l - 6 + dl));
      g.fillStyle = grd; g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(sd * wid, -len * 0.22, sd * wid * 0.95, -len * 0.72, 0, -len); g.lineTo(0, 0); g.fill();
    };
    half(1, 4); half(-1, -5); record(lensPath(wid, len), len, wid * 0.76);
    g.strokeStyle = hsl(h + 6, s, l - 14, 0.5); g.lineWidth = Math.max(0.6, wid * 0.06); g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(wid, -len * 0.22, wid * 0.95, -len * 0.72, 0, -len); g.bezierCurveTo(-wid * 0.95, -len * 0.72, -wid, -len * 0.22, 0, 0); g.stroke();
    if (vein) { g.strokeStyle = hsl(h - 14, s * 0.55, l + 24, 0.6); g.lineWidth = Math.max(0.8, wid * 0.07); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -len * 0.95); g.stroke();
      g.lineWidth = Math.max(0.5, wid * 0.035); g.strokeStyle = hsl(h - 10, s * 0.55, l + 16, 0.45);
      for (let k = 1; k < 6; k++) { const yy = -len * k / 6.5; for (const sd of [1, -1]) { g.beginPath(); g.moveTo(0, yy); g.quadraticCurveTo(sd * wid * 0.35, yy - len * 0.05, sd * wid * 0.72, yy - len * 0.13); g.stroke(); } } }
    if (wid > 6) { g.fillStyle = 'rgba(255,255,240,.07)'; g.beginPath(); g.ellipse(wid * 0.3, -len * 0.45, wid * 0.22, len * 0.28, 0.1, 0, 7); g.fill(); }
    if (rng() < 0.08 && wid > 6) { g.fillStyle = hsl(32, 45, 30, 0.55); g.beginPath(); g.arc(rng.signed() * wid * 0.4, -len * rng.range(0.3, 0.8), wid * rng.range(0.08, 0.16), 0, 7); g.fill(); }
    damage(x, y, ang, len, wid * 0.76, lensPath(wid, len)); g.restore();
  };
  // v19 procedural leaf (core/procleaf.js): superformula outline + cut margin, grown veins, painted curl
  const procDraw = (x, y, ang, len, spec, h, s, l, seedK = 1) => {
    const P = procLeaf(spec, seedK), Lx = len; if (h) [h, s, l] = tone(x, y, ang, h, s, l); // h 0 = the shadow pass
    g.save(); g.translate(x, y); g.rotate(ang); g.scale(Lx, Lx);
    g.beginPath(); P.outline.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath();
    g.save(); g.clip();
    const grd = g.createLinearGradient(0, 0, 0, -1); grd.addColorStop(0, hsl(h - 6, s, l + 7)); grd.addColorStop(0.6, hsl(h, s + 3, l)); grd.addColorStop(1, hsl(h + 4, s, l - 5));
    g.fillStyle = grd; g.fillRect(-1, -1.1, 2, 1.2);
    g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(-1, -1.1, 1, 1.2); // folded: one half a little darker
    if (P.curl) { const cg = g.createLinearGradient(0, -0.6, 0, -1); cg.addColorStop(0, 'rgba(0,0,0,0)'); cg.addColorStop(0.6, `rgba(255,255,230,${0.18 * P.curl})`); cg.addColorStop(1, `rgba(0,0,0,${0.35 * P.curl})`); g.fillStyle = cg; g.fillRect(-1, -1.1, 2, 0.6); }
    record((q) => P.outline.forEach(([px, py], i) => (i ? q.lineTo(px, py) : q.moveTo(px, py))), 1, Math.max(0.05, spec.aspect * 0.5));
    for (const [x0, y0, x1, y1, w] of P.veins) { if (M && w < 0.6) continue; /* close up the fine veins come from the leaf detail map */ g.strokeStyle = hsl(h - 14, s * 0.55, l + 10 + 16 * w, 0.35 + 0.4 * w); g.lineWidth = Math.max(0.6 / Lx, 0.018 * w + 0.002); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
    g.restore();
    g.strokeStyle = hsl(h + 6, s, l - 14, 0.55); g.lineWidth = Math.max(0.5 / Lx, 0.006); g.stroke(); if (h) damage(x, y, ang, 1, Math.max(0.05, spec.aspect * 0.5), (q) => P.outline.forEach(([px, py], i) => (i ? q.lineTo(px, py) : q.moveTo(px, py))));
    g.restore();
  };
  const twig = (x0, y0, x1, y1, w = 2.5, col = hsl(28, 30, 28)) => { const mx = (x0 + x1) / 2 + rng.signed() * 10, my = (y0 + y1) / 2; g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1); g.stroke(); recordTwig([0, 1, 2, 3, 4, 5, 6].map((k) => { const t = k / 6, u = 1 - t; return [u * u * x0 + 2 * u * t * mx + t * t * x1, u * u * y0 + 2 * u * t * my + t * t * y1]; }), w); };
  const maple = (x, y, ang, r, h, l) => procDraw(x, y, ang, r * 2.05, MAPLE_LEAF, h, 78, l); // v27: the real maple outline (was a five-cornered fan)
  const flowerCluster = (cx, cy) => {
    for (let i = 0; i < 7; i++) {
      const x = cx + rng.signed() * 70, y = cy - 40 - rng() * 150, r = 16 + rng() * 10, fh = flowerHue + rng.signed() * 12;
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + rng(); g.fillStyle = hsl(fh, 70, 72 + rng() * 10); g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.55, r * 0.38, a, 0, 7); g.fill(); }
      g.fillStyle = hsl(48, 90, 60); g.beginPath(); g.arc(x, y, r * 0.22, 0, 7); g.fill();
    }
  };
  // ---- clumped canopies (v16) ----
  // opts.mass: one 512² TILEABLE sheet of overlapping leaves for the realistic clump shells (alpha-cut, a few gaps)
  if (opts.mass) {
    const shape = SHAPE_OF(style), items = [];
    for (let i = 0; i < (shape === 'small' ? 1500 : shape === 'needle' ? 1100 : 620); i++) items.push({ x: rng() * 512, y: rng() * 512, ang: rng() * 6.283, k: rng.range(0.75, 1.2), z: rng() });
    items.sort((a, b) => a.z - b.z);
    for (const it of items) for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
      if (Math.abs(it.x + ox - 256) > 300 || Math.abs(it.y + oy - 256) > 300) continue;
      const h = hue + rng.signed() * 7, l = 20 + it.z * 22, x = it.x + ox, y = it.y + oy;
      if (shape === 'maple') maple(x, y, it.ang, 20 * it.k, h, l + 8);
      else if (shape === 'needle') { g.strokeStyle = hsl(h, 40, l); g.lineWidth = 1.6; g.beginPath(); for (let n = 0; n < 7; n++) { const a = it.ang + rng.signed() * 0.6, L = 24 * it.k; g.moveTo(x, y); g.lineTo(x + Math.sin(a) * L, y - Math.cos(a) * L); } g.stroke(); }
      else { const L = (shape === 'small' ? 16 : 34) * it.k, W = (shape === 'small' ? 6 : shape === 'lance' ? 5 : 12) * it.k; leaf(x, y, it.ang, L, W, h, 48, l, false); }
    }
    return c;
  }
  // opts.anime: cells 0–2 = white leaf-cluster silhouettes (pointed leaves fanning from the base, lighter toward the
  // tips, a faint vein), cell 3 = solid white for the shells. All colour comes from COLOR_0 (the painted gradient).
  if (opts.anime) {
    for (let v = 0; v < 4; v++) {
      const [ox, oy] = cellOrigin(v);
      g.save(); g.beginPath(); g.rect(ox, oy, 256 * S0, 256 * S0); g.clip(); g.translate(ox, oy); g.scale(S0, S0);
      if (v === 3) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256); g.restore(); continue; }
      const n = [7, 9, 6][v];
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) : 0.5, ang = (t - 0.5) * 2.3 + rng.signed() * 0.12, L = (150 + rng() * 80) * (1 - 0.35 * Math.abs(t - 0.5) * 2), W = 30 + rng() * 14;
        g.save(); g.translate(128 + (t - 0.5) * 30, 252); g.rotate(ang);
        const grd = g.createLinearGradient(0, 0, 0, -L); grd.addColorStop(0, '#c9c9c9'); grd.addColorStop(0.55, '#eeeeee'); grd.addColorStop(1, '#ffffff');
        g.fillStyle = grd; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(W, -L * 0.25, W * 0.9, -L * 0.7, 0, -L); g.bezierCurveTo(-W * 0.9, -L * 0.7, -W, -L * 0.25, 0, 0); g.fill();
        g.strokeStyle = 'rgba(150,150,150,.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, -L * 0.15); g.lineTo(0, -L * 0.8); g.stroke();
        g.restore();
      }
      g.restore();
    }
    return c;
  }
  // ---- leafy branch card (v16): a branch with side twigs carrying 20–60 leaves of the style's shape, painted back
  // to front with a soft contact shadow under each leaf and lighter leaves in front — one card reads as a full,
  // deep piece of crown, so a tree needs far fewer cards (SpeedTree-style branch cards).
  function branchCell(Bo, v) {
    const shape = Bo.shape || SHAPE_OF(style), N = Math.round((Bo.leaves ?? 40) * (shape === 'small' ? 1.8 : 1)), tw = Math.max(2, Math.round(Bo.twigs ?? 5));
    const flowers = v === 3 && (opts.blossom || ['flowering', 'holly', 'berry', 'hydrangea'].includes(style));
    const bark = hsl(26, 26, 24), items = [], stems = [];
    const path = (x0, y0, ang, len, bend) => (t) => { const a2 = ang + bend * t; return [x0 + Math.sin(ang) * len * t + Math.sin(a2) * len * t * 0.05, y0 - Math.cos(a2) * len * t]; };
    const main = path(128 + rng.signed() * 6, 254, rng.signed() * 0.1, 205 + rng() * 25, rng.signed() * 0.3);
    stems.push([main, 4.2, 1]);
    for (let i = 0; i < tw; i++) { // side twigs, alternating, longer low down
      const t = 0.18 + 0.7 * (i + rng() * 0.6) / tw, q = main(t), side = i % 2 ? 1 : -1;
      stems.push([path(q[0], q[1], side * rng.range(0.55, 1.05), rng.range(70, 105) * (1 - 0.45 * t), rng.signed() * 0.6), 2.4 * (1 - 0.4 * t), 0.85]);
    }
    if (shape === 'needle') { // v34 a conifer bough: a flat fan of twigs, each lined on both sides with short needles
      const all = stems.slice(0, 1); const ts = Math.max(3, Math.round(tw * 0.62)); for (const sd of [1, -1]) for (let i = 0; i < ts; i++) { const t = 0.12 + 0.82 * (i + 0.5 * (sd > 0) + 0.35 * rng()) / ts, q = main(t), a = sd * rng.range(0.7, 1), l = 122 * (1 - 0.72 * t) * rng.range(0.75, 1.1), side = path(q[0], q[1], a, l, -sd * 0.4); all.push([side, 2 * (1 - 0.4 * t), 0.9]); if (l > 62) for (const k of [0.38, 0.62]) { const e = side(k + 0.1 * rng.signed()), o = (rng() < 0.5 ? 1 : -1); all.push([path(e[0], e[1], a + o * 0.65, l * 0.32, -o * 0.3), 1.3, 0.8]); } }
      g.lineCap = 'round'; for (const [f, w] of all) { g.strokeStyle = hsl(24, 24, 22); g.lineWidth = w; g.beginPath(); for (let i = 0; i <= 12; i++) { const q = f(i / 12); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); } g.stroke(); recordTwig(Array.from({ length: 13 }, (_, i) => f(i / 12)), w); }
      const len = 9.5 * Math.sqrt(60 / Math.max(20, Bo.leaves ?? 60)), L = []; for (const [f] of all) { const a = f(0), b = f(1), D = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(D / 2.9); for (let i = 1; i <= n; i++) for (const sd of [1, -1]) L.push([f, i / n, sd, rng()]); } L.sort((a, b) => a[3] - b[3]);
      for (const [f, t, sd, z] of L) { const q = f(t), e = f(Math.min(1, t + 0.03)), b = f(Math.max(0, t - 0.03)), a = Math.atan2(e[0] - b[0], b[1] - e[1]) + sd * (0.85 - 0.5 * t ** 6) + rng.signed() * 0.16, l = len * rng.range(0.8, 1.15) * (1 - 0.3 * t); needle(q[0], q[1], q[0] + Math.sin(a) * l, q[1] - Math.cos(a) * l, 1.7, hue + rng.signed() * 6, 42, 13 + 22 * z + 6 * t, 0.05 + 0.95 * z); }
      return;
    }
    const per = N / stems.length;
    for (const [f, , k] of stems) for (let i = 0; i < per; i++) {
      const t = 0.2 + 0.8 * rng(), q = f(t), q2 = f(Math.min(1, t + 0.02)), dir = Math.atan2(q2[0] - q[0], q[1] - q2[1]);
      const sp = rng.range(0.5, 1.15) * (rng() < 0.5 ? -1 : 1);
      items.push({ x: q[0], y: q[1], ang: dir + sp, k: k * (1 - 0.3 * t) * rng.range(0.8, 1.15), z: rng() });
    }
    for (let i = 0; i < 3; i++) { const q = main(1); items.push({ x: q[0], y: q[1], ang: rng.signed() * 0.5, k: 0.9, z: 0.6 + rng() * 0.4 }); } // tip
    items.sort((a, b) => a.z - b.z);
    g.lineCap = 'round';
    for (const [f, w] of stems) { g.strokeStyle = bark; g.lineWidth = w; g.beginPath(); for (let i = 0; i <= 12; i++) { const q = f(i / 12); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); } g.stroke(); recordTwig(Array.from({ length: 13 }, (_, i) => f(i / 12)), w); }
    const draw = (it, shadow) => {
      const h = hue + rng.signed() * 7, l = 24 + it.z * 18 + rng.signed() * 3, k = it.k;
      if (shadow) { g.save(); g.globalAlpha = 0.28; g.translate(2.5, 3.5); }
      if (shape === 'maple') maple(it.x, it.y, it.ang, 22 * k, shadow ? 0 : h, shadow ? 4 : l + 8);
      else if (shape === 'needle') { g.save(); g.translate(it.x, it.y); g.rotate(it.ang); for (let n = 0; n < 9; n++) { const a = rng.signed() * 0.7, L = 26 * k * rng.range(0.7, 1.1); if (shadow) { g.strokeStyle = '#000'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(a) * L, -Math.cos(a) * L); g.stroke(); } else needle(0, 0, Math.sin(a) * L, -Math.cos(a) * L, 1.6, h, 40, l - 2 + rng() * 8, 0.05 + 0.95 * it.z); } g.restore(); }
      else {
        const L = (shape === 'small' ? 17 : shape === 'lance' ? 40 : 40) * k, W = (shape === 'small' ? 6.5 : shape === 'lance' ? 5.5 : 14) * k;
        if (shadow) { g.fillStyle = '#000'; g.save(); g.translate(it.x, it.y); g.rotate(it.ang); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(W, -L * 0.22, W * 0.95, -L * 0.72, 0, -L); g.bezierCurveTo(-W * 0.95, -L * 0.72, -W, -L * 0.22, 0, 0); g.fill(); g.restore(); }
        else if (shape === 'proc') procDraw(it.x, it.y, it.ang, L * 1.05, opts.leafShape || LEAF_SHAPES.ovate, h, 50, l, 1 + (v % 2));
        else leaf(it.x, it.y, it.ang, L, W, h, 50, l, shape === 'ovate' && k > 0.6);
      }
      if (shadow) g.restore();
    };
    for (const it of items) { Z = 0.05 + 0.95 * it.z; draw(it, true); draw(it, false); } Z = null;
    if (flowers) for (let i = 0; i < 12; i++) { const it = items[Math.floor(rng() * items.length)], r = 9 + rng() * 6, fh = flowerHue + rng.signed() * 12;
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + rng(); g.fillStyle = hsl(fh, 70, 70 + rng() * 12); g.beginPath(); g.ellipse(it.x + Math.cos(a) * r * 0.6, it.y - 10 + Math.sin(a) * r * 0.6, r * 0.55, r * 0.38, a, 0, 7); g.fill(); }
      g.fillStyle = hsl(48, 90, 60); g.beginPath(); g.arc(it.x, it.y - 10, r * 0.22, 0, 7); g.fill(); }
  }
  // v26 hanging shoots (willow): one cell = a curtain W × L metres of thin shoots with long narrow leaves, base to tip up
  // the cell. Cells 0–2 follow one another end to end: every shoot enters and leaves at the same place, and the leaves
  // that cross a join are the same in all of them. Cell 3 is the end, where the shoots run out one by one.
  const strandCell = (v) => {
    const S = opts.strand, W = S.w, L = S.l, k = 256 * 0.968, n = S.shoots || 4, leafL = 0.13 * L / 0.8, end = v === 3, own = makeRng(seed * 31 + v * 7 + 1), items = [];
    const px = (x) => 256 * 0.016 + (x / W) * k, py = (t) => 256 * 0.984 - t * k;
    const X = (s, t) => { const c = makeRng(seed + s * 17 + v * 101), a = c.signed() * 0.05, b = c.signed() * 0.03; return W * ((s + 0.5) / n + a * Math.sin(t * Math.PI * 2) + b * Math.sin(t * Math.PI * 4)); };
    const gap = 0.036 / 0.8, reach = leafL * 1.15 / L;
    for (let s = 0; s < n; s++) {
      const stop = end ? [0.97, 0.62, 0.84, 0.5, 0.74][s % 5] : 1, N = Math.round(1 / gap);
      g.strokeStyle = hsl(58, 38, 34); g.lineWidth = 0.0035 / W * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(px(X(s, -0.02)), py(-0.02));
      for (let i = 0; i <= 24; i++) { const t = (i / 24) * (end ? stop : 1.02); g.lineTo(px(X(s, t)), py(t)); } g.stroke(); recordTwig(Array.from({ length: 13 }, (_, i) => { const t = (i / 12) * (end ? stop : 1.02); return [px(X(s, t)), py(t)]; }), g.lineWidth);
      for (let i = 0; i < N; i++) {
        const t = (i + 0.5) / N, shared = t > 1 - reach, R = shared ? makeRng(seed * 7 + s * 1009 + i * 13) : own, it = [t, s, (i % 2 ? 1 : -1) * R.range(0.22, 0.72), R.range(0.72, 1.12), R.signed(), R(), R()];
        if (shared) items.push([t - 1, ...it.slice(1)]);
        if (t < stop) { if (end) it[3] *= 1 - 0.45 * Math.pow(t / stop, 3); items.push(it); }
      }
    }
    items.sort((a, b) => a[6] - b[6]); // back leaves first and darker
    for (const [t, s, ang, len, hv, tone, z] of items) {
      const LL = leafL * len; g.save(); g.translate(px(X(s, t)), py(t)); g.scale(k / W, k / L);
      g.rotate(ang); const w = LL * 0.1, h = hue + hv * 9, l = 17 + 22 * z + 7 * tone; // metres here, so no pixel-sized strokes: two halves, the lit one paler, a thin midrib
      for (const sd of [1, -1]) { g.fillStyle = hsl(h - (sd > 0 ? 3 : -2), 44, l + (sd > 0 ? 5 : -3)); g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(sd * w, -LL * 0.2, sd * w * 0.9, -LL * 0.6, 0, -LL); g.fill(); }
      Z = 0.05 + 0.95 * z; record((q) => { q.moveTo(0, 0); q.bezierCurveTo(w, -LL * 0.2, w * 0.9, -LL * 0.6, 0, -LL); q.bezierCurveTo(-w * 0.9, -LL * 0.6, -w, -LL * 0.2, 0, 0); }, LL, w * 0.75); Z = null;
      g.strokeStyle = hsl(h - 12, 34, l + 20, 0.7); g.lineWidth = w * 0.16; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -LL * 0.85); g.stroke(); g.restore();
    }
  };
  for (let v = 0; v < 4; v++) {
    hue = baseHue + (opts.hueOffsets?.[v] ?? 0);
    const [ox, oy] = cellOrigin(v);
    g.save(); g.beginPath(); g.rect(ox, oy, 256 * S0, 256 * S0); g.clip(); g.translate(ox, oy); g.scale(S0, S0); zN = 0;
    if (gm) { gm.restore(); gm.save(); gm.setTransform(1, 0, 0, 1, 0, 0); gm.beginPath(); gm.rect(ox, oy, 256 * S0, 256 * S0); gm.clip(); }
    const bx = 128, by = 254;
    if (opts.strand) { strandCell(v); g.restore(); continue; }
    if (opts.branch) { branchCell(opts.branch, v); g.restore(); continue; }
    if (opts.blossom && v === 3) { twig(bx, by, bx, 120); flowerCluster(bx, 230); g.restore(); continue; }
    if (opts.sprig) { // leafy sprig (Arbor, João Paulo Furtado, MIT — re-implemented): twig + side shoots carrying n leaves
      const S = opts.sprig, n = S.n || 8, Lf = (S.len || 0.28) * 256, shape = S.shape || 'ovate';
      const wf = { ovate: 0.3, elliptic: 0.23, lance: 0.09, round: 0.42, bipinnate: 0.3, needle: 0.05 }[shape] ?? 0.3;
      const lf = (x, y, ang, L) => {
        const h = hue + rng.signed() * 7, l = 30 + rng() * 12;
        if (shape === 'bipinnate') { // compound leaf: rachis + leaflet pairs
          g.save(); g.translate(x, y); g.rotate(ang); g.strokeStyle = hsl(h, 40, l - 8); g.lineWidth = 1.3; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L); g.stroke();
          for (let k = 1; k <= 7; k++) { const yy = -L * (0.12 + 0.82 * k / 7), pl = L * 0.22 * Math.sin(Math.PI * Math.pow(k / 8, 0.6)) + 3; for (const sd of [-1, 1]) { g.fillStyle = hsl(h + rng.signed() * 5, 52, l + rng() * 8); g.beginPath(); g.ellipse(sd * pl * 0.5, yy, pl * 0.5, pl * 0.16, sd * 0.35, 0, 7); g.fill(); } }
          g.restore(); return;
        }
        if (shape === 'proc') { procDraw(x, y, ang, L, opts.leafShape, h, 55, l, 1 + (v % 2)); return; }
        leaf(x, y, ang, L, Math.max(1.2, L * wf), h, 55, l, shape !== 'needle' && shape !== 'lance');
      };
      const pts = [];
      const shoot = (x0, y0, ang, length, count, k, w) => {
        const bend = rng.signed() * 0.25, at = (t) => { const a2 = ang + bend * t; return [x0 + Math.sin(a2) * length * t, y0 - Math.cos(a2) * length * t]; };
        g.strokeStyle = hsl(28, 30, 26); g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0);
        for (let i = 1; i <= 8; i++) { const q = at(i / 8); g.lineTo(q[0], q[1]); pts.push(q); } g.stroke(); recordTwig([[x0, y0], ...pts.slice(-8)], w);
        for (let i = 0; i < count; i++) {
          const t = count > 1 ? 0.12 + 0.88 * i / (count - 1) : 1, q = at(t), L = Lf * k * (1 - 0.25 * t) * rng.range(0.85, 1.1);
          const sp = ((S.spread || 50) + rng.signed() * 12) * Math.PI / 180, dir = ang + bend * t;
          if (i === count - 1) lf(q[0], q[1], dir + rng.signed() * 0.2, L);
          else if (S.opposite) { lf(q[0], q[1], dir + sp, L); lf(q[0], q[1], dir - sp, L); }
          else lf(q[0], q[1], dir + (i % 2 ? sp : -sp), L);
        }
      };
      const top = 236 - Lf * 0.55, sides = n >= 5 ? 2 : 1;
      for (let i = 0; i < sides; i++) { const t = 0.2 + 0.3 * i + rng() * 0.06, y = 252 - t * top; shoot(128, y, (i % 2 ? 1 : -1) * rng.range(0.6, 0.85), Math.min(110, (y - 20) * 0.65), Math.max(2, Math.round(n * 0.55)), 0.82, 2); }
      shoot(128, 252, rng.signed() * 0.08, top, n, 1, 2.8);
      if (S.flowers) { const F = S.flowers; for (let i = 0; i < F.n; i++) { const q = pts[Math.floor(rng() * pts.length)], x = Math.min(240, Math.max(16, q[0] + rng.signed() * 30)), y = Math.min(240, Math.max(16, q[1] + rng.signed() * 26)), r = (F.size || 0.12) * 256 * rng.range(0.8, 1.15) * 0.5, fh = (F.hue ?? flowerHue) + rng.signed() * 10;
        for (let k = 0; k < 5; k++) { const a2 = (k / 5) * Math.PI * 2 + rng(); g.fillStyle = hsl(fh, 72, 62 + rng() * 12); g.beginPath(); g.ellipse(x + Math.cos(a2) * r * 0.55, y + Math.sin(a2) * r * 0.55, r * 0.5, r * 0.36, a2, 0, 7); g.fill(); }
        g.fillStyle = hsl(fh + 20, 60, 35); g.beginPath(); g.arc(x, y, r * 0.18, 0, 7); g.fill(); } }
      g.restore(); continue;
    }
    switch (style) {
      case 'proc': { // v19: one procedural leaf per cell (four seeds: the margin and veins differ a little)
        const sp = opts.leafShape || LEAF_SHAPES.ovate, L = 236 / Math.max(1, sp.aspect * 1.05);
        const lay = leafLayout(sp);
        if (lay) { // v22 compound leaf: the leaflets laid out as on the Leaves tab, each drawn as a small procedural leaf
          const Lc = Math.min(225, 236 / Math.max(0.3, lay.width * 1.05)), one = leafShapeOf(sp);
          g.save(); g.translate(bx, by - 2); g.rotate(rng.signed() * 0.05); g.strokeStyle = hsl(hue - 12, 35, 24); g.lineCap = 'round';
          for (const [x0, y0, x1, y1, d] of lay.stems) { g.lineWidth = d >= 2 ? 3.2 : 2; g.beginPath(); g.moveTo(x0 * Lc, y0 * Lc); g.lineTo(x1 * Lc, y1 * Lc); g.stroke(); }
          for (const q of lay.leaves) procDraw(q.x * Lc, q.y * Lc, q.ang, q.len * Lc, one, hue + rng.signed() * 6, 50, 34 + v * 3, v + 1);
          g.restore(); break;
        }
        twig(bx, by, bx, by - 14, 3);
        procDraw(bx, by - 10, rng.signed() * 0.06, Math.min(236, L), sp, hue + rng.signed() * 6, 50, 34 + v * 3, v + 1);
        break;
      }
      case 'ivy': { // v17: one glossy ivy leaf per cell
        const hh = hue + rng.signed() * 6, ll = 18 + v * 3; // v30: the real ivy outline (it had narrow finger lobes)
        g.strokeStyle = hsl(30, 30, 30); g.lineWidth = 4; g.beginPath(); g.moveTo(bx, 254); g.lineTo(bx, 222); g.stroke(); recordTwig([[bx, 254], [bx, 238], [bx, 222]], 4);
        procDraw(bx, 244, rng.signed() * 0.08, 236, IVY_LEAF, hh, 48, ll, v + 1);
        break;
      }
      case 'palm': { // one long narrow leaflet, pre-widened (cards are ~0.16 aspect)
        const grd = g.createLinearGradient(0, 0, 256, 0); grd.addColorStop(0, hsl(hue, 45, 20 + v * 2)); grd.addColorStop(0.5, hsl(hue + 4, 50, 34 + v * 3)); grd.addColorStop(1, hsl(hue, 45, 18 + v * 2));
        g.fillStyle = grd; g.beginPath(); g.moveTo(bx, 254); g.bezierCurveTo(250, 200, 240, 60, bx, 2); g.bezierCurveTo(16, 60, 6, 200, bx, 254); g.fill();
        g.save(); g.translate(bx, 254); record((q) => { q.moveTo(0, 0); q.bezierCurveTo(122, -54, 112, -194, 0, -252); q.bezierCurveTo(-112, -194, -122, -54, 0, 0); }, 252, 90); g.restore();
        g.strokeStyle = hsl(hue - 10, 30, 55, 0.7); g.lineWidth = 6; g.beginPath(); g.moveTo(bx, 254); g.lineTo(bx, 6); g.stroke();
        if (v === 2) { g.fillStyle = hsl(40, 45, 45, 0.6); g.beginPath(); g.moveTo(bx, 2); g.lineTo(200, 40); g.lineTo(56, 40); g.fill(); } // dry tip variant
        break;
      }
      case 'maple': {
        const hues = [hue, hue + 16, hue - 20, hue + 34][v], l = [48, 55, 42, 50][v];
        twig(bx, by, bx, 150);
        for (let i = 0; i < 5; i++) maple(bx + rng.signed() * 40, 200 - rng() * 70, rng.signed() * 0.9, 34 + rng() * 14, hues + rng.signed() * 6, l + rng.signed() * 6);
        break;
      }
      case 'willow': { // long hanging strand; leaves pre-widened because the card is narrow
        twig(bx, by, bx + rng.signed() * 14, 6, 2.2, hsl(hue - 30, 30, 35));
        for (let i = 0; i < 22; i++) { const t = i / 22, y = 248 - t * 236, x = bx + Math.sin(t * 3 + v) * 6; leaf(x, y, (i % 2 ? 1 : -1) * (0.5 + rng() * 0.3), 30 + rng() * 10, 22, hue + rng.signed() * 8, 45, 38 + rng() * 12, false); }
        break;
      }
      case 'needle': {
        { const tx = bx + rng.signed() * 10; g.strokeStyle = hsl(hue - 30, 30, 24); g.lineWidth = 3; g.beginPath(); g.moveTo(bx, by); g.lineTo(tx, 16); g.stroke(); recordTwig([[bx, by], [(bx + tx) / 2, (by + 16) / 2], [tx, 16]], 3); }
        for (let i = 0; i < 150 + v * 20; i++) {
          const t = rng(), y = 250 - t * 230, side = rng() < 0.5 ? -1 : 1, len = (28 + rng() * 36) * (1 - t * 0.5);
          const nh = hue + rng.signed() * 10; needle(bx, y, bx + side * len, y - len * 0.55, 1.5, nh, 40, 20 + rng() * 16, 0.05 + (0.95 * i) / (150 + v * 20));
        }
        break;
      }
      case 'fern': {
        g.strokeStyle = hsl(hue - 10, 35, 28); g.lineWidth = 2.5; g.beginPath(); g.moveTo(bx, by); g.quadraticCurveTo(bx + 12, 120, bx - 6, 8); g.stroke();
        for (let i = 0; i < 16; i++) { const t = i / 16, y = 244 - t * 228, s = (1 - t) * 0.85 + 0.2; leaf(bx, y, -1.25, 64 * s, 10 * s, hue + v * 3, 45, 32, false); leaf(bx, y, 1.25, 64 * s, 10 * s, hue + v * 3, 45, 32, false); }
        break;
      }
      case 'small': { // boxwood: dense tiny oval leaves
        twig(bx, by, bx + rng.signed() * 20, 40, 2);
        for (let i = 0; i < 46; i++) leaf(bx + rng.signed() * 90, 240 - rng() * 210, rng() * 6.28, 22 + rng() * 8, 9, hue + rng.signed() * 8, 45, 24 + rng() * 16, false);
        break;
      }
      case 'holly': { // glossy spiky leaves; variant 3 adds red berries
        twig(bx, by, bx, 120);
        for (let i = 0; i < 6; i++) {
          g.save(); g.translate(bx + rng.signed() * 30, 245 - rng() * 120); g.rotate(rng.signed() * 1.2);
          const L = 70 + rng() * 30, W = 22 + rng() * 6; g.fillStyle = hsl(hue + rng.signed() * 6, 55, 18 + rng() * 10);
          g.beginPath(); g.moveTo(0, 0);
          for (let k = 1; k <= 5; k++) g.lineTo((k % 2 ? W : W * 0.55), -L * k / 6);
          g.lineTo(0, -L); for (let k = 5; k >= 1; k--) g.lineTo(-(k % 2 ? W : W * 0.55), -L * k / 6); g.closePath(); g.fill();
          g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.ellipse(-W * 0.25, -L * 0.45, W * 0.25, L * 0.25, 0, 0, 7); g.fill();
          g.strokeStyle = hsl(hue, 30, 45, 0.6); g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -L); g.stroke(); g.restore();
        }
        if (v === 3) for (let i = 0; i < 9; i++) { const x = bx + rng.signed() * 26, y = 175 + rng.signed() * 26, r = 9 + rng() * 3; const rg = g.createRadialGradient(x - 3, y - 3, 1, x, y, r); rg.addColorStop(0, hsl(flowerHue + 10, 90, 70)); rg.addColorStop(1, hsl(flowerHue, 85, 38)); g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
        break;
      }
      case 'berry': { // small leaves; variant 3 = berry cluster
        twig(bx, by, bx + rng.signed() * 16, 60, 2);
        for (let i = 0; i < 18; i++) leaf(bx + rng.signed() * 70, 240 - rng() * 190, rng.signed() * 1.6, 34 + rng() * 12, 13, hue + rng.signed() * 8, 45, 28 + rng() * 14);
        if (v === 3) for (let i = 0; i < 14; i++) { const x = bx + rng.signed() * 50, y = 150 + rng.signed() * 60, r = 10 + rng() * 4; const rg = g.createRadialGradient(x - 3, y - 4, 1, x, y, r); rg.addColorStop(0, hsl(flowerHue, 45, 70)); rg.addColorStop(1, hsl(flowerHue, 55, 28)); g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = hsl(flowerHue, 30, 20); g.beginPath(); g.arc(x, y - r * 0.7, 2, 0, 7); g.fill(); }
        break;
      }
      case 'hydrangea': // broad leaves; variant 3 = mophead bloom of 4-petal florets
        if (v === 3) {
          for (let i = 0; i < 70; i++) { const a = rng() * 6.28, rr = Math.sqrt(rng()) * 105, x = bx + Math.cos(a) * rr, y = 130 + Math.sin(a) * rr * 0.9, fh = flowerHue + rng.signed() * 18, s = 9 + rng() * 5;
            for (let k = 0; k < 4; k++) { const pa = k * Math.PI / 2 + a; g.fillStyle = hsl(fh, 55, 62 + rng() * 14); g.beginPath(); g.ellipse(x + Math.cos(pa) * s * 0.6, y + Math.sin(pa) * s * 0.6, s * 0.6, s * 0.42, pa, 0, 7); g.fill(); }
            g.fillStyle = hsl(fh, 40, 85); g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); }
          break;
        }
        twig(bx, by, bx, 120);
        for (let i = 0; i < 4; i++) leaf(bx + rng.signed() * 24, 252 - rng() * 90, rng.signed() * 1.1, 110 + rng() * 30, 42, hue + rng.signed() * 5, 45, 30 + rng() * 10);
        break;
      case 'sage': // narrow grey-green leaves
        twig(bx, by, bx + rng.signed() * 10, 40, 2, hsl(30, 15, 40));
        for (let i = 0; i < 16 + v * 3; i++) leaf(bx + rng.signed() * 50, 245 - rng() * 205, rng.signed() * 1.0, 50 + rng() * 25, 9, hue + rng.signed() * 6, 16, 52 + rng() * 12, false);
        break;
      case 'flowering':
        if (v === 3) { twig(bx, by, bx, 120); flowerCluster(bx, 230); break; }
      // falls through: leafy variants
      default: { // broadleaf cluster
        const n = [7, 5, 3, 9][v], big = [1, 1.2, 1.1, 0.85][v];
        twig(bx, by, bx + rng.signed() * 10, 120);
        for (let i = 0; i < n; i++) leaf(bx + rng.signed() * 24, 250 - rng() * 140, rng.signed() * 1.3, (70 + rng() * 40) * big, (24 + rng() * 10) * big, hue + rng.signed() * 6, 48, 30 + rng() * 14);
      }
    }
    g.restore();
  }
  if (M) c.leafCoords = M;
  return c;
}
