// Fruit, vegetables, nuts and cones in the preview (v37): their materials (painted skin with parallax, the inside, hairs),
// and the close-up version that takes a hanging fruit's place when the camera comes near.
import * as THREE from 'three';
import { windify, parallaxify, texFrom, windU, setWindHeight, setWindBody, setWindPivot } from './shading.js';
import { camera, renderer, assetRoot, frameHooks } from './viewport.js';
import { state } from './state.js';
import { toGeometry } from './geometry.js';
import { sheets } from './leafclose.js';
import { setFromArrays } from '../textures.js';
import { skinArrays, SKIN_DEPTH, fleshColour } from '../core/producetex.js';
import { produceType, shapeOf, hangMesh, hairMesh, frameOf, MeshB, addTop } from '../core/produce.js';

const cache = new Map(), MAX = 24;
const keyOf = (s) => JSON.stringify([s.name, s.over || 0, s.seed || 1, +(s.ripe ?? 1).toFixed(2), s.hue || 0]);
/** The skin of one kind of fruit. s: { name, over?, seed, ripe, hue }. A small picture at once, the full one from the worker. */
export function skinMaterial(s) {
  const key = keyOf(s); let m = cache.get(key); if (m) { cache.delete(key); cache.set(key, m); return m; }
  const T = produceType(s.name, s.over), spec = { name: s.name, over: s.over || null, seed: s.seed || 1, ripe: s.ripe ?? 1, hue: s.hue || 0 }, bm = setFromArrays(skinArrays(spec, 96)), rep = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }, tex = (c) => rep(new THREE.CanvasTexture(c));
  m = windify(new THREE.MeshStandardMaterial({ map: rep(texFrom(bm.albedo)), normalMap: tex(bm.normal), vertexColors: true, roughness: T.rough ?? 0.5 })); m.name = `skin_${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_$/, '')}${spec.ripe < 0.5 && T.raw ? '_unripe' : ''}`;
  parallaxify(m, tex(bm.height), { scale: (SKIN_DEPTH[T.skin[0]] ?? 0.02) * (T.relief ?? 1), shadow: 0.35 }); m.userData.pom.uPomVary.value = 0; m.userData.pom.maps = bm; m.userData.produce = spec;
  glaze(m, T.coat || 0);
  m.userData.pom.ready = sheets('skin', [spec, 512]).then((A) => { if (m.userData.gone) return; const F = setFromArrays(A), old = [m.map, m.normalMap, m.userData.pom.uPomHeight.value]; m.map = rep(texFrom(F.albedo)); m.normalMap = tex(F.normal); m.userData.pom.uPomHeight.value = tex(F.height); m.userData.pom.uPomTexSize.value = F.W; m.userData.pom.maps = F; m.needsUpdate = true; if (m.userData.far) { m.userData.far.map = m.map; m.userData.far.needsUpdate = true; } old.forEach((t) => t.dispose()); }).catch(() => {});
  cache.set(key, m); if (cache.size > MAX) for (const [k, x] of cache) { if (cache.size <= MAX) break; if (inUse(x)) continue; cache.delete(k); x.userData.gone = true; for (const t of [x.map, x.normalMap, x.userData.pom.uPomHeight.value]) t?.dispose(); x.dispose(); }
  return m;
}
const inUse = (m) => { let hit = false; assetRoot.traverse((o) => { if (o.material === m) hit = true; }); return hit || state.asset?.lods.some((L) => L.some((p) => p.materials === m)); };
// a waxy highlight and a soft sky reflection for shiny skins: a few instructions, no second layer to render
export function glaze(m, k, deep = '1.42', dim = '1.0') {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey, u = m.userData.glaze = { value: k };
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); sh.uniforms.uGlaze = u; sh.uniforms.uSunV = windU.uSunV; sh.uniforms.uSunC = windU.uSunC;
    sh.fragmentShader = `uniform float uGlaze;\n${/uniform vec3 uSunV;/.test(sh.fragmentShader) ? '' : 'uniform vec3 uSunV;\n'}${/uniform vec3 uSunC;/.test(sh.fragmentShader) ? '' : 'uniform vec3 uSunC;\n'}` + sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n  diffuseColor.rgb = pow(max(diffuseColor.rgb, 0.0), vec3(${deep})) * ${dim}; // the studio light is strong: deepen the skin`).replace('#include <opaque_fragment>', `
  if (uGlaze > 0.0) { vec3 gV = normalize(vViewPosition), gN = normalize(mix(normal, normalize(vNormal), 0.6)); if (dot(gN, gV) < 0.0) gN = -gN; vec3 gR = reflect(-gV, gN); float gF = 0.02 + 0.3 * pow(1.0 - max(dot(gN, gV), 0.0), 5.0), up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz.x * gR.x + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).y * gR.y + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).z * gR.z;
    float lit = clamp(dot(reflectedLight.directDiffuse, vec3(1.2)) / max(dot(diffuseColor.rgb, vec3(0.4)) + 0.05, 0.05), 0.0, 1.0);
    outgoingLight += uGlaze * (gF * mix(vec3(0.10, 0.10, 0.09), vec3(0.75, 0.85, 1.0), smoothstep(-0.15, 0.7, up)) + uSunC * 0.55 * lit * pow(max(dot(gR, uSunV), 0.0), 220.0)); }
