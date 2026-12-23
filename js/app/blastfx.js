// What a blast looks like (v32): a flash, smoke, wood chips and torn leaves. Two instanced draws, every particle's path is
// worked out in the vertex shader from its own random numbers, and all of it removes itself after a few seconds.
import * as THREE from 'three';
import { scene, frameHooks } from './viewport.js';

const live = [], LIFE = 6, rnd = (n, z) => new THREE.InstancedBufferAttribute(new Float32Array(n * z).map(() => Math.random()), z);
const plane = new THREE.PlaneGeometry(1, 1);
const inst = (n) => { const g = new THREE.InstancedBufferGeometry(); g.index = plane.index; for (const k of ['position', 'uv']) g.setAttribute(k, plane.attributes[k]); g.instanceCount = n; g.setAttribute('aR', rnd(n, 4)); g.setAttribute('aQ', rnd(n, 4)); return g; };
const DIR = 'float th = aR.x * 6.2831853, y = mix(-0.25, 1.0, aR.y), rr = sqrt(max(0.0, 1.0 - y * y)); vec3 dir = vec3(cos(th) * rr, y, sin(th) * rr);';
const bitsMat = (U) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: U, vertexShader: `attribute vec4 aR, aQ; uniform float uT, uR, uBig, uGround; uniform vec3 uAt; varying float vK, vS; varying vec2 vU;
void main() { ${DIR} float leafy = step(0.6, aQ.x), sp = (3.0 + 5.0 * uBig) * (0.35 + 0.9 * aR.z), drag = mix(0.9, 2.6, leafy), g = mix(9.8, 1.6, leafy);
  float a = (1.0 - exp(-drag * uT)) / drag; vec3 p = uAt + dir * uR * 0.25 + dir * sp * a; p.y -= g * (leafy > 0.5 ? max(0.0, uT - a) / drag * 2.0 : 0.5 * uT * uT); float down = step(p.y, uGround); p.y = max(p.y, uGround + 0.004 * aQ.y);
  float t = down > 0.5 ? 1.0 : uT, s = (leafy > 0.5 ? 0.075 : 0.03 + 0.05 * aQ.y) * (1.0 - smoothstep(${(LIFE - 1).toFixed(1)}, ${LIFE.toFixed(1)}, uT)); vec3 q = position * vec3(leafy > 0.5 ? 0.6 : 0.28, 1.0, 1.0) * s; float c1 = cos(aQ.z * 6.28 + t * 9.0 * (aR.w - 0.5)), s1 = sin(aQ.z * 6.28 + t * 9.0 * (aR.w - 0.5)), tilt = down > 0.5 ? 1.5 : aQ.w * 6.28 + t * 7.0;
  q = vec3(q.x, q.y * cos(tilt), q.y * sin(tilt)); q = vec3(q.x * c1 - q.z * s1, q.y, q.x * s1 + q.z * c1); vK = leafy; vS = 0.6 + 0.5 * aQ.w; vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * vec4(p + q, 1.0); }`,
    fragmentShader: `uniform vec3 uWood, uLeaf; varying float vK, vS; varying vec2 vU; void main() { if (vK > 0.5 && abs(vU.x) > 1.0 - vU.y * vU.y) discard; gl_FragColor = vec4(mix(uWood, uLeaf, vK) * vS, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
const puffMat = (U) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: U, vertexShader: `attribute vec4 aR, aQ; uniform float uT, uR, uBig; uniform vec3 uAt; varying float vF, vA, vN; varying vec2 vU;
void main() { ${DIR} float flash = gl_InstanceID == 0 ? 1.0 : 0.0, life = 0.9 + 1.6 * aR.z + 0.8 * uBig, k = clamp(uT / life, 0.0, 1.0), out1 = 1.0 - exp(-uT * 7.0); vec3 p = uAt + (1.0 - flash) * (dir * uR * (0.15 + 0.85 * aR.w) * out1 + vec3(0.0, 0.55 * uT * (0.4 + aQ.x), 0.0)); p.y = max(p.y, uR * 0.2);
  float s = mix(uR * (0.35 + 0.8 * aQ.y) * (0.35 + 0.65 * out1 + 0.7 * k), uR * 3.2 * (0.4 + 0.6 * min(1.0, uT * 14.0)), flash); vF = flash; vN = aQ.z; vA = mix((1.0 - k) * (1.0 - k) * 0.62, max(0.0, 1.0 - uT * 6.0), flash);
  float r = aQ.w * 6.28 + uT * (aQ.x - 0.5); vec2 c = mat2(cos(r), sin(r), -sin(r), cos(r)) * position.xy * s; vU = uv * 2.0 - 1.0; vec4 v = viewMatrix * vec4(p, 1.0); v.xy += c; v.z += flash * uR; gl_Position = projectionMatrix * v; }`,
    fragmentShader: `uniform float uT; varying float vF, vA, vN; varying vec2 vU;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() { float d = length(vU), e = 1.0 - smoothstep(0.25, 1.0, d + 0.55 * (n(vU * 2.6 + vN * 40.0) * 0.65 + n(vU * 6.0 + vN * 90.0) * 0.35 - 0.5)); float a = e * vA; if (a < 0.004) discard;
  float hot = exp(-uT * 6.5); vec3 smoke = mix(vec3(0.2, 0.18, 0.16), vec3(0.42, 0.39, 0.35), vN), fire = mix(vec3(1.0, 0.32, 0.05), vec3(1.0, 0.85, 0.45), e); vec3 c = mix(mix(smoke, fire * 1.5, hot), vec3(1.0, 0.86, 0.6) * 1.6, vF); gl_FragColor = vec4(c * a, a * mix(1.0 - 0.7 * hot, 0.0, vF)); }` });
const fallMat = (U) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: U, vertexShader: `attribute vec4 aR, aQ; attribute vec3 aP; uniform float uT; uniform vec3 uV; varying float vS; varying vec2 vU;
void main() { float t = max(0.0, uT - 0.25 * aR.w), sink = 0.7 + 0.8 * aR.x, burst = 1.0 - exp(-3.0 * t); vec3 p = aP + vec3((aR.y - 0.5) * 1.6, 0.9 * aR.z, (aQ.x - 0.5) * 1.6) * burst + uV * burst; p.xz += vec2(sin(t * 2.3 + aQ.y * 6.3), cos(t * 1.9 + aQ.z * 6.3)) * 0.12 * burst; p.y -= sink * max(0.0, t - 0.3 * burst);
  float down = step(p.y, 0.012), ph = down > 0.5 ? aQ.w * 6.28 : t * (3.0 + 4.0 * aR.w) + aQ.w * 6.28, tilt = down > 0.5 ? 1.5 : sin(ph) * 1.2; p.y = max(p.y, 0.012 + 0.004 * aQ.y); float s = 0.085 * (0.6 + 0.7 * aQ.z) * smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(4.6, 5.8, uT)); vec3 q = position * vec3(0.55, 1.0, 1.0) * s; q = vec3(q.x, q.y * cos(tilt), q.y * sin(tilt)); float a = aQ.x * 6.28 + (down > 0.5 ? 0.0 : t * 2.0 * (aR.y - 0.5)); q = vec3(q.x * cos(a) - q.z * sin(a), q.y, q.x * sin(a) + q.z * cos(a)); vS = 0.65 + 0.7 * aR.y; vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * vec4(p + q, 1.0); }`,
    fragmentShader: `uniform vec3 uLeaf; varying float vS; varying vec2 vU; void main() { if (abs(vU.x) > 1.0 - vU.y * vU.y) discard; gl_FragColor = vec4(uLeaf * vS, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` });
const blastU = (at, R, big, wood, leaf) => ({ uT: { value: 0 }, uR: { value: R }, uAt: { value: at.clone() }, uBig: { value: big ? 1 : 0 }, uWood: { value: wood }, uLeaf: { value: leaf }, uGround: { value: 0.01 } });
export const warmFx = () => { const c = new THREE.Color(), U = blastU(new THREE.Vector3(), 1, false, c, c); return [bitsMat(U), puffMat(U), fallMat({ uT: { value: 0 }, uLeaf: { value: c }, uV: { value: new THREE.Vector3() } })]; }; // built ahead (warm.js)
/** at: world point; R: blast radius in metres; wood, leaf: colours for the bits */
export function blastFx(at, R, big, wood, leaf) {
  const U = blastU(at, R, big, wood, leaf), root = new THREE.Group(); root.name = 'blast';
  // chips and leaves: thrown out, slowed by the air, then lying on the ground
  const bits = new THREE.Mesh(inst(big ? 260 : 90), bitsMat(U));
  // flash (first particle), fire that turns to smoke and drifts up
  const puff = new THREE.Mesh(inst(big ? 34 : 16), puffMat(U));
  for (const m of [bits, puff]) { m.frustumCulled = false; root.add(m); } puff.renderOrder = 5; bits.name = 'blast_bits'; puff.name = 'blast_smoke'; scene.add(root); live.push({ root, U }); if (live.length > 10) end(live[0]);
}
/** leaves shaken loose at these points (flat xyz list): they flutter down and lie there a while */
export function leafFall(at, colour, v) {
  const n = at.length / 3; if (!n) return; const g = inst(n), U = { uT: { value: 0 }, uLeaf: { value: colour }, uV: { value: v.clone().setY(0).multiplyScalar(0.4) } }; g.setAttribute('aP', new THREE.InstancedBufferAttribute(new Float32Array(at), 3));
  const m = new THREE.Mesh(g, fallMat(U));
  const root = new THREE.Group(); root.name = 'leaf_fall'; m.frustumCulled = false; root.add(m); scene.add(root); live.push({ root, U }); if (live.length > 10) end(live[0]);
}
function end(b) { live.splice(live.indexOf(b), 1); scene.remove(b.root); for (const m of b.root.children) { m.geometry.dispose(); m.material.dispose(); } }
export const clearFx = () => { while (live.length) end(live[0]); };
frameHooks.push((dt) => { for (const b of [...live]) if ((b.U.uT.value += dt) > LIFE) end(b); });
