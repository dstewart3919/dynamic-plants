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
  uSteady: { value: 0 }, // v38.3 while a plant grows: 1 + how limber it will be. The pace of its trembling must not follow its height then: pace × clock would jump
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
  uStrip: { value: 0 }, // share of leaf cards a storm has torn off (v35)
  uWet: { value: 0 }, // rain-wet surfaces (v31)
  uPomEdge: { value: 0.7 }, // parallax fades below this cosine between surface and eye (v29)
  uBake: { value: 0 }, // while photographing far-away images (v28): 1 = own colour, 2 = surface direction
  uCloseUp: { value: 1 }, // close-up leaf detail (v27; 0 while baking)
  uLeafCover: { value: 1 }, // far-leaf dithered coverage (0 while baking impostors/sprites: atlases stay clean)
};
export const WIND_UNIFORMS = 'uniform float uTime;\nuniform float uWind;\nuniform float uAmp;\nuniform float uBody;\nuniform float uPivot;\nuniform vec3 uDir;\nuniform float uGust;\nuniform float uGustScale;\nuniform float uGustSpeed;\nuniform float uFlutter;\nuniform float uFlutterSpeed;\nuniform float uBend;\nuniform vec3 uTouch;\nuniform float uTouchStr;\nuniform float uTouchR;\nuniform vec3 uCrownC;\nuniform vec3 uCrownR;\nuniform float uSteady;\n';
export const WIND_FUNCS = `
float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y); }
vec3 wRot(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
// turn p about a limb's joint (piv.xyz) by an angle that grows along the limb (1 - piv.w): leaning downwind, and
// swinging sideways at the limb's own pace and timing (hashed from where it grows). flex = (lean, swing) in radians.
vec3 limbTurn(vec3 p, vec4 piv, vec3 lD, float t, float strength, float tremble, vec2 flex, float ph0) {
  float h = floor(fract(dot(piv.xyz, vec3(5.17, 3.71, 6.43))) * 1024.0) / 1024.0;
  if (piv.w > 1.5) { float k = floor(piv.w * 0.5); h = (k - 1.0) / 1024.0; piv.w = clamp((piv.w - 2.0 * k - 0.5) * 2.0, 0.0, 1.0); } // our preview of a growing plant: its joints move, so each limb brings its timing along
  float s = 1.0 - piv.w; if (s <= 0.0) return p;
  float own = h * 6.2831853 + ph0, pace = 0.9 + 1.1 * fract(h * 7.3);
  float lean = flex.x * strength * (0.75 + 0.35 * sin(t * 0.9 + own) + 0.6 * tremble);
  float swing = flex.y * (0.25 + strength) * (sin(t * pace + own * 3.0) + 0.45 * sin(t * pace * 2.3 + own * 5.0)) * 0.7;
  lean = 0.6 * tanh(lean / 0.6) * s; swing = 0.5 * tanh(swing / 0.5) * s; // never folds, however hard it blows
  vec3 r = p - piv.xyz, ax = normalize(vec3(lD.z, 0.0, -lD.x) + 1e-6);
  return piv.xyz + wRot(wRot(r, ax, lean), vec3(0.0, 1.0, 0.0), swing);
}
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
    float limber = uSteady > 0.0 ? uSteady - 1.0 : smoothstep(0.10, 0.24, uAmp); // uSteady: 0, except in our preview while a plant grows
    float ripple = wNoise(wOrigin.xz / 1.3 - wD.xz * t * uGustSpeed / 1.3 + 0.37);
    float strength = uWind * max(0.0, 0.65 + 0.2 * sin(t * 0.31 + wOrigin.x * 0.05) + gust + uGust * (ripple - 0.5) * mix(1.2, 0.45, limber) * 0.6);
    float ph = wind.b * 6.2831853 + dot(wOrigin.xz, vec2(0.53, 0.29));
#ifdef USE_INSTANCING
    ph += wHash(floor(wOrigin.xz * 50.0 + 0.5)) * 6.2831853; // by place, not by index: a tree keeps its rhythm when a forest re-sorts its instances by detail level
#endif
    // v21 uBody = 1 (trees, bushes): the whole plant bends and trembles as ONE body — its per-vertex phase (one per
    // main limb) only drives the branch sway and leaf flutter below, which are 0 where a limb joins its parent, so
    // joined limbs never pull away from the trunk. uBody = 0 (grass, flowers…): every blade keeps its own pace.
    float phG = ph - wind.b * 6.2831853 * min(uBody, 1.0);
    float own = fract(phG * 0.1591549), pace = mix(5.0 + 4.0 * own, 1.6 + 1.2 * own, limber);
    float tremble = sin(t * pace + own * 6.2831853) * mix(0.25, 0.09, limber);
    float osc = sin(t * 1.1 + phG * 0.1) * 0.25 + sin(t * 2.3 + phG * 0.07) * 0.1;
    float bend = on * wind.a * (strength * (0.8 + 0.6 * tremble) + osc * (0.4 + strength)) * 0.12 * uBend;
    float yRest = transformed.y;
    // v25 limb rotation: the branch first about its joint on the limb, then that limb (branch and leaves riding along)
    // about its joint on the trunk. The turn grows from 0 at the joint, so limbs bend, keep their length and never part.
    if (uPivot > 0.5 && on > 0.0) {
      transformed = limbTurn(transformed, pivB, lD, t, strength, tremble, vec2(0.085, 0.075) * uBend, ph - wind.b * 6.2831853);
      transformed = limbTurn(transformed, pivA, lD, t, strength, tremble, vec2(0.040, 0.034) * uBend, ph - wind.b * 6.2831853);
    }
    float L0 = length(transformed);
    if (uBody > 0.5 && yRest > 1e-4) {
      // v21.1 trees bend like a beam: the stem leans over and every cross-section turns with it, so a limb keeps its
      // angle to the trunk where it is attached (a plain shear left limbs level while the trunk tilted under them)
      float hB = transformed.y, tq = bend * uAmp / yRest, psi = atan(tq), sp = sin(psi), cp = cos(psi), phi = psi + atan(sp * cp);
      vec3 lH = normalize(vec3(lD.x, 0.0, lD.z) + 1e-6), off = vec3(transformed.x, 0.0, transformed.z); float ol = dot(off, lH);
      transformed = hB * (sp * lH + vec3(0.0, cp, 0.0)) + off + ol * ((cos(phi) - 1.0) * lH - vec3(0.0, sin(phi), 0.0));
    } else {
      vec3 bent = transformed + lD * bend * uAmp;
      transformed = L0 > 1e-4 ? normalize(bent) * L0 : bent;
    }
    vec3 side = normalize(cross(lD, vec3(0.0, 1.0, 0.0)) + 1e-5);
    transformed += on * side * tremble * strength * wind.a * uAmp * 0.06 * uBend; // tremble across the wind too
    float br = (sin(t * 1.7 + ph) + 0.6 * sin(t * 3.3 + ph * 1.31)) * (0.3 + strength);
    transformed += on * (side * 0.6 + vec3(0.0, 0.45, 0.0) + lD * 0.4) * br * wind.g * mix(wind.r, 1.0, step(1.5, uBody)) * uAmp * 0.012; // uBody 2 (trees): g alone is the branch weight, continuous from parent to limb
    // v22.2 trees: limbs give to the wind. Each bends downwind (and a little down) by its sway weight — twigs and leaves
    // most, main limbs least — pulsing with the gusts a moment apart, so the crown streams instead of leaning as a block
    if (uBody > 1.5) {
      float free = 1.0 - step(0.5, uPivot); // canopies with no limb pivots (puffs, clumps) are pushed instead of turned
      transformed += free * on * (lD - vec3(0.0, 0.3, 0.0)) * wind.g * strength * (0.75 + 0.35 * sin(t * 0.9 + ph) + 0.6 * tremble) * uAmp * 0.035 * uBend;
      // v22.3 each limb also swings on its own: its own direction, pace and timing (all from its phase), harder in more wind
      float lp = fract(ph * 0.1591549), pace2 = 0.9 + 1.3 * fract(lp * 3.7);
      vec3 bdir = normalize(side * cos(lp * 31.0) + vec3(0.0, 0.7 * sin(lp * 57.0), 0.0) + lD * 0.5);
      transformed += free * on * bdir * (sin(t * pace2 + lp * 40.0) + 0.5 * sin(t * pace2 * 2.3 + lp * 71.0)) * wind.g * (0.25 + strength) * uAmp * 0.014 * uBend;
#ifndef WIND_FAR
      if (uBody > 2.5 && uBody < 3.5) { // leaf cards: each turns its tip downwind about its base and flaps, more in more wind (base at the cell's v = 0)
        vec2 lc = fract(uv * 2.0); float tipK = smoothstep(0.02, 1.0, lc.y), fp = fract(lp * 13.7);
        float flap = sin(t * (5.0 + 5.0 * fp) * uFlutterSpeed + fp * 40.0);
        transformed += on * (lD * (0.55 + 0.45 * flap) - vec3(0.0, 0.25, 0.0)) * tipK * min(strength, 3.5) * uAmp * 0.009 * uFlutter;
        transformed += on * normal * (lc.x - 0.5) * tipK * flap * (0.3 + min(strength, 3.5)) * uAmp * 0.006 * uFlutter; // and twists
      }
#endif
    }
    if (uBody > 3.5) { // v26 hanging strands (wind.r: 0 at the twig … 0.86 at the tip): each streams downwind and swings like a rope, a ripple running down it, its tip lifting so it keeps its length
      float hk = wind.r / 0.86, hp = fract(ph * 1.7) * 6.2831853, hw = on * hk * (0.35 + 0.65 * hk) * uAmp * 0.2 * uBend;
      float hl = tanh(strength * (0.32 + 0.10 * sin(t * 0.9 + hp))) + 0.10 * (0.3 + min(strength, 2.0)) * sin(t * 1.5 + hp - hk * 2.6), hs = 0.09 * (0.3 + min(strength, 2.0)) * sin(t * 1.15 + hp * 1.9 - hk * 2.2);
      transformed += (lD * hl + side * hs) * hw + vec3(0.0, 0.42 * (hl * hl + hs * hs) * hw, 0.0);
    }
#ifndef WIND_FAR
    // leaf flutter: leaf cards only (r ≈ 1). Each card moves along its own random direction — not its normal, which is
    // bent outward for round shading and made the whole canopy (and puffed blobs) breathe in and out together.
    // Slow, and mostly during gusts.
    float fl = smoothstep(0.88, 1.0, wind.r);
    if (uCrownR.x > 0.0) fl *= 0.35 + 0.65 * smoothstep(0.3, 1.0, length((wOrigin + mat3(wM) * transformed - uCrownC) / uCrownR)); // leaves stir more at the crown's edge (SmartTrees)
    if (fl > 0.0) { vec3 fdir = normalize(vec3(sin(ph * 12.9898), 0.5 * cos(ph * 7.233), cos(ph * 9.71))); // v23: wood skips the leaf flutter
    transformed += on * fdir * sin(t * (2.6 + 1.4 * fract(ph * 3.17)) * uFlutterSpeed + ph * 17.0) * fl * uFlutter * (0.1 + gust * 1.2 + 0.25 * strength) * uAmp * 0.003; }
#endif
    // push away from a world point (cursor / player), weighted by height so roots stay planted
    if (uTouchStr > 0.0) { vec3 wP = (wM * vec4(transformed, 1.0)).xyz; vec2 aw = wP.xz - uTouch.xz; float dT = length(aw); // v23: nothing to work out while nothing pushes
    float pushT = uTouchStr * (1.0 - smoothstep(uTouchR * 0.15, uTouchR, dT)) * wind.a;
    vec3 pl = normalize(transpose(mat3(wM)) * vec3(aw.x, 0.0, aw.y) / max(dT, 1e-3) + 1e-5), pu = normalize(transpose(mat3(wM)) * vec3(0.0, 1.0, 0.0));
    transformed += (pl * 0.6 - pu * 0.3) * pushT * uAmp; } }`;
