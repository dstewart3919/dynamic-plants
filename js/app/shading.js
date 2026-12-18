// Shared shading: canvas textures, the wind vertex shader (+ foliage translucency/dew/sheen and snow),
// the global wind uniforms and the wind panel state. Pure three.js — no renderer, no DOM.
import * as THREE from 'three';

export const texFrom = (c, repeat = false) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };

// ---------- Wind v2 ----------
// uAmp = plant height (m) so trees and flowers bend in proportion. Gusts are a world-space noise field that rolls
// downwind, so neighbouring plants/instances move together. Bend is length-preserving; branch motion and
// leaf/petal flutter sit on top. Directions are converted to object space, so rotated instances sway the same way.
export const windU = {
  uTime: { value: 0 }, uWind: { value: 1 }, uDir: { value: new THREE.Vector3(1, 0, 0.35).normalize() },
  uGust: { value: 0.7 }, uGustScale: { value: 1 / 6 }, uGustSpeed: { value: 2.2 }, uFlutter: { value: 1 }, uFlutterSpeed: { value: 1 }, uBend: { value: 1 },
  uSnow: { value: 0 },
  // cursor push (sward "bend" tool / player interaction): world point, strength (eased), radius
  uTouch: { value: new THREE.Vector3(0, -999, 0) }, uTouchStr: { value: 0 }, uTouchR: { value: 0.6 },
  // foliage shading: back-lit translucency + dew sparkle (view-space sun dir, sun colour)
  uTrans: { value: 0.5 }, uDew: { value: 0 }, uSheen: { value: 0 }, uSunV: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color(1, 1, 1) },
  // crown self-shade (SmartCore SmartTrees): the current tree's crown as an ellipsoid + how much light a metre of it stops
  uCrownC: { value: new THREE.Vector3(0, 0, 0) }, uCrownR: { value: new THREE.Vector3(0, 0, 0) }, uCrownK: { value: 0 },
  uLodKeep: { value: new THREE.Vector2(0, 2) }, // v17 LOD cross-fade: keep fragments whose screen-door dither is in [x, y)
  // v18 ocean (Underwater tab, from the user's sea-state-ocean): caustics + light absorption on every plant, and the
  // under-water haze in place of fog. Textures are the FFT sim's slope (uOG*) and curvature (uHess*) maps.
  uOcean: { value: 0 }, uUnder: { value: 0 }, uWaterY: { value: 3 }, uOL: { value: new THREE.Vector4(500, 68, 9.4, 128) }, uCausP: { value: new THREE.Vector4(0.01, 3, 6, 0.85) },
  uSunRefr: { value: new THREE.Vector3(0, 1, 0) }, uSigmaT: { value: new THREE.Vector3(0.3, 0.056, 0.043) }, uUwCol: { value: new THREE.Vector3(0.05, 0.4, 0.65) }, uCausK: { value: 1 },
  uOG1: { value: null }, uOG2: { value: null }, uHess1: { value: null }, uHess2: { value: null },
  uLeafCover: { value: 1 }, // far-leaf dithered coverage (0 while baking impostors/sprites: atlases stay clean)
};
export const WIND_UNIFORMS = 'uniform float uTime;\nuniform float uWind;\nuniform float uAmp;\nuniform vec3 uDir;\nuniform float uGust;\nuniform float uGustScale;\nuniform float uGustSpeed;\nuniform float uFlutter;\nuniform float uFlutterSpeed;\nuniform float uBend;\nuniform vec3 uTouch;\nuniform float uTouchStr;\nuniform float uTouchR;\nuniform vec3 uCrownC;\nuniform vec3 uCrownR;\n';
export const WIND_FUNCS = `
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y); }
`;
export const WIND_GLSL = (depth = false) => `
  { mat4 wM = modelMatrix;
#ifdef USE_INSTANCING
    wM = modelMatrix * instanceMatrix;
#endif
    vec3 wOrigin = (wM * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    vec3 wD = normalize(vec3(uDir.x, 0.0, uDir.z) + 1e-5);
    vec3 lD = normalize(transpose(mat3(wM)) * wD);
    float t = uTime, on = step(1e-4, uWind);
    float gust = smoothstep(0.35, 0.9, wNoise(wOrigin.xz * uGustScale - wD.xz * t * uGustSpeed * uGustScale)) * uGust;
    // SmartCore SmartGrass wind: smaller ripples ride on the gusts; a long (limber) plant swings slowly with its
    // neighbours, a short stiff one trembles quickly at its own pace
    float limber = smoothstep(0.10, 0.24, uAmp);
    float ripple = wNoise(wOrigin.xz / 1.3 - wD.xz * t * uGustSpeed / 1.3 + 0.37);
    float strength = uWind * max(0.0, 0.65 + 0.2 * sin(t * 0.31 + wOrigin.x * 0.05) + gust + uGust * (ripple - 0.5) * mix(1.2, 0.45, limber) * 0.6);
    float ph = wind.b * 6.2831853 + dot(wOrigin.xz, vec2(0.53, 0.29));
#ifdef USE_INSTANCING
    ph += float(gl_InstanceID) * 2.399;
#endif
    float own = fract(ph * 0.1591549), pace = mix(5.0 + 4.0 * own, 1.6 + 1.2 * own, limber);
    float tremble = sin(t * pace + own * 6.2831853) * mix(0.25, 0.09, limber);
    float osc = sin(t * 1.1 + ph * 0.1) * 0.25 + sin(t * 2.3 + ph * 0.07) * 0.1;
    float bend = on * wind.a * (strength * (0.8 + 0.6 * tremble) + osc * (0.4 + strength)) * 0.12 * uBend;
    float L0 = length(transformed);
    vec3 bent = transformed + lD * bend * uAmp;
    transformed = L0 > 1e-4 ? normalize(bent) * L0 : bent;
    vec3 side = normalize(cross(lD, vec3(0.0, 1.0, 0.0)) + 1e-5);
    transformed += on * side * tremble * strength * wind.a * uAmp * 0.06 * uBend; // tremble across the wind too
    float br = (sin(t * 1.7 + ph) + 0.6 * sin(t * 3.3 + ph * 1.31)) * (0.3 + strength);
    transformed += on * (side * 0.6 + vec3(0.0, 0.45, 0.0) + lD * 0.4) * br * wind.g * wind.r * uAmp * 0.012;
    // leaf flutter: leaf cards only (r ≈ 1). Each card moves along its own random direction — not its normal, which is
    // bent outward for round shading and made the whole canopy (and puffed blobs) breathe in and out together.
    // Slow, and mostly during gusts.
    float fl = smoothstep(0.88, 1.0, wind.r);
    if (uCrownR.x > 0.0) fl *= 0.35 + 0.65 * smoothstep(0.3, 1.0, length((wOrigin + mat3(wM) * transformed - uCrownC) / uCrownR)); // leaves stir more at the crown's edge (SmartTrees)
    vec3 fdir = normalize(vec3(sin(ph * 12.9898), 0.5 * cos(ph * 7.233), cos(ph * 9.71)));
    transformed += on * fdir * sin(t * (2.6 + 1.4 * fract(ph * 3.17)) * uFlutterSpeed + ph * 17.0) * fl * uFlutter * (0.1 + gust * 1.2 + 0.25 * strength) * uAmp * 0.003;
    // push away from a world point (cursor / player), weighted by height so roots stay planted
    vec3 wP = (wM * vec4(transformed, 1.0)).xyz; vec2 aw = wP.xz - uTouch.xz; float dT = length(aw);
    float pushT = uTouchStr * (1.0 - smoothstep(uTouchR * 0.15, uTouchR, dT)) * wind.a;
    vec3 pl = normalize(transpose(mat3(wM)) * vec3(aw.x, 0.0, aw.y) / max(dT, 1e-3) + 1e-5), pu = normalize(transpose(mat3(wM)) * vec3(0.0, 1.0, 0.0));
    transformed += (pl * 0.6 - pu * 0.3) * pushT * uAmp; }`;
