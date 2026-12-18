// Underwater ocean (v18): the Underwater tab's preview water, ported from the user's sea-state-ocean
// (github.com/dstewart3919/sea-state-ocean, after NVIDIA WaveWorks). Preview only — never baked or exported.
//  - FFT waves: three cascades (500 m, 68 m, 9.4 m), dual JONSWAP (wind sea + swell) with Donelan-Banner spreading
//    from a Beaufort sea state, realised height rescaled to the spectrum; mixed-radix (4 / 2) Stockham inverse FFT
//    in fragment shaders with 8 real fields packed into 4 complex ones (FS_SPECTRUM / EVOLVE / FFT / ASSEMBLE).
//  - Curvature maps for the 68 m and 9.4 m layers (FS_CAUSTICS) drive the caustics that every plant material and
//    the sand now receive (shading.js OCEAN_FRAG: oCaustics + absorption along the refracted sun path).
//  - The surface seen from below: Snell's window with the sky inside it, total internal reflection (the water's own
//    scattered light) outside; the under-water haze (uwScatter) replaces fog; a sand bed with ripples and weed
//    patches; drifting marine snow. Water colour and absorption follow the demo's clear-ocean coefficients.
import * as THREE from 'three';
import { scene, renderer, camera, sun, frameHooks, setSceneExtras, assetRoot, renderOverride } from './viewport.js';
import { state } from './state.js';
import { windU, windify, texFrom } from './shading.js';

const G = 9.81, LC = [500, 68, 9.4], KMIN = [2 * Math.PI / LC[0], 2 * Math.PI * 6 / LC[1], 2 * Math.PI * 6 / LC[2], 0], KMAX = [KMIN[1], KMIN[2], 1e9, 0], REPEAT_T = 400;
const N = 128;
export const oceanOpt = { on: true, sea: 3, depth: 0, clarity: 1, caustics: 1, snow: true, sunEl: 55, waterline: true, bubbles: true };

// ---------- spectrum parameters (CPU, from seaParams / ampFor) ----------
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0; while (u === 0) u = r(); const v = r(), m = Math.sqrt(-2 * Math.log(u)); return [m * Math.cos(2 * Math.PI * v), m * Math.sin(2 * Math.PI * v)]; }
function jonswap(w, wp, alpha) { if (w <= 0) return 0; const s = w <= wp ? 0.07 : 0.09, r = Math.exp(-((w - wp) ** 2) / (2 * s * s * wp * wp)); return alpha * G * G / w ** 5 * Math.exp(-1.25 * (wp / w) ** 4) * Math.pow(3.3, r); }
function integ(f, a, b, n) { const h = (b - a) / n; let s = 0; for (let i = 0; i < n; i++) s += f(a + (i + 0.5) * h); return s * h; }
const SWELL_S = 14, SWELL_NORM = 1 / integ((t) => Math.pow(Math.max(Math.cos(t * 0.5), 0), 2 * SWELL_S), -Math.PI, Math.PI, 2000);
const SWELL_WP = 2 * Math.PI / 11.5, SWELL_UNIT = integ((w) => jonswap(w, SWELL_WP, 1), 0.05, 6, 1500);
const wrapJ = (a) => { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; };
function spreadJ(th, w, wp) { const r = w / wp; let b; if (r < 0.95) b = 2.61 * r ** 1.3; else if (r < 1.6) b = 2.28 * r ** -0.65; else b = 10 ** (-0.4 + 0.8393 * Math.exp(-0.567 * Math.log(r * r))); const ch = Math.cosh(b * th); return b / (2 * Math.tanh(b * Math.PI)) / (ch * ch); }
function psiJ(kx, kz, wp, alpha, swAlpha, wa) {
  const kl = Math.hypot(kx, kz), w = Math.sqrt(G * kl), ang = Math.atan2(kz, kx);
  let Sv = jonswap(w, wp, alpha) * spreadJ(wrapJ(ang - wa), w, wp);
  Sv += jonswap(w, SWELL_WP, swAlpha) * SWELL_NORM * Math.pow(Math.max(Math.cos(wrapJ(ang - wa - 0.6) * 0.5), 0), 2 * SWELL_S);
  return Sv * (G / (2 * w)) / kl * Math.exp(-kl * kl * 1e-4);
}
const noise = (() => { const nz = new Float32Array(N * N * 3 * 4), rnd = mulberry32(90210); for (let i = 0; i < nz.length; i += 2) { const g = gauss(rnd); nz[i] = g[0]; nz[i + 1] = g[1]; } return nz; })();
const ampCache = new Map();
function ampFor(B, wp, alpha, swAlpha, wa) {
  const key = B.toFixed(3) + ':' + wa.toFixed(3); if (ampCache.has(key)) return ampCache.get(key);
  const out = [1, 1, 1, 1];
  for (let c = 0; c < 2; c++) {
    const dk = 2 * Math.PI / LC[c], nmax = Math.min(N / 2 - 1, Math.ceil(KMAX[c] / dk)); let real = 0;
    for (let iz = -nmax; iz <= nmax; iz++) for (let ix = -nmax; ix <= nmax; ix++) {
      const kx = ix * dk, kz = iz * dk, kl = Math.hypot(kx, kz); if (kl < KMIN[c] || kl >= KMAX[c]) continue;
      const i = ((c * N + (iz + N) % N) * N + (ix + N) % N) * 4;
      real += (noise[i] * noise[i] + noise[i + 1] * noise[i + 1]) * psiJ(kx, kz, wp, alpha, swAlpha, wa) * dk * dk * 0.25;
    }
    real *= 2;
    const target = integ((w) => jonswap(w, wp, alpha) + jonswap(w, SWELL_WP, swAlpha), Math.sqrt(G * KMIN[c]), Math.sqrt(G * KMAX[c]), 800);
    out[c] = real > 0 ? Math.min(2.2, Math.max(0.6, Math.sqrt(target / real))) : 1;
  }
  ampCache.set(key, out); return out;
}
function seaParams(B, wa) {
  const pb = (b) => { const U = Math.max(0.5, 0.836 * Math.pow(b, 1.5)), F = 300e3; return { U, wp: Math.max(22 * Math.pow(G * G / (U * F), 1 / 3), 0.855 * G / U), alpha: 0.076 * Math.pow(U * U / (F * G), 0.22), swAlpha: ((0.55 + 0.04 * b) / 4) ** 2 / SWELL_UNIT }; };
  const P = pb(B), S = (w) => jonswap(w, P.wp, P.alpha) + jonswap(w, SWELL_WP, P.swAlpha);
  const nyq = Math.PI * N / LC[2], band = [[KMIN[0], KMAX[0]], [KMIN[1], KMAX[1]], [KMIN[2], nyq]];
  const lap = band.map(([a, b]) => Math.sqrt(integ((w) => (w ** 8 / G ** 4) * S(w), Math.sqrt(G * a), Math.sqrt(G * b), 600)));
  const b0 = Math.floor(B), b1 = Math.min(12, b0 + 1), f = B - b0, A0 = ampFor(b0, ...Object.values(pb(b0)).slice(1), wa), A1 = ampFor(b1, ...Object.values(pb(b1)).slice(1), wa);
  const amp = A0.map((v, i) => v + (A1[i] - v) * f), lambda = 1.15 - 0.03 * Math.max(B - 5, 0);
  return { ...P, amp, lambda, lap, causP: [Math.max(Math.hypot(lap[1] * amp[1], lap[2]) / nyq, 2e-3), Math.log2(4 * N / LC[1]), Math.log2(4 * N / LC[2]), 0.85] };
}

