// Per-texel procedural materials: periodic value noise, fBm, periodic Voronoi and small "texel programs" that write
// colour (sRGB 0..1), height (0..1, white = high) and roughness for one texel, then bake to typed arrays with
// matching tangent-space normals and ambient occlusion. Ported from the Parallax Texture Generator
// (dstewart3919.github.io/parallax-texture-generator, the same team) and extended to non-square tiles: bark tiles
// are 1 wide × 2 long, so features use lattice periods (p, 2p) to stay round. Every program tiles in u and v.
// Pure JS (no DOM, no three.js): textures.js turns the arrays into canvases.

export const ss = (a, b, x) => { let t = (x - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
export const cl = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export function hash(x, y, s) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
// periodic value noise, lattice period px × py
export function vn(x, y, px, py, s) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const nz = (u, v, pu, pv, s) => vn(u * pu, v * pv, pu, pv, s);
export function fbm(u, v, pu, pv, o, s) { let a = 0.5, t = 0, n = 0, fu = pu, fv = pv; for (let i = 0; i < o; i++) { t += a * vn(u * fu, v * fv, fu, fv, s + i * 131); n += a; a *= 0.5; fu *= 2; fv *= 2; } return t / n; }
export const ridged = (u, v, pu, pv, o, s) => 1 - Math.abs(2 * fbm(u, v, pu, pv, o, s) - 1);
// periodic Voronoi on an nx × ny grid of jittered points. vor() leaves its result in VR:
// d1/d2 = nearest / second distance (grid units), id = cell id, cx/cy = nearest point (grid units).
export const VR = { d1: 0, d2: 0, id: 0, cx: 0, cy: 0 };
export function cells(nx, ny, s, j = 0.9) {
  const p = new Float32Array(nx * ny * 2);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const k = (y * nx + x) * 2; p[k] = x + 0.5 + (hash(x, y, s) - 0.5) * j; p[k + 1] = y + 0.5 + (hash(x, y, s + 77) - 0.5) * j; }
  return { nx, ny, p };
}
// ax / ay scale distances along x / y: ax > 1 makes cells long in y (vertical plates)
export function vor(C, u, v, ay = 1, ax = 1) {
  const { nx, ny } = C, x = u * nx, y = v * ny, xi = Math.floor(x), yi = Math.floor(y);
  const RI = Math.min(4, Math.ceil(Math.max(1, ay))), RJ = Math.min(4, Math.ceil(Math.max(1, ax)));
  let d1 = 1e9, d2 = 1e9;
  for (let dj = -RJ; dj <= RJ; dj++) for (let di = -RI; di <= RI; di++) {
    const ci = xi + di, cj = yi + dj, wi = ((ci % nx) + nx) % nx, wj = ((cj % ny) + ny) % ny, k = (wj * nx + wi) * 2;
    const px = C.p[k] + ci - wi, py = C.p[k + 1] + cj - wj, dx = (px - x) * ax, dy = (py - y) * ay, d = Math.sqrt(dx * dx + dy * dy);
    if (d < d1) { d2 = d1; d1 = d; VR.id = wj * nx + wi; VR.cx = px; VR.cy = py; } else if (d < d2) d2 = d;
  }
  VR.d1 = d1; VR.d2 = d2;
}
// texel helpers (o = { r, g, b, h, ro })
export const rgb = (o, r, g, b) => { o.r = r; o.g = g; o.b = b; };
export const shade = (o, k) => { o.r *= k; o.g *= k; o.b *= k; };
export const mixv = (o, r, g, b, t) => { if (t > 0) { o.r += (r - o.r) * t; o.g += (g - o.g) * t; o.b += (b - o.b) * t; } };
const mixc = (o, c, t) => mixv(o, c[0], c[1], c[2], t);

// ---------- baking ----------
// run a texel program over a W × H tile (u across, v down; both 0..1)
export function bake(W, H, texel) {
  const alb = new Float32Array(W * H * 3), h = new Float32Array(W * H), ro = new Float32Array(W * H), o = { r: 0, g: 0, b: 0, h: 0, ro: 0.9 };
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    o.ro = 0.9; texel(x / W, y / H, o);
    alb[i * 3] = cl(o.r, 0, 1); alb[i * 3 + 1] = cl(o.g, 0, 1); alb[i * 3 + 2] = cl(o.b, 0, 1); h[i] = cl(o.h, 0, 1); ro[i] = cl(o.ro, 0.03, 1);
  }
  return { W, H, alb, h, ro };
}
function boxBlur(a, W, H, r) { // wrapping separable box blur, two passes
  r = Math.max(1, Math.min(Math.round(r), (Math.min(W, H) >> 1) - 1));
  const b = a.slice(), t = new Float32Array(W * H), w = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { const o = y * W; let s = 0; for (let k = -r; k <= r; k++) s += b[o + ((k % W) + W) % W]; for (let x = 0; x < W; x++) { t[o + x] = s / w; s += b[o + ((x + r + 1) % W)] - b[o + (((x - r) % W) + W) % W]; } }
    for (let x = 0; x < W; x++) { let s = 0; for (let k = -r; k <= r; k++) s += t[(((k % H) + H) % H) * W + x]; for (let y = 0; y < H; y++) { b[y * W + x] = s / w; s += t[((y + r + 1) % H) * W + x] - t[((((y - r) % H) + H) % H) * W + x]; } }
  }
  return b;
}
// tangent-space normals (OpenGL, green up) by Sobel. D = height range as a fraction of the tile WIDTH (square texels)
export function normalsFromHeight(h, W, H, D) {
  const out = new Uint8ClampedArray(W * H * 4), s = (D * W) / 8;
  for (let y = 0; y < H; y++) {
    const ym = ((y - 1 + H) % H) * W, y0 = y * W, yp = ((y + 1) % H) * W;
    for (let x = 0; x < W; x++) {
      const xm = (x - 1 + W) % W, xp = (x + 1) % W;
      const dx = h[ym + xp] + 2 * h[y0 + xp] + h[yp + xp] - (h[ym + xm] + 2 * h[y0 + xm] + h[yp + xm]);
      const dy = h[yp + xm] + 2 * h[yp + x] + h[yp + xp] - (h[ym + xm] + 2 * h[ym + x] + h[ym + xp]);
      const nx = -dx * s, ny = dy * s, il = 1 / Math.sqrt(nx * nx + ny * ny + 1), k = (y0 + x) * 4;
      out[k] = (nx * il * 0.5 + 0.5) * 255; out[k + 1] = (ny * il * 0.5 + 0.5) * 255; out[k + 2] = (il * 0.5 + 0.5) * 255; out[k + 3] = 255;
    }
  }
  return out;
}
// ambient occlusion: how far each texel sits below its blurred neighbourhood at four scales (1 = open)
export function occlusion(h, W, H, strength = 1) {
  const occ = new Float32Array(W * H);
  for (const [r, w] of [[W / 256, 0.6], [W / 96, 0.9], [W / 40, 1.1], [W / 16, 1.2]]) { const b = boxBlur(h, W, H, r); for (let i = 0; i < W * H; i++) { const d = b[i] - h[i]; if (d > 0) occ[i] += d * w; } }
  for (let i = 0; i < W * H; i++) occ[i] = cl(1 - occ[i] * 2.2 * strength, 0, 1);
  return occ;
}
// rotate an sRGB colour's hue by deg (around the grey axis)
export function hueRotate(o, deg) {
  if (!deg) return;
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), k = (1 - c) / 3, q = Math.sqrt(1 / 3) * s;
  const { r, g, b } = o;
  o.r = r * (c + k) + g * (k - q) + b * (k + q); o.g = r * (k + q) + g * (c + k) + b * (k - q); o.b = r * (k - q) + g * (k + q) + b * (c + k);
}