export const FOL_FRAG = `
// DynamicPlants foliage shading (insert after #include <lights_fragment_end> in MeshStandardMaterial)
// back-lit translucency (Ghost of Tsushima / sward "SSS"), thin-leaf transmission, dew sparkle
{ vec3 toCam = normalize(vViewPosition);
  // crown self-shade (SmartCore SmartTrees tree_light.glsl): sunlight is cut by the crown it crosses on the way in
  // (Beer–Lambert through the crown ellipsoid along the sun ray); applied to the direct light and to the light
  // that comes through the leaves from behind. Ambient occlusion by depth is already baked into COLOR_0.
  float crownSun = 1.0;
  if (uCrownK > 0.0 && uCrownR.x > 0.0) {
    vec3 inC = (vFolW - uCrownC) / uCrownR, sunW = normalize(inverseTransformDirection(uSunV, viewMatrix)), sc = sunW / uCrownR;
    float qa = dot(sc, sc), qb = dot(inC, sc), qc = dot(inC, inC) - 1.0;
    float through = qc < 0.0 ? (-qb + sqrt(max(qb * qb - qa * qc, 0.0))) / qa : 0.0; // metres of crown toward the sun
    crownSun = exp(-uCrownK * through);
    reflectedLight.directDiffuse *= crownSun; reflectedLight.directSpecular *= crownSun;
  }
  float back = pow(clamp(dot(-toCam, uSunV), 0.0, 1.0), 2.15);
  float h = clamp(vFolH, 0.0, 1.0);
  float thru = clamp(-dot(normal, uSunV), 0.0, 1.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.08, 1.04, 0.72) * uSunC * crownSun * uTrans * (back * (0.25 + 0.75 * h) * 1.4 + thru * 0.45); // light through a blade is warmer (Terra: |N·L| tinted yellow)
  float shim = pow(max(dot(normal, uSunV), 0.0) * max(dot(normal, toCam), 0.0), 1.5) * h;
  reflectedLight.directSpecular += uSunC * crownSun * vec3(1.0, 0.92, 0.55) * shim * uSheen; // golden sheen (Terra)
  float dm = step(0.985, fract(sin(dot(floor(vFolW * 90.0), vec3(127.1, 311.7, 74.7))) * 43758.5453));
  vec3 hv = normalize(uSunV + toCam);
  reflectedLight.directSpecular += uSunC * crownSun * pow(clamp(dot(normal, hv), 0.0, 1.0), 28.0) * uDew * (0.12 + 3.0 * dm);
}`;
// Far-off leaves (SmartCore SmartTrees leaf.frag): a card smaller than a few pixels is wholly there in some pixels
// and not at all in others (dithered, differently per leaf) instead of being cut at a fixed alpha, so many
// half-covering leaves one behind another hide the sky as a crown does — a distant canopy keeps its density
// instead of thinning out as mipmapped alpha falls under the cutoff.
const LEAF_COVERAGE = `
#ifdef USE_MAP
  { float lSoft = max(fwidth(vMapUv.x), fwidth(vMapUv.y)) * 3.0;
    float small = smoothstep(0.02, 0.10, lSoft) * uLeafCover;
    if (small > 0.0) {
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 31.7 * vFolOwn, vec2(0.06711056, 0.00583715))));
      float there = clamp((diffuseColor.a - 0.15) / 0.7, 0.0, 1.0);
      diffuseColor.a = mix(diffuseColor.a, step(dither, there), small);
    }
  }
#endif
#include <alphatest_fragment>`;
export function windify(mat, amp = 1, depth = false, foliage = false) {
  if (foliage) mat.userData.foliage = true;
  mat.userData.windAmp = mat.userData.windAmp || { value: amp };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, windU); sh.uniforms.uAmp = mat.userData.windAmp;
    sh.vertexShader = 'attribute vec4 wind;\n' + WIND_UNIFORMS + WIND_FUNCS + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIND_GLSL(depth));
    if (!depth) { // winter: snow settles on up-facing surfaces (world-space normal)
      sh.uniforms.uSnow = windU.uSnow;
      if (mat.userData.foliage) {
        sh.vertexShader = 'varying float vFolH;\nvarying vec3 vFolW;\nvarying float vFolOwn;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vFolH = sqrt(max(wind.a, 0.0)); vFolOwn = fract(wind.b * 7.31);\n#ifdef USE_INSTANCING\n  vFolW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\n  vFolW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
        sh.fragmentShader = 'varying float vFolH;\nvarying vec3 vFolW;\nvarying float vFolOwn;\nuniform float uTrans;\nuniform float uDew;\nuniform float uSheen;\nuniform vec3 uSunV;\nuniform vec3 uSunC;\nuniform vec3 uCrownC;\nuniform vec3 uCrownR;\nuniform float uCrownK;\nuniform float uLeafCover;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + FOL_FRAG).replace('#include <alphatest_fragment>', LEAF_COVERAGE);
      }
      oceanPatch(sh);
      sh.fragmentShader = 'uniform float uSnow;\nuniform vec2 uLodKeep;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n  { float lodD = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (lodD < uLodKeep.x || lodD >= uLodKeep.y) discard; }').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  { vec3 wn = inverseTransformDirection(normal, viewMatrix); float sn = smoothstep(0.2, 0.75, wn.y) * uSnow; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), sn); }');
    }
  };
  mat.customProgramCacheKey = () => 'foundry-wind5' + (depth ? '-depth' : '') + (mat.userData.foliage ? '-fol' : '');
  if (!depth) { // shadows sway too
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map || null, alphaTest: mat.alphaTest || 0, side: mat.side });
    d.userData.windAmp = mat.userData.windAmp; windify(d, amp, true); mat.userData.depthMat = d;
  }
  return mat;
}
// ---- ocean light under water (v18), ported from sea-state-ocean (FS_OPAQUE caustics(), G_UW uwScatter()) ----
export const OCEAN_FRAG = `
uniform float uOcean, uUnder, uWaterY, uCausK; uniform vec4 uOL, uCausP; uniform vec3 uSunRefr, uSigmaT, uUwCol;
uniform sampler2D uOG1, uOG2, uHess1, uHess2;
float oHg(float mu, float g){ float gg = g * g; return (1.0 - gg) / (12.566371 * pow(max(1.0 + gg - 2.0 * g * mu, 1e-4), 1.5)); }
vec3 uwScatter(vec3 dir, float depth){ float up = smoothstep(-0.8, 1.0, dir.y); vec3 c = uUwCol * (0.07 + 0.93 * up * up * sqrt(up)); c += uUwCol * oHg(dot(dir, uSunRefr), 0.72) * 3.0; return c * exp(-uSigmaT * max(depth, 0.0) * 0.6); }
// sunlight focused by the waves onto a point \`depth\` below the surface (per colour): the determinant of
// 1 + s * curvature, with s growing with depth; only waves long enough to still be focusing count (mip levels)
vec3 oCaustics(vec2 sp, float depth){
  float s = 0.25 * depth / max(uSunRefr.y, 0.2), lk = log2(uCausP.w / (s * uCausP.x));
  float l1 = max(uCausP.y - lk, 0.0), l2 = max(uCausP.z - lk, 0.0); bool fine = l2 < 5.5;
  vec2 g = textureLod(uOG1, sp / uOL.y, l1).xy; if (fine) g += textureLod(uOG2, sp / uOL.z, l2).xy;
  vec2 x = sp - s * g;
  vec3 H = textureLod(uHess1, x / uOL.y, l1).xyz; if (fine) H += textureLod(uHess2, x / uOL.z, l2).xyz;
  vec3 sc = s * vec3(0.9, 1.0, 1.12), det = (1.0 + sc * H.x) * (1.0 + sc * H.y) - sc * sc * H.z * H.z;
  return mix(vec3(1.0), (1.0 / max(abs(det), vec3(0.1))) * 0.8, exp(-depth * 0.018));
}
`;
// patches a windified material's shader: world position varying, light under water, haze instead of fog
function oceanPatch(sh) {
  sh.vertexShader = 'varying vec3 vUwPos;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  { vec4 uwp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\n  uwp = instanceMatrix * uwp;\n#endif\n  vUwPos = (modelMatrix * uwp).xyz; }');
  sh.fragmentShader = 'varying vec3 vUwPos;\n' + OCEAN_FRAG + sh.fragmentShader
    .replace('#include <aomap_fragment>', `if (uOcean > 0.5) { float dep = uWaterY - vUwPos.y; if (dep > 0.0) {
      float sy = max(uSunRefr.y, 0.2); vec3 att = exp(-uSigmaT * dep / sy); vec2 sp = vUwPos.xz + uSunRefr.xz * (dep / sy);
      vec3 c = mix(vec3(1.0), mix(vec3(1.0), oCaustics(sp, dep), uCausK), smoothstep(0.0, 0.8, dep));
      reflectedLight.directDiffuse *= att * c; reflectedLight.directSpecular *= att * c;
      // ambient = the water's own scattered light from above (as the demo's opaque shader), not the studio sky
      vec3 wnU = inverseTransformDirection(normal, viewMatrix);
      reflectedLight.indirectDiffuse = diffuseColor.rgb * uUwCol * 0.55 * (0.5 + 0.5 * wnU.y) * exp(-uSigmaT * dep * 0.5);
      reflectedLight.indirectSpecular *= 0.15 * exp(-uSigmaT * dep * 0.5); reflectedLight.directDiffuse *= 1.8; } }
#include <aomap_fragment>`)
    .replace('#include <fog_fragment>', `#include <fog_fragment>
  if (uOcean > 0.5 && uUnder > 0.5) { vec3 rd = vUwPos - cameraPosition; float dd = length(rd); vec3 T = exp(-uSigmaT * dd); gl_FragColor.rgb = gl_FragColor.rgb * T + uwScatter(rd / max(dd, 1e-4), max(uWaterY - cameraPosition.y, 0.0)) * (1.0 - T); }`);
}
export const setWindHeight = (mat, H) => { if (mat?.userData?.windAmp) mat.userData.windAmp.value = Math.max(0.05, H); };