// ---------- GPU sim (three.js render targets; shaders from the demo) ----------
const HEAD = 'precision highp float;\nprecision highp int;\nprecision highp sampler2D;\nconst float PI = 3.14159265359;\n';
const VS = 'void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }';
const FS_SPECTRUM = `uniform sampler2D uNoise; uniform int uN; uniform vec4 uL, uKmin, uKmax, uWind, uSwell, uAmp; uniform float uSwellNorm;
layout(location = 0) out vec4 o;
float jonswap(float w, float wp, float alpha){ float s = w <= wp ? 0.07 : 0.09; float r = exp(-(w - wp) * (w - wp) / (2.0 * s * s * wp * wp)); return alpha * 96.2361 / pow(w, 5.0) * exp(-1.25 * pow(wp / w, 4.0)) * pow(3.3, r); }
float wrapA(float a){ return mod(a + PI, 2.0 * PI) - PI; }
float spreadDB(float th, float w, float wp){ float r = w / wp; float b; if (r < 0.95) b = 2.61 * pow(r, 1.3); else if (r < 1.6) b = 2.28 * pow(r, -0.65); else b = pow(10.0, -0.4 + 0.8393 * exp(-0.567 * log(r * r))); float ch = cosh(b * th); return b / (2.0 * tanh(b * PI)) / (ch * ch); }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); int N = uN; int c = p.y / N; int qy = p.y - c * N;
  int nx = p.x < N / 2 ? p.x : p.x - N; int nz = qy < N / 2 ? qy : qy - N;
  float L = c == 0 ? uL.x : (c == 1 ? uL.y : uL.z), kmin = c == 0 ? uKmin.x : (c == 1 ? uKmin.y : uKmin.z), kmax = c == 0 ? uKmax.x : (c == 1 ? uKmax.y : uKmax.z);
  float dk = 2.0 * PI / L; vec2 k = vec2(float(nx), float(nz)) * dk; float kl = length(k);
  if (kl < max(kmin, 1e-6) || kl >= kmax) { o = vec4(0.0); return; }
  float w = sqrt(9.81 * kl), dwdk = 9.81 / (2.0 * w), ang = atan(k.y, k.x);
  float S = jonswap(w, uWind.x, uWind.y) * spreadDB(wrapA(ang - uWind.z), w, uWind.x);
  S += jonswap(w, uSwell.x, uSwell.y) * uSwellNorm * pow(max(cos(wrapA(ang - uSwell.z) * 0.5), 0.0), 2.0 * uSwell.w);
  float psi = S * dwdk / kl * exp(-kl * kl * 1e-4), amp = sqrt(psi) * dk * 0.5 * (c == 0 ? uAmp.x : (c == 1 ? uAmp.y : 1.0));
  o = vec4(texelFetch(uNoise, p, 0).xy * amp, 0.0, 0.0);
}`;
const FS_EVOLVE = `uniform sampler2D uH0; uniform int uN; uniform vec4 uL; uniform float uT, uW0;
layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB;
vec2 cm(vec2 a, vec2 b){ return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); int N = uN; int c = p.y / N; int qx = p.x, qy = p.y - c * N;
  int nx = qx < N / 2 ? qx : qx - N; int nz = qy < N / 2 ? qy : qy - N;
  if (nx == -N / 2 || nz == -N / 2 || (nx == 0 && nz == 0)) { oA = vec4(0.0); oB = vec4(0.0); return; }
  float L = c == 0 ? uL.x : (c == 1 ? uL.y : uL.z); vec2 k = vec2(float(nx), float(nz)) * (2.0 * PI / L); float kl = length(k);
  vec2 h0 = texelFetch(uH0, p, 0).xy, h0m = texelFetch(uH0, ivec2((N - qx) % N, (N - qy) % N + c * N), 0).xy;
  float w = floor(sqrt(9.81 * kl) / uW0) * uW0, ph = mod(w * uT, 2.0 * PI); vec2 e = vec2(cos(ph), sin(ph));
  vec2 h = cm(h0, e) + cm(vec2(h0m.x, -h0m.y), vec2(e.x, -e.y)), ih = vec2(-h.y, h.x), kn = k / kl;
  vec2 Dx = ih * kn.x, Dz = ih * kn.y, hx = ih * k.x, hz = ih * k.y, Dxx = -h * (k.x * kn.x), Dzz = -h * (k.y * kn.y), Dxz = -h * (k.x * kn.y);
  oA = vec4(h + vec2(-Dx.y, Dx.x), Dz + vec2(-hx.y, hx.x)); oB = vec4(hz + vec2(-Dxx.y, Dxx.x), Dzz + vec2(-Dxz.y, Dxz.x));
}`;
const FS_FFT = `uniform sampler2D uA, uB; uniform int uN, uL, uR, uHoriz;
layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB;
vec2 cm(vec2 a, vec2 b){ return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); int N = uN; int idx = p.x, base = 0;
  if (uHoriz == 0) { base = (p.y / N) * N; idx = p.y - base; }
  int q = uL / uR, j = idx % uL; int src = (idx / uL) * q + j % q, G = N / uR;
  ivec2 p0 = uHoriz == 1 ? ivec2(src, p.y) : ivec2(p.x, base + src), st = uHoriz == 1 ? ivec2(G, 0) : ivec2(0, G);
  oA = texelFetch(uA, p0, 0); oB = texelFetch(uB, p0, 0);
  for (int m = 1; m < 4; m++) { if (m >= uR) break; float ang = 2.0 * PI * float((j * m) % uL) / float(uL); vec2 tw = vec2(cos(ang), sin(ang));
    vec4 a = texelFetch(uA, p0 + st * m, 0), b = texelFetch(uB, p0 + st * m, 0); oA += vec4(cm(tw, a.xy), cm(tw, a.zw)); oB += vec4(cm(tw, b.xy), cm(tw, b.zw)); }
}`;
const FS_ASSEMBLE = `uniform sampler2D uA, uB; uniform int uN, uC; uniform float uLambda;
layout(location = 0) out vec4 oD; layout(location = 1) out vec4 oG;
void main(){ ivec2 q = ivec2(gl_FragCoord.xy), p = ivec2(q.x, q.y + uC * uN); vec4 A = texelFetch(uA, p, 0), B = texelFetch(uB, p, 0);
  oD = vec4(uLambda * A.y, A.x, uLambda * A.z, 0.0); oG = vec4(A.w, B.x, uLambda * B.y, uLambda * B.z); }`;
