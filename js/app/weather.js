// Leaves drifting down, and drips from a wet crown (v31). Both are one instanced draw each; every particle's whole path is
// worked out in the vertex shader from its own random numbers and the clock, so the processor does nothing per frame.
import * as THREE from 'three';
import { scene, frameHooks, assetRoot } from './viewport.js';
import { windU, windify } from './shading.js';
import { leafAtlasCanvas } from '../textures.js';

export const weather = { fall: 0.6, wet: 0, drips: true };
const N = 220, ND = 160; let leaves = null, drops = null, key = '', cur = null;
const PATH = `
  float cyc = aR.y, tt = mod(uTime + aR.x * cyc, cyc), H = max(aS.y, 0.05), fallT = H / (0.55 + 0.35 * aR.z), k = clamp(tt / fallT, 0.0, 1.0), down = step(1.0, k);
  vec3 wd = normalize(vec3(uDir.x, 0.0, uDir.z) + 1e-5); float ph = aR.w * 6.2831853, sw = tt * (1.6 + aR.z);
  vec3 drift = wd * uWind * k * fallT * (0.35 + 0.4 * aR.w) + vec3(sin(sw + ph), 0.0, cos(sw * 0.8 + ph)) * 0.22 * (1.0 - down) * min(1.0, tt);
  vec3 P0 = aS.xyz + drift; P0.y = H * (1.0 - k) + 0.012 + 0.05 * (1.0 - down) * sin(sw * 2.0 + ph);
  float show = step(aId, uAmount) * smoothstep(0.0, 0.4, tt) * (1.0 - smoothstep(cyc - 1.0, cyc, tt));
  float a1 = ph + (1.0 - down) * sin(sw * 1.3) * 1.2, a2 = mix(1.1 * sin(sw * 1.9 + ph), 0.08 * sin(ph * 5.0), down), a3 = mix(0.9 * cos(sw * 1.4), 0.08 * cos(ph * 3.0), down);
  mat3 rY = mat3(cos(a1), 0.0, -sin(a1), 0.0, 1.0, 0.0, sin(a1), 0.0, cos(a1)), rX = mat3(1.0, 0.0, 0.0, 0.0, cos(a2), sin(a2), 0.0, -sin(a2), cos(a2)), rZ = mat3(cos(a3), sin(a3), 0.0, -sin(a3), cos(a3), 0.0, 0.0, 0.0, 1.0), RR = rY * rX * rZ;`;