// ---------- Parallax occlusion mapping ----------
// Ray-marches a height map in texture space so bark furrows and ground clumps get real depth, occlusion and
// self-shadowing. Follows the Parallax Texture Generator's shader (dstewart3919.github.io/parallax-texture-generator):
// steep march with view-angle-adaptive steps, relief (binary search) refinement, soft self-shadows, and a fade-out
// where the height map is minified (mip > uPomFade), which also saves the march at a distance.
// No tangent attribute needed: the texture frame comes from screen-space derivatives (Mikkelsen 2010). Depth
// (uPomScale) is a fraction of the texture tile along its most compressed axis, so relief follows the texture:
// deep on trunks, shallow on twigs. Height maps are 16-bit, packed into R (high byte) + G (low byte).
const POM_FUNCS = `
uniform sampler2D uPomHeight; uniform float uPomScale, uPomShadow, uPomTexSize, uPomFade; uniform vec3 uPomSun;
float pomDepth(vec2 uv, vec2 tx, vec2 ty) { return 1.0 - dot(textureGrad(uPomHeight, uv, tx, ty).rg, vec2(65280.0, 255.0) / 65535.0); }
void pomApply(vec2 uv, vec3 pos, vec3 n, vec2 tx, vec2 ty, out vec2 outUv, out float shade) {
  outUv = uv; shade = 1.0;
  float lod = log2(max(length(tx), length(ty)) * uPomTexSize), fadeK = 1.0 - smoothstep(uPomFade, uPomFade + 1.5, lod);
  if (uPomScale * fadeK < 1e-5) return;
  vec3 sx = dFdx(pos), sy = dFdy(pos), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  if (abs(det) < 1e-24) return;
  vec3 gu = (r1 * tx.x + r2 * ty.x) / det, gv = (r1 * tx.y + r2 * ty.y) / det; // surface gradients of u and v
  float L = 1.0 / max(max(length(gu), length(gv)), 1e-6);
  vec3 V = normalize(-pos);
  float vz = dot(n, V), fade = smoothstep(0.04, 0.25, vz) * fadeK;
  if (fade <= 0.0) return;
  float D = uPomScale * fade;
  vec2 off = vec2(dot(V, gu), dot(V, gv)) * L / max(vz, 0.15) * D; // uv shift at full depth
  float layers = max(4.0, floor(mix(32.0, 8.0, clamp(vz, 0.0, 1.0)) * mix(0.3, 1.0, fadeK))), dl = 1.0 / layers, cur = 0.0;
  vec2 stp = off / layers, c = uv;
  float d = pomDepth(c, tx, ty);
  for (int i = 0; i < 32; i++) { if (cur >= d || float(i) >= layers) break; c -= stp; cur += dl; d = pomDepth(c, tx, ty); }
  for (int i = 0; i < 5; i++) { stp *= 0.5; dl *= 0.5; d = pomDepth(c, tx, ty); if (cur > d) { c += stp; cur -= dl; } else { c -= stp; cur += dl; } } // relief refinement
  outUv = c;
  float lz = dot(n, uPomSun);
  if (uPomShadow > 0.0 && lz > 0.0) { // soft self-shadow: march from the hit up toward the sun
    float h0 = 1.0 - cur, ns = floor((10.0 + 14.0 * (1.0 - lz)) * mix(0.4, 1.0, fadeK)), dh = (1.0 - h0) / ns;
    if (dh > 1e-4) {
      vec2 duv = vec2(dot(uPomSun, gu), dot(uPomSun, gv)) * L / max(lz, 0.15) * D * dh, p = c + duv;
      float hh = h0 + dh, sh = 0.0;
      for (int i = 0; i < 24; i++) { if (float(i) >= ns || sh >= 1.0) break; float diff = (1.0 - pomDepth(p, tx, ty)) - hh; if (diff > 0.0) sh = max(sh, diff * 13.0 * (1.0 - float(i) / ns)); p += duv; hh += dh; }
      shade = 1.0 - uPomShadow * clamp(sh, 0.0, 1.0);
    }
  }
}
`;
const POM_MAIN = `
  vec2 pomUv = vMapUv, pomTx = dFdx(vMapUv), pomTy = dFdy(vMapUv); float pomShade = 1.0;
  {
  #ifdef FLAT_SHADED
    vec3 pomN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  #else
    vec3 pomN = normalize(vNormal);
  #endif
  #ifdef DOUBLE_SIDED
    pomN *= gl_FrontFacing ? 1.0 : -1.0;
  #endif
    pomApply(vMapUv, -vViewPosition, pomN, pomTx, pomTy, pomUv, pomShade);
  }
`;
// Add parallax to a MeshStandardMaterial that has a map (and optionally a normal map). Composes with windify.
// mat.userData.pom holds the uniforms: change uPomScale.value / uPomShadow.value live, no recompile.
// heightTex: RG-packed 16-bit height (textures.js packHeight16).
export function parallaxify(mat, heightTex, { scale = 0.04, shadow = 0.7, fade = 4.5 } = {}) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.userData.pom = { uPomHeight: { value: heightTex }, uPomScale: { value: scale }, uPomShadow: { value: shadow }, uPomTexSize: { value: heightTex.image?.width || 512 }, uPomFade: { value: fade } };
  const mapChunk = THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'textureGrad( map, pomUv, pomTx, pomTy )');
  const nrmChunk = THREE.ShaderChunk.normal_fragment_maps.replace('texture2D( normalMap, vNormalMapUv )', 'textureGrad( normalMap, pomUv, pomTx, pomTy )');
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, mat.userData.pom, { uPomSun: windU.uSunV });
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', POM_FUNCS + 'void main() {')
      .replace('#include <map_fragment>', POM_MAIN + mapChunk + '\n  diffuseColor.rgb *= pomShade;')
      .replace('#include <normal_fragment_maps>', nrmChunk);
  };
  mat.customProgramCacheKey = () => prevKey.call(mat) + '-pom';
  return mat;
}
export const PARALLAX_GLSL = POM_FUNCS;

