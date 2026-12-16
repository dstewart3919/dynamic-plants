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
  // lichen (v16): crustose patches (pale grey-green with a brighter rim and speckles) plus small yellow-orange
  // rosettes, only on raised bark (ridge tops / plates), never in the fissures
  const LC = cells(9, 18, s + 41);
  const lichen = (u, v, o, amt, top = 1) => {
    if (amt <= 0) return;
    const f = fbm(u, v, 6, 12, 4, s + 9), patch = ss(0.56, 0.64, f) * top, rim = ss(0.54, 0.57, f) * (1 - ss(0.6, 0.66, f));
    const sp = nz(u, v, 160, 320, s + 10);
    mixv(o, 0.6 + 0.08 * sp, 0.64 + 0.06 * sp, 0.52, patch * amt * (0.75 + 0.25 * sp)); mixv(o, 0.76, 0.78, 0.66, rim * amt * 0.6 * top);
    vor(LC, u + 0.02 * (sp - 0.5), v); if (hash(VR.id, 7, s) < 0.1 * amt) { const d = ss(0.2 + 0.06 * sp, 0.06, VR.d1) * top; mixv(o, 0.78, 0.6, 0.22, d * 0.85); o.h += 0.01 * d; }
    o.h += 0.012 * patch * amt; o.ro = mix(o.ro, 0.97, patch * amt);
  };
  // ---- furrowed barks (v16 rewrite): warped, stretched Voronoi plates with rounded shoulders, fissures whose
  // width and depth vary plate by plate, fine cracks across the plates, fibrous striations along the trunk, warm
  // inner-bark walls, weathered grey tops, grit and lichen. One model, tuned per species.
  const furrowed = (P) => {
    P = { rag: 0.03, ...P };
    const C = cells(P.nx, P.ny, s + 3), C2 = cells(P.nx * 2, P.ny * 2, s + 5, 0.8);
    return (u, v, o) => {
      const wu = u + P.warp * (fbm(u, v, 3, 6, 3, s + 1) - 0.5), wv = v + P.warp * 0.6 * (fbm(u, v, 2, 4, 3, s + 2) - 0.5);
      vor(C, wu, wv, 1, P.ax); const id = VR.id, e = (VR.d2 - VR.d1) * 0.5 + P.rag * (fbm(u, v, 16, 32, 2, s + 15) - 0.5), along = v * C.ny - VR.cy;
      const wvar = 0.6 + 0.8 * fbm(u, v, 4, 8, 2, s + 4), w = P.w * wvar, cellDepth = 0.7 + 0.3 * hash(id, 3, s);
      const fiss = 1 - ss(0, w, e), shoulder = Math.pow(ss(0, w * 3.2, e), 0.55);
      vor(C2, wu + 0.013, wv, 1, P.ax * 1.3); const e2 = (VR.d2 - VR.d1) * 0.5, crack = (1 - ss(0, w * 0.45, e2)) * shoulder * P.crack;
      const fib = vn(wu * P.fib, wv * 8, P.fib, 8, s + 6), fib2 = vn(wu * P.fib * 0.33, wv * 4, Math.round(P.fib * 0.33), 4, s + 7);
      const tilt = (hash(id, 4, s) - 0.5) * along * P.tilt, grit = nz(u, v, 128, 256, s + 8);
      let h = 0.12 + 0.66 * shoulder + 0.07 * tilt * shoulder + P.fibH * (0.65 * fib + 0.35 * fib2 - 0.5) * shoulder - 0.5 * fiss * cellDepth * P.depth - 0.12 * crack + 0.015 * (grit - 0.5);
      if (P.terrace) h += P.terrace * Math.floor(3 * fbm(u, v, 6, 12, 2, s + 12) + hash(id, 9, s)) / 3 * shoulder; // pine: flaking layers
      // colour: deep fissure → inner-bark wall → plate body → weathered top
      const pv = hash(id, 1, s), t = 0.86 + 0.24 * fbm(u, v, 12, 24, 3, s + 11);
      const B = P.body, T = P.top, W = P.wall;
      rgb(o, B[0] * (0.88 + 0.24 * pv) * t, B[1] * (0.88 + 0.24 * pv) * t, B[2] * (0.88 + 0.24 * pv) * t);
      mixv(o, T[0] * t, T[1] * t, T[2] * t, ss(0.45, 0.85, shoulder) * P.weather * (0.5 + 0.5 * fib2));
      mixv(o, W[0], W[1], W[2], ss(0.15, 0.75, fiss));
      mixv(o, 0.07, 0.05, 0.04, ss(0.55, 0.95, fiss) * cellDepth);
      mixv(o, W[0] * 0.8, W[1] * 0.8, W[2] * 0.8, crack * 0.7);
      shade(o, 0.82 + 0.3 * fib * shoulder + 0.08 * (grit - 0.5));
      o.h = h; o.ro = mix(0.86, 0.98, fiss);
      lichen(u, v, o, P.lichen, ss(0.5, 0.9, shoulder));
      if (P.moss) { const m = ss(0.4, 0.6, fbm(u, v, 4, 8, 4, s + 13)) * (0.35 + 0.65 * fiss + 0.3 * (1 - shoulder)), lump = nz(u, v, 96, 192, s + 14); mixv(o, 0.17 * (0.7 + 0.5 * lump), 0.27 * (0.7 + 0.5 * lump), 0.08, m * P.moss); o.h += 0.07 * m * P.moss * (0.5 + 0.5 * lump); o.ro = mix(o.ro, 0.99, m); }
    };
  };
  const smooth = (P) => (u, v, o) => { // smooth barks: mottled skin, soft horizontal wrinkles, lenticels, scars
    const b = fbm(u, v, 3, 6, 5, s), m = fbm(u, v, 8, 16, 3, s + 1), t = 0.86 + 0.22 * b, c = P.col;
    rgb(o, c[0] * t, c[1] * t, c[2] * t); mixv(o, P.mott[0], P.mott[1], P.mott[2], ss(0.5, 0.72, m) * P.mottA);
    const wr = vn(u * 3 + 0.4 * fbm(u, v, 2, 4, 2, s + 2), v * P.wrinkle, 3, P.wrinkle, s + 3), crease = ss(0.62, 0.9, wr);
    shade(o, 1 - 0.14 * crease);
    let h = 0.55 + 0.05 * (b - 0.5) - 0.03 * crease + 0.012 * (nz(u, v, 128, 256, s + 4) - 0.5);
    if (P.flute) { const fl = vn(u * P.flute, v * 3, P.flute, 3, s + 5); h += 0.03 * (fl - 0.5); shade(o, 0.95 + 0.1 * fl); }
    const len = ss(P.lent, P.lent + 0.05, vn(u * P.lentU, v * P.lentV, P.lentU, P.lentV, s + 6)); mixv(o, P.lentC[0], P.lentC[1], P.lentC[2], len * 0.85); h += P.lentH * len;
    o.h = h; o.ro = P.ro; lichen(u, v, o, P.lichen);
  };
  switch (style) {
    case 'oak': return furrowed({ nx: 7, ny: 5, ax: 3.4, warp: 0.07, w: 0.13, depth: 1, crack: 0.2, fib: 80, fibH: 0.14, tilt: 0.1, weather: 0.7, body: [0.3, 0.25, 0.2], top: [0.46, 0.43, 0.39], wall: [0.24, 0.15, 0.1], lichen: 0.55 });
    case 'mossy': return furrowed({ nx: 7, ny: 5, ax: 3.4, warp: 0.07, w: 0.13, depth: 1, crack: 0.2, fib: 80, fibH: 0.14, tilt: 0.1, weather: 0.5, body: [0.27, 0.23, 0.18], top: [0.4, 0.39, 0.34], wall: [0.2, 0.14, 0.1], lichen: 0.3, moss: 0.95 });
    case 'pine': return furrowed({ nx: 4, ny: 7, ax: 2.0, warp: 0.09, w: 0.075, depth: 0.85, crack: 0.3, rag: 0.04, fib: 40, fibH: 0.04, tilt: 0.25, weather: 0.35, terrace: 0.1, body: [0.5, 0.29, 0.17], top: [0.62, 0.45, 0.33], wall: [0.18, 0.13, 0.11], lichen: 0.2 });
    case 'redwood': return furrowed({ nx: 12, ny: 3, ax: 7, warp: 0.07, w: 0.15, depth: 1, crack: 0.1, fib: 110, fibH: 0.22, tilt: 0.05, weather: 0.8, body: [0.47, 0.23, 0.14], top: [0.55, 0.44, 0.38], wall: [0.3, 0.13, 0.08], lichen: 0.1 });
    case 'shagbark': return furrowed({ nx: 8, ny: 3, ax: 6.5, warp: 0.03, w: 0.07, depth: 0.95, crack: 0.25, fib: 90, fibH: 0.12, tilt: 0.45, weather: 0.75, body: [0.38, 0.35, 0.31], top: [0.55, 0.53, 0.49], wall: [0.16, 0.12, 0.1], lichen: 0.35 });
    case 'cork': return furrowed({ nx: 5, ny: 7, ax: 1.9, warp: 0.15, w: 0.16, depth: 1.1, crack: 0.25, rag: 0.05, fib: 36, fibH: 0.05, tilt: 0.05, weather: 0.8, body: [0.52, 0.47, 0.4], top: [0.66, 0.62, 0.55], wall: [0.42, 0.18, 0.1], lichen: 0.4 });
    case 'birch': case 'aspen': { const E = cells(3, 6, s + 8), D = cells(2, 5, s + 9); return (u, v, o) => { // papery white skin, lenticel dashes, black patches / eye scars, peeling curls
      const b = fbm(u, v, 4, 8, 4, s);
      if (style === 'birch') rgb(o, 0.84 + 0.08 * b, 0.83 + 0.08 * b, (0.8 + 0.08 * b)); else rgb(o, (0.74 + 0.08 * b) * 0.98, 0.76 + 0.08 * b, (0.69 + 0.08 * b) * 0.93);
      mixv(o, 0.78, 0.7, 0.55, ss(0.6, 0.8, fbm(u, v, 5, 10, 3, s + 4)) * 0.3); // creamy tint
      o.h = 0.6 + 0.04 * (b - 0.5) + 0.01 * (nz(u, v, 128, 256, s + 5) - 0.5); o.ro = 0.62;
      const lv = vn(u * 7, v * 190, 7, 190, s + 2), len = ss(style === 'birch' ? 0.86 : 0.9, 0.93, lv), core = ss(0.93, 0.96, lv);
      mixv(o, 0.42, 0.33, 0.27, len * 0.75); mixv(o, 0.08, 0.07, 0.06, core); o.h -= 0.03 * len + 0.02 * core;
      const pn = vn(u * 2, v * 34, 2, 34, s + 6) * 0.7 + 0.3 * vn(u * 6, v * 34, 6, 34, s + 16), peel = ss(0.74, 0.77, pn) * (1 - ss(0.8, 0.83, pn)); // curled horizontal strip edge
      mixv(o, 0.72, 0.52, 0.36, peel * 0.55); o.h += 0.04 * peel;
      if (style === 'birch') { const pat = ss(0.63, 0.7, fbm(u, v, 3, 6, 5, s + 3)); vor(D, u, v, 1.6, 1); const dia = ss(0.3, 0.15, VR.d1) * (hash(VR.id, 2, s) < 0.4 ? 1 : 0); const k = Math.max(pat, dia); mixv(o, 0.09, 0.08, 0.08, k * 0.92); o.h -= 0.04 * k; o.ro = mix(o.ro, 0.9, k); }
      else { vor(E, u, v, 2.2, 1); if (hash(VR.id, 5, s) < 0.45) { const eye = ss(0.3, 0.12, VR.d1); mixv(o, 0.1, 0.1, 0.09, eye); o.h -= 0.06 * eye; } }
      lichen(u, v, o, 0.15);
    }; }
    case 'beech': return smooth({ col: [0.58, 0.58, 0.55], mott: [0.43, 0.48, 0.4], mottA: 0.55, wrinkle: 36, lent: 2, lentU: 1, lentV: 1, lentC: [0, 0, 0], lentH: 0, ro: 0.7, lichen: 0.45 });
    case 'cherry': return smooth({ col: [0.38, 0.18, 0.13], mott: [0.3, 0.2, 0.18], mottA: 0.5, wrinkle: 22, lent: 0.82, lentU: 3, lentV: 120, lentC: [0.58, 0.45, 0.35], lentH: 0.05, ro: 0.42, lichen: 0.1 });
    case 'smooth': return smooth({ col: [0.47, 0.4, 0.33], mott: [0.55, 0.47, 0.42], mottA: 0.5, wrinkle: 28, flute: 14, lent: 0.9, lentU: 4, lentV: 70, lentC: [0.3, 0.25, 0.2], lentH: -0.02, ro: 0.78, lichen: 0.2 });
    case 'plane': { const C = cells(4, 8, s + 3); const PAL = [[0.48, 0.47, 0.38], [0.78, 0.74, 0.6], [0.55, 0.5, 0.43], [0.62, 0.66, 0.5], [0.7, 0.68, 0.58]]; return (u, v, o) => { // camouflage of peeled plates
      vor(C, u + 0.05 * (fbm(u, v, 3, 6, 3, s + 7) - 0.5), v + 0.05 * (fbm(u, v, 3, 6, 3, s + 8) - 0.5), 1, 1.2); const e = (VR.d2 - VR.d1) * 0.5, c = PAL[Math.floor(hash(VR.id, 1, s) * PAL.length)], t = 0.88 + 0.18 * fbm(u, v, 12, 24, 3, s + 4);
      rgb(o, c[0] * t, c[1] * t, c[2] * t); const rim = ss(0.035, 0.0, e), lip = ss(0.0, 0.02, e) * ss(0.06, 0.02, e); shade(o, 1 - 0.22 * rim); mixv(o, 0.85, 0.82, 0.72, lip * 0.25);
      o.h = 0.5 + 0.08 * hash(VR.id, 2, s) + 0.05 * lip - 0.04 * rim + 0.01 * (nz(u, v, 128, 256, s + 5) - 0.5); o.ro = 0.75; lichen(u, v, o, 0.1);
    }; }
    case 'eucalyptus': return (u, v, o) => { // smooth, multicolour, vertical streaks and peeling strips
      const a = fbm(u, v, 2, 4, 4, s), b = fbm(u, v, 3, 6, 4, s + 1);
      rgb(o, 0.82, 0.78, 0.68); mixv(o, 0.6, 0.62, 0.6, ss(0.4, 0.6, a)); mixv(o, 0.75, 0.55, 0.45, ss(0.55, 0.7, b) * 0.8); mixv(o, 0.5, 0.56, 0.48, ss(0.6, 0.75, a * b * 2) * 0.6);
      const streak = vn(u * 24, v * 3, 24, 3, s + 2); shade(o, 0.92 + 0.12 * streak);
      const strip = ss(0.72, 0.8, vn(u * 4, v * 5, 4, 5, s + 3)), edge = ss(0.7, 0.72, vn(u * 4, v * 5, 4, 5, s + 3)) * (1 - strip); mixv(o, 0.62, 0.5, 0.4, strip * 0.7); shade(o, 1 - 0.25 * edge);
      o.h = 0.5 + 0.04 * (a - 0.5) + 0.06 * strip - 0.02 * edge + 0.01 * (nz(u, v, 128, 256, s + 5) - 0.5); o.ro = 0.55;
    };
    case 'palm': return (u, v, o) => { // fibrous trunk with leaf-scar rings
      const rv = v * 8 + 0.06 * (fbm(u, v, 2, 4, 3, s) - 0.5), fr = rv - Math.floor(rv), gap = Math.min(fr, 1 - fr), groove = 1 - ss(0, 0.07, gap), fib = vn(u * 40, v * 16, 40, 16, s + 2);
      const t = 0.8 + 0.2 * fbm(u, v, 8, 16, 3, s + 3); rgb(o, 0.5 * t, 0.44 * t, 0.36 * t); shade(o, 0.85 + 0.25 * fib); mixv(o, 0.25, 0.2, 0.16, groove * 0.7);
      o.h = 0.55 + 0.1 * fib - 0.35 * groove; o.ro = 0.9;
    };
    default: return smooth({ col: [0.45, 0.38, 0.3], mott: [0.38, 0.33, 0.27], mottA: 0.4, wrinkle: 30, lent: 2, lentU: 1, lentV: 1, lentC: [0, 0, 0], lentH: 0, ro: 0.75, lichen: 0.1 });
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
  for (let i = 0; i < Ls.length; i++) { const t = tuft(Ls[i], u, v, s + i * 17, k) * (1 - 0.12 * i) * (hash(VR.id, 7, s + i) < cover * 1.15 ? 1 : 0); if (t > best) { best = t; hr = THR; } } // a tuft grows in a cell with chance ≈ cover
  const ug = cover * 0.7 * ss(0.2, 0.5, fbm(u, v, 6, 6, 3, s + 61)), gl = (cg[0] + cg[1] + cg[2]) / 3, fine = 0.8 + 0.4 * nz(u, v, 384, 384, s + 62);
  mixv(o, mix(cg[0], gl, 0.3) * 0.55 * fine, mix(cg[1], gl, 0.3) * 0.55 * fine, mix(cg[2], gl, 0.3) * 0.5 * fine, ug); // understorey
  const g = best * Math.min(1, 0.4 + cover); if (g < 0.02) return 0;
  const tn = (0.72 + 0.5 * hr) * fine, cv = ss(0, 0.12, g);
  mixv(o, mix(cg[0], gl, 0.25) * tn, mix(cg[1], gl, 0.25) * tn, mix(cg[2], gl, 0.25) * tn, cv); mixc(o, ct, ss(0.55, 1, best) * 0.55 * cv);
  o.h = Math.max(o.h, 0.5 + 0.42 * g); o.ro = mix(o.ro, 0.8, cv); return g;
}
function pebbles(C, u, v, s, o, amt, sz) {
  vor(C, u, v); if (hash(VR.id, 4, s) >= amt) return;
  const st = ss(0.04, sz, (VR.d2 - VR.d1) * 0.5); if (st <= 0) return;
  o.h += 0.08 * st; const sc = 0.35 + 0.25 * hash(VR.id, 5, s); mixv(o, sc * 1.02, sc, sc * 0.94, st); o.ro = mix(o.ro, 0.75, st);
}
// ---------- ground cover (SmartCore SmartGrass, github.com/SamG-Coder/SmartCoreScene1, MIT) ----------
// Its colour table (materials.glsl / soils.glsl, linear albedo tuned against photographs) converted to sRGB,
// and texel versions of what lies on and grows in a lawn besides grass: thatch, fallen leaves, bark mulch,
// gravel and stones, weed rosettes, creeping groundcover with white flower heads.
const S8 = (r, g, b) => [r, g, b].map((x) => Math.pow(x, 1 / 2.2));
const SC = { strawPale: S8(0.78, 0.64, 0.41), strawGold: S8(0.58, 0.41, 0.195), strawGrey: S8(0.37, 0.31, 0.23), strawBrown: S8(0.25, 0.15, 0.07),
  leafPale: S8(0.46, 0.35, 0.22), leafRed: S8(0.34, 0.19, 0.11), leafGrey: S8(0.3, 0.27, 0.22), barkPale: S8(0.26, 0.24, 0.21), barkDark: S8(0.07, 0.055, 0.045),
  creepDeep: S8(0.06, 0.13, 0.04), creepBright: S8(0.13, 0.235, 0.065), flower: S8(0.72, 0.68, 0.74), weed: S8(0.07, 0.115, 0.055),
  gravelOchre: S8(0.42, 0.28, 0.12), gravelGrey: S8(0.3, 0.29, 0.27), quartz: S8(0.48, 0.46, 0.42), stoneYellow: S8(0.44, 0.33, 0.17), stoneRust: S8(0.28, 0.16, 0.08) };
