// The flowers' material (v44): one painted atlas per species (core/flowertex.js) — colour, normal, and a third map that packs
// shade, roughness and light-through — over the vertex colours. A small set at once, the full one from the worker.
import * as THREE from 'three';
import { windify, glowify, texFrom } from './shading.js';
import { assetRoot } from './viewport.js';
import { state } from './state.js';
import { sheets } from './leafclose.js';
import { setFromArrays } from '../textures.js';
import { flowerArrays, flowerSpec } from '../core/flowertex.js';

const cache = new Map(), MAX = 6, maps = (m) => [m.map, m.normalMap, m.roughnessMap];
const inUse = (m) => { let hit = false; assetRoot.traverse((o) => { if (o.material === m) hit = true; }); return hit || state.asset?.lods.some((L) => L.some((p) => p.materials === m)); };
const canvas = (A) => { const c = document.createElement('canvas'); c.width = A.W; c.height = A.H; c.getContext('2d').putImageData(new ImageData(A.orm, A.W, A.H), 0, 0); return c; };
function put(m, A) { const F = setFromArrays(A), t = (c) => { const x = new THREE.CanvasTexture(c); return x; }; F.orm = canvas(A); m.map = texFrom(F.albedo); m.map.anisotropy = 2; m.normalMap = t(F.normal); m.roughnessMap = m.aoMap = t(F.orm); m.userData.sheet.maps = F; }
/** Light that comes through: read from the third map, so veins, stems and flower centres hold it back. */
export const THROUGH = 'texture2D(roughnessMap, vRoughnessMapUv).b';
// the packed map is read once for all three uses, and the relief only where a pixel is small enough to show it
const cheaper = (f) => f.replace('#include <aomap_fragment>', THREE.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r', 'texelRoughness.r'))
  .replace('#include <normal_fragment_begin>', 'float faceDirection = gl_FrontFacing ? 1.0 : -1.0; vec3 normal = normalize(vNormal) * faceDirection; vec3 nonPerturbedNormal = normal;')
  .replace('#include <normal_fragment_maps>', `{ vec2 nX = dFdx(vNormalMapUv), nY = dFdy(vNormalMapUv); float nS = max(dot(nX, nX), dot(nY, nY)) * ${(1024 * 1024).toFixed(1)}; if (nS < 64.0) { vec3 mapN = textureGrad(normalMap, vNormalMapUv, nX, nY).xyz * 2.0 - 1.0; mat3 tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv); tbn[0] *= faceDirection; tbn[1] *= faceDirection; mapN.xy *= normalScale * (1.0 - smoothstep(16.0, 64.0, nS)); normal = normalize(tbn * mapN); } }`);
export function flowerMaterial(P, amp = 0.4) {
  const spec = flowerSpec(P), key = JSON.stringify([spec, amp]); let m = cache.get(key); if (m) { cache.delete(key); cache.set(key, m); return m; }
  m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, metalness: 0 }); m.aoMapIntensity = 0.8; m.name = 'flower'; m.userData.sheet = { spec }; put(m, flowerArrays(spec, 128)); windify(m, amp, false, true); glowify(m, { value: 1 });
  const prev = m.onBeforeCompile, ck = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); sh.fragmentShader = cheaper(sh.fragmentShader).replace('float thin = 1.0;', 'float thin = texelRoughness.b;'); }; m.customProgramCacheKey = () => ck.call(m) + '-flower';
  m.userData.sheet.ready = sheets('flower', [spec, 1024]).then((A) => { if (m.userData.gone) return; const old = maps(m); put(m, A); if (m.userData.far) { m.userData.far.map = m.map; } old.forEach((t) => t.dispose()); }).catch((e) => console.warn('flower skin', e));
  cache.set(key, m); if (cache.size > MAX) for (const [k, x] of cache) { if (cache.size <= MAX) break; if (inUse(x)) continue; cache.delete(k); x.userData.gone = true; maps(x).forEach((t) => t?.dispose()); x.dispose(); }
  return m;
}