// wind panel values (preview); applyWind pushes them into the shared uniforms
export const windState = { v: 1, dirDeg: 20, gust: 0.7, gustSize: 6, gustSpeed: 2.2, flutter: 1, flutterSpeed: 1, bend: 1, push: 1, pushR: 0.6, animate: true };
export function applyWind() {
  const w = windState;
  windU.uWind.value = windState.animate ? w.v : 0;
  const a = (w.dirDeg * Math.PI) / 180; windU.uDir.value.set(Math.cos(a), 0, Math.sin(a));
  windU.uGust.value = w.gust; windU.uGustScale.value = 1 / Math.max(0.5, w.gustSize); windU.uGustSpeed.value = w.gustSpeed;
  windU.uFlutter.value = w.flutter; windU.uFlutterSpeed.value = w.flutterSpeed; windU.uBend.value = w.bend;
}
// per-asset look: snow (winter trees), back-light translucency, dew sparkle, gold sheen
export function setLook({ snow = 0, trans = 0.5, dew = 0, sheen = 0 } = {}) {
  windU.uSnow.value = snow; windU.uTrans.value = trans; windU.uDew.value = dew; windU.uSheen.value = sheen;
  setCrown(null);
}
// the current tree's crown for self-shade + edge flutter: centre / radii (m, ellipsoid), k = share of light a metre
// of crown stops (SmartCore: broadleaf 0.36, spruce 0.55, bush 0.9). null = no crown (grass, flowers, …)
export function setCrown(c, r, k = 0.36) {
  if (!c) { windU.uCrownR.value.set(0, 0, 0); windU.uCrownK.value = 0; return; }
  windU.uCrownC.value.set(...c); windU.uCrownR.value.set(...r); windU.uCrownK.value = k;
}

