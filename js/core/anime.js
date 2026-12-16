// Anime colouring (v17) for any vertex-coloured geometry: COLOR_0 is repainted from a fixed key light into two
// crisp bands — a cool, deeper, more saturated shadow and a warm, brighter light — with a pale highlight on the
// most lit tops and a little darkening toward the roots. Used for flowers, grass, underwater plants and anime bark.
// The look lives in COLOR_0, so it shows in any engine shader. Pure JS: returns a new geometry object.
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function hueRot(c, deg) {
  const a = (deg * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a), k = (1 - cs) / 3, q = Math.sqrt(1 / 3) * sn, [r, g, b] = c;
  return [r * (cs + k) + g * (k - q) + b * (k + q), r * (k + q) + g * (cs + k) + b * (k - q), r * (k - q) + g * (k + q) + b * (cs + k)];
}
const satur = (c, s) => { const m = (c[0] + c[1] + c[2]) / 3; return c.map((x) => m + (x - m) * s); };

/**
 * geom: { normal, color (3 or 4 per vertex, linear), wind? } ; o: { light [x,y,z], shadowShift°, lightShift°, sat,
 * shadow (0..1 brightness of the shadow band), bright, base [r,g,b] (multiplies the colour first), split (band 0..1) }
 */
export function paintAnime(geom, o = {}) {
  if (!geom?.color || !geom.normal) return geom;
  const L = o.light || [0.35, 0.85, 0.4], ll = Math.hypot(...L), Lx = L[0] / ll, Ly = L[1] / ll, Lz = L[2] / ll;
  const cs = geom.colorSize || 3, C = geom.color, N = geom.normal, W = geom.wind, n = N.length / 3, out = new Float32Array(C.length);
  const sh = o.shadowShift ?? 28, lh = o.lightShift ?? 12, sat = o.sat ?? 1.25, dark = o.shadow ?? 0.42, bright = o.bright ?? 1.18, split = o.split ?? 0.47, base = o.base;
  for (let v = 0; v < n; v++) {
    let c = [C[v * cs], C[v * cs + 1], C[v * cs + 2]];
    if (base) c = [c[0] * base[0], c[1] * base[1], c[2] * base[2]];
    const d = N[v * 3] * Lx + N[v * 3 + 1] * Ly + N[v * 3 + 2] * Lz, h = W ? Math.sqrt(Math.max(0, W[v * 4 + 3])) : 0.6;
    const t = 0.5 + 0.38 * d + (o.heightK ?? 0.45) * (h - 0.5);
    const shadow = satur(hueRot(c, sh), sat * 1.1).map((x) => x * dark), light = satur(hueRot(c, -lh), sat).map((x) => x * bright);
    const band = sm(split - 0.04, split + 0.04, t), top = sm(0.86, 0.95, t) * 0.5, root = 1 - 0.3 * (1 - sm(0, 0.35, h));
    for (let k = 0; k < 3; k++) { const x = (shadow[k] + (light[k] - shadow[k]) * band) * root; out[v * cs + k] = Math.max(0, Math.min(1, x + (Math.min(1, x * 1.6 + 0.12) - x) * top)); }
    if (cs === 4) out[v * cs + 3] = C[v * cs + 3];
  }
  return { ...geom, color: out };
}