// ---------- bark (tile = 1 wide × 2 long) ----------
// depth = relief as a fraction of the tile width: used for the normal map and as the parallax depth
export const BARK_DEPTH = { smooth: 0.012, beech: 0.015, birch: 0.02, aspen: 0.02, plane: 0.025, cherry: 0.025, eucalyptus: 0.025, palm: 0.05, pine: 0.07, oak: 0.08, mossy: 0.08, redwood: 0.08, shagbark: 0.09, cork: 0.1 };
export function barkTexel(style, seed = 1) {
  const s = seed * 7 + style.length * 131;
  const lichen = (u, v, o, amt) => { const lc = amt * ss(0.55, 0.7, fbm(u, v, 6, 12, 4, s + 9)); mixv(o, 0.55, 0.62, 0.35, lc); o.h += 0.02 * lc; };
  // vertical furrows (Parallax Texture Generator "Tree bark" oak): ridged value noise stretched along the trunk,
  // two octaves, wobbled sideways so ridges wander and merge
  const furrows = (u, v, k, along, depth) => {
    const wu = u + 0.05 * (fbm(u, v, 2, 4, 3, s + 1) - 0.5), n = 0.7 * vn(wu * k, v * along, k, along, s + 2) + 0.3 * vn(wu * k * 2, v * along * 2, k * 2, along * 2, s + 3), rd = 1 - Math.abs(2 * n - 1);
    return { rd, h: 0.25 + 0.6 * Math.pow(rd, 0.6) * depth + 0.25 * (1 - depth) };
  };
  switch (style) {
    case 'oak': case 'mossy': { const C = cells(6, 6, s + 3); return (u, v, o) => {
      // long blocky ridges split by deep, wandering fissures: elongated Voronoi plates + the generator's ridged furrows
      const { rd } = furrows(u, v, 8, 3, 1), wu = u + 0.03 * (fbm(u, v, 3, 6, 3, s + 6) - 0.5);
      vor(C, wu, v, 1, 2.2); const e = (VR.d2 - VR.d1) * 0.5, blk = Math.pow(ss(0.05, 0.42, e + 0.12 * (rd - 0.5)), 0.7);
      const h = 0.18 + 0.62 * blk + 0.12 * rd * blk + 0.04 * (vn(u * 48, v * 12, 48, 12, s + 7) - 0.5);
      const t = 0.8 + 0.25 * fbm(u, v, 24, 48, 3, s + 4); rgb(o, 0.32 * t, 0.26 * t, 0.2 * t); mixv(o, 0.44 * t, 0.41 * t, 0.36 * t, ss(0.5, 0.9, blk) * 0.5 * (0.6 + 0.4 * hash(VR.id, 2, s))); // greyer plate tops
      shade(o, 0.15 + 1 * h); o.h = h; o.ro = 0.92;
      if (style === 'mossy') { const m = ss(0.42, 0.62, fbm(u, v, 4, 8, 4, s + 11)) * (0.4 + 0.6 * (1 - rd)), lump = nz(u, v, 96, 192, s + 12); mixv(o, 0.2 * (0.8 + 0.4 * lump), 0.32 * (0.8 + 0.4 * lump), 0.1, m); o.h += 0.08 * m * (0.6 + 0.4 * lump); o.ro = mix(o.ro, 0.98, m); }
      else lichen(u, v, o, 0.12);
    }; }
    case 'pine': { const C = cells(5, 10, s + 3); return (u, v, o) => { // red plates between dark fissures
      const { h: h0 } = furrows(u, v, 5, 4, 0.6); vor(C, u, v, 1, 3.5);
      const h = mix(h0, 0.4 + 0.5 * ss(0.02, 0.1, (VR.d2 - VR.d1) * 0.5), 0.7), t = 0.8 + 0.25 * fbm(u, v, 24, 48, 3, s + 4), hr = hash(VR.id, 3, s);
      rgb(o, (0.45 + 0.06 * hr) * t, (0.26 + 0.03 * hr) * t, 0.16 * t); shade(o, 0.3 + 0.85 * h); o.h = h + 0.03 * (fbm(u, v, 16, 32, 3, s + 6) - 0.5); o.ro = 0.9; lichen(u, v, o, 0.06);
    }; }
    case 'birch': case 'aspen': { const E = cells(3, 6, s + 8); return (u, v, o) => { // white skin, horizontal lenticels, dark patches / eye scars
      const b = fbm(u, v, 4, 8, 4, s); if (style === 'birch') { rgb(o, 0.82 + 0.08 * b, 0.82 + 0.08 * b, (0.82 + 0.08 * b) * 0.97); } else rgb(o, (0.74 + 0.08 * b) * 0.97, 0.78 + 0.08 * b, (0.7 + 0.08 * b) * 0.92);
      o.h = 0.6 + 0.05 * (b - 0.5); o.ro = 0.6;
      const len = ss(style === 'birch' ? 0.88 : 0.92, 0.95, vn(u * 6, v * 180, 6, 180, s + 2)); shade(o, 1 - 0.7 * len); o.h -= 0.04 * len;
      if (style === 'birch') { const pat = ss(0.62, 0.7, fbm(u, v, 3, 6, 5, s + 3)); mixv(o, 0.1, 0.1, 0.1, pat * 0.9); o.h -= 0.03 * pat; }
      else { vor(E, u, v, 2.2, 1); if (hash(VR.id, 5, s) < 0.45) { const eye = ss(0.3, 0.12, VR.d1); mixv(o, 0.1, 0.1, 0.09, eye); o.h -= 0.06 * eye; } }
    }; }
    case 'beech': return (u, v, o) => { // smooth silver-grey with soft mottling
      const b = fbm(u, v, 3, 6, 5, s), m = ss(0.55, 0.7, fbm(u, v, 8, 16, 3, s + 1)), t = 0.85 + 0.2 * b;
      rgb(o, 0.58 * t, 0.58 * t, 0.56 * t); mixv(o, 0.42, 0.46, 0.4, m * 0.5);
      const ring = ss(0.9, 0.97, vn(u * 2, v * 40, 2, 40, s + 2)); shade(o, 1 - 0.15 * ring);
      o.h = 0.55 + 0.05 * (b - 0.5) - 0.02 * ring; o.ro = 0.7; lichen(u, v, o, 0.1);
    };
    case 'cherry': return (u, v, o) => { // glossy red-brown, wide horizontal lenticels, peeling bands
      const t = 0.82 + 0.25 * fbm(u, v, 6, 12, 4, s); rgb(o, 0.36 * t, 0.17 * t, 0.13 * t); o.h = 0.5 + 0.04 * (t - 0.95); o.ro = 0.45;
      const len = ss(0.8, 0.9, vn(u * 3, v * 110, 3, 110, s + 2)); mixv(o, 0.55, 0.42, 0.32, len * 0.85); o.h += 0.05 * len;
      const band = ss(0.72, 0.82, vn(u * 1, v * 14, 1, 14, s + 3)); mixv(o, 0.5, 0.32, 0.26, band * 0.25); o.h += 0.04 * band;
      const edge = ss(0.7, 0.72, vn(u * 1, v * 14, 1, 14, s + 3)) * (1 - band); shade(o, 1 - 0.2 * edge);
    };
    case 'plane': { const C = cells(4, 8, s + 3); const PAL = [[0.48, 0.47, 0.38], [0.78, 0.74, 0.6], [0.55, 0.5, 0.43], [0.62, 0.66, 0.5], [0.7, 0.68, 0.58]]; return (u, v, o) => { // camouflage of peeled plates
      vor(C, u + 0.04 * (fbm(u, v, 3, 6, 3, s + 7) - 0.5), v + 0.04 * (fbm(u, v, 3, 6, 3, s + 8) - 0.5), 1, 1.2); const e = (VR.d2 - VR.d1) * 0.5, c = PAL[Math.floor(hash(VR.id, 1, s) * PAL.length)], t = 0.9 + 0.15 * fbm(u, v, 12, 24, 3, s + 4);
      rgb(o, c[0] * t, c[1] * t, c[2] * t); const rim = ss(0.03, 0.0, e); shade(o, 1 - 0.15 * rim);
      o.h = 0.5 + 0.08 * hash(VR.id, 2, s) + 0.04 * ss(0.0, 0.05, e) - 0.04 * rim; o.ro = 0.75;
    }; }
    case 'eucalyptus': return (u, v, o) => { // smooth, multicolour, vertical streaks and peeling strips
      const a = fbm(u, v, 2, 4, 4, s), b = fbm(u, v, 3, 6, 4, s + 1);
      rgb(o, 0.82, 0.78, 0.68); mixv(o, 0.6, 0.62, 0.6, ss(0.4, 0.6, a)); mixv(o, 0.75, 0.55, 0.45, ss(0.55, 0.7, b) * 0.8); mixv(o, 0.5, 0.56, 0.48, ss(0.6, 0.75, a * b * 2) * 0.6);
      const streak = vn(u * 24, v * 3, 24, 3, s + 2); shade(o, 0.92 + 0.12 * streak);
      const strip = ss(0.72, 0.8, vn(u * 4, v * 5, 4, 5, s + 3)); mixv(o, 0.62, 0.5, 0.4, strip * 0.7); o.h = 0.5 + 0.04 * (a - 0.5) + 0.06 * strip; o.ro = 0.55;
    };
    case 'redwood': return (u, v, o) => { // deep fibrous red ridges
      const { rd, h: h0 } = furrows(u, v, 12, 4, 0.9), fib = vn(u * 64, v * 3, 64, 3, s + 7), h = h0 * (0.85 + 0.15 * fib);
      const t = 0.8 + 0.25 * fbm(u, v, 24, 48, 3, s + 4); rgb(o, 0.46 * t, 0.22 * t, 0.14 * t); shade(o, 0.3 + 0.85 * h); o.h = h; o.ro = 0.95;
      mixv(o, 0.3, 0.2, 0.16, (1 - rd) * 0.3);
    };
    case 'shagbark': { const C = cells(6, 4, s + 3); return (u, v, o) => { // long grey plates lifting at their ends
      vor(C, u, v, 1, 6); const e = (VR.d2 - VR.d1) * 0.5, along = Math.abs(v * C.ny - VR.cy), lift = ss(0.6, 1.4, along);
      const h = 0.2 + 0.5 * ss(0.02, 0.09, e) + 0.18 * lift * ss(0.02, 0.06, e), t = 0.8 + 0.25 * fbm(u, v, 20, 40, 3, s + 4);
      rgb(o, 0.45 * t, 0.43 * t, 0.4 * t); shade(o, 0.3 + 0.85 * h); o.h = h + 0.03 * (vn(u * 40, v * 6, 40, 6, s + 5) - 0.5); o.ro = 0.92; lichen(u, v, o, 0.08);
    }; }
    case 'cork': { const C = cells(5, 8, s + 3); return (u, v, o) => { // thick blocks split by deep fissures
      vor(C, u, v, 1, 1.4); const e = (VR.d2 - VR.d1) * 0.5 + 0.03 * (fbm(u, v, 12, 24, 3, s + 1) - 0.5), blk = ss(0.02, 0.12, e), t = 0.82 + 0.25 * fbm(u, v, 16, 32, 4, s + 4);
      rgb(o, 0.6 * t, 0.55 * t, 0.48 * t); mixv(o, 0.25, 0.18, 0.13, 1 - blk); o.h = 0.15 + 0.75 * blk + 0.05 * (fbm(u, v, 24, 48, 3, s + 5) - 0.5); shade(o, 0.45 + 0.6 * o.h); o.ro = 0.95;
    }; }
    case 'palm': return (u, v, o) => { // fibrous trunk with leaf-scar rings
      const rv = v * 8 + 0.06 * (fbm(u, v, 2, 4, 3, s) - 0.5), fr = rv - Math.floor(rv), gap = Math.min(fr, 1 - fr), groove = 1 - ss(0, 0.07, gap), fib = vn(u * 40, v * 16, 40, 16, s + 2);
      const t = 0.8 + 0.2 * fbm(u, v, 8, 16, 3, s + 3); rgb(o, 0.5 * t, 0.44 * t, 0.36 * t); shade(o, 0.85 + 0.25 * fib); mixv(o, 0.25, 0.2, 0.16, groove * 0.7);
      o.h = 0.55 + 0.1 * fib - 0.35 * groove; o.ro = 0.9;
    };
    default: return (u, v, o) => { // smooth
      const b = fbm(u, v, 4, 8, 5, s), t = 0.85 + 0.25 * b; rgb(o, 0.45 * t, 0.38 * t, 0.3 * t);
      const ring = ss(0.9, 0.97, vn(u * 2, v * 30, 2, 30, s + 2)); shade(o, 1 - 0.2 * ring); o.h = 0.5 + 0.05 * (b - 0.5) - 0.03 * ring; o.ro = 0.75;
    };
  }
}

