// Close-up leaves (v27). Far away a leaf card uses its normal atlas. As the camera comes near, three things fade in, per
// pixel, by how far that atlas is being stretched on screen — so nothing pops and nothing is paid for until it shows:
//   1. a sharper atlas: the same leaves (same random numbers) painted at 2048² or 4096²;
//   2. parallax between the leaves of a card: every leaf knows how far forward it sits, and the view ray is walked
//      through that depth, so front leaves slide over the ones behind;
//   3. the surface of one leaf (veins, the net of small veins, the quilted blade between) from a small tiling-free map,
//      addressed by each pixel's place on its own leaf, so it stays sharp however close you get.
// The textures are painted the first time the camera is near enough to need them, in a worker (v36).
import * as THREE from 'three';
import { windU } from './shading.js';
import { camera, renderer, assetRoot, frameHooks } from './viewport.js';
import { leafAtlasCanvas } from '../textures.js';
import { MICRO } from './microglsl.js';
import { leafDetail, barkFineCanvas, oneLeafEach } from '../core/leafpaint.js';

// ---- v36 painting off the page (leafworker.js). sheets(job, args) → [{ W, H, data }], rows bottom first
const breath = () => { let t = performance.now(); return () => (performance.now() - t < 5 ? undefined : new Promise((r) => setTimeout(r, 8)).then(() => { t = performance.now(); })); };
const pixels = (c) => { const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data, o = new Uint8Array(d.length); for (let y = 0; y < H; y++) o.set(d.subarray(y * W * 4, (y + 1) * W * 4), (H - 1 - y) * W * 4); return { W, H, data: o }; };
async function onPage(job, args) { // no worker here: the same work in small steps between frames
  if (job === 'skin' || job === 'flesh') { const m = await import('../core/producetex.js'); return job === 'skin' ? m.skinArrays(args[0], 256) : m.fleshArrays(args[0], 256, args[2]); }
  if (job === 'leaves') return (await import('../core/leafskin.js')).leafSkinArrays(args[0], 512);
  if (job === 'flower') return (await import('../core/flowertex.js')).flowerArrays(args[0], 512);
  if (job === 'fungus') return (await import('../core/fungitex.js')).fungusArrays(args[0], 512);
  if (job === 'fine') { const { fineGeom } = await import('../core/fine.js'), f = fineGeom(args[0]); onPage.fine ??= new Map(); onPage.fine.set(args[1], f); return f; } if (job === 'hairs') { const f = onPage.fine?.get(args[0]); return f ? (await import('../core/fine.js')).hairsNear(f, ...args.slice(1)) : null; }
  if (job === 'bark') return [pixels(await barkFineCanvas(breath()))]; if (job === 'detail') return [pixels(await leafDetail(...args, breath()))];
  const rest = breath(), a = leafAtlasCanvas(...args), b = a.leafCoords; await rest(); await oneLeafEach(b, rest); const p = pixels(a); await rest(); return [p, pixels(b)];
}
let worker = null, wid = 0; const waiting = new Map();
const fail = () => { worker = false; for (const w of waiting.values()) w.rej(new Error('no worker')); waiting.clear(); };
export function sheets(job, args) {
  if (worker === null) { try { if (typeof OffscreenCanvas === 'undefined') throw 0; worker = new Worker(new URL('../leafworker.js', import.meta.url), { type: 'module' }); worker.onmessage = ({ data: m }) => { const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); m.error ? w.rej(new Error(m.error)) : w.res(m.out); }; worker.onerror = fail; } catch { worker = false; } }
  if (!worker) return onPage(job, args);
  return new Promise((res, rej) => { const id = ++wid; waiting.set(id, { res, rej }); try { worker.postMessage({ id, job, args }); } catch (e) { waiting.delete(id); rej(e); } }).catch(() => onPage(job, args));
}
// ---- v36 a texture filled a strip per frame, so no frame carries a 16 MB upload. three.js only binds it (version 0)
const queue = [], flatTex = () => { if (!flatTex.t) { flatTex.t = new THREE.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1); flatTex.t.needsUpdate = true; } return flatTex.t; }, made = new Set();
function stream(img, { srgb = false, mips = !srgb, wrap = false, live = () => true } = {}, done = null) {
  const gl = renderer.getContext(), P = renderer.properties, t = new THREE.Texture(), h = gl.createTexture(), { W, H } = img; let gone = false; const n = mips ? Math.floor(Math.log2(Math.max(W, H))) + 1 : 1;
  const bind = () => { renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, h); };
  bind(); gl.texStorage2D(gl.TEXTURE_2D, n, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, W, H); const par = (k, v) => gl.texParameteri(gl.TEXTURE_2D, k, v); par(gl.TEXTURE_MAG_FILTER, gl.LINEAR); par(gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) par(k, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an && mips) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const q = P.get(t); q.__webglTexture = h; q.__webglInit = true; made.add(t); renderer.info.memory.textures++;
  t.addEventListener('dispose', () => { if (gone) return; gone = true; made.delete(t); renderer.info.memory.textures--; gl.deleteTexture(h); P.remove(t); });
  const rows = Math.max(1, Math.ceil(Math.max(1 << 20, W * H * 4 / 24) / (W * 4))); let y = 0, data = img.data;
  const fill = () => { // → true when finished
    if (gone || !live()) { data = null; done?.(false); return true; } bind();
    if (y < H) { const k = Math.min(rows, H - y); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, W, k, gl.RGBA, gl.UNSIGNED_BYTE, data, y * W * 4); y += k; return false; }
    if (mips) gl.generateMipmap(gl.TEXTURE_2D); data = null; done?.(true); return true;
  };
  if (done) queue.push(fill); else while (!fill()) { /* small ones go at once */ } return t;
}
frameHooks.push(() => { if (queue.length && queue[0]()) queue.shift(); });
renderer.domElement.addEventListener('webglcontextrestored', () => { for (const t of [...made]) t.dispose(); details.clear(); if (barkFine.value) { barkFine.value = null; barkFineTex(); } assetRoot.traverse((o) => { for (const m of [].concat(o.material || [])) { if (m.userData?.closeUp) resetClose(m); if (m.userData?.closeMesh) m.userData.closeMesh.uLeafDet.value = flatTex(); } }); }); // the browser dropped the graphics memory: they are painted again when needed

