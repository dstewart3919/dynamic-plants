// What a petal, leaf, stem or flower centre looks like from a few millimetres away (v43), worked out per pixel: veins, folds,
// cells, pores. Each part fades in by how many metres one pixel covers, so nothing flickers and nothing pops.
export const MICRO = `
#ifndef MIC_TEX
#define MIC_TEX 0.0
#endif
uvec2 mp(uvec2 v) { v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; return v; }
vec2 mh(vec2 i, float s) { return vec2(mp(uvec2(ivec2(i) + ivec2(int(s) * 7919, int(s) * 10473)))) * 2.3283064e-10; }
vec3 mn(vec2 p, float s) { vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f), d = 6.0 * f * (1.0 - f); float a = mh(i, s).x, b = mh(i + vec2(1, 0), s).x, c = mh(i + vec2(0, 1), s).x, e = mh(i + vec2(1, 1), s).x; // value and slope
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + e) * u.x * u.y - 0.5, d * (vec2(b - a, c - a) + (a - b - c + e) * u.yx)); }
vec4 mv(vec2 p, float s, float j, out vec2 id) { vec2 i = floor(p), f = p - i; float a = 9.0, b = 9.0; vec2 o = vec2(0.0); id = i; // cells: nearest, gap to the next, offset from the middle
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), d = f - g - 0.5 - (mh(i + g, s) - 0.5) * j; float q = dot(d, d); if (q < a) { b = a; a = q; o = d; id = i + g; } else if (q < b) b = q; } a = sqrt(a); return vec4(a, sqrt(b) - a, o); }
// G: how far the surface leans (along, across); al: brightness; rg: roughness; th: how much light comes through; px: metres in one pixel
void micro(vec2 q, float s, float t, float kind, float W, float px, inout vec2 G, inout float al, inout float rg, inout float th, inout vec3 add) {
  float one = smoothstep(0.0012, 0.0003, px); vec2 id;
  if (kind > 5.5) return; // a hair
  if (kind > 1.5 && kind < 2.5) { // petal: veins that fork on their way out, fine folds, and a skin of small cones
    vec3 z = one > 0.0 ? mn(q * vec2(190.0, 70.0), 3.0) : vec3(0.0); // one slow noise bends them all
    for (int k = 0; k < 3; k++) { float n = 5.0 * exp2(float(k)), sp = 2.0 * W / n, w = 0.00016 / (1.0 + 0.8 * float(k)), on = smoothstep(0.02 + 0.2 * float(k), 0.16 + 0.26 * float(k), s) * (1.0 - smoothstep(0.0, 0.45, px / max(sp, 1e-5))); if (on <= 0.0 || sp < w * 3.0) continue;
      float a = (t + 1.0) * 0.5 * n + z.x * 0.7, d = (fract(a) - 0.5) * sp, e = smoothstep(w + px, w * 0.2, abs(d)) * min(1.0, 1.6 * w / px) * on; al *= 1.0 - 0.17 * e; th *= 1.0 - 0.35 * e; G.y += -sign(d) * e * 0.22 * step(px, w); }
    al *= 1.0 - 0.20 * smoothstep(0.72, 1.0, abs(t)); // the rim, so that petals part from one another
    vec3 f1 = one > 0.0 ? mn(q * vec2(170.0, 820.0), 5.0) : vec3(0.0), f2 = px < 0.0002 ? mn(q * vec2(700.0, 2900.0), 6.0) : vec3(0.0); G += (f1.yz * vec2(0.00018, 0.00015) * vec2(170.0, 820.0) * one + f2.yz * vec2(0.00003) * vec2(700.0, 2900.0) * smoothstep(0.0002, 0.00005, px)); al *= 1.0 + 0.10 * f1.x * one;
    float pc = 0.000034, v = smoothstep(0.36, 0.10, px / pc); rg = mix(rg, 0.78, 0.5 * one); if (v > 0.0) { vec4 c = mv(q / pc, 9.0, 0.55, id); float r = mh(id, 10.0).x; G += c.zw * 1.15 * smoothstep(0.62, 0.3, c.x) * v; al *= mix(1.0, (0.80 + 0.34 * r) * mix(0.62, 1.12, smoothstep(0.02, 0.22, c.y)), v); rg = mix(rg, 0.64, v); }
  } else if (kind < 1.5 || kind > 4.5) { // leaf, or a blade with its veins side by side
    float net = 0.0;
    if (kind > 4.5) { float sp = 0.00042, d = (fract(q.y / sp) - 0.5) * sp, on = 1.0 - smoothstep(0.1, 0.4, px / sp); net = smoothstep(0.00007 + px, 0.00001, abs(d)) * on; G.y += -d / sp * 0.9 * on; al *= 1.0 + 0.10 * net; }
    else {
      if (s >= 0.0) { float w = 0.00045 * (1.0 - 0.7 * s) + px * 0.5, m = smoothstep(w, w * 0.3, abs(q.y)); float sp = clamp(W * 0.5, 0.0016, 0.012), b = (q.x - abs(q.y) * 1.05) / sp + step(0.0, q.y) * 0.5, d = (fract(b) - 0.5) * sp * 0.7, w2 = 0.00022 * (1.0 - 0.7 * abs(t)) + px * 0.5, e = smoothstep(w2, w2 * 0.2, abs(d)) * (1.0 - smoothstep(0.8, 1.0, abs(t))); net = max(m, e * 0.7); G += vec2(0.7, -0.74 * sign(q.y)) * (-d / sp) * 0.9 * one * (1.0 - m) * (1.0 - smoothstep(0.05, 0.3, px / sp)); G.y += sign(q.y) * 0.35 * smoothstep(w * 2.5, w, abs(q.y)) * (1.0 - m); }
      float l1 = smoothstep(0.30, 0.08, px / 0.0011), l2 = smoothstep(0.30, 0.08, px / 0.00034);
      if (l1 > 0.0) { vec4 c = mv(q / 0.0011, 21.0, 0.85, id); net = max(net, smoothstep(0.11, 0.03, c.y) * l1 * 0.62); G += c.zw * 0.24 * l1 * smoothstep(0.02, 0.2, c.y); al *= 1.0 + 0.10 * (mh(id, 23.0).x - 0.5) * l1; }
      if (l2 > 0.0) { vec4 c = mv(q / 0.00034, 22.0, 0.85, id); net = max(net, smoothstep(0.10, 0.03, c.y) * l2 * 0.42); G += c.zw * 0.15 * l2 * smoothstep(0.02, 0.2, c.y); }
    }
    al *= 1.0 + 0.55 * net; th *= 1.0 - 0.45 * net; add += vec3(0.040, 0.050, 0.012) * net;
    vec2 sz = kind > 4.5 || kind > 2.5 ? vec2(0.00016, 0.000026) : vec2(0.000042); float v = smoothstep(0.34, 0.10, px / sz.y); // the skin: cells, and the pores between them
    if (v > 0.0) { vec2 p = q / sz; if (kind < 1.5) p += 0.13 * vec2(sin(12.566 * p.y), sin(12.566 * p.x)); vec4 c = mv(p, 31.0, 0.7, id); vec2 z = mh(id, 32.0); float wall = smoothstep(0.10, 0.02, c.y); G += c.zw * 0.42 * v * (1.0 - wall); al *= mix(1.0, (0.86 + 0.24 * z.x) * (1.0 - 0.30 * wall), v);
      if (z.y > 0.80) { float a = kind < 1.5 ? z.x * 3.14 : 0.0; vec2 d = mat2(cos(a), -sin(a), sin(a), cos(a)) * c.zw; float e = length(d * vec2(1.5, 2.2)); al *= mix(1.0, mix(1.25, 0.42, smoothstep(0.13, 0.06, abs(d.y)) * smoothstep(0.24, 0.16, abs(d.x))), smoothstep(0.50, 0.44, e) * v); } rg = mix(rg, 0.5, v); }
  } else if (kind < 3.5) { // stem: fine ribs, streaks and long cells
    float sp = 0.00048, on = MIC_TEX > 0.5 ? 0.0 : 1.0 - smoothstep(0.1, 0.4, px / sp); float d = fract(q.y / sp) - 0.5; G.y += d * 0.55 * on; vec3 f = one > 0.0 ? mn(q * vec2(420.0, 2600.0), 41.0) : vec3(0.0); al *= 1.0 + 0.16 * f.x * one - 0.10 * smoothstep(0.34, 0.5, abs(d)) * on;
    vec2 sz = vec2(0.00018, 0.00003); float v = smoothstep(0.34, 0.10, px / sz.y); if (v > 0.0) { vec4 c = mv(q / sz, 42.0, 0.6, id); G += c.zw * vec2(0.15, 0.6) * v; al *= mix(1.0, (0.86 + 0.26 * mh(id, 43.0).x) * (1.0 - 0.28 * smoothstep(0.10, 0.02, c.y)), v); }
  } else { // the middle of a flower: packed florets, each with its own grain
    float pc = clamp(W * 0.16, 0.00016, 0.0008), v = MIC_TEX > 0.5 ? 0.0 : smoothstep(0.34, 0.10, px / pc); if (v > 0.0) { vec4 c = mv(q / pc, 51.0, 0.5, id); G += c.zw * 1.5 * smoothstep(0.7, 0.35, c.x) * v; float r = mh(id, 52.0).x; al *= mix(1.0, (0.72 + 0.5 * r) * mix(0.45, 1.15, smoothstep(0.03, 0.3, c.y)), v); th *= 1.0 - 0.6 * v; }
    float v2 = smoothstep(0.34, 0.10, px / 0.00004); if (v2 > 0.0) { vec4 c = mv(q / 0.00004, 53.0, 0.7, id); G += c.zw * 0.8 * v2; al *= mix(1.0, 0.8 + 0.34 * mh(id, 54.0).x, v2); }
  }
}
`;