// ---------- grass ground (square tile) ----------
// Soil (three-tone earth palette) under Voronoi grass tufts at 2–3 scales whose blades radiate from the cell
// centres — the Parallax Texture Generator's lawn / meadow / dry-grassland recipe, coloured from the species.
const SOILC = { tan: [[0.4, 0.34, 0.26], [0.53, 0.45, 0.35], [0.64, 0.56, 0.45]], dark: [[0.17, 0.13, 0.1], [0.26, 0.2, 0.15], [0.35, 0.29, 0.22]], brown: [[0.28, 0.21, 0.15], [0.39, 0.3, 0.22], [0.5, 0.41, 0.31]] };
function earth(o, u, v, s, P3) {
  const m = fbm(u, v, 2, 2, 4, s + 101), md = fbm(u, v, 8, 8, 4, s + 102), g1 = nz(u, v, 256, 256, s + 103), g2 = nz(u, v, 128, 128, s + 104), t = cl(0.5 + 1.1 * (m - 0.5) + 0.7 * (md - 0.5), 0, 1);
  const lo = t < 0.5, a = lo ? t * 2 : (t - 0.5) * 2, A = lo ? P3[0] : P3[1], B = lo ? P3[1] : P3[2], k = 1 + 0.25 * (g1 - 0.5) + 0.12 * (g2 - 0.5);
  rgb(o, mix(A[0], B[0], a) * k, mix(A[1], B[1], a) * k, mix(A[2], B[2], a) * k);
  if (g1 > 0.93) { o.r += 0.05; o.g += 0.05; o.b += 0.05; } else if (g1 < 0.06) shade(o, 0.75);
}
function soil(o, u, v, s, c) { const g = fbm(u, v, 4, 4, 5, s), d = fbm(u, v, 24, 24, 4, s + 1), gr = nz(u, v, 256, 256, s + 2); earth(o, u, v, s, c); o.h = 0.45 + 0.14 * (g - 0.5) + 0.04 * (d - 0.5) + 0.01 * (gr - 0.5); shade(o, 0.9 + 0.2 * d); o.ro = 0.95; }
let THR = 0;
function tuft(C, u, v, s, k) { // blades radiating from a Voronoi cell centre
  vor(C, u, v); const dx = u * C.nx - VR.cx, dy = v * C.ny - VR.cy, r = Math.hypot(dx, dy) / 0.8, a = Math.atan2(dy, dx), hr = hash(VR.id, 9, s); THR = hr;
  return Math.max(0, 1 - r) * (0.3 + 0.7 * Math.pow(Math.abs(Math.sin(a * k * 0.5 + hr * 20 + r * 4 * (hr - 0.5))), 4));
}
function grassOver(o, u, v, s, Ls, cover, cg, ct, k) {
  if (cover <= 0.01) return 0; let best = 0, hr = 0;
  for (let i = 0; i < Ls.length; i++) { const t = tuft(Ls[i], u, v, s + i * 17, k) * (1 - 0.12 * i); if (t > best) { best = t; hr = THR; } }
  const ug = cover * 0.7 * ss(0.2, 0.5, fbm(u, v, 6, 6, 3, s + 61)), gl = (cg[0] + cg[1] + cg[2]) / 3, fine = 0.8 + 0.4 * nz(u, v, 384, 384, s + 62);
  mixv(o, mix(cg[0], gl, 0.3) * 0.55 * fine, mix(cg[1], gl, 0.3) * 0.55 * fine, mix(cg[2], gl, 0.3) * 0.5 * fine, ug); // understorey
  const g = best * cover; if (g < 0.02) return 0;
  const tn = (0.72 + 0.5 * hr) * fine, cv = ss(0, 0.12, g);
  mixv(o, mix(cg[0], gl, 0.25) * tn, mix(cg[1], gl, 0.25) * tn, mix(cg[2], gl, 0.25) * tn, cv); mixc(o, ct, ss(0.55, 1, best) * 0.55 * cv);
  o.h = Math.max(o.h, 0.5 + 0.42 * g); o.ro = mix(o.ro, 0.8, cv); return g;
}
function pebbles(C, u, v, s, o, amt, sz) {
  vor(C, u, v); if (hash(VR.id, 4, s) >= amt) return;
  const st = ss(0.04, sz, (VR.d2 - VR.d1) * 0.5); if (st <= 0) return;
  o.h += 0.08 * st; const sc = 0.35 + 0.25 * hash(VR.id, 5, s); mixv(o, sc * 1.02, sc, sc * 0.94, st); o.ro = mix(o.ro, 0.75, st);
}
export const GROUND_STYLES = ['auto', 'lush', 'dry', 'moss', 'mud', 'soil'];
// parallax depth per style (fraction of the tile)
export const GROUND_DEPTH = { auto: 0.05, lush: 0.04, dry: 0.05, moss: 0.06, mud: 0.04, soil: 0.04 };
// cg / ct / dry: sRGB 0..1 grass, tip and dry colours; short: fine lawn tufts instead of meadow tufts
export function groundTexel({ style = 'auto', cg = [0.22, 0.32, 0.11], ct = [0.42, 0.5, 0.2], dry = [0.82, 0.74, 0.47], dryFrac = 0.2, cover = 0.85, short = false, seed = 1 } = {}) {
  const s = seed * 13 + 5, k = short ? 9 : 7, L = short ? [cells(16, 16, s + 1, 1), cells(24, 24, s + 2, 1), cells(34, 34, s + 3, 1)] : [cells(8, 8, s + 1, 1), cells(12, 12, s + 2, 1), cells(17, 17, s + 3, 1)];
  const P = cells(40, 40, s + 6), M = cells(9, 9, s + 7);
  const dryMix = (c, t) => c.map((x, i) => mix(x, dry[i], t));
  if (style === 'moss') return (u, v, o) => { // moss carpet: domed cushions + a few stones
    vor(M, u, v); const e = (VR.d2 - VR.d1) * 0.5, hr = hash(VR.id, 1, s), dome = Math.sqrt(ss(0, 0.4, e)), fz = nz(u, v, 256, 256, s + 2), t = (0.65 + 0.45 * fz) * (0.75 + 0.3 * dome);
    rgb(o, mix(cg[0] * 0.9, cg[0] * 1.6 + 0.06, hr * 0.7) * t, mix(cg[1] * 1.1, cg[1] * 1.25, hr) * t, mix(cg[2] * 0.8, cg[2] * 1.2, hr) * t); o.h = 0.3 + 0.45 * dome + 0.05 * (fz - 0.5); o.ro = 0.9;
    pebbles(P, u, v, s + 4, o, 0.12, 0.25);
  };
  const S = { auto: [dryFrac > 0.5 ? SOILC.tan : SOILC.brown, cover, dryFrac * 0.6, 0.15], lush: [SOILC.dark, Math.max(cover, 0.95), dryFrac * 0.15, 0.05], dry: [SOILC.tan, cover * 0.8, Math.max(0.7, dryFrac), 0.35],
    mud: [SOILC.dark, cover * 0.4, dryFrac * 0.3, 0.1], soil: [SOILC.brown, cover * 0.15, Math.max(0.3, dryFrac), 0.6] }[style] || [SOILC.brown, cover, dryFrac * 0.6, 0.15];
  const [pal, cov, dm, peb] = S, g0 = dryMix(cg, dm), t0 = dryMix(ct, dm);
  return (u, v, o) => {
    soil(o, u, v, s, pal);
    if (style === 'mud') { const wet = ss(0.45, 0.6, fbm(u, v, 3, 3, 4, s + 8)); shade(o, 1 - 0.35 * wet); o.ro = mix(0.95, 0.35, wet); o.h -= 0.05 * wet; }
    pebbles(P, u, v, s, o, peb, 0.2);
    grassOver(o, u, v, s, L, cov * ss(0.15, 0.35, fbm(u, v, 8, 8, 3, s + 4) + 0.15), g0, t0, k);
  };
}
