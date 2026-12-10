// Canvas textures: bark and grass-ground material sets (baked by core/texgen.js), leaf cards, UV checker.
import { makeRng } from './core/rng.js';

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

import { bake, normalsFromHeight, occlusion, hueRotate, barkTexel, groundTexel, BARK_DEPTH, GROUND_DEPTH, GROUND_STYLES } from './core/texgen.js';
import { png16 } from './core/png.js';
export { BARK_DEPTH, GROUND_DEPTH, GROUND_STYLES };

// ---------- material sets (albedo + normal + 16-bit height + AO + roughness) ----------
// Bark tiles are 256 × 512 (1 wide × 2 long: the trunk UVs wrap barkTexWorld/2 m around per barkTexWorld m along);
// ground tiles are 512². Heights are authored by the texel programs (not guessed from colour), normals come
// from the same height (Sobel) at the same depth the parallax uses, and AO is darkened into the albedo a little
// for engines without parallax.
export const BARK_STYLES = ['oak', 'pine', 'birch', 'aspen', 'beech', 'cherry', 'plane', 'eucalyptus', 'redwood', 'shagbark', 'cork', 'mossy', 'smooth', 'palm'];
function canvasFrom(W, H, fill) { const c = cv(W, H), g = c.getContext('2d'), img = g.createImageData(W, H); fill(img.data); g.putImageData(img, 0, 0); return c; }
function materialSet(M, depth, { hue = 0, aoMix = 0.45 } = {}) {
  const { W, H, alb, h, ro } = M, n = W * H, ao = occlusion(h, W, H), o = { r: 0, g: 0, b: 0 };
  const albedo = canvasFrom(W, H, (d) => { for (let i = 0; i < n; i++) { o.r = alb[i * 3]; o.g = alb[i * 3 + 1]; o.b = alb[i * 3 + 2]; hueRotate(o, hue); const k = 1 - aoMix * (1 - ao[i]); d[i * 4] = o.r * k * 255; d[i * 4 + 1] = o.g * k * 255; d[i * 4 + 2] = o.b * k * 255; d[i * 4 + 3] = 255; } });
  const height = canvasFrom(W, H, (d) => { for (let i = 0; i < n; i++) { const v = Math.round(h[i] * 65535); d[i * 4] = v >> 8; d[i * 4 + 1] = v & 255; d[i * 4 + 2] = 0; d[i * 4 + 3] = 255; } }); // 16-bit, R = high byte
  const normal = canvasFrom(W, H, (d) => d.set(normalsFromHeight(h, W, H, depth)));
  const grey = (a, k = 1) => canvasFrom(W, H, (d) => { for (let i = 0; i < n; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = a[i] * k * 255; d[i * 4 + 3] = 255; } });
  return { albedo, normal, height, ao: grey(ao), roughness: grey(ro), height16: () => png16(h, W, H), depth, W, H };
}
export const barkMaps = (style = 'oak', hue = 28, seed = 1) => materialSet(bake(256, 512, barkTexel(style, seed)), BARK_DEPTH[style] ?? 0.06, { hue: hue - 28 });
// opts: { style, cg, ct, dry (sRGB 0..1 arrays), dryFrac, cover, short, seed } — see texgen groundTexel
export const groundMaps = (opts) => materialSet(bake(512, 512, groundTexel(opts)), GROUND_DEPTH[opts.style] ?? 0.05, { aoMix: 0.35 });
// species colours are { h, s (0..1), l (0..1) } → sRGB 0..1
export function hslRgb({ h, s, l }) { const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return [f(0), f(8), f(4)]; }

export function checkerCanvas() {
  const c = cv(512, 512), g = c.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#2b2f36' : '#d9dde3'; g.fillRect(x * 64, y * 64, 64, 64); }
  g.font = 'bold 20px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#ffb347' : '#d0461f'; g.fillText(String.fromCharCode(65 + x) + (8 - y), x * 64 + 32, y * 64 + 32); }
  g.strokeStyle = '#38d1ff'; g.lineWidth = 6; g.strokeRect(3, 3, 506, 506);
  return c;
}