const FS_HESS = `uniform sampler2D uG1, uG2; uniform int uN; uniform vec4 uL;
layout(location = 0) out vec4 oH1; layout(location = 1) out vec4 oH2;
vec3 hess(sampler2D t, ivec2 q, float texel){ int N = uN;
  vec2 r = texelFetch(t, ivec2((q.x + 1) % N, q.y), 0).xy, l = texelFetch(t, ivec2((q.x + N - 1) % N, q.y), 0).xy;
  vec2 u = texelFetch(t, ivec2(q.x, (q.y + 1) % N), 0).xy, d = texelFetch(t, ivec2(q.x, (q.y + N - 1) % N), 0).xy;
  return vec3(r.x - l.x, u.y - d.y, 0.5 * (u.x - d.x + r.y - l.y)) / (2.0 * texel); }
void main(){ ivec2 q = ivec2(gl_FragCoord.xy); float n = float(uN); oH1 = vec4(hess(uG1, q, uL.y / n), 0.0); oH2 = vec4(hess(uG2, q, uL.z / n), 0.0); }`;

let sim = null;
function mrt(w, h, count, o = {}) {
  const rt = new THREE.WebGLMultipleRenderTargets(w, h, count, { type: o.type ?? THREE.FloatType, format: THREE.RGBAFormat, minFilter: o.mip ? THREE.LinearMipmapLinearFilter : (o.lin ? THREE.LinearFilter : THREE.NearestFilter), magFilter: o.lin || o.mip ? THREE.LinearFilter : THREE.NearestFilter, depthBuffer: false, generateMipmaps: !!o.mip, wrapS: o.wrap ?? THREE.ClampToEdgeWrapping, wrapT: o.wrap ?? THREE.ClampToEdgeWrapping });
  for (const t of rt.texture) { t.wrapS = t.wrapT = o.wrap ?? THREE.ClampToEdgeWrapping; t.generateMipmaps = !!o.mip; t.minFilter = rt.texture[0].minFilter; t.magFilter = rt.texture[0].magFilter; t.type = o.type ?? THREE.FloatType; }
  return rt;
}
function makeSim() {
  const cam = new THREE.Camera(), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const quad = new THREE.Mesh(geo); quad.frustumCulled = false; const sc = new THREE.Scene(); sc.add(quad);
  const mat = (fs, uniforms) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: HEAD + VS, fragmentShader: HEAD + fs, uniforms, depthTest: false, depthWrite: false });
  const nt = new THREE.DataTexture(noise, N, N * 3, THREE.RGBAFormat, THREE.FloatType); nt.needsUpdate = true;
  const H = N * 3, h0 = mrt(N, H, 1), fft = [mrt(N, H, 2), mrt(N, H, 2)];
  const asm = [0, 1, 2].map(() => mrt(N, N, 2, { type: THREE.HalfFloatType, mip: true, wrap: THREE.RepeatWrapping }));
  const hess = mrt(N, N, 2, { type: THREE.HalfFloatType, mip: true, wrap: THREE.RepeatWrapping });
  const L = new THREE.Vector4(LC[0], LC[1], LC[2], N);
  const M = {
    spec: mat(FS_SPECTRUM, { uNoise: { value: nt }, uN: { value: N }, uL: { value: L }, uKmin: { value: new THREE.Vector4(...KMIN) }, uKmax: { value: new THREE.Vector4(...KMAX) }, uWind: { value: new THREE.Vector4() }, uSwell: { value: new THREE.Vector4() }, uSwellNorm: { value: SWELL_NORM }, uAmp: { value: new THREE.Vector4(1, 1, 1, 1) } }),
    evolve: mat(FS_EVOLVE, { uH0: { value: h0.texture[0] }, uN: { value: N }, uL: { value: L }, uT: { value: 0 }, uW0: { value: 2 * Math.PI / REPEAT_T } }),
    fft: mat(FS_FFT, { uA: { value: null }, uB: { value: null }, uN: { value: N }, uL: { value: 1 }, uR: { value: 4 }, uHoriz: { value: 1 } }),
    asm: mat(FS_ASSEMBLE, { uA: { value: null }, uB: { value: null }, uN: { value: N }, uC: { value: 0 }, uLambda: { value: 1 } }),
    hess: mat(FS_HESS, { uG1: { value: asm[1].texture[1] }, uG2: { value: asm[2].texture[1] }, uN: { value: N }, uL: { value: L } }),
  };
  return { cam, quad, sc, M, h0, fft, asm, hess, specDirty: true, t: 0, key: '' };
}
function pass(m, rt) { sim.quad.material = m; renderer.setRenderTarget(rt); renderer.render(sim.sc, sim.cam); }
let SP = null;
function simulate(dt) {
  const wa = Math.atan2(windU.uDir.value.z, windU.uDir.value.x), key = `${oceanOpt.sea}|${wa.toFixed(2)}`;
  if (sim.key !== key) { SP = seaParams(oceanOpt.sea, wa); sim.key = key; sim.specDirty = true; }
  const prevRT = renderer.getRenderTarget(), prevAuto = renderer.autoClear; renderer.autoClear = false;
  try {
    if (sim.specDirty) { const u = sim.M.spec.uniforms; u.uWind.value.set(SP.wp, SP.alpha, wa, 0); u.uSwell.value.set(SWELL_WP, SP.swAlpha, wa + 0.6, SWELL_S); u.uAmp.value.set(...SP.amp); pass(sim.M.spec, sim.h0); sim.specDirty = false; }
    sim.t += dt; sim.M.evolve.uniforms.uT.value = sim.t % REPEAT_T; pass(sim.M.evolve, sim.fft[0]);
    let src = 0; const logN = Math.log2(N), radix = logN % 2 ? [2, ...Array((logN - 1) / 2).fill(4)] : Array(logN / 2).fill(4);
    for (let d = 0; d < 2; d++) { let L = 1; for (const r of radix) { L *= r; const u = sim.M.fft.uniforms; u.uA.value = sim.fft[src].texture[0]; u.uB.value = sim.fft[src].texture[1]; u.uL.value = L; u.uR.value = r; u.uHoriz.value = d === 0 ? 1 : 0; pass(sim.M.fft, sim.fft[1 - src]); src = 1 - src; } }
    for (let c = 0; c < 3; c++) { const u = sim.M.asm.uniforms; u.uA.value = sim.fft[src].texture[0]; u.uB.value = sim.fft[src].texture[1]; u.uC.value = c; u.uLambda.value = SP.lambda; pass(sim.M.asm, sim.asm[c]); }
    pass(sim.M.hess, sim.hess);
  } finally { renderer.setRenderTarget(prevRT); renderer.autoClear = prevAuto; }
}