// v20: the wind block above, on the CPU (for baking a looping blend-shape animation into the GLB, after AstrobotanyJS's
// exporter, which bakes its plants' motion the same way). Same law as WIND_GLSL with the current windU values; the cursor
// push is left out. P: local positions, W: _WIND (vec4 per vertex), amp: the material's uAmp (plant height),
// M: the mesh/instance matrix (THREE.Matrix4, or null at the origin), inst: instance index. Returns new positions.
/** A limb's own timing, 0 … 1 in 1024 steps, from where it grows; the same here and in limbTurn. */
export const limbTone = (x, y, z) => { const v = 5.17 * x + 3.71 * y + 6.43 * z; return Math.floor((v - Math.floor(v)) * 1024) / 1024; };
const wHash = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
const wNoise = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = wHash(ix, iy), b = wHash(ix + 1, iy), c = wHash(ix, iy + 1), d = wHash(ix + 1, iy + 1); return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy; };
const fract = (x) => x - Math.floor(x), sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function windPoseCPU(P, W, amp, t, M = null, inst = 0, body = 0, piv = null) {
  const U = windU, e = M ? M.elements : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const oX = e[12], oZ = e[14];
  let dx = U.uDir.value.x, dz = U.uDir.value.z; { const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
  // lD = normalize(transpose(mat3(M)) * wD)
  let lx = e[0] * dx + e[2] * dz, ly = e[4] * dx + e[6] * dz, lz = e[8] * dx + e[10] * dz; { const l = Math.hypot(lx, ly, lz) || 1; lx /= l; ly /= l; lz /= l; }
  let sx = ly * 0 - lz * 1, sy = lz * 0 - lx * 0, sz = lx * 1 - ly * 0; { const l = Math.hypot(sx, sy, sz) || 1; sx /= l; sy /= l; sz /= l; } // side = cross(lD, up)
  const wind = U.uWind.value, on = wind > 1e-4 ? 1 : 0, gs = U.uGustScale.value, gsp = U.uGustSpeed.value, bendK = U.uBend.value;
  const gust = sstep(0.35, 0.9, wNoise(oX * gs - dx * t * gsp * gs, oZ * gs - dz * t * gsp * gs)) * U.uGust.value;
  const limber = U.uSteady.value > 0 ? U.uSteady.value - 1 : sstep(0.10, 0.24, amp), ripple = wNoise(oX / 1.3 - dx * t * gsp / 1.3 + 0.37, oZ / 1.3 - dz * t * gsp / 1.3 + 0.37);
  const strength = wind * Math.max(0, 0.65 + 0.2 * Math.sin(t * 0.31 + oX * 0.05) + gust + U.uGust.value * (ripple - 0.5) * (1.2 + (0.45 - 1.2) * limber) * 0.6);
  const cC = U.uCrownC.value, cR = U.uCrownR.value, out = new Float32Array(P.length);
  for (let i = 0, n = P.length / 3; i < n; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    const wr = W[i * 4], wg = W[i * 4 + 1], wb = W[i * 4 + 2], wa = W[i * 4 + 3];
    const ph = wb * 6.2831853 + oX * 0.53 + oZ * 0.29 + inst * 2.399, phG = ph - wb * 6.2831853 * Math.min(body, 1);
    const own = fract(phG * 0.1591549), pace = (5 + 4 * own) + ((1.6 + 1.2 * own) - (5 + 4 * own)) * limber;
    const tremble = Math.sin(t * pace + own * 6.2831853) * (0.25 + (0.09 - 0.25) * limber);
    const osc = Math.sin(t * 1.1 + phG * 0.1) * 0.25 + Math.sin(t * 2.3 + phG * 0.07) * 0.1;
    const bend = on * wa * (strength * (0.8 + 0.6 * tremble) + osc * (0.4 + strength)) * 0.12 * bendK;
    const yR = y;
    if (piv && on) for (const [A, fl, fs] of [[piv.b, 0.085, 0.075], [piv.a, 0.04, 0.034]]) { // limbTurn (see the shader)
      const w4 = A[i * 4 + 3], s = 1 - (w4 > 1.5 ? Math.max(0, Math.min(1, (w4 - 2 * Math.floor(w4 / 2) - 0.5) * 2)) : w4); if (s <= 0) continue;
      const px = A[i * 4], py = A[i * 4 + 1], pz = A[i * 4 + 2], h = A[i * 4 + 3] > 1.5 ? (Math.floor(A[i * 4 + 3] / 2) - 1) / 1024 : limbTone(px, py, pz), ow = h * 6.2831853 + ph - wb * 6.2831853, pc = 0.9 + 1.1 * fract(h * 7.3);
      const le = 0.6 * Math.tanh((fl * bendK * strength * (0.75 + 0.35 * Math.sin(t * 0.9 + ow) + 0.6 * tremble)) / 0.6) * s, sw = 0.5 * Math.tanh((fs * bendK * (0.25 + strength) * (Math.sin(t * pc + ow * 3) + 0.45 * Math.sin(t * pc * 2.3 + ow * 5)) * 0.7) / 0.5) * s;
      const hl = Math.hypot(lx, lz) || 1, ax = lz / hl, az = -lx / hl, rx = x - px, ry = y - py, rz = z - pz, c = Math.cos(le), q = Math.sin(le), dt = (ax * rx + az * rz) * (1 - c);
      const ux = rx * c - az * ry * q + ax * dt, uy = ry * c + (az * rx - ax * rz) * q, uz = rz * c + ax * ry * q + az * dt, c2 = Math.cos(sw), q2 = Math.sin(sw);
      x = px + ux * c2 + uz * q2; y = py + uy; z = pz + uz * c2 - ux * q2;
    }
    const L0 = Math.hypot(x, y, z);
    if (body > 0.5 && yR > 1e-4) { // the beam bend (see the shader)
      const psi = Math.atan((bend * amp) / yR), sp = Math.sin(psi), cp = Math.cos(psi), phi = psi + Math.atan(sp * cp), hl = Math.hypot(lx, lz) || 1, hx = lx / hl, hz = lz / hl, ol = x * hx + z * hz, c1 = Math.cos(phi) - 1, s1 = Math.sin(phi);
      const nx = y * sp * hx + x + ol * c1 * hx, ny = y * cp - ol * s1, nz = y * sp * hz + z + ol * c1 * hz; x = nx; y = ny; z = nz;
    } else {
      let bx = x + lx * bend * amp, by = y + ly * bend * amp, bz = z + lz * bend * amp;
      if (L0 > 1e-4) { const k = L0 / (Math.hypot(bx, by, bz) || 1); bx *= k; by *= k; bz *= k; }
      x = bx; y = by; z = bz;
    }
    const tr = on * tremble * strength * wa * amp * 0.06 * bendK; x += sx * tr; y += sy * tr; z += sz * tr;
    const br = (Math.sin(t * 1.7 + ph) + 0.6 * Math.sin(t * 3.3 + ph * 1.31)) * (0.3 + strength) * on * wg * (body >= 1.5 ? 1 : wr) * amp * 0.012;
    x += (sx * 0.6 + lx * 0.4) * br; y += (sy * 0.6 + 0.45 + ly * 0.4) * br; z += (sz * 0.6 + lz * 0.4) * br;
    if (body > 1.5 && !piv) { // limbs give to the wind and swing on their own (see the shader; the leaf-card turn needs UVs and is preview-only)
      const gv = on * wg * strength * (0.75 + 0.35 * Math.sin(t * 0.9 + ph) + 0.6 * tremble) * amp * 0.035 * bendK; x += lx * gv; y += (ly - 0.3) * gv; z += lz * gv;
      const lp = fract(ph * 0.1591549), pace2 = 0.9 + 1.3 * fract(lp * 3.7), c5 = Math.cos(lp * 31), dy = 0.7 * Math.sin(lp * 57);
      let ex = sx * c5 + lx * 0.5, ey = sy * c5 + dy + ly * 0.5, ez = sz * c5 + lz * 0.5; const el = Math.hypot(ex, ey, ez) || 1;
      const sw = on * (Math.sin(t * pace2 + lp * 40) + 0.5 * Math.sin(t * pace2 * 2.3 + lp * 71)) * wg * (0.25 + strength) * amp * 0.014 * bendK / el; x += ex * sw; y += ey * sw; z += ez * sw;
    }
    if (body > 3.5) { // hanging strands (see the shader)
      const hk = wr / 0.86, hp = fract(ph * 1.7) * 6.2831853, hw = on * hk * (0.35 + 0.65 * hk) * amp * 0.2 * bendK, sm = 0.3 + Math.min(strength, 2);
      const hl = Math.tanh(strength * (0.32 + 0.1 * Math.sin(t * 0.9 + hp))) + 0.1 * sm * Math.sin(t * 1.5 + hp - hk * 2.6), hs = 0.09 * sm * Math.sin(t * 1.15 + hp * 1.9 - hk * 2.2);
      x += (lx * hl + sx * hs) * hw; y += (ly * hl + sy * hs) * hw + 0.42 * (hl * hl + hs * hs) * hw; z += (lz * hl + sz * hs) * hw;
    }
    let fl = sstep(0.88, 1, wr);
    if (fl > 0) {
      if (cR.x > 0) { const wx = e[0] * x + e[4] * y + e[8] * z + e[12] - cC.x, wy = e[1] * x + e[5] * y + e[9] * z + e[13] - cC.y, wz = e[2] * x + e[6] * y + e[10] * z + e[14] - cC.z; fl *= 0.35 + 0.65 * sstep(0.3, 1, Math.hypot(wx / cR.x, wy / cR.y, wz / cR.z)); }
      let fx = Math.sin(ph * 12.9898), fy = 0.5 * Math.cos(ph * 7.233), fz = Math.cos(ph * 9.71); const l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
      const f = on * Math.sin(t * (2.6 + 1.4 * fract(ph * 3.17)) * U.uFlutterSpeed.value + ph * 17) * fl * U.uFlutter.value * (0.1 + gust * 1.2 + 0.25 * strength) * amp * 0.003;
      x += fx * f; y += fy * f; z += fz * f;
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return out;
}
// v20 per-vertex glow (bioluminescence; after AstrobotanyJS's glow channel): a vec3 `glow` attribute (linear light,
// exported as _GLOW) becomes the emissive term, × the uniform `u` ({ value }). Stacks on windify / parallaxify.
export function glowify(mat, u) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uGlowK = u;
    sh.vertexShader = 'attribute vec3 glow;\nvarying vec3 vGlowV;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGlowV = glow;');
    sh.fragmentShader = 'uniform float uGlowK;\nvarying vec3 vGlowV;\n' + sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive + vGlowV * uGlowK;');
  };
  mat.customProgramCacheKey = () => prevKey.call(mat) + '-glow';
  return mat;
}
// glow for vertex-coloured plants: each vertex's own colour at full brightness, rising toward the tips (sqrt(_WIND.a)
// from `from` to 1) × strength. Adds geom.extra.glow; strength 0 removes it.
export function tipGlow(geom, strength, from = 0.5) {
  if (!(strength > 0) || !geom.color || !geom.wind) { if (geom.extra) delete geom.extra.glow; return geom; }
  const n = geom.position.length / 3, C = geom.color, cs = geom.colorSize || 3, W = geom.wind, out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = C[i * cs], g = C[i * cs + 1], b = C[i * cs + 2], top = Math.max(r, g, b, 1e-4), h = Math.sqrt(Math.max(0, W[i * 4 + 3]));
    const t = Math.min(1, Math.max(0, (h - from) / Math.max(1e-3, 1 - from))), k = strength * t * t * (3 - 2 * t);
    out[i * 3] = (r / top) * k; out[i * 3 + 1] = (g / top) * k; out[i * 3 + 2] = (b / top) * k;
  }
  geom.extra = { ...(geom.extra || {}), glow: [out, 3] };
  return geom;
}
export const FOL_FRAG = `
// DynamicPlants foliage shading (insert after #include <lights_fragment_end> in MeshStandardMaterial)
// back-lit translucency (Ghost of Tsushima / sward "SSS"), thin-leaf transmission, dew sparkle
{ vec3 toCam = normalize(vViewPosition);
  // v28 sunlight that really reaches this leaf: the shadow map counts (a leaf behind the trunk no longer glows)
  vec3 sunHere = uSunC;
#if NUM_DIR_LIGHTS > 0
  sunHere = mix(uSunC * 0.25, directLight.color * 0.32, 0.8);
#endif
#ifdef LEAF_CLOSE
  float thin = leafThin; // near: veins let less light through than the blade between them
#else
  float thin = 1.0;
#endif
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
  // light that has crossed a blade comes out more saturated and warmer than light bounced off it
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); vec3 through = max(mix(vec3(lum), diffuseColor.rgb, 1.45), 0.0) * vec3(1.18, 1.08, 0.55);
  reflectedLight.directDiffuse += through * sunHere * sqrt(crownSun) * uTrans * thin * (back * (0.25 + 0.75 * h) * 3.4 + thru * 2.2); // it scatters on from leaf to leaf, so the crown stops less of it
#ifndef WIND_FAR
  float shim = pow(max(dot(normal, uSunV), 0.0) * max(dot(normal, toCam), 0.0), 1.5) * h;
  reflectedLight.directSpecular += uSunC * crownSun * vec3(1.0, 0.92, 0.55) * shim * uSheen; // golden sheen (Terra)
  float dm = step(0.985, fract(sin(dot(floor(vFolW * 90.0), vec3(127.1, 311.7, 74.7))) * 43758.5453));
  vec3 hv = normalize(uSunV + toCam);
  reflectedLight.directSpecular += uSunC * crownSun * pow(clamp(dot(normal, hv), 0.0, 1.0), 28.0) * uDew * (0.12 + 3.0 * dm);
#endif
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
// v28 cheaper shading for far trees (LOD2 and beyond): the same colour, wind and light, without what cannot be seen from
// there — bark depth and normal maps, leaf normals, close-up detail, dew and sheen, the flutter of single leaves
export function farMaterial(mat) {
  if (Array.isArray(mat)) return mat.map(farMaterial);
  if (!mat?.isMeshStandardMaterial || !mat.userData.windAmp || mat.name === 'impostor' || !(mat.normalMap || mat.userData.pom)) return mat;
  let f = mat.userData.far;
  if (!f) {
    f = new THREE.MeshStandardMaterial({ vertexColors: mat.vertexColors, alphaTest: mat.alphaTest, side: mat.side, roughness: mat.userData.sheet ? 0.6 : mat.roughness, metalness: mat.metalness }); f.name = mat.name; f.defines = { ...f.defines, WIND_FAR: '' };
    for (const k of ['windAmp', 'windBody', 'windPivot']) f.userData[k] = mat.userData[k];
    f.map = mat.map; windify(f, 1, false, !!mat.userData.foliage); f.userData.depthMat = mat.userData.depthMat;
    if (mat.userData.pom) { const prev = f.onBeforeCompile, key = f.customProgramCacheKey; // young limbs: the average bark colour, as near
      f.onBeforeCompile = (sh, r) => { prev.call(f, sh, r); sh.vertexShader = 'attribute float bage;\nvarying float vBage;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBage = bage;'); sh.fragmentShader = 'varying float vBage;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  { vec3 avg = textureLod( map, vMapUv, 7.5 ).rgb * diffuse; diffuseColor.rgb = mix(diffuseColor.rgb, avg * vec3(1.02, 1.06, 0.96), 0.72 * vBage); }'); };
      f.customProgramCacheKey = () => key.call(f) + '-agefar'; }
    mat.userData.far = f; mat.addEventListener('dispose', () => f.dispose());
  }
  if (f.map !== mat.map) { f.map = mat.map; f.needsUpdate = true; }
  f.color.copy(mat.color); f.wireframe = mat.wireframe; return f;
}
// v34, preview only. Wet limbs hang a little lower. A loose piece of tree carries −(how easily it gives) in wind.a and how far
// the crush has got in lodF.y: thin limbs and leaves that sink into the ground are laid flat on it and pushed outward
const CRUSH = `
#ifndef WIND_FAR
  if (uStrip > 0.0 && uBody > 2.5 && uBody < 3.5 && fract(wind.b * 91.7) < uStrip) transformed = vec3(0.0); // all four corners to one point: nothing is drawn
  if (uWet > 0.0 && uBody > 1.5) transformed.y -= uWet * wind.g * uAmp * 0.022;
  if (wind.a < 0.0 && lodF.y > 0.0) { vec4 wP = modelMatrix * vec4(transformed, 1.0); float give = -wind.a, soft = 0.12 * give + 0.01, y0 = wP.y;
    if (y0 < soft) { float on = lodF.y * smoothstep(0.02, 0.5, give), q = y0 > -soft ? (y0 + soft) * (y0 + soft) / (4.0 * soft) : 0.0, lay = 0.015 + 0.13 * give * exp(min(y0, 0.0) * 1.4);
      vec2 o = (mat3(modelMatrix) * vec3(position.x, 0.0, position.z)).xz; wP.xz += o / max(length(o), 0.05) * min(max(0.0, -y0) * 0.5, 0.8) * on; wP.y = mix(y0, max(q, mix(q, lay, smoothstep(soft, -soft, y0))), on); transformed = transpose(mat3(modelMatrix)) * (wP.xyz - modelMatrix[3].xyz); } }