// bare ground kinds: average colour (linear) → three-tone palette; crumbs = lumpiness, cracks = crust cracking
const SOILS = { loam: [0.14, 0.118, 0.1055, 1, 0], crust: [0.235, 0.2, 0.15, 0.35, 1], sandy: [0.15, 0.143, 0.132, 0.55, 0], sand: [0.36, 0.317, 0.259, 0.15, 0], stone: [0.2, 0.19, 0.18, 0.8, 0], snow: [0.8, 0.83, 0.87, 0.1, 0], trodden: [0.215, 0.14, 0.072, 0.55, 0] };
const soilPal = (k) => { const [r, g, b] = SOILS[k] || SOILS.loam; return [0.62, 1, 1.38].map((f) => S8(Math.min(1, r * f), Math.min(1, g * f), Math.min(1, b * f))); };
function strawColour(pick) { const m = (a, b, t) => a.map((x, i) => mix(x, b[i], t)); return pick < 0.45 ? m(SC.strawPale, SC.strawGold, pick / 0.45) : pick < 0.82 ? m(SC.strawGold, SC.strawGrey, (pick - 0.45) / 0.37) : m(SC.strawGrey, SC.strawBrown, (pick - 0.82) / 0.18); }
// thatch: strands lying combed one way, the combing turning every metre or so; drifts thick and thin.
// Each strand is a long thin lens in a fine Voronoi cell, aimed along the local combing (tiles: all periodic).
function thatch(o, u, v, s, amt, T1, T2) {
  const drift = amt * ss(0.3, 0.7, fbm(u, v, 4, 4, 3, s + 201) + 0.25 * (amt - 0.5)); if (drift <= 0.02) return;
  const comb = (fbm(u, v, 2, 2, 2, s + 202) - 0.5) * 2.2;
  for (const [C, kk] of [[T1, 0], [T2, 1]]) {
    const inl = lens(C, u, v, s + 203 + kk, drift * 1.4, 1.5, 0.07, 0.5, comb + (hash(Math.floor(u * C.nx), Math.floor(v * C.ny), s + 5) - 0.5) * 0.6); if (inl <= 0.01) continue;
    const c = strawColour(0.6 * fbm(u, v, 6, 6, 2, s + 205) + 0.4 * hash(VR.id, 6, s + kk)); mixc(o, c, inl); o.h = Math.max(o.h, 0.47 + 0.05 * kk + 0.04 * inl); o.ro = mix(o.ro, 0.85, inl);
  }
}
// one lens-shaped thing in each Voronoi cell (fallen leaf, bark chip): returns 0..1 inside, sets local coords
function lens(C, u, v, s, amt, len, wid, pointy, angle = null) {
  vor(C, u, v); const id = VR.id; if (hash(id, 11, s) > amt) return 0;
  const ang = angle ?? hash(id, 12, s) * 6.283, dx = u * C.nx - VR.cx, dy = v * C.ny - VR.cy, x = dx * Math.cos(ang) + dy * Math.sin(ang), y = -dx * Math.sin(ang) + dy * Math.cos(ang), L = len * (0.7 + 0.5 * hash(id, 13, s));
  if (Math.abs(x) >= L) return 0; const t = x / L, w = wid * L * Math.pow(1 - t * t, pointy); return 1 - ss(w * 0.75, w, Math.abs(y));
}
function fallenLeaves(o, u, v, s, amt, C1, C2) {
  for (const [C, k] of [[C1, 0], [C2, 1]]) {
    const inl = lens(C, u, v, s + 300 + k * 17, amt * ss(0.25, 0.6, fbm(u, v, 3, 3, 3, s + 301) + 0.3 * amt), 0.42, 0.22, 0.9); if (inl <= 0) continue;
    const pick = hash(VR.id, 14, s + k), c = pick < 0.5 ? SC.leafPale : pick < 0.8 ? SC.leafRed : SC.leafGrey, mid = 1 - 0.25 * ss(0.03, 0, Math.abs(((v * C.ny - VR.cy) * Math.cos(hash(VR.id, 12, s + 300 + k * 17) * 6.283) - (u * C.nx - VR.cx) * Math.sin(hash(VR.id, 12, s + 300 + k * 17) * 6.283))));
    mixv(o, c[0] * mid, c[1] * mid, c[2] * mid, inl); o.h = Math.max(o.h, 0.52 + 0.06 * k + 0.04 * hash(VR.id, 15, s)); o.ro = mix(o.ro, 0.8, inl);
  }
}
function barkMulch(o, u, v, s, amt, C) {
  const inl = lens(C, u, v, s + 400, amt, 0.48, 0.5, 0.35); if (inl <= 0) return;
  const c = hash(VR.id, 16, s) < 0.6 ? SC.barkPale : SC.barkDark, g = 0.85 + 0.3 * vn(u * 300, v * 40, 300, 40, s + 401); mixv(o, c[0] * g, c[1] * g, c[2] * g, inl); o.h = Math.max(o.h, 0.5 + 0.08 * hash(VR.id, 17, s)); o.ro = mix(o.ro, 0.9, inl);
}
function stones(o, u, v, s, amt, C, small) {
  vor(C, u, v); if (hash(VR.id, 21, s) > amt) return; const r = (VR.d2 - VR.d1) * 0.5, st = ss(0.02, small ? 0.16 : 0.22, r); if (st <= 0) return;
  const pick = hash(VR.id, 22, s), c = small ? (pick < 0.6 ? SC.gravelOchre : SC.gravelGrey) : pick < 0.6 ? SC.quartz : pick < 0.85 ? SC.stoneYellow : SC.stoneRust, sh = 0.8 + 0.35 * Math.sqrt(st);
  mixv(o, c[0] * sh, c[1] * sh, c[2] * sh, ss(0, 0.3, st)); o.h = Math.max(o.h, 0.45 + (small ? 0.06 : 0.14) * Math.sqrt(st)); o.ro = mix(o.ro, 0.7, st);
}
// weeds: flat rosettes of broad leaves, greyer and bluer than grass
function weeds(o, u, v, s, amt, C) {
  vor(C, u, v); if (hash(VR.id, 31, s) > amt * 0.6) return; const dx = u * C.nx - VR.cx, dy = v * C.ny - VR.cy, r = Math.hypot(dx, dy) / (0.35 + 0.15 * hash(VR.id, 32, s)), a = Math.atan2(dy, dx), n = 5 + Math.floor(hash(VR.id, 33, s) * 4);
  const petal = Math.pow(Math.abs(Math.cos((a + hash(VR.id, 34, s) * 6.283) * n * 0.5)), 0.6), inl = (1 - ss(0.75 * petal, 0.95 * petal, r)) * ss(0, 0.08, petal); if (inl <= 0.01) return;
  const t = 0.8 + 0.35 * (1 - r) * vn(u * 200, v * 200, 200, 200, s + 35); mixv(o, SC.weed[0] * t, SC.weed[1] * t, SC.weed[2] * t, inl); o.h = Math.max(o.h, 0.55 + 0.12 * (1 - r)); o.ro = mix(o.ro, 0.65, inl);
}
// creeping groundcover: a mat of small oval leaves, white flower heads standing out of it
function creeper(o, u, v, s, amt, C, F) {
  const mat = ss(0.45, 0.6, fbm(u, v, 5, 5, 3, s + 501) + 0.35 * (amt - 0.5)); if (mat <= 0.02) return;
  const inl = lens(C, u, v, s + 502, 0.95, 0.42, 0.6, 0.5) * mat; if (inl > 0.01) { const k = hash(VR.id, 41, s), c = [0, 1, 2].map((i) => mix(SC.creepDeep[i], SC.creepBright[i], k)); mixc(o, c, inl); o.h = Math.max(o.h, 0.52 + 0.08 * inl); o.ro = mix(o.ro, 0.6, inl); }
  vor(F, u, v); if (hash(VR.id, 42, s) < amt * 0.5 && mat > 0.3) { const f = ss(0.22, 0.12, VR.d1) * (0.6 + 0.4 * vn(u * 400, v * 400, 400, 400, s + 43)); if (f > 0.02) { mixc(o, SC.flower, f); o.h = Math.max(o.h, 0.62 + 0.1 * f); } }
}
function crustCracks(o, u, v, s, C) { vor(C, u, v); const e = (VR.d2 - VR.d1) * 0.5, crack = ss(0.04, 0.0, e); shade(o, 1 - 0.55 * crack); o.h -= 0.12 * crack; }