// ---------- surface, sand, dome, marine snow ----------
const OCEAN_VS_COMMON = 'uniform sampler2D uD0, uD1, uD2; uniform vec4 uOL;\nvec3 dispAt(vec2 x){ return textureLod(uD0, x / uOL.x, 0.0).xyz + textureLod(uD1, x / uOL.y, 0.0).xyz + textureLod(uD2, x / uOL.z, 0.0).xyz; }\n';
function surfaceMat() {
  return new THREE.ShaderMaterial({
    uniforms: { ...Object.fromEntries(['uOL', 'uSunRefr', 'uSigmaT', 'uUwCol', 'uWaterY', 'uUnder', 'uCausP', 'uCausK', 'uOcean', 'uOG1', 'uOG2', 'uHess1', 'uHess2'].map((k) => [k, windU[k]])), uD0: { value: null }, uD1: { value: null }, uD2: { value: null }, uG0: { value: null }, uG1: { value: null }, uG2: { value: null }, uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() } },
    vertexShader: OCEAN_VS_COMMON + 'uniform float uWaterY; varying vec3 vW; varying vec2 vXZ;\nvoid main(){ vec3 p = (modelMatrix * vec4(position, 1.0)).xyz; vec3 d = dispAt(p.xz); vXZ = p.xz; vW = vec3(p.x + d.x, uWaterY + d.y, p.z + d.z); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
    fragmentShader: `uniform sampler2D uG0, uG1, uG2; uniform vec3 uSunDir, uSunCol;
${'varying vec3 vW; varying vec2 vXZ;'}
${'' /* shared under-water light */}
${OCEAN_FRAG_FOR_SURFACE}
vec3 skyCol(vec3 d){ float h = max(d.y, 0.0); vec3 c = mix(vec3(0.62, 0.74, 0.86), vec3(0.22, 0.45, 0.8), pow(h, 0.5)); return c * 0.75 + uSunCol * pow(max(dot(d, uSunDir), 0.0), 900.0) * 6.0; }
void main(){
  vec4 g0 = textureLod(uG0, vXZ / uOL.x, 0.0), g1 = textureLod(uG1, vXZ / uOL.y, 0.0), g2 = textureLod(uG2, vXZ / uOL.z, 0.0);
  vec2 s = (g0.xy + g1.xy + g2.xy) / max(vec2(1.0) + g0.zw + g1.zw + g2.zw, vec2(0.2));
  vec3 N = normalize(vec3(-s.x, 1.0, -s.y)), V = normalize(cameraPosition - vW); vec3 col;
  if (cameraPosition.y < vW.y) { // from below: Snell's window, total internal reflection outside it
    vec3 n = -N; float NdV = dot(n, V); if (NdV < 0.03) { n = normalize(n + V * (0.03 - NdV)); }
    vec3 I = -V, T = refract(I, n, 1.333), R = reflect(I, n);
    vec3 below = uwScatter(R, max(uWaterY - vW.y, 0.0) + 2.0);
    bool tir = dot(T, T) < 1e-4; float Ft = tir ? 1.0 : 0.02 + 0.98 * pow(1.0 - max(dot(T, -n), 0.0), 5.0);
    if (tir) col = below; else { vec3 Tu = T; Tu.y = max(Tu.y, 0.0); col = skyCol(normalize(Tu + vec3(0.0, 0.001, 0.0))) * (1.0 - Ft) + below * Ft; }
    float dd = length(cameraPosition - vW); vec3 Tr = exp(-uSigmaT * dd); col = col * Tr + uwScatter(-V, max(uWaterY - cameraPosition.y, 0.0)) * (1.0 - Tr);
  } else { // from above: sky reflection over the water's own colour
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0); vec3 R = reflect(-V, N); R.y = abs(R.y);
    col = mix(uwScatter(vec3(-V.x, -abs(V.y), -V.z), 1.0) * 0.8, skyCol(R), F) + uSunCol * pow(max(dot(reflect(-uSunDir, N), V), 0.0), 600.0) * 2.0;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    side: THREE.DoubleSide,
  });
}
// the under-water functions for the surface/dome shaders (same as shading.js OCEAN_FRAG, without the samplers twice)
const OCEAN_FRAG_FOR_SURFACE = `uniform float uOcean, uUnder, uWaterY, uCausK; uniform vec4 uOL, uCausP; uniform vec3 uSunRefr, uSigmaT, uUwCol;
float oHg(float mu, float g){ float gg = g * g; return (1.0 - gg) / (12.566371 * pow(max(1.0 + gg - 2.0 * g * mu, 1e-4), 1.5)); }
vec3 uwScatter(vec3 dir, float depth){ float up = smoothstep(-0.8, 1.0, dir.y); vec3 c = uUwCol * (0.07 + 0.93 * up * up * sqrt(up)); c += uUwCol * oHg(dot(dir, uSunRefr), 0.72) * 3.0; return c * exp(-uSigmaT * max(depth, 0.0) * 0.6); }`;
function domeMat() {
  return new THREE.ShaderMaterial({
    uniforms: Object.fromEntries(['uOL', 'uSunRefr', 'uSigmaT', 'uUwCol', 'uWaterY', 'uUnder', 'uCausP', 'uCausK', 'uOcean'].map((k) => [k, windU[k]])),
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: OCEAN_FRAG_FOR_SURFACE + '\nvarying vec3 vD; void main(){ gl_FragColor = vec4(uwScatter(normalize(vD), max(uWaterY - cameraPosition.y, 0.0)), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    side: THREE.BackSide, depthWrite: false,
  });
}
function sandTexture() { // sand with ripples and grain (after the demo's sand), tileable 512² = 4 m
  const W = 512, c = document.createElement('canvas'); c.width = c.height = W; const g = c.getContext('2d'), im = g.createImageData(W, W);
  const h = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / W, ph = (u * 2 + v * 0.7) * Math.PI * 2 * 7 + Math.sin(v * Math.PI * 2 * 2) * 1.5 + Math.sin(u * Math.PI * 2 * 3) * 0.8;
    const rip = Math.sin(ph) * 0.6 + Math.sin(ph * 2 + 1.3) * 0.25, gr = h(x, y), k = 0.78 + 0.1 * rip + 0.14 * (gr - 0.5);
    const i = (y * W + x) * 4; im.data[i] = 164 * k; im.data[i + 1] = 146 * k; im.data[i + 2] = 113 * k; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = texFrom(c, true); t.repeat.set(30, 30); return t;
}
// ---------- v19: bubbles (sea-state-ocean VS_BUBBLE / FS_BUBBLE) ----------
// instances 0–259: the burst when the camera dives (rising faster as they go, wobbling, gone after ~3 s);
// 260–339: three slow streams rising from the sand near the plant (ours), looping
const BUBBLE_BURST = 260, BUBBLE_ALL = 340;
function bubbleMesh() {
  const g = new THREE.InstancedBufferGeometry(); g.instanceCount = BUBBLE_ALL;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
  const id = new Float32Array(BUBBLE_ALL); for (let i = 0; i < BUBBLE_ALL; i++) id[i] = i; g.setAttribute('aId', new THREE.InstancedBufferAttribute(id, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uDiveAge: { value: 99 }, uDivePos: { value: new THREE.Vector3() }, uDiveFwd: { value: new THREE.Vector3() }, uDiveRight: { value: new THREE.Vector3() }, uTime: windU.uTime, uWaterY: windU.uWaterY, uUwCol: windU.uUwCol, uSigmaT: windU.uSigmaT, uStreams: { value: 1 }, uSpan: { value: 1 } },
    vertexShader: `attribute float aId; uniform float uDiveAge, uTime, uWaterY, uStreams, uSpan; uniform vec3 uDivePos, uDiveFwd, uDiveRight, uUwCol, uSigmaT; varying vec2 vC; varying vec3 vCol;
vec3 h31(float p){ vec3 q = fract(vec3(p) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
void main(){
  vec3 h = h31(aId * 3.17 + 1.3), k = h31(aId * 7.31 + 4.1); vC = position.xy; vCol = vec3(0.0);
  vec3 p; float a = 1.0, sz;
  if (aId < ${BUBBLE_BURST}.0) {
    float age = uDiveAge - h.x * 0.6;
    if (age < 0.0 || age > 3.2) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
    vec3 p0 = uDivePos + uDiveFwd * (1.0 + k.z * 1.9) + uDiveRight * (k.x - 0.5) * (0.6 + k.z * 1.8) + vec3(0.0, (k.y - 0.75) * 1.2, 0.0);
    p = p0 + vec3(0.0, (0.3 + 0.6 * h.y) * age + 0.25 * age * age, 0.0) + 0.05 * vec3(sin(age * 11.0 + h.z * 30.0), 0.0, cos(age * 8.0 + h.x * 20.0));
    a = 1.0 - smoothstep(2.4, 3.2, age); sz = mix(0.003, 0.016, h.z * h.z);
  } else {
    if (uStreams < 0.5) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
    float s = floor(h.x * 3.0), T = uWaterY / 0.35, t = fract(uTime / T + h.y);
    vec3 vent = vec3(cos(s * 2.4 + 0.7), 0.0, sin(s * 2.4 + 0.7)) * uSpan * (0.6 + 0.25 * s);
    p = vent + vec3(0.04 * sin(t * 40.0 + h.z * 6.0) * t, t * uWaterY, 0.04 * cos(t * 33.0 + h.x * 6.0) * t);
    sz = mix(0.004, 0.012, h.z) * (1.0 + t); a = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.92, 1.0, t));
  }
  if (p.y > uWaterY - 0.02) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec4 mv = viewMatrix * vec4(p, 1.0); float d = -mv.z, s2 = max(sz, d * 0.0016);
  mv.xy += position.xy * s2; gl_Position = projectionMatrix * mv;
  vCol = (uUwCol * 6.0 + vec3(0.6) * exp(-uSigmaT * max(uWaterY - p.y, 0.0))) * (sz / s2) * a * exp(-uSigmaT * d);
}`,
    fragmentShader: `varying vec2 vC; varying vec3 vCol;
void main(){ float r = length(vC); if (r > 1.0) discard; float rim = smoothstep(0.6, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r)); float hl = 1.0 - smoothstep(0.0, 0.28, length(vC - vec2(-0.35, 0.38)));
  gl_FragColor = vec4(vCol * (rim * 0.7 + hl * 1.4 + 0.05), 0.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; return mesh;
}
// ---------- v19: waterline post pass (sea-state-ocean FS_COMP waterline mask + FS_FINAL meniscus band + lens drops) ----------
// The scene renders into a half-float target; a full-screen pass then decides per pixel whether the point on a lens
// plane 0.9 m in front of the camera is under the displaced water surface. Pixels under it (while the camera is
// still above) get the water's haze; along the boundary a refracting meniscus band wobbles; after surfacing,
// droplets run on the lens for ~5 s. Then ACES + sRGB as usual.
const LENS = 0.9;
let post = null;
function makePost() {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
  const mat = new THREE.ShaderMaterial({
    uniforms: { tScene: { value: rt.texture }, tDepth: { value: rt.depthTexture }, uD0: { value: null }, uD1: { value: null }, uD2: { value: null }, uOL: windU.uOL, uWaterY: windU.uWaterY, uSigmaT: windU.uSigmaT, uUwCol: windU.uUwCol, uSunRefr: windU.uSunRefr, uUnder: windU.uUnder,
      uCam: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() }, uTan: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2() }, uNear: { value: 0.01 }, uFar: { value: 500 }, uWet: { value: 0 }, uTime: windU.uTime, uBand: { value: 10 }, uLine: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tScene, tDepth, uD0, uD1, uD2; uniform vec4 uOL; uniform float uWaterY, uUnder, uNear, uFar, uWet, uTime, uBand, uLine; uniform vec3 uSigmaT, uUwCol, uSunRefr, uCam, uRight, uUp, uFwd; uniform vec2 uTan, uRes; varying vec2 vUv;
float oHg(float mu, float g){ float gg = g * g; return (1.0 - gg) / (12.566371 * pow(max(1.0 + gg - 2.0 * g * mu, 1e-4), 1.5)); }
vec3 uwScatter(vec3 dir, float depth){ float up = smoothstep(-0.8, 1.0, dir.y); vec3 c = uUwCol * (0.07 + 0.93 * up * up * sqrt(up)); c += uUwCol * oHg(dot(dir, uSunRefr), 0.72) * 3.0; return c * exp(-uSigmaT * max(depth, 0.0) * 0.6); }
float waterH(vec2 x){ return uWaterY + textureLod(uD0, x / uOL.x, 0.0).y + textureLod(uD1, x / uOL.y, 0.0).y + textureLod(uD2, x / uOL.z, 0.0).y; }
vec3 h31(float p){ vec3 q = fract(vec3(p) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
vec3 drops(vec2 uv, vec3 col, float scale, float seed){
  vec2 asp = vec2(uRes.x / uRes.y, 1.0), p = uv * asp * scale + vec2(0.0, uTime * 0.02 * scale / 7.0), id = floor(p), f = fract(p) - 0.5;
  vec3 h = h31(id.x * 71.3 + id.y * 17.9 + seed); if (h.z > uWet) return col;
  vec2 c = (h.xy - 0.5) * 0.5; float r = mix(0.12, 0.3, h.x * h.y); vec2 q = (f - c) / r; float d2 = dot(q, q); if (d2 >= 1.0) return col;
  float z = sqrt(1.0 - d2); vec2 off = -q * (1.0 - z * 0.6) * r / (asp * scale) * 1.6;
  vec3 dc = textureLod(tScene, uv + off, 0.0).rgb * (0.78 + 0.3 * z) + vec3(1.0) * pow(max(0.0, 1.0 - length(q - vec2(-0.35, 0.4)) * 2.2), 4.0) * 0.6;
  return mix(col, dc, 1.0 - smoothstep(0.8, 1.0, d2));
}
void main(){
  vec3 col = textureLod(tScene, vUv, 0.0).rgb; float zd = textureLod(tDepth, vUv, 0.0).r;
  vec2 ndc = vUv * 2.0 - 1.0; vec3 rd = normalize(uFwd + ndc.x * uTan.x * uRight + ndc.y * uTan.y * uUp); float cosF = dot(rd, uFwd);
  float zl = 2.0 * uNear * uFar / (uFar + uNear - (zd * 2.0 - 1.0) * (uFar - uNear)), dist = zd >= 0.999999 ? 300.0 : min(zl / cosF, 300.0);
  float px = 1e4;
  if (uLine > 0.5) {
    vec3 pn = uCam + rd * (${LENS} / cosF); float s = pn.y - waterH(pn.xz); px = s / max(fwidth(s), 1e-7);
    float under = clamp(0.5 - px, 0.0, 1.0);
    if (uUnder < 0.5 && under > 0.0) { vec3 T = exp(-uSigmaT * dist); col = mix(col, col * T + uwScatter(rd, max(uWaterY - uCam.y, 0.0)) * (1.0 - T), under); }
    if (uUnder > 0.5 && under < 1.0) col = mix(col, col * 1.25 + vec3(0.04, 0.05, 0.06), (1.0 - under) * 0.6); // lens above water while the camera is under: lift the haze a little
    float bw = uBand, ax = abs(px);
    if (ax < bw * 3.0) { // meniscus band
      vec2 g = vec2(dFdx(px), dFdy(px)); float gl = length(g); vec2 n = gl > 1e-4 ? g / gl : vec2(0.0, 1.0), tng = vec2(n.y, -n.x);
      float x = px / bw, along = dot(vUv * uRes, tng), wob = 0.75 + 0.25 * sin(along * 0.05 + uTime * 2.1) * sin(along * 0.013 - uTime * 0.7), prof = exp(-x * x * 0.7);
      vec2 off = -n * x * prof * wob * bw * 1.25 / uRes; vec3 b;
      b.r = textureLod(tScene, vUv + off * 1.1, 0.0).r; b.g = textureLod(tScene, vUv + off, 0.0).g; b.b = textureLod(tScene, vUv + off * 0.9, 0.0).b;
      vec3 bl = textureLod(tScene, vUv + off + tng * 2.0 / uRes, 0.0).rgb + textureLod(tScene, vUv + off - tng * 2.0 / uRes, 0.0).rgb;
      b = mix(b, bl * 0.5, 0.35); b *= 1.0 - 0.55 * exp(-x * x * 10.0);
      float rim = exp(-(x - 0.55) * (x - 0.55) * 14.0) + 0.6 * exp(-(x + 0.7) * (x + 0.7) * 10.0); b += (b * 0.6 + 0.05) * rim;
      col = mix(col, b, 1.0 - smoothstep(1.6, 3.0, ax / bw));
    }
  }
  if (uWet > 0.0) { col = drops(vUv, col, 7.0, 3.0); col = drops(vUv, col, 13.0, 9.0); }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)), mat); quad.frustumCulled = false;
  const ps = new THREE.Scene(); ps.add(quad);
  return { rt, mat, ps, cam: new THREE.OrthographicCamera() };
}
const _v = new THREE.Vector2();
function renderWithPost() {
  // performance: the extra target + full-screen pass only run while the lens can touch the water (or drips)
  const wet = oceanOpt.waterline && !wasUnder && simClock - wetT < 5;
  if (!oceanOpt.waterline || (Math.abs(camera.position.y - windU.uWaterY.value) > 1.5 + 0.4 * oceanOpt.sea && !wet)) { renderer.render(scene, camera); return; }
  if (!post) post = makePost();
  renderer.getDrawingBufferSize(_v);
  if (post.rt.width !== _v.x || post.rt.height !== _v.y) { post.rt.setSize(_v.x, _v.y); post.rt.depthTexture.image.width = _v.x; post.rt.depthTexture.image.height = _v.y; }
  renderer.setRenderTarget(post.rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
  const u = post.mat.uniforms, e = camera.matrixWorld.elements;
  u.uCam.value.copy(camera.position); u.uRight.value.set(e[0], e[1], e[2]).normalize(); u.uUp.value.set(e[4], e[5], e[6]).normalize(); u.uFwd.value.set(-e[8], -e[9], -e[10]).normalize();
  const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2); u.uTan.value.set(ty * camera.aspect, ty); u.uRes.value.copy(_v); u.uNear.value = camera.near; u.uFar.value = camera.far;
  u.uBand.value = Math.max(7, _v.y * 0.028); u.uLine.value = oceanOpt.waterline ? 1 : 0;
  const d = sim.asm; u.uD0.value = d[0].texture[0]; u.uD1.value = d[1].texture[0]; u.uD2.value = d[2].texture[0];
  u.uWet.value = oceanOpt.waterline && !wasUnder ? Math.max(0, 1 - (simClock - wetT) / 5) * 0.85 : 0;
  renderer.render(post.ps, post.cam);
}
let wasUnder = false, wetT = -99, diveT = -99, simClock = 0;
let O = null;
function build() {
  sim = makeSim();
  const surf = new THREE.Mesh(new THREE.PlaneGeometry(120, 120, 256, 256).rotateX(-Math.PI / 2), surfaceMat()); surf.frustumCulled = false; surf.renderOrder = -1;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), domeMat()); dome.frustumCulled = false; dome.renderOrder = -2;
  const sg = new THREE.CircleGeometry(120, 96).rotateX(-Math.PI / 2); sg.setAttribute('wind', new THREE.BufferAttribute(new Float32Array(sg.attributes.position.count * 4), 4));
  const sandM = windify(new THREE.MeshStandardMaterial({ map: sandTexture(), roughness: 0.95 }), 1); sandM.name = 'sand';
  const sand = new THREE.Mesh(sg, sandM); sand.receiveShadow = true; sand.position.y = -0.004;
  const SN = 1500, sp = new Float32Array(SN * 3), sr = mulberry32(7); for (let i = 0; i < SN * 3; i++) sp[i] = sr();
  const snowG = new THREE.BufferGeometry(); snowG.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const snowM = new THREE.ShaderMaterial({ uniforms: { uTime: windU.uTime, uBox: { value: 14 }, uCam: { value: new THREE.Vector3() }, uWaterY: windU.uWaterY, uSigmaT: windU.uSigmaT },
    vertexShader: 'uniform float uTime, uBox, uWaterY; uniform vec3 uCam; varying float vA; void main(){ vec3 r = position; vec3 p = r * uBox; p.y -= uTime * (0.05 + 0.08 * r.x); p.x += sin(uTime * 0.3 + r.z * 20.0) * 0.3; p = uCam + mod(p - uCam, uBox) - uBox * 0.5; vA = step(p.y, uWaterY) * step(0.0, p.y); vec4 mv = viewMatrix * vec4(p, 1.0); gl_PointSize = clamp(40.0 / -mv.z, 1.0, 5.0); gl_Position = projectionMatrix * mv; vA *= exp(-0.12 * length(mv.xyz)); }',
    fragmentShader: 'varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.1, length(c)) * vA * 0.55; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.85, 0.92, 0.95), a); }',
    transparent: true, depthWrite: false });
  const snow = new THREE.Points(snowG, snowM); snow.frustumCulled = false;
  const bubbles = bubbleMesh();
  const root = new THREE.Group(); root.name = 'ocean'; root.add(dome, sand, surf, snow, bubbles);
  O = { root, surf, dome, sand, snow, snowM, bubbles };
}
function updateLight() {
  const sd = sun.position.clone().normalize(), el = Math.asin(Math.max(0.05, sd.y)), ce = Math.cos(el), st = ce / 1.333, ct = Math.sqrt(1 - st * st), hl = Math.hypot(sd.x, sd.z) || 1;
  windU.uSunRefr.value.set(sd.x / hl * st, ct, sd.z / hl * st);
  const k = oceanOpt.clarity; windU.uSigmaT.value.set(0.3 / k, 0.056 / k, 0.043 / k);
  const L = 1.35 * (0.5 * Math.max(sd.y, 0.05) + 0.6); windU.uUwCol.value.set(0.009 * 9 * L, 0.075 * 9 * L, 0.12 * 9 * L);
  windU.uCausK.value = oceanOpt.caustics;
  const su = O.surf.material.uniforms; su.uSunDir.value.copy(sd); su.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
}
let active = false, waterAuto = 3;
export function setWaterAuto(h) { waterAuto = Math.max(3, h * 1.3 + 0.8); }
export function setOcean(on) {
  on = on && oceanOpt.on;
  if (on === active) return;
  active = on;
  if (on) {
    if (!O) build();
    scene.add(O.root); setSceneExtras(false);
    const d = sim.asm; Object.assign(windU.uOG1, { value: d[1].texture[1] }); windU.uOG2.value = d[2].texture[1]; windU.uHess1.value = sim.hess.texture[0]; windU.uHess2.value = sim.hess.texture[1];
    const su = O.surf.material.uniforms; su.uD0.value = d[0].texture[0]; su.uD1.value = d[1].texture[0]; su.uD2.value = d[2].texture[0]; su.uG0.value = d[0].texture[1]; su.uG1.value = d[1].texture[1]; su.uG2.value = d[2].texture[1];
    windU.uOcean.value = 1; renderOverride.fn = renderWithPost;
  } else { if (O) scene.remove(O.root); setSceneExtras(true); windU.uOcean.value = 0; windU.uUnder.value = 0; renderOverride.fn = null; }
}
export const oceanActive = () => active;
let lastAsset = null, span = 1;
frameHooks.push((dt) => {
  if (!active) return;
  if (state.asset !== lastAsset) { lastAsset = state.asset; const b = new THREE.Box3().setFromObject(assetRoot); if (!b.isEmpty()) { setWaterAuto(b.max.y); span = Math.max(0.4, Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * 0.5); } }
  windU.uWaterY.value = oceanOpt.depth > 0 ? oceanOpt.depth : waterAuto;
  windU.uOL.value.set(LC[0], LC[1], LC[2], N);
  simulate(dt); updateLight();
  windU.uCausP.value.set(...SP.causP);
  simClock += dt;
  const under = camera.position.y < windU.uWaterY.value;
  windU.uUnder.value = under ? 1 : 0;
  if (under !== wasUnder) { // dive → bubble burst; surface → wet lens
    wasUnder = under;
    if (under) { diveT = simClock; const e = camera.matrixWorld.elements, bu = O.bubbles.material.uniforms; bu.uDivePos.value.copy(camera.position); bu.uDiveFwd.value.set(-e[8], 0, -e[10]).normalize(); bu.uDiveRight.value.set(e[0], 0, e[2]).normalize(); } else wetT = simClock;
  }
  { const bu = O.bubbles.material.uniforms; bu.uDiveAge.value = oceanOpt.bubbles ? simClock - diveT : 99; bu.uStreams.value = oceanOpt.bubbles ? 1 : 0; bu.uSpan.value = span; }
  O.snow.visible = oceanOpt.snow; O.snowM.uniforms.uCam.value.copy(camera.position);
  O.dome.position.copy(camera.position);
});