const HEAD = `uniform sampler2D uNearMap, uLeafMap, uLeafDet; uniform vec4 uNear; uniform float uCloseUp;
vec4 leafAt(vec2 p) { // between texels, but only between texels of the same leaf (v42): blending two leaves' places drew contour lines along every edge
  ivec2 z = textureSize(uLeafMap, 0); vec2 t = p * vec2(z) - 0.5, i = floor(t), f = t - i; ivec2 c = ivec2(i), e = z - 1; vec4 T[4], s = vec4(0.0), n; float w = 0.0;
  for (int k = 0; k < 4; k++) T[k] = texelFetch(uLeafMap, clamp(c + ivec2(k & 1, k >> 1), ivec2(0), e), 0);
  n = T[(f.x > 0.5 ? 1 : 0) + (f.y > 0.5 ? 2 : 0)]; if (n.a < 0.5) return vec4(0.0);
  for (int k = 0; k < 4; k++) { float q = ((k & 1) == 1 ? f.x : 1.0 - f.x) * ((k >> 1) == 1 ? f.y : 1.0 - f.y) * step(0.5, T[k].a) * step(abs(T[k].b - n.b), 0.002); s += T[k] * q; w += q; }
  return vec4(s.rgb / max(w, 0.001), 1.0); }
vec4 leafId(vec2 p) { return texelFetch(uLeafMap, ivec2(p * vec2(textureSize(uLeafMap, 0))), 0); } // exactly one leaf
vec3 leafBump(vec3 P, vec3 N, vec2 dH, float face) { dH *= smoothstep(0.08, 0.45, abs(dot(N, normalize(P)))); // calmer seen edge-on
  vec3 sx = dFdx(P), sy = dFdy(P), r1 = cross(sy, N), r2 = cross(N, sx); float d = dot(sx, r1) * face; return normalize(abs(d) * N - sign(d) * (dH.x * r1 + dH.y * r2)); }
`;
// uNear: x fade-in 0…1, y far atlas size in texels, z card depth (in atlas uv), w relief of the veins
const MAP = `
  float leafThin = 1.0; float nK = 0.0; vec2 dH = vec2(0.0); float nRough = 1.0;
#ifdef USE_MAP
  { vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv); vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    float foot = max(length(ux), length(uy)) * uNear.y; // far-atlas texels per screen pixel
    nK = uNear.x * uCloseUp * (1.0 - smoothstep(0.45, 1.15, foot));
    vec4 tex = texture2D(map, vMapUv);
    if (nK > 0.004) {
      vec2 cell = floor(vMapUv * 2.0) * 0.5, lo = cell + 0.004, hi = cell + 0.496, uvh = vMapUv; bool hit = true;
      vec3 N = normalize(cross(px, py)), V = normalize(vViewPosition); float nv = dot(N, V); if (nv < 0.0) { N = -N; nv = -nv; }
      float edgeOn = smoothstep(0.05, 0.24, nv), eD = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); // v28 a card seen edge-on dissolves instead of drawing a streak
      vec3 r1 = cross(py, N), r2 = cross(N, px); float det = dot(px, r1); det = abs(det) < 1e-12 ? 1e-12 : det;
      vec3 gu = (r1 * ux.x + r2 * uy.x) / det, gv = (r1 * ux.y + r2 * uy.y) / det, along = -(V - N * nv) / max(nv, 0.35);
      vec2 S = vec2(dot(gu, along), dot(gv, along)) * uNear.z / max(length(gv), 1e-4) * nK; // atlas uv the ray crosses from the front leaves to the back ones
      if (uNear.z > 0.0 && length(S) > 0.0006) {
        hit = false; const float ST = 1.0 / 14.0; float seen = 2.0;
        for (int i = 0; i <= 14; i++) { // a step only suggests a leaf; the ray is then taken to that leaf's own depth and has to find the same leaf there, so edges are exact
          float d = float(i) * ST; vec4 L = leafId(clamp(vMapUv + S * d, lo, hi)); float ld = 1.0 - L.b;
          if (L.a > 0.5 && abs(ld - d) <= ST * 1.05 && abs(ld - seen) > 0.004) { seen = ld; vec2 at = clamp(vMapUv + S * ld, lo, hi); vec4 K = leafId(at); if (K.a > 0.5 && abs(K.b - L.b) < 0.002) { uvh = at; hit = true; break; } }
        }
        if (!hit) { vec2 at = clamp(vMapUv + S * 0.9804, lo, hi); vec4 K = textureLod(uLeafMap, at, 0.0); if (K.a > 0.5 && K.b < 0.03 * K.a) { uvh = at; hit = true; } } // v42 twigs all lie at one depth: asked for directly and between texels, so their edges are smooth
        if (!hit) { vec4 K = leafId(vMapUv); if (K.a > 0.5 && K.b > 0.03) hit = true; else uvh = clamp(vMapUv + S * 0.5, lo, hi); } // v42 the ray slipped between two leaves of a card that has leaf here: show that leaf, not a hole through the card. Otherwise a gap
      }
      vec4 nt = textureGrad(uNearMap, uvh, ux, uy), L = leafAt(uvh);
      if (!hit && L.a > 0.5) nt.a = 0.0;
      if (L.a > 0.5) {
        bool wood = L.g > 0.81; vec2 q = L.gr, qx = dFdx(q), qy = dFdy(q); float jump = max(max(abs(qx.x), abs(qx.y)), max(abs(qy.x), abs(qy.y))), on = nK * (1.0 - smoothstep(0.06, 0.16, jump));
        qx = clamp(qx, -0.16, 0.16); qy = clamp(qy, -0.16, 0.16);
        vec3 D = textureGrad(uLeafDet, q, qx, qy).rgb; if (!wood) leafThin = 1.0 - 0.6 * D.b * on;
        dH = vec2(textureGrad(uLeafDet, q + qx, qx, qy).r - D.x, textureGrad(uLeafDet, q + qy, qx, qy).r - D.x) * on * smoothstep(0.012, 0.04, foot) * uNear.w * (wood ? 3.2 : 1.0) / max(length(gv), 1e-4);
        nt.rgb *= 1.0 + (D.y - 0.5) * 0.9 * on; nRough = 1.0 - 0.1 * on * D.x;
        float pm = max(length(px), length(py)); if (!wood && pm < 0.0004) { vec2 G = vec2(0.0), g1 = ux * uCardM, g2 = uy * uCardM; float al = 1.0, rg = 1.0, th = 1.0; vec3 add = vec3(0.0); micro(uvh * uCardM, -1.0, 0.0, nt.g > nt.r * 0.9 && nt.g > nt.b ? 1.0 : 2.0, 0.01, pm, G, al, rg, th, add); // v43 the net between the veins and the skin itself
          nt.rgb = mix(nt.rgb, nt.rgb * al + add * 0.4, on); leafThin *= mix(1.0, th, on); dH -= vec2(dot(G, g1), dot(G, g2)) * on; }
      }
      else if (nt.a > 0.5 && max(length(px), length(py)) < 0.0006) { vec2 G = vec2(0.0), g1 = ux * uCardM, g2 = uy * uCardM; float al = 1.0, rg = 1.0, th = 1.0; vec3 add = vec3(0.0); micro(uvh * uCardM, -1.0, 0.0, 2.0, 0.01, max(length(px), length(py)), G, al, rg, th, add); nt.rgb *= mix(1.0, al, nK); dH = -vec2(dot(G, g1), dot(G, g2)) * nK; } // v43 petals painted on a card
      nt.a *= step(eD, edgeOn + (1.0 - nK));
      tex = mix(tex, nt, nK);
    }
    diffuseColor *= tex;
  }
#endif`;
export function closeLeaf(mat, spec) { // spec: { atlas: the arguments of leafAtlasCanvas, kind, leafShape, far, card, depth }
  const U = { uNearMap: { value: null }, uLeafMap: { value: null }, uLeafDet: { value: null }, uNear: { value: new THREE.Vector4(0, spec.far, spec.depth ?? 0.03, 0.0009) }, uCardM: { value: 2 * spec.card } };
  mat.defines = { ...mat.defines, LEAF_CLOSE: '' };
  const st = { ...spec, U, state: 'far', fade: 0 }, prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.userData.closeUp = st; mat.addEventListener('dispose', () => resetClose(mat)); // v35: another species, and this one's close-up sheets go
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r); Object.assign(sh.uniforms, U, { uCloseUp: windU.uCloseUp });
    sh.fragmentShader = HEAD + 'uniform float uCardM;\n' + MICRO + sh.fragmentShader.replace('#include <map_fragment>', MAP).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= nRough;').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  if (dH != vec2(0.0)) normal = leafBump(-vViewPosition, normal, dH, faceDirection);');
  };
  mat.customProgramCacheKey = () => key.call(mat) + '-close';
  mat.addEventListener('dispose', () => { for (const k of ['uNearMap', 'uLeafMap']) U[k].value?.dispose(); st.state = 'gone'; });
  return mat;
}
// v28 the same leaf surface on leaves that are real geometry (the Ferns … Leaves tabs): the mesh says where on its leaf each
// vertex sits (leafc: along, across; −1 = not a leaf). No textures to swap: one map per kind of leaf.
export function closeMesh(mat) {
  const U = { uLeafDet: { value: null }, uLeafAmp: { value: 0.006 } }, prev = mat.onBeforeCompile, key = mat.customProgramCacheKey; mat.defines = { ...mat.defines, LEAF_CLOSE: '' };
  mat.userData.closeMesh = U;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r); Object.assign(sh.uniforms, U, { uCloseUp: windU.uCloseUp });
    sh.vertexShader = 'attribute vec2 leafc;\nvarying vec2 vLeafC;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLeafC = leafc;');
    sh.fragmentShader = 'varying vec2 vLeafC;\nuniform float uLeafAmp;\n' + HEAD + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float leafThin = vLeafC.x < 0.0 ? 0.25 : 1.0; vec2 dH = vec2(0.0); // stems and fruit are thick
  { vec2 q = vec2(vLeafC.y * 0.795 + 0.002, vLeafC.x), qx = dFdx(q), qy = dFdy(q); float foot = max(length(qx), length(qy)) * 1024.0, on = uCloseUp * step(0.0, vLeafC.x) * (1.0 - smoothstep(9.0, 22.0, foot));
    if (on > 0.004) { vec3 D = textureGrad(uLeafDet, q, qx, qy).rgb; vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition); float len = max(length(sx), length(sy)) / max(max(length(qx), length(qy)), 1e-6); // metres per leaf length
      dH = vec2(textureGrad(uLeafDet, q + qx, qx, qy).r - D.x, textureGrad(uLeafDet, q + qy, qx, qy).r - D.x) * on * uLeafAmp * min(len, 0.6); diffuseColor.rgb *= 1.0 + (D.y - 0.5) * 0.9 * on; leafThin = 1.0 - 0.6 * D.b * on; } }`).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  if (dH != vec2(0.0)) normal = leafBump(-vViewPosition, normal, dH, faceDirection);');
  };
  mat.customProgramCacheKey = () => key.call(mat) + '-cmesh'; return mat;
}
// one leaf's surface, painted once per kind of leaf and shared; a flat stand-in is used until it is there
const details = new Map();
function detailOf(kind, shape, use) {
  const key = kind + JSON.stringify(shape || ''); let d = details.get(key); if (!d) { details.set(key, d = { tex: null, wait: [] }); sheets('detail', [kind, shape]).then(([q]) => { d.tex = stream(q); for (const f of d.wait) f(d.tex); d.wait = []; }).catch(() => details.delete(key)); }
  if (d.tex) use(d.tex); else d.wait.push(use);
}
export function setLeafKind(mat, spec) { const a = spec?.aspect ?? 0.5, proc = spec && (spec.form || spec.margin === 'lobed'); const u = mat.userData.closeMesh, turn = u.turn = (u.turn || 0) + 1; u.uLeafDet.value = flatTex(); detailOf(proc ? 'proc' : a < 0.2 ? 'parallel' : a < 0.36 ? 'lance' : 'pinnate', proc ? { ...spec, compound: undefined } : undefined, (t) => { if (u.turn === turn) u.uLeafDet.value = t; }); }
// v28 close-up bark: past the bark tile's own sharpness, a finer tile of cracks, grain and lichen crust fades in, with relief
const barkFine = { value: null }; // shared by every bark: a flat stand-in now (no effect), the real one when the worker has painted it
function barkFineTex() {
  if (!barkFine.value) { barkFine.value = flatTex(); setTimeout(() => sheets('bark', []).then(([q]) => { barkFine.value = stream(q, { wrap: true }); }).catch(() => {}), 900); }
  return barkFine;
}
export function closeBark(mat, rough = 1) { // after parallaxify and ageBark
  const U = { uBarkFine: barkFineTex(), uBarkRough: { value: rough } }, prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r); Object.assign(sh.uniforms, U, { uCloseUp: windU.uCloseUp });
    const at = '  diffuseColor.rgb *= pomShade;'; if (!sh.fragmentShader.includes(at)) return;
    sh.fragmentShader = 'uniform sampler2D uBarkFine;\nuniform float uBarkRough;\n' + HEAD.replace(/uniform sampler2D[^;]*;/, 'uniform sampler2D uNearMap, uLeafMap, uLeafDet;') + sh.fragmentShader.replace(at, at + `
  vec2 dHb = vec2(0.0);
  { float foot = max(length(pomTx), length(pomTy)) * uPomTexSize, k = uCloseUp * (1.0 - smoothstep(0.35, 1.0, foot)) * (1.0 - 0.55 * vBage) * uBarkRough;
    if (k > 0.004) { const vec2 R = vec2(5.0, 5.0); vec2 b = pomUv * R, bx = pomTx * R, by = pomTy * R; vec3 D = textureGrad(uBarkFine, b, bx, by).rgb; float more = 1.0 - smoothstep(0.16, 0.6, max(length(bx), length(by)) * 512.0); vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition);
      float tile = max(length(sx), length(sy)) / max(max(length(bx), length(by)), 1e-6), patchy = smoothstep(0.5, 0.75, textureGrad(uBarkFine, pomUv * 0.37 + 0.2, pomTx, pomTy).r + 0.12 * D.b) * (1.0 - vBage);
      dHb = vec2(textureGrad(uBarkFine, b + bx, bx, by).r - D.x, textureGrad(uBarkFine, b + by, bx, by).r - D.x) * k * min(tile, 0.4) * 0.03;
      if (more > 0.01) { const vec2 R2 = vec2(7.0, 6.0); vec2 b2 = b * R2 + 0.31, cx = bx * R2, cy = by * R2; vec3 E = textureGrad(uBarkFine, b2, cx, cy).rgb; more *= k; // v42 this tile runs out too: one more octave of it slides in (Infinite Zoom System)
        dHb += vec2(textureGrad(uBarkFine, b2 + cx, cx, cy).r - E.x, textureGrad(uBarkFine, b2 + cy, cx, cy).r - E.x) * more * min(tile, 0.4) * 0.0055; diffuseColor.rgb *= 1.0 + (E.y - 0.5) * 0.8 * more; }
      diffuseColor.rgb *= 1.0 + (D.y - 0.5) * 1.1 * k; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + vec3(0.16, 0.19, 0.13), D.b * patchy * 0.6 * k); } }`)
      .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>\n  if (dHb != vec2(0.0)) normal = leafBump(-vViewPosition, normal, dHb, faceDirection);');
  };
  mat.customProgramCacheKey = () => key.call(mat) + '-cbark'; return mat;
}
export const closeOpt = { on: true, res: 4 }; // res × 512: 4 = 2048², 8 = 4096²
/** The three sheets as canvases, for the export. */
export async function bakeClose(st) { const a = leafAtlasCanvas(...withRes(st.atlas)); return { atlas: a, coords: await oneLeafEach(a.leafCoords, breath()), detail: await leafDetail(st.kind, st.leafShape, breath()) }; }
const withRes = ([style, hue, seed, fh, o]) => [style, hue, seed, fh, { ...o, res: closeOpt.res, near: true }];
function load(st) { // v36: painted in the worker, then sent to the graphics chip a strip per frame — no frame waits for it
  st.state = 'loading'; const turn = st.turn = (st.turn || 0) + 1, res = closeOpt.res, live = () => st.state === 'loading' && st.turn === turn;
  sheets('atlas', withRes(st.atlas)).then(([atlas, coords]) => {
    if (!live()) return; const got = {}, done = () => { if (!got.col || !got.lc || !got.det || !live()) return; st.U.uNearMap.value = got.col; st.U.uLeafMap.value = got.lc; st.U.uLeafDet.value = got.det; st.res = res; st.state = 'near'; };
    const drop = () => { for (const t of [col, lc]) t.dispose(); }, col = stream(atlas, { srgb: true, mips: true, live }, (ok) => { if (!ok || !live()) return drop(); got.col = col; done(); }), lc = stream(coords, { live, mips: false }, (ok) => { if (!ok || !live()) return drop(); got.lc = lc; done(); });
    detailOf(st.kind, st.leafShape, (t) => { got.det = t; done(); });
  }).catch(() => { if (live()) st.state = 'failed'; });
}
export function resetClose(mat) { const st = mat?.userData.closeUp; if (!st || st.state === 'far' || st.state === 'gone') return; for (const k of ['uNearMap', 'uLeafMap']) { st.U[k].value?.dispose(); st.U[k].value = null; } st.state = 'far'; st.fade = 0; st.U.uNear.value.x = 0; }
// each frame: is the camera near enough for the atlas to be stretched? then paint, and fade in over about half a second
const box = new THREE.Box3(), size = new THREE.Vector2(); let boxOf = null, boxAge = 0;
frameHooks.push((dt) => {
  windU.uCloseUp.value = closeOpt.on ? 1 : 0; const mats = new Set(); assetRoot.traverse((o) => { const m = o.material; if (m?.userData?.closeUp) mats.add(m); });
  if (!mats.size) return;
  const first = assetRoot.children[0]; boxAge -= dt; if (boxOf !== first || boxAge < 0) { box.setFromObject(assetRoot); boxOf = first; boxAge = 1; }
  const px = (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(camera.near, box.distanceToPoint(camera.position))) / renderer.getDrawingBufferSize(size).y;
  for (const m of mats) {
    const st = m.userData.closeUp, texel = st.card / (st.far * 0.5), want = closeOpt.on && px < 2.2 * texel; // a little before they start to show, so they are there in time
    if (want && st.state === 'far') load(st); else if (st.state === 'near' && st.res !== closeOpt.res) resetClose(m);
    st.idle = want ? 0 : (st.idle || 0) + dt; if (st.state === 'near' && st.idle > 12 && st.fade === 0) { resetClose(m); st.idle = 0; } // v35: far away for a while: give the memory back (they are painted again when needed)
    st.fade = Math.max(0, Math.min(1, st.fade + (st.state === 'near' && closeOpt.on && st.idle < 12 ? dt / 0.5 : -dt / 0.5))); st.U.uNear.value.x = st.fade * st.fade * (3 - 2 * st.fade);
  }
});
// for the export: the shader as a snippet
export const CLOSE_GLSL = `// DynamicPlants close-up leaves (v27), for a MeshStandardMaterial-like fragment shader.\n// uNearMap = *_closeup.png (sRGB)  uLeafMap = *_leafcoords.png (linear, no mipmaps: R along the leaf, G across (0 … 0.8 a leaf, 0.82 … 1 a twig), B depth in the card, A leaf here)\n// uLeafDet = *_leafdetail.png (linear: R height, G colour x2, B veins)  uNear = (1, far atlas width in texels, card depth in uv, vein relief)\n// Insert MAP where the base colour is sampled, then bend the normal with leafBump(-vViewPosition, normal, dH, faceDirection).\n${HEAD}\n/* MAP */${MAP}\n`;
