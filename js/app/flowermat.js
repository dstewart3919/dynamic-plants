// The flowers' material (v44): one painted atlas per species (core/flowertex.js) — colour, normal, and a third map that packs
// shade, roughness and light-through — over the vertex colours. A small set at once, the full one from the worker.
import * as THREE from 'three';
import { windify, glowify, texFrom } from './shading.js';
import { assetRoot } from './viewport.js';
import { state } from './state.js';
import { sheets } from './leafclose.js';
import { setFromArrays } from '../textures.js';
import { flowerArrays, flowerSpec } from '../core/flowertex.js';
import { leafSkinArrays, leafSkinSpec } from '../core/leafskin.js';

const cache = new Map(), MAX = 6, maps = (m) => [m.map, m.normalMap, m.roughnessMap];
const inUse = (m) => { let hit = false; assetRoot.traverse((o) => { if (o.material === m) hit = true; }); return hit || state.asset?.lods.some((L) => L.some((p) => p.materials === m)); };
const canvas = (A) => { const c = document.createElement('canvas'); c.width = A.W; c.height = A.H; c.getContext('2d').putImageData(new ImageData(A.orm, A.W, A.H), 0, 0); return c; };
function put(m, A) { const F = setFromArrays(A), t = (c) => { const x = new THREE.CanvasTexture(c); return x; }; F.orm = canvas(A); m.map = texFrom(F.albedo); m.map.anisotropy = 2; m.normalMap = t(F.normal); m.roughnessMap = m.aoMap = t(F.orm); m.userData.sheet.maps = F; }
/** Light that comes through: read from the third map, so veins, stems and flower centres hold it back. */
export const THROUGH = 'texture2D(roughnessMap, vRoughnessMapUv).b';
// the packed map is read once for all three uses; it and the relief only where a pixel is small enough to show them (v46: up to 5 picture points wide)
const cheaper = (f) => f.replace('#include <aomap_fragment>', THREE.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r', 'texelRoughness.r'))
  .replace('#include <roughnessmap_fragment>', `vec2 nX = dFdx(vNormalMapUv), nY = dFdy(vNormalMapUv); float nS = max(dot(nX, nX), dot(nY, nY)) * ${(1024 * 1024).toFixed(1)}, nK = 1.0 - smoothstep(9.0, 25.0, nS);
  vec4 texelRoughness = PLAIN; if (nK > 0.0) texelRoughness = mix(texelRoughness, textureGrad(roughnessMap, vRoughnessMapUv, nX, nY), nK); float roughnessFactor = roughness * texelRoughness.g;`)
  .replace('#include <normal_fragment_begin>', 'float faceDirection = gl_FrontFacing ? 1.0 : -1.0; vec3 normal = normalize(vNormal) * faceDirection; vec3 nonPerturbedNormal = normal;')
  .replace('#include <normal_fragment_maps>', `if (nK > 0.0) { vec3 mapN = textureGrad(normalMap, vNormalMapUv, nX, nY).xyz * 2.0 - 1.0; mat3 tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv); tbn[0] *= faceDirection; tbn[1] *= faceDirection; mapN.xy *= normalScale * nK; normal = normalize(tbn * mapN); }`);
export const flowerMaterial = (P, amp = 0.4) => sheetMaterial('flower', flowerSpec(P), flowerArrays, amp);
/** Leaves that are real geometry (v45): the same material over a leaf sheet (core/leafskin.js). */
export const leafMaterial = (leaf, P) => sheetMaterial('leaves', leafSkinSpec(leaf, P), leafSkinArrays, 1);
function sheetMaterial(job, spec, paint, amp) {
  const key = JSON.stringify([job, spec, amp]); let m = cache.get(key); if (m) { cache.delete(key); cache.set(key, m); return m; }
  m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, metalness: 0 }); m.aoMapIntensity = 0.8; m.name = job; m.userData.sheet = { spec }; put(m, paint(spec, 128)); windify(m, amp, false, true); glowify(m, { value: 1 });
  const prev = m.onBeforeCompile, ck = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); sh.fragmentShader = cheaper(sh.fragmentShader).replace('PLAIN', job === 'flower' ? 'vec4(0.93, 0.58, 0.85, 1.0)' : 'vec4(0.96, 0.59, 0.85, 1.0)').replace('float thin = 1.0;', 'float thin = texelRoughness.b;'); }; m.customProgramCacheKey = () => ck.call(m) + '-flower';
  m.userData.sheet.ready = sheets(job, [spec, 1024]).then((A) => { if (m.userData.gone) return; const old = maps(m); put(m, A); if (m.userData.far) { m.userData.far.map = m.map; } old.forEach((t) => t.dispose()); }).catch((e) => console.warn('skin', e));
  cache.set(key, m); if (cache.size > MAX) for (const [k, x] of cache) { if (cache.size <= MAX) break; if (inUse(x)) continue; cache.delete(k); x.userData.gone = true; maps(x).forEach((t) => t?.dispose()); x.dispose(); }
  return m;
}
