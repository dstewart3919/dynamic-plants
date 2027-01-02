// Showing the current asset in the viewport (+ stats, LOD buttons) and building its LOD chain.
import * as THREE from 'three';
import { $, el } from './dom.js';
import { state } from './state.js';
import { assetRoot, camera, controls, sun, frameHooks, groundDisc, shadowsNow, shadowPace, placeSun } from './viewport.js';
import { texFrom, windU, farMaterial } from './shading.js';
import { toGeometry, triCount, vertCount, trisOf, nearFirst } from './geometry.js';
import { closeOpt } from './leafclose.js';
import { spriteOpt, bakeSprite, spriteKey } from './bake.js';
import { checkerCanvas } from '../textures.js';
import { showWeather } from './weather.js';
import { makeForest, shadowOnly } from './forest.js';

export const showHooks = []; // called before another asset is shown (the destructible tree lets go)
export const viewInfo = { forest: null }, lightShadows = { on: true };
const checkerTex = texFrom(checkerCanvas(), true);
const checkerMat = new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.8 });

// make `a` the current asset and show its LOD0
export function setAsset(a) { state.asset = a; state.viewLod = 0; showAsset(); }
export function showAsset({ frame = false } = {}) {
  for (const f of showHooks) f();
  shadowsNow();
  for (const c of [...assetRoot.children]) { assetRoot.remove(c); c.traverse((o) => o.geometry?.dispose()); }
  const a = state.asset; showWeather(a && !a.grove && !spriteOpt.view ? a : null); if (!a) return;
  state.viewLod = Math.min(state.viewLod, a.lods.length - 1);
  if (spriteOpt.view && (!a.sprite || a.sprite.key !== spriteKey(a))) a.sprite = bakeSprite(a);
  const auto = state.autoLod && a.lodsBuilt && !spriteOpt.view;
  const groups = auto ? a.lods.map((_, i) => i) : [state.viewLod];
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  lodView.groups = []; viewInfo.forest = null;
  const light = lightShadows.on && a.shadowParts && !state.checker && !spriteOpt.view && !state.wire; // v24: the full tree is not drawn twice just for its shadow
  for (const li of groups) {
  const grp = new THREE.Group(); grp.name = `LOD${li}`; grp.userData.keep = KEEP_ALL.clone(); grp.visible = !auto || li === state.viewLod; assetRoot.add(grp); lodView.groups.push(grp);
  const parts = spriteOpt.view ? a.sprite.parts : a.lods[li];
  for (const part of parts) {
    const mat = state.checker ? checkerMat : li >= 2 && !spriteOpt.view ? farMaterial(part.materials) : part.materials;
    let mesh;
    if (part.instances) {
      const n = part.instances.count; if (!n) continue;
      mesh = new THREE.InstancedMesh(toGeometry(part.geom), mat, n);
      for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, m4.fromArray(part.instances.matrices, i * 16)); mesh.setColorAt(i, col.fromArray(part.instances.colors, i * 3)); }
      mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
    } else mesh = new THREE.Mesh(toGeometry(part.geom), mat);
    if (!state.checker && !Array.isArray(mat) && mat.userData?.depthMat) mesh.customDepthMaterial = mat.userData.depthMat;
    mesh.castShadow = !part.noShadow && !(light && li < 2); mesh.receiveShadow = true; mesh.name = part.name;
    mesh.onBeforeRender = keepFor(grp); if (li === 0 && part.instances && part.geom.grids?.length && !state.checker && !state.wire && mat.userData?.windAmp && (!mat.map || mat.userData.sheet)) mesh.userData.plain = part.geom; if (part.geom.items) mesh.userData.hang = part; if (part.role === 'hair') mesh.userData.hair = true;
    grp.add(mesh); if (li < 2 && part.role === 'cards' && !part.instances && part.geom.index?.length > 1500 && !state.wire) setTimeout(() => { if (mesh.parent && grp.parent && state.asset === a) nearFirst(mesh, part.geom); }, 350); // v41, once the sliders are still
  }
  if (light && li < 2) for (const part of a.shadowParts()) { const m = shadowOnly(new THREE.Mesh(toGeometry(part.geom), part.materials)); m.customDepthMaterial = [].concat(part.materials)[0]?.userData?.depthMat; m.name = `shadow_${part.name}`; grp.add(m); }
  }
  if (a.grove && !spriteOpt.view) { // v18 grove preview, v24 forest: every other tree at its own detail level, off-screen ones skipped
    for (const v of a.grove.variants) ensureLods(v);
    const F = makeForest(a.grove, LOD_SCREEN, keepFor({ userData: { keep: KEEP_ALL } })); viewInfo.forest = F; assetRoot.add(F.root);
  }
  if (a.ground && !spriteOpt.view) { // ground plane (grass): same at every LOD; lifted 3 mm above the shadow catcher
    const g = new THREE.Mesh(toGeometry(a.ground.geom), state.checker ? checkerMat : a.ground.materials);
    g.position.y = 0.003; g.receiveShadow = true; g.renderOrder = 1; g.name = 'ground'; g.onBeforeRender = keepFor({ userData: { keep: KEEP_ALL } }); assetRoot.add(g);
  }
  shadowPace.every = viewInfo.forest ? 3 : 2;
  applyWire();
  if (frame || state.autoFrameKind !== a.kind) { frameAsset(); state.autoFrameKind = a.kind; }
  updateStats();
  refreshLodButtons();
}
// ---- v43 plants beside the camera: a cheap look, six times a second, at which ones are within reach; only then is the close-up level fetched
let nearPlane = 0.02, farPlane = 500; const REACH = 0.34; let macro = null, macroOn = false, nearBy = [], lookIn = 0; const spotM = new THREE.Matrix4(), pNear = new THREE.Vector3();
function nearest(c) {
  const a = state.asset, b = a?.bounds, L = [], o = 0.5; if (!closeOpt.on || !b || spriteOpt.view || c.x < b.min[0] - o || c.x > b.max[0] + o || c.y > b.max[1] + o || c.z < b.min[2] - o || c.z > b.max[2] + o) return L;
  for (const grp of lodView.groups) if (grp.visible) for (const m of grp.children) {
    const g = m.userData.plain; if (!g) continue; const P = g.position, skip = Math.max(1, Math.floor(P.length / 270)) * 3; if (!g.wide) { let q = 0; for (let i = 0; i < P.length; i += 3) q = Math.max(q, P[i] * P[i] + P[i + 2] * P[i + 2]); g.wide = Math.sqrt(q); }
    for (let i = 0; i < m.count; i++) {
      const held = macro?.probe?.slots.get(`${m.uuid}:${i}`); if (held) spotM.copy(held.m); else m.getMatrixAt(i, spotM); const e = spotM.elements, k = Math.hypot(e[0], e[1], e[2]); if (!k || Math.hypot(c.x - e[12], c.z - e[14]) > g.wide * k + REACH || c.y > e[13] + g.height * k + REACH) continue;
      let d = 9; for (let v = 0; v < P.length; v += skip) d = Math.min(d, pNear.fromArray(P, v).applyMatrix4(spotM).distanceToSquared(c)); d = Math.sqrt(d); if (d < REACH) L.push({ mesh: m, i, d });
    }
  }
  return L.sort((x, y) => x.d - y.d);
}
frameHooks.push((dt) => {
  if ((lookIn -= dt) < 0) { lookIn = 0.16; nearBy = nearest(camera.position); if (nearBy.length && !macro) { macro = {}; import('./macro.js').then((m) => { macro = m; }).catch(() => { macro = null; }); } }
  if (macro?.macroFrame && (nearBy.length || macroOn)) macroOn = macro.macroFrame(dt, nearBy);
  if (!window.__superzoom || controls.enabled) { const d = Math.min(camera.position.distanceTo(controls.target), macroOn ? macro.depth() : 9), n = Math.max(0.0003, Math.min(nearPlane, d * 0.3)); const f = Math.max(farPlane, camera.position.distanceTo(controls.target) * 3); if (Math.abs(n / camera.near - 1) > 0.15 || Math.abs(f / camera.far - 1) > 0.3) { camera.near = n; camera.far = f; camera.updateProjectionMatrix(); } } // nothing right in front of you is cut away, nor what you zoom out from
});
// ---- auto LOD by distance with a dithered cross-fade (v17) ----
// The shown LOD follows the asset's height on screen (LOD0 > 55 %, LOD1 > 28 %, LOD2 > 12 %, then the last LOD); a
// switch fades over 0.35 s by screen-door dithering (both LODs drawn, complementary dither ranges), as an engine's
// LOD group with cross-fade would. Thresholds are exported in manifest.json (lodScreenHeights).
export const LOD_SCREEN = [0.7, 0.34, 0.14]; // v23: step down sooner
const KEEP_ALL = new THREE.Vector2(0, 2), lodView = { groups: [], from: -1, t: 1 };
const keepFor = (grp) => (r, s, c, g, mat) => { windU.uLodKeep.value.copy(grp.userData.keep); for (const m of [].concat(mat)) if (m) m.uniformsNeedUpdate = true; };
frameHooks.push((dt) => { if (viewInfo.forest) { camera.updateMatrixWorld(); viewInfo.forest.update(camera, dt); } });
frameHooks.push((dt) => {
  const a = state.asset; if (!state.autoLod || !a?.lodsBuilt || lodView.groups.length < 2) return;
  const b = a.bounds ? new THREE.Box3(new THREE.Vector3(...a.bounds.min), new THREE.Vector3(...a.bounds.max)) : new THREE.Box3().setFromObject(assetRoot);
  const c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() / 2;
  const h = (2 * r / Math.max(0.01, camera.position.distanceTo(c))) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  let want = LOD_SCREEN.findIndex((s) => h > s); if (want < 0) want = 3; want = Math.min(want, lodView.groups.length - 1);
  if (want !== state.viewLod && lodView.t >= 1) { lodView.from = state.viewLod; state.viewLod = want; lodView.t = 0; updateStats(); refreshLodButtons(); }
  if (lodView.t < 1) lodView.t = Math.min(1, lodView.t + dt / 0.35);
  lodView.groups.forEach((g, i) => {
    if (i === state.viewLod) { g.visible = true; g.userData.keep.set(0, lodView.t < 1 ? lodView.t : 2); }
    else if (i === lodView.from && lodView.t < 1) { g.visible = true; g.userData.keep.set(lodView.t, 2); }
    else g.visible = false;
  });
});
export function applyWire() {
  const mats = new Set(); assetRoot.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => mats.add(m)); });
  for (const m of mats) { m.wireframe = state.wire; m.needsUpdate = true; }
}
export function frameAsset() {
  shadowsNow();
  const ab = spriteOpt.view ? null : state.asset?.bounds;
  const b = ab ? new THREE.Box3(new THREE.Vector3(...ab.min), new THREE.Vector3(...ab.max)) : new THREE.Box3().setFromObject(assetRoot); if (b.isEmpty()) return;
  if (state.asset?.grove && !spriteOpt.view) { const g = state.asset.grove, top = b.max.y, r0 = Math.max(Math.abs(b.min.x), Math.abs(b.max.x), Math.abs(b.min.z), Math.abs(b.max.z)); for (const it of g.items) { b.expandByPoint(new THREE.Vector3(it.x - r0 * it.s, 0, it.z - r0 * it.s)); b.expandByPoint(new THREE.Vector3(it.x + r0 * it.s, top * it.s, it.z + r0 * it.s)); } }
  const s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  const r = Math.max(s.x, s.y, s.z) * 0.5 || 1;
  controls.target.copy(c);
  const dir = new THREE.Vector3(0.75, 0.42, 1).normalize();
  camera.position.copy(c).addScaledVector(dir, (r / Math.sin((camera.fov * Math.PI) / 360)) * 1.05);
  camera.near = nearPlane = Math.max(r < 0.5 ? 0.002 : 0.01, Math.min(r / 100, 0.02)); camera.far = farPlane = r * 200; camera.updateProjectionMatrix();
  sun.shadow.camera.left = sun.shadow.camera.bottom = -r * 1.6; sun.shadow.camera.right = sun.shadow.camera.top = r * 1.6;
  placeSun(c, r);
  groundDisc.scale.setScalar(Math.max(1, r / 25));
  sun.target.position.copy(c); sun.target.updateMatrixWorld(); sun.shadow.camera.updateProjectionMatrix();
}
export function updateStats() {
  const a = state.asset; if (!a) { $('#stats').textContent = ''; return; }
  if (spriteOpt.view && a.sprite) { $('#stats').innerHTML = `${a.name} · <b>2D sprite</b> · ${a.sprite.parts.length} quad${a.sprite.parts.length > 1 ? 's' : ''} · sheet ${a.sprite.sheet.width}×${a.sprite.sheet.height}px`; return; }
  const parts = a.lods[state.viewLod];
  const t = parts.reduce((s, p) => s + triCount(p.geom), 0), v = parts.reduce((s, p) => s + vertCount(p.geom), 0);
  const inst = parts.some((p) => p.instances);
  const drawn = inst ? parts.reduce((s, p) => s + triCount(p.geom) * (p.instances?.count || 0), 0) : t;
  $('#stats').textContent = `${a.name} · LOD${state.viewLod} · ${inst ? `${parts.length} variants · ${t.toLocaleString()} tris total · ${drawn.toLocaleString()} drawn` : `${t.toLocaleString()} tris · ${v.toLocaleString()} verts`}${a.ground ? ` · ground plane ${triCount(a.ground.geom).toLocaleString()} tris` : ''}` + (a.optLog ? `\n${a.optLog}` : '') + (a.lodLog ? ` · ${a.lodLog}` : '');
  const lodInfo = $('#lodInfo');
  if (lodInfo) lodInfo.innerHTML = a.lods.map((L, i) => `LOD${i}: <b>${trisOf(L).toLocaleString()}</b> tris`).join(' · ');
}
export function refreshLodButtons() {
  const box = $('#lodBtns'); box.innerHTML = '';
  const a = state.asset; if (!a || !a.lodsBuilt) return;
  a.lods.forEach((_, i) => box.append(el('button', { class: i === state.viewLod ? 'on' : '', onclick: () => { state.viewLod = i; showAsset(); } }, `LOD${i}`)));
}

// LOD chain: a level is kept only if it saves ≥20% over the previous one (impostor / tuft-card levels always stay)
const MAX_LOD = 3;
export function ensureLods(a) {
  if (!a || a.lodsBuilt) return;
  a.lods = [a.lods[0]];
  let prev = trisOf(a.lods[0]);
  if (prev >= 300 && a.makeLod) {
    for (let i = 1; i <= MAX_LOD; i++) {
      const cand = a.makeLod(i), t = trisOf(cand);
      const imp = cand.some((p) => p.role === 'impostor');
      if (!imp && (t > prev * 0.8 || t < (a.minLodTris ?? 80))) break;
      a.lods.push(cand); prev = t;
    }
  }
  a.lodsBuilt = true;
  a.lodLog = a.lods.length > 1 ? `${a.lods.length} LODs` : 'single LOD (too light to need more)';
}