#include <opaque_fragment>`); };
  m.customProgramCacheKey = () => key.call(m) + '-glaze';
}
// ---- the inside: two painted pictures (a cross-cut, a lengthwise cut), looked up by where the face lies in the fruit
const fleshes = new Map();
export function fleshMaterial(s) {
  const key = keyOf({ ...s, ripe: 1, hue: 0 }); let m = fleshes.get(key); if (m) return m; const T = produceType(s.name, s.over), S = shapeOf(T, s.seed || 1), blank = () => { const c = new THREE.DataTexture(new Uint8Array([200, 180, 140, 255]), 1, 1); c.colorSpace = THREE.SRGBColorSpace; c.needsUpdate = true; return c; };
  m = windify(new THREE.MeshStandardMaterial({ roughness: 0.38 })); m.name = 'flesh'; const U = { tAcross: { value: blank() }, tAlong: { value: blank() }, uRad: { value: Array.from({ length: 25 }, (_, i) => S.rad[i * 2]) }, uShape: { value: new THREE.Vector4(T.bend || 0, T.flat || 1, T.ribs?.[0] || 0, T.ribs?.[1] || 0) }, uLobe: { value: new THREE.Vector2(T.lobes?.[0] || 0, T.lobes?.[1] || 0) } }, prev = m.onBeforeCompile, ck = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute vec4 core;\nvarying vec3 vFruit;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFruit = core.xyz;');
    sh.fragmentShader = `varying vec3 vFruit;\nuniform sampler2D tAcross, tAlong; uniform float uRad[25]; uniform vec4 uShape; uniform vec2 uLobe;
vec3 fleshAt(vec3 p, out float wet) { vec3 n = normalize(cross(dFdx(p), dFdy(p))); float th = 0.0, x = p.x, s = -p.y; if (uShape.x > 0.001) { float R = 1.0 / uShape.x; th = atan(-p.y, R - p.x); x = R - length(vec2(R - p.x, p.y)); s = th / uShape.x; }
  vec3 ax = vec3(sin(th), -cos(th), 0.0); vec2 q = vec2(x, p.z / uShape.y); float a = atan(q.y, q.x), f = clamp(s, 0.0, 1.0) * 24.0; int i = int(min(floor(f), 23.0)); float R = mix(uRad[i], uRad[i + 1], f - float(i));
  if (uShape.z > 0.0) R *= 1.0 - uShape.w * (1.0 - pow(abs(sin(a * uShape.z * 0.5)), 0.7)); if (uLobe.x > 0.0) R *= 1.0 + uLobe.y * cos(a * uLobe.x);
  float r = length(q) / max(R, 0.004), w = smoothstep(0.5, 0.8, abs(dot(n, ax))); vec2 d = q / max(length(q), 1e-5), side = normalize(vec2(-n.z, n.x) + 1e-5); r = min(r, 0.995);
  vec3 A = texture2D(tAcross, 0.5 + 0.5 * r * d).rgb, L = textureGrad(tAlong, vec2(0.5 + 0.5 * r * (dot(q, side) < 0.0 ? -1.0 : 1.0), s), dFdx(vec2(r * 0.5, s)), dFdy(vec2(r * 0.5, s))).rgb; wet = r; return mix(L, A, w); }
` + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  float fleshR; diffuseColor.rgb = pow(fleshAt(vFruit, fleshR), vec3(1.25));').replace('#include <opaque_fragment>', '  { vec3 gV = normalize(vViewPosition); outgoingLight += (0.03 + 0.25 * pow(1.0 - abs(dot(normal, gV)), 4.0)) * vec3(0.7, 0.8, 0.95) * 0.5; }\n#include <opaque_fragment>'); };
  m.customProgramCacheKey = () => ck.call(m) + '-flesh';
  m.userData.ready = sheets('flesh', [{ name: s.name, over: s.over || null, seed: s.seed || 1 }, 512]).then((F) => { for (const [u, q] of [['tAcross', F.across], ['tAlong', F.along]]) { const t = new THREE.DataTexture(new Uint8Array(q.data.buffer), q.W, q.H); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; U[u].value.dispose(); U[u].value = t; } }).catch(() => {});
  fleshes.set(key, m); if (fleshes.size > 12) { const [k, x] = fleshes.entries().next().value; if (!state.cutting) { fleshes.delete(k); for (const u of [x.userData.U?.tAcross, x.userData.U?.tAlong]) u?.value.dispose(); x.dispose(); } } m.userData.U = U; return m;
}
export const fleshTint = (s) => fleshColour(produceType(s.name, s.over));
// ---- hairs: pulled back into the skin while they would be thinner than about a third of a pixel
const hairs = new Map();
export function hairMaterial(s) {
  const T = produceType(s.name, s.over), h = T.hair; if (!h) return null; const key = `${s.name}|${T.len}|${h.len}|${h.always || 0}`; let m = hairs.get(key); if (m) return m;
  m = windify(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 })); m.name = 'hair'; const U = m.userData.hairU = { uHair: { value: new THREE.Vector3(h.len * T.len, h.always ? 1.5 : 5, h.always ? 4 : 14) }, uPx: PX }, prev = m.onBeforeCompile, ck = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); Object.assign(sh.uniforms, U); sh.vertexShader = 'attribute vec3 hroot;\nuniform vec3 uHair;\nuniform float uPx;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  { vec4 hw = vec4(hroot, 1.0);
