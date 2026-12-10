// Showing the current asset in the viewport (+ stats, LOD buttons) and building its LOD chain.
import * as THREE from 'three';
import { $, el } from './dom.js';
import { state } from './state.js';
import { assetRoot, camera, controls, sun } from './viewport.js';
import { texFrom } from './shading.js';
import { toGeometry, triCount, vertCount, trisOf } from './geometry.js';
import { spriteOpt, bakeSprite, spriteKey } from './bake.js';
import { checkerCanvas } from '../textures.js';

const checkerTex = texFrom(checkerCanvas(), true);
const checkerMat = new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.8 });

// make `a` the current asset and show its LOD0
export function setAsset(a) { state.asset = a; state.viewLod = 0; showAsset(); }
export function showAsset({ frame = false } = {}) {
  for (const c of [...assetRoot.children]) { assetRoot.remove(c); c.geometry?.dispose(); }
  const a = state.asset; if (!a) return;
  state.viewLod = Math.min(state.viewLod, a.lods.length - 1);
  if (spriteOpt.view && (!a.sprite || a.sprite.key !== spriteKey(a))) a.sprite = bakeSprite(a);
  const parts = spriteOpt.view ? a.sprite.parts : a.lods[state.viewLod];
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  for (const part of parts) {
    const mat = state.checker ? checkerMat : part.materials;
    let mesh;
    if (part.instances) {
      const n = part.instances.count; if (!n) continue;
      mesh = new THREE.InstancedMesh(toGeometry(part.geom), mat, n);
      for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, m4.fromArray(part.instances.matrices, i * 16)); mesh.setColorAt(i, col.fromArray(part.instances.colors, i * 3)); }
      mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
    } else mesh = new THREE.Mesh(toGeometry(part.geom), mat);
    if (!state.checker && !Array.isArray(mat) && mat.userData?.depthMat) mesh.customDepthMaterial = mat.userData.depthMat;
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = part.name;
    assetRoot.add(mesh);
  }
  if (a.ground && !spriteOpt.view) { // ground plane (grass): same at every LOD; lifted 3 mm above the shadow catcher
    const g = new THREE.Mesh(toGeometry(a.ground.geom), state.checker ? checkerMat : a.ground.materials);
    g.position.y = 0.003; g.receiveShadow = true; g.renderOrder = 1; g.name = 'ground'; assetRoot.add(g);
  }
  applyWire();
  if (frame || state.autoFrameKind !== a.kind) { frameAsset(); state.autoFrameKind = a.kind; }
  updateStats();
  refreshLodButtons();
}
export function applyWire() {
  const mats = new Set(); assetRoot.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => mats.add(m)); });
  for (const m of mats) { m.wireframe = state.wire; m.needsUpdate = true; }
}
export function frameAsset() {
  const ab = spriteOpt.view ? null : state.asset?.bounds;
  const b = ab ? new THREE.Box3(new THREE.Vector3(...ab.min), new THREE.Vector3(...ab.max)) : new THREE.Box3().setFromObject(assetRoot); if (b.isEmpty()) return;
  const s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  const r = Math.max(s.x, s.y, s.z) * 0.5 || 1;
  controls.target.copy(c);
  const dir = new THREE.Vector3(0.75, 0.42, 1).normalize();
  camera.position.copy(c).addScaledVector(dir, (r / Math.sin((camera.fov * Math.PI) / 360)) * 1.05);
  camera.near = r / 100; camera.far = r * 200; camera.updateProjectionMatrix();
  sun.shadow.camera.left = sun.shadow.camera.bottom = -r * 1.6; sun.shadow.camera.right = sun.shadow.camera.top = r * 1.6;
  sun.position.copy(c).add(new THREE.Vector3(r * 1.2, r * 2.5, r));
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