export const GROUND_STYLES = ['auto', 'lush', 'dry', 'moss', 'mud', 'soil', 'forest', 'crust', 'sand', 'snow'];
// parallax depth per style (fraction of the tile)
export const GROUND_DEPTH = { auto: 0.05, lush: 0.04, dry: 0.05, moss: 0.06, mud: 0.04, soil: 0.04, forest: 0.06, crust: 0.035, sand: 0.03, snow: 0.03 };
// cg / ct / dry: sRGB 0..1 grass, tip and dry colours; short: fine lawn tuft scales instead of meadow tufts.
// Ground cover amounts 0..1 (added to each style's own): thatch, leaves (fallen), stones (gravel + stones), weeds (weeds + creeper).
export function groundTexel({ style = 'auto', cg = [0.22, 0.32, 0.11], ct = [0.42, 0.5, 0.2], dry = [0.82, 0.74, 0.47], dryFrac = 0.2, cover = 0.85, short = false, seed = 1, thatch: th = 0, leaves = 0, stones: stn = 0, weeds: wd = 0 } = {}) {
  const s = seed * 13 + 5, k = short ? 9 : 7, L = short ? [cells(16, 16, s + 1, 1), cells(24, 24, s + 2, 1), cells(34, 34, s + 3, 1)] : [cells(8, 8, s + 1, 1), cells(12, 12, s + 2, 1), cells(17, 17, s + 3, 1)];
  const P = cells(40, 40, s + 6), M = cells(9, 9, s + 7);
  const T1 = cells(70, 70, s + 17), T2 = cells(96, 96, s + 18), LV1 = cells(14, 14, s + 8), LV2 = cells(20, 20, s + 9), BK = cells(18, 18, s + 10), GR = cells(64, 64, s + 11), ST = cells(16, 16, s + 12), WD = cells(7, 7, s + 13), CR = cells(56, 56, s + 14), FL = cells(18, 18, s + 15), CK = cells(10, 10, s + 16);
  const dryMix = (c, t) => c.map((x, i) => mix(x, dry[i], t));
  const cl01 = (x) => cl(x, 0, 1);
  if (style === 'moss') return (u, v, o) => { // moss carpet: domed cushions + a few stones
    vor(M, u, v); const e = (VR.d2 - VR.d1) * 0.5, hr = hash(VR.id, 1, s), dome = Math.sqrt(ss(0, 0.4, e)), fz = nz(u, v, 256, 256, s + 2), t = (0.65 + 0.45 * fz) * (0.75 + 0.3 * dome);
    rgb(o, mix(cg[0] * 0.9, cg[0] * 1.6 + 0.06, hr * 0.7) * t, mix(cg[1] * 1.1, cg[1] * 1.25, hr) * t, mix(cg[2] * 0.8, cg[2] * 1.2, hr) * t); o.h = 0.3 + 0.45 * dome + 0.05 * (fz - 0.5); o.ro = 0.9;
    pebbles(P, u, v, s + 4, o, 0.12, 0.25);
    if (stn > 0) stones(o, u, v, s, cl01(stn), ST, false);
  };
  // per style: [soil palette, grass cover, dryness, pebbles, thatch, leaves, mulch, stones, weeds, soil kind for cracks]
  const S = { auto: [dryFrac > 0.5 ? SOILC.tan : SOILC.brown, cover, dryFrac * 0.6, 0.15, 0.2, 0, 0, 0, 0.1], lush: [SOILC.dark, Math.max(cover, 0.95), dryFrac * 0.15, 0.05, 0.1, 0, 0, 0, 0.05], dry: [SOILC.tan, cover * 0.8, Math.max(0.7, dryFrac), 0.35, 0.5, 0, 0, 0.15, 0.05],
    mud: [SOILC.dark, cover * 0.4, dryFrac * 0.3, 0.1, 0.1, 0, 0, 0, 0], soil: [SOILC.brown, cover * 0.15, Math.max(0.3, dryFrac), 0.6, 0.1, 0, 0, 0.3, 0.1],
    forest: [soilPal('loam'), cover * 0.25, dryFrac * 0.3, 0.05, 0.15, 0.85, 0.35, 0.05, 0.25], crust: [soilPal('crust'), cover * 0.25, Math.max(0.6, dryFrac), 0.2, 0.3, 0, 0, 0.25, 0.05],
    sand: [soilPal('sand'), cover * 0.2, Math.max(0.5, dryFrac), 0.15, 0.1, 0, 0, 0.2, 0], snow: [soilPal('snow'), cover * 0.12, Math.max(0.5, dryFrac), 0, 0, 0, 0, 0, 0] }[style] || [SOILC.brown, cover, dryFrac * 0.6, 0.15, 0.2, 0, 0, 0, 0.1];
  const [pal, cov, dm, peb, th0, lv0, mul0, st0, wd0] = S, g0 = dryMix(cg, dm), t0 = dryMix(ct, dm);
  const aTh = cl01(th0 + th), aLv = cl01(lv0 + leaves), aSt = cl01(st0 + stn), aWd = cl01(wd0 + wd);
  return (u, v, o) => {
    soil(o, u, v, s, pal);
    if (style === 'mud') { const wet = ss(0.45, 0.6, fbm(u, v, 3, 3, 4, s + 8)); shade(o, 1 - 0.35 * wet); o.ro = mix(0.95, 0.35, wet); o.h -= 0.05 * wet; }
    if (style === 'crust') crustCracks(o, u, v, s, CK);
    if (style === 'snow') { o.ro = 0.6; o.h = 0.5 + 0.06 * (fbm(u, v, 6, 6, 4, s + 9) - 0.5); }
    pebbles(P, u, v, s, o, peb, 0.2);
    if (aSt > 0) { stones(o, u, v, s, aSt, GR, true); stones(o, u, v, s + 1, aSt * 0.6, ST, false); }
    if (aTh > 0) thatch(o, u, v, s, aTh, T1, T2);
    if (mul0 > 0) barkMulch(o, u, v, s, mul0, BK);
    if (aLv > 0) fallenLeaves(o, u, v, s, aLv, LV1, LV2);
    grassOver(o, u, v, s, L, cov * ss(0.15, 0.35, fbm(u, v, 8, 8, 3, s + 4) + 0.15), g0, t0, k);
    if (aWd > 0) { creeper(o, u, v, s, aWd, CR, FL); weeds(o, u, v, s, aWd, WD); } // weeds and creepers crowd the grass out where they grow
  };
}

