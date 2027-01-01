// Forest drawing (v24): many trees of a few seeds. Every tree picks its own level of detail from its height on
// screen, trees outside the view are not drawn at all, and shadows come from the light shadow mesh. One instanced
// mesh per seed × level × part, refilled only when the camera has moved.
import * as THREE from 'three';
import { toGeometry, trisOf, ordersOf, sideOf } from './geometry.js';
import { farMaterial } from './shading.js';
import { combineParts } from './combine.js';

export const shadowOnly = (mesh) => { // casts a shadow but draws nothing in the picture itself
  const g = mesh.geometry; mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false;
  mesh.onBeforeRender = () => { g.setDrawRange(0, 0); }; mesh.onAfterRender = () => { g.setDrawRange(0, Infinity); };
  return mesh;
};
const depthOf = (m) => [].concat(m)[0]?.userData?.depthMat;
export function makeForest(grove, screen, keep) {
  const root = new THREE.Group(); root.name = 'forest';
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), vs = [];
  grove.variants.forEach((a, vi) => {
    const its = grove.items.filter((it) => it.v === vi); if (!its.length) return;
    const box = new THREE.Box3(), P = a.lods[0].flatMap((p) => (p.instances ? [] : [p.geom.position])), v = new THREE.Vector3();
    for (const A of P) for (let i = 0; i < A.length; i += 3) box.expandByPoint(v.fromArray(A, i));
    const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
    const items = its.map((it) => ({ m: new THREE.Matrix4().compose(new THREE.Vector3(it.x, 0, it.z), q.setFromAxisAngle(up, it.yaw).clone(), new THREE.Vector3(it.s, it.s, it.s)), c: new THREE.Vector3(it.x, c.y * it.s, it.z), r: (r + Math.hypot(c.x, c.z)) * it.s, yaw: it.yaw, d: 0, side: 0, lod: -1, from: -1, t: 1 }));
    const mk = (part, name, far = false) => { const m = new THREE.InstancedMesh(toGeometry(part.geom), far ? farMaterial(part.materials) : part.materials, items.length); m.name = name; m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.customDepthMaterial = depthOf(part.materials); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.fade = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 2), 2); m.fade.setUsage(THREE.DynamicDrawUsage); m.geometry.setAttribute('lodF', m.fade); root.add(m); return m; };
    // v41 near trees: six meshes that share their vertices, each with the leaves in the order that suits one side; a tree goes into the one that faces the camera
    const sided = (m, g) => ordersOf(g).map((o, k) => { if (k === 0) { m.geometry.setIndex(new THREE.BufferAttribute(o, 1)); m.side6 = 0; m.n = 0; return m; } const q = m.clone(); q.geometry = new THREE.BufferGeometry(); for (const [e, A] of Object.entries(m.geometry.attributes)) q.geometry.setAttribute(e, A); q.geometry.boundingSphere = m.geometry.boundingSphere; q.geometry.setIndex(new THREE.BufferAttribute(o, 1)); q.fade = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 2), 2); q.fade.setUsage(THREE.DynamicDrawUsage); q.geometry.setAttribute('lodF', q.fade); q.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 16), 16); q.instanceMatrix.setUsage(THREE.DynamicDrawUsage); q.customDepthMaterial = m.customDepthMaterial; q.onBeforeRender = m.onBeforeRender; q.side6 = k; q.n = 0; root.add(q); return q; });
    const lv = a.shadowParts && a.lods[2]?.some((p) => p.name === 'canopy_puff') && !a.lods[0].some((p) => p.name === 'canopy_puff') ? a.lods.map((L, i) => (i === 2 ? a.shadowParts() : L)) : a.lods; // leafy LOD2 cards rather than the puffed canopy: about the same triangles
    const levels = lv.map((L, i) => (i ? combineParts(L.filter((p) => !p.instances)) : L.filter((p) => !p.instances)).map((p) => { const m = mk(p, `grove_${p.name}_L${i}`, i >= 2); m.onBeforeRender = keep; m.castShadow = !a.shadowParts && !p.noShadow && p.role !== 'impostor'; return i < 2 && p.geom.index?.length > 1500 && p.name !== 'bark' ? sided(m, p.geom) : m; }).flat());
    const shadows = a.shadowParts ? combineParts(a.shadowParts()).map((p) => shadowOnly(mk(p, `grove_shadow_${p.name}`))) : [];
    vs.push({ items, levels, shadows, tris: lv.map(trisOf) });
  });
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), last = new THREE.Matrix4().set(...new Array(16).fill(0)), stats = { drawn: 0, total: grove.items.length, perLod: [] };
  // v30 a tree that changes level shows both for 0.35 s, dithered into one another, so nothing pops
  let fading = 0; const put = (L, i0, m, lo, hi, side) => { for (const q of L) { if (q.side6 !== undefined && q.side6 !== side) continue; const i = q.side6 === undefined ? i0 : q.n++; q.setMatrixAt(i, m); q.fade.array[i * 2] = lo; q.fade.array[i * 2 + 1] = hi; } };
  const update = (camera, dt = 0) => {
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (pm.equals(last) && !fading) return; last.copy(pm); fading = 0;
    fr.setFromProjectionMatrix(pm); const tan = Math.tan((camera.fov * Math.PI) / 360); stats.drawn = 0; stats.perLod = []; stats.fading = 0;
    for (const V of vs) {
      const n = V.levels.map(() => 0); let ns = 0; for (const L of V.levels) for (const q of L) q.n = 0;
      for (const it of V.items) { it.d = camera.position.distanceTo(it.c); const x = camera.position.x - it.c.x, z = camera.position.z - it.c.z, c = Math.cos(it.yaw), s = Math.sin(it.yaw); it.side = sideOf(c * x - s * z, camera.position.y - it.c.y, s * x + c * z); } V.items.sort((a, b) => a.d - b.d); // the nearest tree is drawn first
      for (const it of V.items) {
        const S = new THREE.Sphere(it.c, it.r); if (!fr.intersectsSphere(S)) { it.lod = -1; it.t = 1; continue; } // comes back at its right level at once
        const h = it.r / Math.max(0.01, it.d) / tan, top = V.levels.length - 1;
        let l = screen.findIndex((s) => h > s); if (l < 0) l = 3; l = Math.min(l, top);
        if (it.lod >= 0 && Math.abs(l - it.lod) === 1) { const edge = screen[Math.min(l, it.lod)]; if (Math.abs(h - edge) < edge * 0.08) l = it.lod; } // no flicker on the line
        if (it.t < 1) { it.t = Math.min(1, it.t + dt / 0.35); l = it.lod; } else if (it.lod >= 0 && l !== it.lod) { it.from = it.lod; it.t = Math.min(0.999, dt / 0.35); it.lod = l; } else it.lod = l;
        if (it.t < 1) { fading++; put(V.levels[it.from], n[it.from]++, it.m, it.t, 0, it.side); put(V.levels[l], n[l]++, it.m, 0, it.t - 2, it.side); } else put(V.levels[l], n[l]++, it.m, 0, 0, it.side);
        if (l < top || top === 0) { for (const m of V.shadows) m.setMatrixAt(ns, it.m); ns++; }
      }
      V.levels.forEach((L, l) => { stats.perLod[l] = (stats.perLod[l] || 0) + n[l]; stats.drawn += n[l]; for (const m of L) { m.fade.needsUpdate = true; const c = m.side6 === undefined ? n[l] : m.n; m.count = c; m.visible = c > 0; m.instanceMatrix.needsUpdate = true; } });
      for (const m of V.shadows) { m.count = ns; m.visible = ns > 0; m.instanceMatrix.needsUpdate = true; }
    }
  };
  return { root, update: (c, dt) => { update(c, dt); stats.fading = fading; }, stats };
}