// ======================= Foliage atlas (2x2 variants, 512px) =======================
// UV cell v -> (v%2, floor(v/2)) * 0.5 with v=0 at the bottom of the image (CanvasTexture flipY).
// Inside a cell the stem/attach point is at the bottom centre.
export function leafAtlasCanvas(style = 'broadleaf', hue = 105, seed = 3, flowerHue = 330, opts = {}) {
  const baseHue = hue;
  const c = cv(512, 512), g = c.getContext('2d'), rng = makeRng(seed);
  const cellOrigin = (v) => [(v % 2) * 256, (1 - Math.floor(v / 2)) * 256]; // canvas y: UV row 0 is the lower half
  const leaf = (x, y, ang, len, wid, h, s, l, vein = true) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    const grd = g.createLinearGradient(-wid, 0, wid, 0);
    grd.addColorStop(0, hsl(h + rng.signed() * 6, s, l - 9)); grd.addColorStop(0.5, hsl(h, s + 4, l + 7)); grd.addColorStop(1, hsl(h + rng.signed() * 6, s, l - 11));
    g.fillStyle = grd; g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(wid, -len * 0.22, wid * 0.95, -len * 0.72, 0, -len);
    g.bezierCurveTo(-wid * 0.95, -len * 0.72, -wid, -len * 0.22, 0, 0); g.fill();
    if (vein) { g.strokeStyle = hsl(h - 8, s * 0.6, l + 20, 0.55); g.lineWidth = 1.1; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -len * 0.95); g.stroke();
      g.lineWidth = 0.6; for (let k = 1; k < 5; k++) { const yy = -len * k / 5.5; g.beginPath(); g.moveTo(0, yy); g.lineTo(wid * 0.6, yy - len * 0.08); g.moveTo(0, yy); g.lineTo(-wid * 0.6, yy - len * 0.08); g.stroke(); } }
    g.restore();
  };
  const twig = (x0, y0, x1, y1, w = 2.5, col = hsl(28, 30, 28)) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + rng.signed() * 10, (y0 + y1) / 2, x1, y1); g.stroke(); };
  const maple = (x, y, ang, r, h, l) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = hsl(h, 80, l); g.beginPath();
    const lobes = [[0, 1], [0.62, 0.72], [0.95, 0.15], [0.45, -0.05], [0, -0.05]];
    g.moveTo(0, 0);
    for (const sgn of [1, -1]) { for (const [lx, ly] of sgn > 0 ? lobes : lobes.slice().reverse()) g.lineTo(sgn * lx * r * 0.9 + rng.signed() * 2, -ly * r * 1.6 - r * 0.25 + rng.signed() * 2); }
    g.closePath(); g.fill();
    g.strokeStyle = hsl(h - 10, 60, l - 18, 0.6); g.lineWidth = 1; for (const a of [-0.9, -0.45, 0, 0.45, 0.9]) { g.beginPath(); g.moveTo(0, -r * 0.25); g.lineTo(Math.sin(a) * r * 1.2, -r * 0.25 - Math.cos(a) * r * 1.3); g.stroke(); }
    g.restore();
  };
  const flowerCluster = (cx, cy) => {
    for (let i = 0; i < 7; i++) {
      const x = cx + rng.signed() * 70, y = cy - 40 - rng() * 150, r = 16 + rng() * 10, fh = flowerHue + rng.signed() * 12;
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + rng(); g.fillStyle = hsl(fh, 70, 72 + rng() * 10); g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.55, r * 0.38, a, 0, 7); g.fill(); }
      g.fillStyle = hsl(48, 90, 60); g.beginPath(); g.arc(x, y, r * 0.22, 0, 7); g.fill();
    }
  };
  for (let v = 0; v < 4; v++) {
    hue = baseHue + (opts.hueOffsets?.[v] ?? 0);
    const [ox, oy] = cellOrigin(v);
    g.save(); g.beginPath(); g.rect(ox, oy, 256, 256); g.clip(); g.translate(ox, oy);
    const bx = 128, by = 254;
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
        leaf(x, y, ang, L, Math.max(1.2, L * wf), h, 55, l, shape !== 'needle' && shape !== 'lance');
      };
      const pts = [];
      const shoot = (x0, y0, ang, length, count, k, w) => {
        const bend = rng.signed() * 0.25, at = (t) => { const a2 = ang + bend * t; return [x0 + Math.sin(a2) * length * t, y0 - Math.cos(a2) * length * t]; };
        g.strokeStyle = hsl(28, 30, 26); g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0);
        for (let i = 1; i <= 8; i++) { const q = at(i / 8); g.lineTo(q[0], q[1]); pts.push(q); } g.stroke();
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
      case 'palm': { // one long narrow leaflet, pre-widened (cards are ~0.16 aspect)
        const grd = g.createLinearGradient(0, 0, 256, 0); grd.addColorStop(0, hsl(hue, 45, 20 + v * 2)); grd.addColorStop(0.5, hsl(hue + 4, 50, 34 + v * 3)); grd.addColorStop(1, hsl(hue, 45, 18 + v * 2));
        g.fillStyle = grd; g.beginPath(); g.moveTo(bx, 254); g.bezierCurveTo(250, 200, 240, 60, bx, 2); g.bezierCurveTo(16, 60, 6, 200, bx, 254); g.fill();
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
        g.strokeStyle = hsl(hue - 30, 30, 24); g.lineWidth = 3; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx + rng.signed() * 10, 16); g.stroke();
        for (let i = 0; i < 150 + v * 20; i++) {
          const t = rng(), y = 250 - t * 230, side = rng() < 0.5 ? -1 : 1, len = (28 + rng() * 36) * (1 - t * 0.5);
          g.strokeStyle = hsl(hue + rng.signed() * 10, 40, 20 + rng() * 16); g.lineWidth = 1.5;
          g.beginPath(); g.moveTo(bx, y); g.lineTo(bx + side * len, y - len * 0.55); g.stroke();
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
  return c;
}
