// The mushrooms' material (v41): one painted atlas per species (core/fungitex.js) with parallax, a wet or waxy coat, and sunlight
// that comes through thin edges. A small picture at once, the full one from the worker.
import * as THREE from 'three';
import { windify, parallaxify, texFrom, glowify } from './shading.js';
import { assetRoot } from './viewport.js';
import { state } from './state.js';
import { sheets } from './leafclose.js';
import { glaze } from './produce.js';
import { setFromArrays } from '../textures.js';
import { fungusArrays, fungusSpec, FUNGUS_DEPTH } from '../core/fungitex.js';

const cache = new Map(), MAX = 8;
const maps = (m) => [m.map, m.normalMap, m.userData.pom.uPomHeight.value];
const inUse = (m) => { let hit = false; assetRoot.traverse((o) => { if (o.material === m) hit = true; }); return hit || state.asset?.lods.some((L) => L.some((p) => p.materials === m)); };
export function fungusMaterial(P) {
  const spec = fungusSpec(P), coat = P.coat ?? 0.15, key = JSON.stringify([spec, coat]); let m = cache.get(key); if (m) { cache.delete(key); cache.set(key, m); return m; }
  const bm = setFromArrays(fungusArrays(spec, 128)), tex = (c) => { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t; };
  m = windify(new THREE.MeshStandardMaterial({ map: texFrom(bm.albedo), normalMap: tex(bm.normal), vertexColors: true, side: THREE.DoubleSide, roughness: P.rough ?? 0.62 }), 1, false, true); m.name = 'fungus';
  parallaxify(m, tex(bm.height), { scale: FUNGUS_DEPTH, shadow: 0.3 }); m.userData.pom.uPomVary.value = 0; m.userData.pom.maps = bm; glaze(m, coat, '1.25', '0.72'); glowify(m, { value: 1 });
  const prev = m.onBeforeCompile, ck = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); sh.vertexShader = 'attribute float thin;\nvarying float vThin;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vThin = thin;'); sh.fragmentShader = 'varying float vThin;\n' + sh.fragmentShader.replace('float thin = 1.0;', 'float thin = vThin * 1.3;'); }; // light through the flesh where it is thin
  m.customProgramCacheKey = () => ck.call(m) + '-fungus';
  m.userData.pom.ready = sheets('fungus', [spec, 1024]).then((A) => { if (m.userData.gone) return; const F = setFromArrays(A), old = maps(m); m.map = texFrom(F.albedo); m.normalMap = tex(F.normal); m.userData.pom.uPomHeight.value = tex(F.height); m.userData.pom.uPomTexSize.value = F.W; m.userData.pom.maps = F; m.needsUpdate = true; if (m.userData.far) { m.userData.far.map = m.map; m.userData.far.needsUpdate = true; } old.forEach((t) => t.dispose()); }).catch(() => {});
  cache.set(key, m); if (cache.size > MAX) for (const [k, x] of cache) { if (cache.size <= MAX) break; if (inUse(x)) continue; cache.delete(k); x.userData.gone = true; maps(x).forEach((t) => t?.dispose()); x.dispose(); }
  return m;
}