#ifdef USE_INSTANCING
    hw = instanceMatrix * hw;
#endif
    float hd = length((modelViewMatrix * hw).xyz); transformed = mix(hroot, transformed, smoothstep(uHair.y, uHair.z, uHair.x * uPx / max(hd, 1e-3))); }`); };
  m.customProgramCacheKey = () => ck.call(m) + '-hair'; hairs.set(key, m); return m;
}
const PX = { value: 800 }, size = new THREE.Vector2();
export const topMaterial = windify(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.65 })); topMaterial.name = 'stalk';
/** Fruit hanging on a plant → parts. items: [{ type, ripe, o, ax, spin, s, g, ph, src? }] */
export function hangParts(items, detail, H, { prefix = '', body = 0, extra = null, role = 'fruit', hue = 0, rigid = false } = {}) {
  const by = new Map(); for (const it of items) { const k = `${it.type}|${+it.ripe}`; /* 0 … 1; in between while a plant is growing */ if (!by.has(k)) by.set(k, []); by.get(k).push(rigid ? { ...it, rigid } : it); }
  return [...by.entries()].map(([k, L], i) => { const [name, ripe] = k.split('|'), m = skinMaterial({ name, ripe: +ripe, hue }); setWindHeight(m, H); setWindBody(m, body); setWindPivot(m, !!extra); return { name: `${prefix}fruit${i || ''}`, geom: hangMesh(name, L, detail, H, extra), materials: m, role, uvMode: 'unit', fruit: { name, ripe: +ripe } }; });
}
// ---- close-up stand-ins: the few fruits nearest the camera are drawn again as the full-detail version, with hairs
const heroes = new Map(), root = new THREE.Group(); root.name = 'fruit_closeups'; let tick = 0, shown = null, spots = [];
const M4 = new THREE.Matrix4(), ID = new THREE.Matrix4(), P = new THREE.Vector3();
function dropHeroes() { for (const h of heroes.values()) { root.remove(h); h.traverse((o) => o.geometry?.dispose()); } heroes.clear(); }
export const closeFruit = { on: true, max: 12, heroes };
function listSpots(grp) {
  const out = []; for (const mesh of grp.children) { const part = mesh.userData.hang; if (!part || !mesh.visible) continue; const n = part.instances ? part.instances.count : 1; for (let i = 0; i < n && out.length < 6000; i++) { const mat = part.instances ? new THREE.Matrix4().fromArray(part.instances.matrices, i * 16) : ID, k = mat === ID ? 1 : Math.hypot(mat.elements[0], mat.elements[1], mat.elements[2]); part.geom.items.forEach((it, j) => { const ax = it.ax, l = Math.hypot(...ax) || 1; out.push({ key: `${mesh.id}:${i}:${j}`, part, it, mat, inst: part.instances ? i : -1, s: it.s * k, at: new THREE.Vector3(it.o[0] + (ax[0] / l) * it.s * 0.5, it.o[1] + (ax[1] / l) * it.s * 0.5, it.o[2] + (ax[2] / l) * it.s * 0.5).applyMatrix4(mat) }); }); } } return out;
}
function makeHero(q) {
  const { part, it } = q, f = part.fruit, T = produceType(f.name), H = part.materials.userData.windAmp.value, sub = part.geom.extra ? { pivA: [part.geom.extra.pivA[0], 4], pivB: [part.geom.extra.pivB[0], 4] } : null, k = part.geom.items.indexOf(it), first = k * part.geom.each, G = new THREE.Group(), g = hangMesh(f.name, [{ ...it, s: it.s * 1.006 }], 0, H), nv = g.position.length / 3;
  const pivots = (n) => { if (!sub) return null; const o = {}; for (const p of ['pivA', 'pivB']) { const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) a[i * 4 + c] = sub[p][0][first * 4 + c]; o[p] = [a, 4]; } return o; };
  g.extra = pivots(nv); if (!g.extra) delete g.extra; const place = (geom, mat) => { const m = new THREE.InstancedMesh(toGeometry(geom), mat, 1); m.setMatrixAt(0, q.mat); if (q.inst >= 0) { m.setColorAt(0, new THREE.Color().fromArray(part.instances.colors, q.inst * 3)); } m.frustumCulled = false; m.receiveShadow = true; const mesh = q.inst >= 0 ? m : new THREE.Mesh(m.geometry, mat); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.onBeforeRender = () => { windU.uLodKeep.value.set(0, 2); mat.uniformsNeedUpdate = true; }; G.add(mesh); };
  place(g, part.materials);
  if (T.hair) { const S = shapeOf(T), h = hairMesh(S, 1, T.hair, 0.6), F = frameOf(it), n = h.position.length / 3, R = h.extra.hroot[0]; h.wind = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const p = F.X([h.position[i * 3], h.position[i * 3 + 1], h.position[i * 3 + 2]]), d = F.D([h.normal[i * 3], h.normal[i * 3 + 1], h.normal[i * 3 + 2]]), r = F.X([R[i * 3], R[i * 3 + 1], R[i * 3 + 2]]); h.position.set(p, i * 3); h.normal.set(d, i * 3); R.set(r, i * 3); const y = Math.max(0, r[1]) / H; h.wind.set([0.33, it.g || 0, it.ph || 0, it.rigid ? 0 : Math.min(1, y * y)], i * 4); } h.extra = { hroot: [R, 3], ...pivots(n) }; const hm = hairMaterial({ name: f.name }); setWindHeight(hm, H); setWindBody(hm, part.materials.userData.windBody.value); setWindPivot(hm, !!sub); place(h, hm); }
  return G;
}
frameHooks.push(() => {
  PX.value = renderer.getDrawingBufferSize(size).y / (2 * Math.tan((camera.fov * Math.PI) / 360)); const grp = closeFruit.on && assetRoot.visible && !state.checker && !state.wire && !state.asset?.grove ? assetRoot.children[0] : null;
  if (grp !== shown) { dropHeroes(); shown = grp; spots = grp && state.viewLod <= 1 ? listSpots(grp) : []; if (!root.parent) assetRoot.parent.add(root); }
  if (!spots.length || tick++ % 5) return;
  camera.getWorldPosition(P); M4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); const v = new THREE.Vector3(), near = []; for (const q of spots) { const d = q.at.distanceTo(P), px = (q.s * PX.value) / d; if (px < (heroes.has(q.key) ? 70 : 90)) continue; v.copy(q.at).applyMatrix4(M4); if (Math.abs(v.x) > 1.3 || Math.abs(v.y) > 1.3 || v.z > 1) continue; near.push([px, q]); } near.sort((a, b) => b[0] - a[0]); near.length = Math.min(near.length, closeFruit.max);
  const want = new Set(near.map((n) => n[1].key)); for (const [k, h] of heroes) if (!want.has(k)) { root.remove(h); h.traverse((o) => o.geometry?.dispose()); heroes.delete(k); }
  for (const [, q] of near) if (!heroes.has(q.key)) { const h = makeHero(q); heroes.set(q.key, h); root.add(h); break; } // one a turn
});
export { MeshB, addTop };
