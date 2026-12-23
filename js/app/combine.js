// One draw per tree away from the camera (v35): bark, leaves and fruit as a single mesh with a single material. The material
// holds both pictures and each vertex says which it uses (bage: 0…1 = bark and its age, −1 = leaf card, −2 = plain colour).
import * as THREE from 'three';
import { windify, FOL_FRAG } from './shading.js';

const PICK = ` // the flag is the same all over a triangle, so plain lookups inside the branches keep correct mip levels
  vec4 sampledDiffuseColor = vec4(1.0);
  if (vBage > -0.5) { sampledDiffuseColor.rgb = texture2D(uBarkMap, vMapUv).rgb; if (vBage > 0.03) sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, textureLod(uBarkMap, vMapUv, 7.5).rgb * vec3(1.02, 1.06, 0.96), 0.72 * vBage); }
  else if (vBage > -1.5) sampledDiffuseColor = texture2D(map, vMapUv);
  diffuseColor *= sampledDiffuseColor;`;
function patch(m, bark, depth) { // on top of windify
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey, U = { get value() { return bark.map; } };
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r); sh.uniforms.uBarkMap = U; const D = 'uniform float uBody;'; // each vertex moves as what it is: wood or leaf card
    sh.vertexShader = 'attribute float bage;\nvarying float vBage;\nfloat bodyK;\n' + sh.vertexShader.replace(D, '/*D*/').replace(/\buBody\b/g, 'bodyK').replace('/*D*/', D).replace('void main() {', 'void main() {\n  bodyK = bage < -0.5 && bage > -1.5 ? 3.0 : 2.0; vBage = bage;');
    sh.fragmentShader = 'varying float vBage;\nuniform sampler2D uBarkMap;\n' + sh.fragmentShader.replace('#include <map_fragment>', PICK); if (!depth) sh.fragmentShader = sh.fragmentShader.replace(FOL_FRAG, `if (vBage < -0.5 && vBage > -1.5) {\n${FOL_FRAG}\n}`);
  };
  m.customProgramCacheKey = () => key.call(m) + '-combo' + (depth ? 'D' : ''); return m;
}
export function comboMaterial(bark, leaf) {
  const c = leaf.userData.combo; if (c && c.bark === bark && c.m.map === leaf.map) return c.m; c?.m.dispose(); c?.m.userData.depthMat?.dispose();
  const m = new THREE.MeshStandardMaterial({ map: leaf.map, vertexColors: true, alphaTest: leaf.alphaTest, side: THREE.DoubleSide, roughness: 0.84 }); m.name = 'tree_far'; m.defines = { ...m.defines, WIND_FAR: '' };
  for (const k of ['windAmp', 'windBody', 'windPivot']) m.userData[k] = leaf.userData[k]; windify(m, 1, false, true); const d = m.userData.depthMat; patch(m, bark, false); if (d) patch(d, bark, true);
  leaf.userData.combo = { m, bark }; leaf.addEventListener('dispose', () => { m.dispose(); d?.dispose(); }); return m;
}
/** plain-array geometries → one. kind(part index) fills `bage` where a part has none */
export function joinGeoms(list) {
  const n = list.reduce((s, q) => s + q.g.position.length / 3, 0), I = list.reduce((s, q) => s + q.g.index.length, 0), pivots = list.some((q) => q.g.extra?.pivA), out = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), uv: new Float32Array(n * 2), color: new Float32Array(n * 3), wind: new Float32Array(n * 4), index: new Uint32Array(I), extra: { bage: [new Float32Array(n), 1] } };
  if (pivots) { for (const k of ['pivA', 'pivB']) out.extra[k] = [new Float32Array(n * 4), 4]; } let v = 0, t = 0;
  for (const { g, kind } of list) {
    const m = g.position.length / 3; out.position.set(g.position, v * 3); out.normal.set(g.normal, v * 3); if (g.uv) out.uv.set(g.uv, v * 2); if (g.color) out.color.set(g.color, v * 3); else out.color.fill(1, v * 3, (v + m) * 3); if (g.wind) out.wind.set(g.wind, v * 4);
    if (kind === 0 && g.extra?.bage) out.extra.bage[0].set(g.extra.bage[0], v); else out.extra.bage[0].fill(kind, v, v + m);
    if (pivots) for (const k of ['pivA', 'pivB']) { if (g.extra?.[k]) out.extra[k][0].set(g.extra[k][0], v * 4); else for (let i = 0; i < m; i++) out.extra[k][0][(v + i) * 4 + 3] = 1; }
    for (let i = 0; i < g.index.length; i++) out.index[t++] = g.index[i] + v; v += m;
  }
  return out;
}
/** A detail level's parts with bark + leaves (+ fruit) joined, or the same list if they cannot be */
export function combineParts(parts) {
  const bark = parts.find((p) => p.name === 'bark'), leaf = parts.find((p) => p.name === 'leaves'), M = bark?.materials, L = leaf?.materials;
  if (!bark || !leaf || leaf.geom.strandOf || Array.isArray(M) || !M?.userData?.pom || L?.name !== 'leaf' || (bark.geom.colorSize || 3) !== 3) return parts;
  const fruit = parts.filter((p) => p.name === 'fruit'), used = new Set([bark, leaf, ...fruit]);
  return [{ name: 'tree', role: 'cards', uvMode: 'none', geom: joinGeoms([{ g: bark.geom, kind: 0 }, { g: leaf.geom, kind: -1 }, ...fruit.map((p) => ({ g: p.geom, kind: -2 }))]), materials: comboMaterial(M, L) }, ...parts.filter((p) => !used.has(p))];
}