// ---------- material arrays (v17: pure, so a Web Worker can build them) ----------
// M = bake() result → RGBA byte arrays for albedo (hue-rotated, AO lightly multiplied in), normal, 16-bit height
// packed into R (high) + G (low), AO and roughness, plus the float height for the 16-bit PNG.
export function materialArrays(M, depth, { hue = 0, aoMix = 0.45 } = {}) {
  const { W, H, alb, h, ro } = M, n = W * H, ao = occlusion(h, W, H), o = { r: 0, g: 0, b: 0 };
  const albedo = new Uint8ClampedArray(n * 4), height = new Uint8ClampedArray(n * 4), aoA = new Uint8ClampedArray(n * 4), rough = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    o.r = alb[i * 3]; o.g = alb[i * 3 + 1]; o.b = alb[i * 3 + 2]; hueRotate(o, hue); const k = 1 - aoMix * (1 - ao[i]);
    albedo[i * 4] = o.r * k * 255; albedo[i * 4 + 1] = o.g * k * 255; albedo[i * 4 + 2] = o.b * k * 255; albedo[i * 4 + 3] = 255;
    const v = Math.round(h[i] * 65535); height[i * 4] = v >> 8; height[i * 4 + 1] = v & 255; height[i * 4 + 3] = 255;
    aoA[i * 4] = aoA[i * 4 + 1] = aoA[i * 4 + 2] = ao[i] * 255; aoA[i * 4 + 3] = 255;
    rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = ro[i] * 255; rough[i * 4 + 3] = 255;
  }
  return { W, H, depth, albedo, normal: normalsFromHeight(h, W, H, depth), height, ao: aoA, roughness: rough, h };
}
// bark tile sizes: quick (shown at once) and full (baked in the worker, swapped in when ready)
export const BARK_QUICK = [128, 256], BARK_FULL = [512, 1024];
export const barkArrays = (style, hue = 28, [W, H] = BARK_FULL, seed = 1) => materialArrays(bake(W, H, barkTexel(style, seed)), BARK_DEPTH[style] ?? 0.06, { hue: hue - 28 });
