// Close-up leaves (v27). Far away a leaf card uses its normal atlas. As the camera comes near, three things fade in, per
// pixel, by how far that atlas is being stretched on screen — so nothing pops and nothing is paid for until it shows:
//   1. a sharper atlas: the same leaves (same random numbers) painted at 2048² or 4096²;
//   2. parallax between the leaves of a card: every leaf knows how far forward it sits, and the view ray is walked
//      through that depth, so front leaves slide over the ones behind;
//   3. the surface of one leaf (veins, the net of small veins, the quilted blade between) from a small tiling-free map,
//      addressed by each pixel's place on its own leaf, so it stays sharp however close you get.
// The textures are painted the first time the camera is near enough to need them.
import * as THREE from 'three';
import { windU } from './shading.js';
import { camera, renderer, assetRoot, frameHooks } from './viewport.js';
import { procLeaf } from '../core/procleaf.js';
import { makeRng } from '../core/rng.js';

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const HEAD = `uniform sampler2D uNearMap, uLeafMap, uLeafDet; uniform vec4 uNear; uniform float uCloseUp;
vec4 leafAt(vec2 p) { vec4 l = textureLod(uLeafMap, p, 0.0); l.rgb /= max(l.a, 0.001); return l; } // between texels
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
        if (!hit) uvh = clamp(vMapUv + S * 0.5, lo, hi); // no leaf: a twig, or a gap
      }
      vec4 nt = textureGrad(uNearMap, uvh, ux, uy), L = leafAt(uvh);
      if (!hit && L.a > 0.5) nt.a = 0.0;
      if (L.a > 0.5) {
        bool wood = L.g > 0.81; vec2 q = L.gr, qx = dFdx(q), qy = dFdy(q); float jump = max(max(abs(qx.x), abs(qx.y)), max(abs(qy.x), abs(qy.y))), on = nK * (1.0 - smoothstep(0.06, 0.16, jump));
        qx = clamp(qx, -0.16, 0.16); qy = clamp(qy, -0.16, 0.16);
        vec3 D = textureGrad(uLeafDet, q, qx, qy).rgb; if (!wood) leafThin = 1.0 - 0.6 * D.b * on;
        dH = vec2(textureGrad(uLeafDet, q + qx, qx, qy).r - D.x, textureGrad(uLeafDet, q + qy, qx, qy).r - D.x) * on * uNear.w * (wood ? 3.2 : 1.0) / max(length(gv), 1e-4);
        nt.rgb *= 1.0 + (D.y - 0.5) * 0.9 * on; nRough = 1.0 - 0.1 * on * D.x;
      }
      nt.a *= step(eD, edgeOn + (1.0 - nK));
      tex = mix(tex, nt, nK);
    }
    diffuseColor *= tex;
  }
#endif`;
export function closeLeaf(mat, spec) { // spec: { paint(res) → atlas canvas with .leafCoords, kind, leafShape, far, card, depth }
  const U = { uNearMap: { value: null }, uLeafMap: { value: null }, uLeafDet: { value: null }, uNear: { value: new THREE.Vector4(0, spec.far, spec.depth ?? 0.03, 0.0009) } };
  mat.defines = { ...mat.defines, LEAF_CLOSE: '' };
  const st = { ...spec, U, state: 'far', fade: 0 }, prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.userData.closeUp = st; mat.addEventListener('dispose', () => resetClose(mat)); // v35: another species, and this one's close-up sheets go
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r); Object.assign(sh.uniforms, U, { uCloseUp: windU.uCloseUp });
    sh.fragmentShader = HEAD + sh.fragmentShader.replace('#include <map_fragment>', MAP).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= nRough;').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  if (dH != vec2(0.0)) normal = leafBump(-vViewPosition, normal, dH, faceDirection);');
  };
  mat.customProgramCacheKey = () => key.call(mat) + '-close';
  mat.addEventListener('dispose', () => { for (const k of ['uNearMap', 'uLeafMap']) U[k].value?.dispose(); st.state = 'gone'; });
  return mat;
}
// ---- one leaf's surface: R height, G colour (0.5 = unchanged). Across = x (0…1, midrib at 0.5), along = y (0 base) ----
const details = new Map();
export function leafDetail(kind, shape) {
  const key = kind + JSON.stringify(shape || ''); if (details.has(key)) return details.get(key);
  const W = 512, H = 1024, FW = 640, c = cv(W, H), g = c.getContext('2d', { willReadFrequently: true }), at = (x, f) => [x * W, (1 - f) * H], V = [];
  const fan = kind === 'proc' && { maple: [[0, 1], [1, 0.58], [-1, 0.58], [0.7, 0.13], [-0.7, 0.13]], ivy: [[0, 1], [1, 0.52], [-1, 0.52], [0.72, 0.15], [-0.72, 0.15]] }[shape.form];
  if (fan) for (const [tx, tf] of fan) { // palmate: a main vein to every lobe from the stalk, each with its own side veins
    const bx = 0.5, bf = 0.1, dx = tx * 0.5, df = tf - bf, L = Math.hypot(dx, df); V.push([bx, bf, bx + dx * 0.95, bf + df * 0.95, 8 * (0.5 + 0.5 * L)]);
    const m = Math.max(3, Math.round(L * 9)); for (let k = 1; k < m; k++) for (const s of [-1, 1]) { const t = (k + (s > 0 ? 0.25 : 0)) / m, r = 0.26 * L * (1.05 - t), a = Math.atan2(dx, df) + s * 0.8, x = bx + dx * t, f = bf + df * t; V.push([x, f, x + Math.sin(a) * r, f + Math.cos(a) * r, 2.6]); }
  } else if (kind === 'proc') { const a = Math.max(0.1, shape.aspect); for (const [x0, y0, x1, y1, w] of procLeaf(shape, 1).veins) V.push([x0 / a + 0.5, -y0, x1 / a + 0.5, -y1, 1.4 + 9 * Math.pow(w, 0.7)]); }
  else if (kind === 'parallel') { V.push([0.5, 0, 0.5, 1, 10]); for (let k = 1; k < 13; k++) for (const s of [-1, 1]) V.push([0.5 + s * 0.02 * k, 0, 0.5 + s * 0.037 * k, 1, k % 3 ? 1.6 : 3]); }
  else { const n = kind === 'lance' ? 15 : 13, up = kind === 'lance' ? 0.16 : 0.13; V.push([0.5, 0, 0.5, 0.97, 9]); for (let k = 1; k < n; k++) for (const s of [-1, 1]) { const f = (k / n) * 0.94 - (s > 0 ? 0 : 0.012); let x = 0.5, y = f; for (let j = 1; j <= 6; j++) { const t = j / 6, X = 0.5 + s * 0.47 * t, Y = f + up * t * (0.55 + 0.45 * t); V.push([x, y, X, Y, 4.6 - 3.2 * t]); x = X; y = Y; } } }
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.strokeStyle = '#fff'; g.lineCap = 'round';
  for (const [x0, y0, x1, y1, w] of V) { g.lineWidth = w; g.beginPath(); g.moveTo(...at(x0, y0)); g.lineTo(...at(x1, y1)); g.stroke(); }
  const soft = (r) => { const b = cv(W, H), q = b.getContext('2d', { willReadFrequently: true }); q.filter = `blur(${r}px)`; q.drawImage(c, 0, 0); return q.getImageData(0, 0, W, H).data; };
  const fine = soft(1.6), wide = soft(13), rng = makeRng(77), full = cv(FW, H), fg = full.getContext('2d'), im = fg.createImageData(FW, H);
  // the net of small veins: distance to the borders of a jittered cell pattern, at two sizes
  const net = (nx, ny) => { const P = new Float32Array(nx * ny * 2).map(() => rng()); return (x, y) => { const X = x * nx, Y = y * ny, i = Math.floor(X), j = Math.floor(Y); let a = 9, b = 9; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const o = ((((j + v) % ny) + ny) % ny * nx + (((i + u) % nx) + nx) % nx) * 2, dx = i + u + P[o] - X, dy = j + v + P[o + 1] - Y, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; } else if (d < b) b = d; } return Math.min(1, (Math.sqrt(b) - Math.sqrt(a)) * 3.2); }; };
  const n1 = net(30, 66), n2 = net(84, 190);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, O = (y * FW + x) * 4;
    const u = x / W, v = y / H, ve = fine[o] / 255, wd = Math.min(1, wide[o] / 120), a = n1(u, v), b = n2(u, v), gr = rng();
    const h = 0.66 * (1 - wd) + 0.075 * a + 0.05 * b + 0.006 * gr - 0.32 * ve + 0.26, al = 0.475 + 0.2 * ve - 0.035 * a + 0.035 * (b - 0.5) + 0.04 * (gr - 0.5) + (1 - a) * 0.03 + 0.05 * wd;
    im.data[O] = 255 * Math.max(0, Math.min(1, h)); im.data[O + 1] = 255 * Math.max(0, Math.min(1, al)); im.data[O + 2] = 255 * Math.min(1, ve + 0.35 * (1 - a) + 0.12 * (1 - b)); im.data[O + 3] = 255;
  }
  const n3 = net(5, 60), n4 = net(16, 210); // the last fifth: a twig, edge to middle — round, with fine cracks and buds' scars
  for (let y = 0; y < H; y++) for (let x = W; x < FW; x++) { const O = (y * FW + x) * 4, t = Math.max(0, ((x / FW - 0.82) / 0.18)), v = y / H, a = n3(t * 0.5, v), b = n4(t, v), ring = Math.exp(-900 * (((v * 14) % 1) - 0.5) ** 2), rd = Math.sqrt(Math.max(0, 1 - (1 - t) ** 2));
    im.data[O] = 255 * Math.min(1, 0.72 * rd + 0.1 * a + 0.05 * b + 0.1 * ring); im.data[O + 1] = 255 * (0.36 + 0.14 * rd + 0.1 * a + 0.07 * b - 0.08 * ring + 0.05 * rng()); im.data[O + 2] = 0; im.data[O + 3] = 255; }
  fg.putImageData(im, 0, 0); details.set(key, full); return full;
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
const texOf = (c) => (c.tex ??= (() => { const t = new THREE.CanvasTexture(c); t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t; })());
export function setLeafKind(mat, spec) { const a = spec?.aspect ?? 0.5, proc = spec && (spec.form || spec.margin === 'lobed'); mat.userData.closeMesh.uLeafDet.value = texOf(leafDetail(proc ? 'proc' : a < 0.2 ? 'parallel' : a < 0.36 ? 'lance' : 'pinnate', proc ? { ...spec, compound: undefined } : undefined)); }
// v28 close-up bark: past the bark tile's own sharpness, a finer tile of cracks, grain and lichen crust fades in, with relief
let barkFine = null;
function barkFineTex() {
  if (barkFine) return barkFine; // a flat stand-in now (no effect), the real one once the page has settled: 0.2 s nobody waits for
  const flat = cv(4, 4), fg = flat.getContext('2d'); fg.fillStyle = 'rgb(128,128,0)'; fg.fillRect(0, 0, 4, 4); barkFine = new THREE.CanvasTexture(flat); barkFine.wrapS = barkFine.wrapT = THREE.RepeatWrapping; barkFine.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  setTimeout(() => { barkFine.dispose(); barkFine.image = barkFineCanvas(); barkFine.needsUpdate = true; }, 900); return barkFine;
}
function barkFineCanvas() {
  const W = 512, c = cv(W, W), g = c.getContext('2d'), im = g.createImageData(W, W), rng = makeRng(5);
  const cells = (nx, ny) => { const P = new Float32Array(nx * ny * 2).map(() => rng()); return (x, y) => { const X = x * nx, Y = y * ny, i = Math.floor(X), j = Math.floor(Y); let a = 9, b = 9; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const o = ((((j + v) % ny) + ny) % ny * nx + (((i + u) % nx) + nx) % nx) * 2, dx = i + u + P[o] - X, dy = j + v + P[o + 1] - Y, d = Math.sqrt(dx * dx + dy * dy); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return [a, b - a]; }; };
  const plate = cells(9, 5), flake = cells(26, 13), grain = cells(90, 40), crust = cells(7, 7), dots = cells(46, 46), T = Math.PI * 2;
  for (let y = 0, o = 0; y < W; y++) for (let x = 0; x < W; x++, o += 4) {
    const u = x / W, v = y / W, wu = u + 0.018 * Math.sin(T * (v * 3 + 0.3 * Math.sin(T * u * 2))), wv = v + 0.02 * Math.sin(T * (u * 2 + 0.2)), [, p] = plate(wu, wv), [f0, f] = flake(wu, wv), [gr] = grain(u, v), [c0] = crust(wu, wv), [d0, d1] = dots(u, v), n = rng();
    const crack = 1 - Math.min(1, p * 5), fine = 1 - Math.min(1, f * 4.5), L = Math.max(0, Math.min(1, (0.42 - c0 + 0.05 * Math.sin(T * (u * 11 + v * 7))) * 9)) * (0.6 + 0.4 * Math.min(1, d1 * 4));
    im.data[o] = 255 * Math.max(0, Math.min(1, 0.6 - 0.5 * crack - 0.2 * fine + 0.12 * (1 - f0) - 0.1 * gr + 0.1 * L * (1 - d0) + 0.03 * n)); im.data[o + 1] = 255 * Math.max(0, Math.min(1, 0.55 - 0.26 * crack - 0.12 * fine + 0.1 * (0.5 - gr) + 0.08 * (n - 0.5))); im.data[o + 2] = 255 * L; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); return c;
}
export function closeBark(mat, rough = 1) { // after parallaxify and ageBark
  const U = { uBarkFine: { value: barkFineTex() }, uBarkRough: { value: rough } }, prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r); Object.assign(sh.uniforms, U, { uCloseUp: windU.uCloseUp });
    const at = '  diffuseColor.rgb *= pomShade;'; if (!sh.fragmentShader.includes(at)) return;
    sh.fragmentShader = 'uniform sampler2D uBarkFine;\nuniform float uBarkRough;\n' + HEAD.replace(/uniform sampler2D[^;]*;/, 'uniform sampler2D uNearMap, uLeafMap, uLeafDet;') + sh.fragmentShader.replace(at, at + `
  vec2 dHb = vec2(0.0);
  { float foot = max(length(pomTx), length(pomTy)) * uPomTexSize, k = uCloseUp * (1.0 - smoothstep(0.35, 1.0, foot)) * (1.0 - 0.55 * vBage) * uBarkRough;
    if (k > 0.004) { const vec2 R = vec2(5.0, 5.0); vec2 b = pomUv * R, bx = pomTx * R, by = pomTy * R; vec3 D = textureGrad(uBarkFine, b, bx, by).rgb; vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition);
      float tile = max(length(sx), length(sy)) / max(max(length(bx), length(by)), 1e-6), patchy = smoothstep(0.5, 0.75, textureGrad(uBarkFine, pomUv * 0.37 + 0.2, pomTx, pomTy).r + 0.12 * D.b) * (1.0 - vBage);
      dHb = vec2(textureGrad(uBarkFine, b + bx, bx, by).r - D.x, textureGrad(uBarkFine, b + by, bx, by).r - D.x) * k * min(tile, 0.4) * 0.03;
      diffuseColor.rgb *= 1.0 + (D.y - 0.5) * 1.1 * k; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + vec3(0.16, 0.19, 0.13), D.b * patchy * 0.6 * k); } }`)
      .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>\n  if (dHb != vec2(0.0)) normal = leafBump(-vViewPosition, normal, dHb, faceDirection);');
  };
  mat.customProgramCacheKey = () => key.call(mat) + '-cbark'; return mat;
}
export const closeOpt = { on: true, res: 4 }; // res × 512: 4 = 2048², 8 = 4096²
// the canvas blends leaves along their edges, which means nothing for numbers: such a texel takes the values of the
// neighbour nearest to it in depth, and a leaf is either there or not
function oneLeafEach(c) {
  const W = c.width, H = c.height, g = c.getContext('2d'), im = g.getImageData(0, 0, W, H), P = new Uint32Array(im.data.buffer), S = P.slice(), z = (p) => (p >>> 16) & 255, on = (p) => p >>> 24 > 127, near = [1, -1, W, -W, W + 1, W - 1, 1 - W, -1 - W];
  const clean = (i) => { const p = S[i]; if (p >>> 24 < 255) return false; let n = 0; for (let k = 0; k < 4; k++) { const q = S[i + near[k]]; if (q >>> 24 === 255 && z(q) === z(p)) n++; } return n >= 2; };
  for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
    const p = S[i]; if (!p) continue; if (!on(p)) { P[i] = 0; continue; } if (clean(i)) continue;
    let best = 0, bd = 999; for (const o of near) { const j = i + o; if (j > W && j < W * (H - 1) && clean(j)) { const d = Math.abs(z(S[j]) - z(p)); if (d < bd) { bd = d; best = S[j]; } } }
    P[i] = best || (p | 0xff000000) >>> 0;
  }
  g.putImageData(im, 0, 0); return c;
}
export function bakeClose(st) { // → the three canvases (used by the preview and by the export)
  if (st.canvases?.res === closeOpt.res) return st.canvases;
  const a = st.paint(closeOpt.res); return (st.canvases = { res: closeOpt.res, atlas: a, coords: oneLeafEach(a.leafCoords), detail: leafDetail(st.kind, st.leafShape) });
}
function load(st) {
  st.state = 'loading';
  setTimeout(() => leafDetail(st.kind, st.leafShape), 0); // two short steps, not one long one
  setTimeout(() => {
    if (st.state !== 'loading') return;
    const { atlas, coords, detail } = bakeClose(st), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const col = new THREE.CanvasTexture(atlas); col.colorSpace = THREE.SRGBColorSpace; col.anisotropy = aniso;
    const lc = new THREE.CanvasTexture(coords); lc.generateMipmaps = false; lc.minFilter = THREE.LinearFilter;
    const dt = texOf(detail);
    st.U.uNearMap.value = col; st.U.uLeafMap.value = lc; st.U.uLeafDet.value = dt;
    for (const t of [col, lc, dt]) renderer.initTexture(t); // upload now, not in the first close frame
    st.res = closeOpt.res; st.state = 'near'; st.canvases = null; // the canvases are in graphics memory now
  }, 60);
}
export function resetClose(mat) { const st = mat?.userData.closeUp; if (!st || st.state === 'far') return; for (const k of ['uNearMap', 'uLeafMap']) { st.U[k].value?.dispose(); st.U[k].value = null; } st.U.uLeafDet.value?.dispose(); /* its canvas stays: it is sent again if needed */ st.state = 'far'; st.fade = 0; st.U.uNear.value.x = 0; }
// each frame: is the camera near enough for the atlas to be stretched? then paint, and fade in over about half a second
const box = new THREE.Box3(), size = new THREE.Vector2(); let boxOf = null, boxAge = 0;
frameHooks.push((dt) => {
  windU.uCloseUp.value = closeOpt.on ? 1 : 0; const mats = new Set(); assetRoot.traverse((o) => { const m = o.material; if (m?.userData?.closeUp) mats.add(m); });
  if (!mats.size) return;
  const first = assetRoot.children[0]; boxAge -= dt; if (boxOf !== first || boxAge < 0) { box.setFromObject(assetRoot); boxOf = first; boxAge = 1; }
  const px = (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(camera.near, box.distanceToPoint(camera.position))) / renderer.getDrawingBufferSize(size).y;
  for (const m of mats) {
    const st = m.userData.closeUp, texel = st.card / (st.far * 0.5), want = closeOpt.on && px < 1.3 * texel;
    if (want && st.state === 'far') load(st); else if (st.state === 'near' && st.res !== closeOpt.res) resetClose(m);
    st.idle = want ? 0 : (st.idle || 0) + dt; if (st.state === 'near' && st.idle > 12 && st.fade === 0) { resetClose(m); st.idle = 0; } // v35: far away for a while: give the memory back (they are painted again when needed)
    st.fade = Math.max(0, Math.min(1, st.fade + (st.state === 'near' && closeOpt.on && st.idle < 12 ? dt / 0.5 : -dt / 0.5))); st.U.uNear.value.x = st.fade * st.fade * (3 - 2 * st.fade);
  }
});
// for the export: the shader as a snippet
export const CLOSE_GLSL = `// DynamicPlants close-up leaves (v27), for a MeshStandardMaterial-like fragment shader.\n// uNearMap = *_closeup.png (sRGB)  uLeafMap = *_leafcoords.png (linear, no mipmaps: R along the leaf, G across (0 … 0.8 a leaf, 0.82 … 1 a twig), B depth in the card, A leaf here)\n// uLeafDet = *_leafdetail.png (linear: R height, G colour x2, B veins)  uNear = (1, far atlas width in texels, card depth in uv, vein relief)\n// Insert MAP where the base colour is sampled, then bend the normal with leafBump(-vViewPosition, normal, dH, faceDirection).\n${HEAD}\n/* MAP */${MAP}\n`;