#endif
`;
export function windify(mat, amp = 1, depth = false, foliage = false) {
  if (foliage) mat.userData.foliage = true;
  mat.userData.windAmp = mat.userData.windAmp || { value: amp };
  mat.userData.windBody = mat.userData.windBody || { value: 0 };
  mat.userData.windPivot = mat.userData.windPivot || { value: 0 };
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec2 lodF;\nuniform float uWet, uStrip;\n' + sh.vertexShader;
    if (!depth) sh.vertexShader = 'varying vec2 vLodF;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vLodF = lodF;'); // v30 per-tree fade in a forest (0, 0 = whole)
    Object.assign(sh.uniforms, windU); sh.uniforms.uAmp = mat.userData.windAmp; sh.uniforms.uBody = mat.userData.windBody; sh.uniforms.uPivot = mat.userData.windPivot;
    sh.vertexShader = 'attribute vec4 wind;\nattribute vec4 pivA;\nattribute vec4 pivB;\n' + WIND_UNIFORMS + WIND_FUNCS + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIND_GLSL(depth).replace(/wind\.a/g, 'max(wind.a, 0.0)') + CRUSH);
    if (!depth) { // winter: snow settles on up-facing surfaces (world-space normal)
      sh.uniforms.uSnow = windU.uSnow;
      if (mat.userData.foliage) {
        sh.vertexShader = 'varying float vFolH;\nvarying vec3 vFolW;\nvarying float vFolOwn;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vFolH = sqrt(max(wind.a, 0.0)); vFolOwn = fract(wind.b * 7.31);\n#ifdef USE_INSTANCING\n  vFolW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\n  vFolW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
        sh.fragmentShader = 'varying float vFolH;\nvarying vec3 vFolW;\nvarying float vFolOwn;\nuniform float uTrans;\nuniform float uDew;\nuniform float uSheen;\nuniform vec3 uSunV;\nuniform vec3 uSunC;\nuniform vec3 uCrownC;\nuniform vec3 uCrownR;\nuniform float uCrownK;\nuniform float uLeafCover;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + FOL_FRAG).replace('#include <alphatest_fragment>', LEAF_COVERAGE);
      }
      oceanPatch(sh);
      sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (uWet > 0.0) { ' + (mat.userData.foliage ? 'diffuseColor.rgb = pow(max(diffuseColor.rgb, 0.0), vec3(1.0 + 0.32 * uWet)); roughnessFactor = mix(roughnessFactor, 0.5, 0.6 * uWet);' : 'diffuseColor.rgb *= 1.0 - 0.48 * uWet; roughnessFactor = mix(roughnessFactor, 0.3, 0.85 * uWet);') + ' } // bark drinks water and darkens; leaves turn deeper and shine');
      sh.fragmentShader = 'varying vec2 vLodF;\nuniform float uWet;\nuniform float uSnow;\nuniform float uBake;\nuniform vec2 uLodKeep;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  if (uBake > 0.5) gl_FragColor = vec4(uBake < 1.5 ? diffuseColor.rgb : normal * 0.5 + 0.5, 1.0);').replace('void main() {', 'void main() {\n  { float lodD = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (lodD < uLodKeep.x + vLodF.x || lodD >= uLodKeep.y + vLodF.y) discard; }').replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  { vec3 wn = inverseTransformDirection(normal, viewMatrix); float sn = smoothstep(0.2, 0.75, wn.y) * uSnow; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), sn); }');
    }
  };
  mat.customProgramCacheKey = () => 'foundry-wind11' + (depth ? '-depth' : '') + (mat.userData.foliage ? '-fol' : '');
  if (!depth) { // shadows sway too
    const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map || null, alphaTest: mat.alphaTest || 0, side: mat.side });
    d.userData.windAmp = mat.userData.windAmp; d.userData.windBody = mat.userData.windBody; d.userData.windPivot = mat.userData.windPivot; windify(d, amp, true); mat.userData.depthMat = d;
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
// 1 = the plant sways as one body (trees, bushes); see uBody in the wind block
export const setWindPivot = (mat, v) => { mat.userData.windPivot ??= { value: 0 }; mat.userData.windPivot.value = v ? 1 : 0; };
export const setWindBody = (mat, v = 1) => { if (mat?.userData?.windBody) mat.userData.windBody.value = v; return mat; };

// ---------- Parallax occlusion mapping ----------
// Ray-marches a height map in texture space so bark furrows and ground clumps get real depth, occlusion and
// self-shadowing. Follows the Parallax Texture Generator's shader (dstewart3919.github.io/parallax-texture-generator):
// steep march with view-angle-adaptive steps, relief (binary search) refinement, soft self-shadows, and a fade-out
// where the height map is minified (mip > uPomFade), which also saves the march at a distance.
// No tangent attribute needed: the texture frame comes from screen-space derivatives (Mikkelsen 2010). Depth
// (uPomScale) is a fraction of the texture tile along its most compressed axis, so relief follows the texture:
// deep on trunks, shallow on twigs. Height maps are 16-bit, packed into R (high byte) + G (low byte).
const POM_FUNCS = `
uniform sampler2D uPomHeight; uniform float uPomScale, uPomShadow, uPomTexSize, uPomFade, uPomEdge; uniform vec3 uPomSun;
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
  // v29 parallax gives way to the plain normal map as the surface turns away from the eye, so nothing swims or
  // smears along the outline of a trunk or limb. The smooth normal is used because it changes gradually
  float vz = dot(n, V), fade = smoothstep(uPomEdge * 0.25, uPomEdge, vz) * fadeK;
  if (fade <= 0.0) return;
  float D = uPomScale * fade;
  vec2 off = vec2(dot(V, gu), dot(V, gv)) * L / max(vz, 0.3) * D; // uv shift at full depth
  float layers = max(4.0, floor(mix(32.0, 8.0, clamp(vz, 0.0, 1.0)) * mix(0.3, 1.0, fade))), dl = 1.0 / layers, cur = 0.0;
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
  // v31 no visible repeats: slow noise over the wood (worked out per vertex, so free) decides between the tile and a shifted copy of it; only in the narrow
  // band where they meet are both worked out
  float pomMix = uPomVary > 0.0 ? smoothstep(0.46, 0.54, vPomN) : 0.0; vec2 pomUv2 = vMapUv + vec2(0.41, 0.63); vec2 pomUv = vMapUv, pomTx = dFdx(vMapUv), pomTy = dFdy(vMapUv); float pomShade = 1.0;
  {
  #ifdef FLAT_SHADED
    vec3 pomN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  #else
    vec3 pomN = normalize(vNormal);
  #endif
  #ifdef DOUBLE_SIDED
    pomN *= gl_FrontFacing ? 1.0 : -1.0;
  #endif
    if (pomMix < 0.98) pomApply(vMapUv, -vViewPosition, pomN, pomTx, pomTy, pomUv, pomShade);
    if (pomMix > 0.02) { float sh2; vec2 o2; pomApply(pomUv2, -vViewPosition, pomN, pomTx, pomTy, o2, sh2); pomUv2 = o2; pomShade = pomMix < 0.98 ? mix(pomShade, sh2, pomMix) : sh2; if (pomMix > 0.5) { vec2 q = pomUv; pomUv = pomUv2; pomUv2 = q; pomMix = 1.0 - pomMix; } } else pomMix = 0.0;
    if (pomMix < 0.02) pomMix = 0.0;
  }