export const dripMaterial = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: windU.uTime, uWet: windU.uWet }, vertexShader: `attribute vec4 aS; uniform float uTime, uWet; varying float vA; varying vec2 vU; void main() { float hang = 1.0 + 4.0 * fract(aS.w * 7.7), T = sqrt(2.0 * max(aS.y, 0.02) / 9.81), t = mod(uTime + aS.w * 40.0, hang + T), f = max(0.0, t - hang), y = aS.y - 4.905 * f * f; vec4 c = viewMatrix * vec4(aS.x, y, aS.z, 1.0); float L = 0.012 + min(0.16, 9.81 * f * 0.016); vU = uv; vA = uWet * step(fract(aS.w * 13.3), uWet) * (f > 0.0 ? 0.55 : 0.8 * smoothstep(0.0, hang, t)); c.x += position.x * (f > 0.0 ? 0.005 : 0.009); c.y += position.y * L; gl_Position = projectionMatrix * c; }`, fragmentShader: 'varying float vA; varying vec2 vU; void main() { vec2 q = abs(vU * 2.0 - 1.0); float a = vA * (1.0 - q.x) * (1.0 - q.y * q.y); if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.78, 0.88, 1.0), a); }' });
function build(a) {
  const L = a.leaves0, p = a.info?.params || {}; if (!L?.position?.length) return; const pts = [], n = L.position.length / 12; for (let i = 0; i < N; i++) { const c = Math.floor(Math.random() * n) * 12; pts.push(L.position[c + 6], L.position[c + 7], L.position[c + 8]); }
  // fallen leaves: one bent leaf, its picture from the tree's own leaf style
  const style = ['needle', 'palm'].includes(p.leafStyle) ? null : ['maple', 'willow'].includes(p.leafStyle) ? p.leafStyle : 'proc';
  if (style) {
    const shape = p.leafStyle === 'maple' ? 'maple' : null, tex = new THREE.CanvasTexture(leafAtlasCanvas('proc', p.leafHue ?? 100, 5, 330, { leafShape: shape ? { m: 3, n1: 1.6, n2: 2.4, n3: 2.4, tip: 0.5, form: 'maple', aspect: 1.1, lobeDepth: 0.75, margin: 'entire', base: 0, veins: 0.6 } : p.leafStyle === 'willow' ? { m: 2, n1: 3, n2: 2, n3: 2, aspect: 0.18, tip: 0.9, base: 0, margin: 'entire', veins: 0.3 } : p.leafShape || undefined, hueOffsets: p.leafHues || (p.leafHue < 60 ? [0, 16, -18, 30] : [0, -24, 10, -40]) })); tex.colorSpace = THREE.SRGBColorSpace;
    const g = new THREE.PlaneGeometry(1, 1, 2, 1); g.rotateX(-Math.PI / 2); const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, 0.2 * Math.abs(q.getX(i)));
    const m = windify(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 }), 1), prev = m.onBeforeCompile, ck = m.customProgramCacheKey, U = { uAmount: { value: 0 } }; m.name = 'falling_leaves'; m.userData.U = U;
    m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); Object.assign(sh.uniforms, U); sh.vertexShader = 'attribute vec4 aS;\nattribute vec4 aR;\nattribute vec3 aC;\nattribute float aId;\nuniform float uAmount;\n' + sh.vertexShader.replace('#include <beginnormal_vertex>', PATH + '\n#include <beginnormal_vertex>\n  objectNormal = RR * objectNormal;').replace('#include <uv_vertex>', '#include <uv_vertex>\n  vMapUv = aC.xy + vMapUv * 0.5;').replace(/#include <begin_vertex>[\s\S]*?#include <morphtarget_vertex>/, '#include <begin_vertex>\n  vLodF = vec2(0.0); transformed = P0 + RR * (position * aC.z * show);\n#include <morphtarget_vertex>'); };
    m.customProgramCacheKey = () => ck.call(m) + '-fall'; const ig = new THREE.InstancedBufferGeometry().copy(g); ig.instanceCount = N; const S = new Float32Array(N * 4), R = new Float32Array(N * 4), C = new Float32Array(N * 3), I = new Float32Array(N), size = (p.leafStyle === 'willow' ? 0.12 : 0.13) * Math.min(1, 0.25 + 0.75 * (a.height || 5) / 5);
    for (let i = 0; i < N; i++) { S.set([pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], 0], i * 4); const h = Math.max(0.05, pts[i * 3 + 1]); R.set([Math.random(), h / 0.6 + 5 + Math.random() * 14, Math.random(), Math.random()], i * 4); const v = i % 4; C.set([(v % 2) * 0.5, Math.floor(v / 2) * 0.5, size * (0.75 + Math.random() * 0.6)], i * 3); I[i] = (i + 0.5) / N; }
    for (const [k, A, z] of [['aS', S, 4], ['aR', R, 4], ['aC', C, 3], ['aId', I, 1]]) ig.setAttribute(k, new THREE.InstancedBufferAttribute(A, z)); leaves = new THREE.Mesh(ig, m); leaves.frustumCulled = false; leaves.receiveShadow = true; leaves.name = 'falling_leaves'; scene.add(leaves);
  }
  { // drips: short streaks from the undersides, faster and faster
    const g = new THREE.PlaneGeometry(1, 1), ig = new THREE.InstancedBufferGeometry().copy(g); ig.instanceCount = ND; const S = new Float32Array(ND * 4); for (let i = 0; i < ND; i++) S.set([pts[(i % N) * 3] + (Math.random() - 0.5) * 0.2, pts[(i % N) * 3 + 1], pts[(i % N) * 3 + 2] + (Math.random() - 0.5) * 0.2, Math.random()], i * 4); ig.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 4));
    const m = dripMaterial();
    drops = new THREE.Mesh(ig, m); drops.frustumCulled = false; drops.name = 'drips'; scene.add(drops); }
}
const clear = () => { for (const m of [leaves, drops]) if (m) { scene.remove(m); m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); } leaves = drops = null; };
export function showWeather(a) { // called when an asset is shown
  const k = a && ['tree', 'bush'].includes(a.kind) && a.leaves0 ? a : null; if (k === cur) return; cur = k; clear(); key = ''; }
frameHooks.push(() => {
  windU.uWet.value += (weather.wet - windU.uWet.value) * 0.08; if (Math.abs(weather.wet - windU.uWet.value) < 0.004) windU.uWet.value = weather.wet; if (!cur) return;
  const p = cur.info?.params || {}, t = cur.info?.season, amount = (p.growth < 0.45 ? 0 : 1) * weather.fall * (t === 'autumn' || (p.leafHue ?? 100) < 60 ? 1 : t === 'winter' ? 0 : 0.07) * (0.7 + 0.3 * Math.min(2, windU.uWind.value)) + (weather.fall > 0 && t !== 'winter' ? 0.75 * Math.max(0, windU.uWind.value - 1.7) : 0), need = amount > 0.004 || (weather.wet > 0 && weather.drips);
  if (need && !key) { key = 'on'; build(cur); } const vis = assetRoot.visible; if (leaves) { leaves.visible = vis && amount > 0.004; leaves.material.userData.U.uAmount.value = Math.min(1, amount); leaves.geometry.instanceCount = Math.max(1, Math.ceil(N * Math.min(1, amount))); } if (drops) drops.visible = vis && weather.drips && windU.uWet.value > 0.02;
});