`;
// Add parallax to a MeshStandardMaterial that has a map (and optionally a normal map). Composes with windify.
// mat.userData.pom holds the uniforms: change uPomScale.value / uPomShadow.value live, no recompile.
// heightTex: RG-packed 16-bit height (textures.js packHeight16).
export function parallaxify(mat, heightTex, { scale = 0.04, shadow = 0.7, fade = 4.5 } = {}) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.userData.pom = { uPomHeight: { value: heightTex }, uPomScale: { value: scale }, uPomShadow: { value: shadow }, uPomTexSize: { value: heightTex.image?.width || 512 }, uPomFade: { value: fade }, uPomEdge: windU.uPomEdge, uPomVary: { value: 1 } };
  const mapChunk = THREE.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', '(pomMix > 0.0 ? mix(textureGrad(map, pomUv, pomTx, pomTy), textureGrad(map, pomUv2, pomTx, pomTy), pomMix) : textureGrad(map, pomUv, pomTx, pomTy))');
  const nrmChunk = THREE.ShaderChunk.normal_fragment_maps.replace('texture2D( normalMap, vNormalMapUv )', '(pomMix > 0.0 ? mix(textureGrad(normalMap, pomUv, pomTx, pomTy), textureGrad(normalMap, pomUv2, pomTx, pomTy), pomMix) : textureGrad(normalMap, pomUv, pomTx, pomTy))');
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, mat.userData.pom, { uPomSun: windU.uSunV });
    sh.vertexShader = 'varying float vPomN;\nfloat pomH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }\nfloat pomNz(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(pomH(i), pomH(i + vec3(1, 0, 0)), f.x), mix(pomH(i + vec3(0, 1, 0)), pomH(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(pomH(i + vec3(0, 0, 1)), pomH(i + vec3(1, 0, 1)), f.x), mix(pomH(i + vec3(0, 1, 1)), pomH(i + 1.0), f.x), f.y), f.z); }\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPomN = pomNz(position * 1.15) * 0.7 + pomNz(position * 3.1 + 7.0) * 0.3;');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'varying float vPomN;\nuniform float uPomVary;\n' + POM_FUNCS + 'void main() {')
      .replace('#include <map_fragment>', POM_MAIN + mapChunk + '\n  diffuseColor.rgb *= pomShade;')
      .replace('#include <normal_fragment_maps>', nrmChunk);
  };
  mat.customProgramCacheKey = () => prevKey.call(mat) + '-pom';
  return mat;
}
export const PARALLAX_GLSL = POM_FUNCS;
// v25: young bark — on thin limbs the same bark goes smooth: its relief fades and its colour settles to the tile's own
// average, a shade greener. `bage` (0 old … 1 young) comes with the mesh; it costs one more read of the same texture.
export function ageBark(mat) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.vertexShader = 'attribute float bage;\nvarying float vBage;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBage = bage;');
    sh.fragmentShader = 'varying float vBage;\n' + sh.fragmentShader.replace('float D = uPomScale * fade;', 'float D = uPomScale * fade * (1.0 - vBage);').replace('  if (uPomScale * fadeK < 1e-5) return;', '  if (uPomScale * fadeK * (1.0 - vBage) < 1e-3) return;')
      .replace('  diffuseColor.rgb *= pomShade;', '  diffuseColor.rgb *= pomShade;\n  { vec3 avg = textureLod( map, vMapUv, 7.5 ).rgb * diffuse; diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, avg * vec3(1.02, 1.06, 0.96), 0.72), vBage); }')
      .replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * (1.0 - 0.75 * vBage);');
  };
  mat.customProgramCacheKey = () => key.call(mat) + '-age';
  return mat;
}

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

