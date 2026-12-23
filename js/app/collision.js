// v19 game-ready export extras (after Cosmo Tree Gen's collision options, MIT — re-implemented):
//  - collision: capsules along the trunk and limbs (merged where a branch runs straight), as convex 8-sided frusta
//    named UCX_<name>_NN (Unreal's convention) in <name>_collision.glb, plus the same shapes as plain numbers in
//    collision.json (Unity CapsuleCollider / Godot CapsuleShape3D / Unreal capsules can be built from them);
//    foliage as one convex hull or a few spheres (one per leaf clump).
//  - Pivot Painter-style wind data: one element per branch chain (pivot, x axis, extent, parent).
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { clusterCards } from '../core/clumps.js';
import { cardCenters } from '../core/puff.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
// skeleton chains → capsules {a, b, r}: one per run of a chain that stays within 14° and 10 radii long
export function branchCapsules(skel, { maxLevel = 1, minRadius = 0.04, max = 24 } = {}) {
  const caps = [];
  for (const c of skel || []) {
    if (c.level > maxLevel || c.dead && c.level > 1) continue;
    const P = c.pts, R = c.rad;
    let i0 = c.trunk || c.level === 0 ? 1 : 0; // skip the sunk point under a trunk
    while (i0 < P.length - 1) {
      const r0 = R[i0]; if (r0 < minRadius) break;
      let i1 = i0 + 1; const d0 = V(P[i0 + 1]).sub(V(P[i0])).normalize();
      while (i1 < P.length - 1) {
        const d = V(P[i1 + 1]).sub(V(P[i1])).normalize(), len = V(P[i1 + 1]).distanceTo(V(P[i0]));
        if (d.angleTo(d0) > 0.35 || len > Math.max(0.8, 14 * r0) || R[i1 + 1] < minRadius) break;
        i1++;
      }
      let rs = 0; for (let i = i0; i <= i1; i++) rs += R[i];
      const r = rs / (i1 - i0 + 1);
      if (V(P[i0]).distanceTo(V(P[i1])) > r * 0.5) caps.push({ a: P[i0].map((x) => +x.toFixed(4)), b: P[i1].map((x) => +x.toFixed(4)), r: +r.toFixed(4), level: c.level });
      i0 = i1;
    }
  }
  // physics cost grows with shape count: keep the biggest `max` (by volume), trunk first
  if (caps.length > max) { caps.sort((p, q) => (q.level === 0) - (p.level === 0) || q.r * q.r * V(q.a).distanceTo(V(q.b)) - p.r * p.r * V(p.a).distanceTo(V(p.b))); caps.length = max; }
  return caps;
}
// a convex frustum (8 sides, capped) around a capsule's axis: a valid convex collider in every engine
export function capsuleHull(c, sides = 8) {
  const a = V(c.a), b = V(c.b), d = b.clone().sub(a).normalize(), e1 = new THREE.Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize(), e2 = new THREE.Vector3().crossVectors(d, e1);
  const pts = [];
  for (const [q, s] of [[a, -1], [b, 1]]) for (let k = 0; k < sides; k++) { const t = (k / sides) * Math.PI * 2; pts.push(q.clone().addScaledVector(e1, Math.cos(t) * c.r).addScaledVector(e2, Math.sin(t) * c.r).addScaledVector(d, s * c.r * 0.5)); }
  return new ConvexGeometry(pts);
}
export function foliageShapes(leaves, mode = 'hull', seed = 1) {
  if (!leaves?.position?.length || mode === 'none') return { spheres: [], hull: null };
  if (mode === 'spheres') {
    const cl = clusterCards(leaves, { seed, maxClumps: 12 });
    return { spheres: cl.clumps.map((k) => ({ c: k.c.map((x) => +x.toFixed(3)), r: +(0.85 * Math.max(...k.r)).toFixed(3) })), hull: null };
  }
  const { centers } = cardCenters(leaves), n = centers.length / 3, step = Math.max(1, Math.floor(n / 600)), pts = [];
  for (let q = 0; q < n; q += step) pts.push(new THREE.Vector3(centers[q * 3], centers[q * 3 + 1], centers[q * 3 + 2]));
  return { spheres: [], hull: pts.length >= 4 ? new ConvexGeometry(pts) : null };
}
// → { scene (UCX_ meshes), json }
export function collisionFor(a, name, o) {
  const caps = o.collision === 'none' ? [] : branchCapsules(a.skeleton, { maxLevel: +o.colLevel, minRadius: +o.colMinR || 0, max: +o.colMax || 24 });
  const fol = foliageShapes(a.leaves0, o.foliageCol, a.seed);
  const root = new THREE.Group(); root.name = `${name}_collision`;
  const mat = new THREE.MeshBasicMaterial({ color: 0xff00ff, wireframe: false }); mat.name = 'collision';
  let k = 0; const add = (g) => { g.deleteAttribute('uv'); const m = new THREE.Mesh(g, mat); m.name = `UCX_${name}_${String(k++).padStart(2, '0')}`; root.add(m); };
  for (const c of caps) add(capsuleHull(c));
  if (fol.hull) add(fol.hull);
  for (const s of fol.spheres) { const g = new THREE.IcosahedronGeometry(s.r, 1); g.translate(...s.c); add(g); }
  let tris = 0; root.traverse((m) => { if (m.geometry) tris += m.geometry.attributes.position.count / 3; });
  const json = { units: 'metres', up: '+Y', capsules: caps, foliage: { mode: o.foliageCol, spheres: fol.spheres, hull: fol.hull ? `UCX_${name}_${String(caps.length).padStart(2, '0')}` : null }, meshes: k, tris,
    note: 'capsules: a/b = end centres, r = radius (Unity CapsuleCollider height = |b−a| + 2r; Godot CapsuleShape3D; Unreal capsule). The GLB holds the same shapes as convex meshes named UCX_<name>_NN (Unreal imports them as convex collision for a mesh named <name>; in Unity/Godot use each as a convex MeshCollider / ConvexPolygonShape3D). Foliage shapes are usually only for camera/projectile blocking — leave them off for walk-through canopies.' };
  return { scene: root, json };
}

// Pivot Painter 2.0-style element data from meshTree's pivots. Textures: position (RGBA16: RGB = pivot normalised
// to bounds, A = parent index / 65535) and x-axis (RGBA8: RGB = x × 0.5 + 0.5, A = extent / maxExtent), one texel per
// element, row-major; each vertex's TEXCOORD_1 = the centre of its element's texel.
export function pivotData(pivots) {
  const n = pivots.length, W = Math.max(1, Math.ceil(Math.sqrt(n))), H = Math.max(1, Math.ceil(n / W));
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const e of pivots) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], e.pivot[k]); mx[k] = Math.max(mx[k], e.pivot[k]); }
  const size = mn.map((v, k) => Math.max(1e-3, mx[k] - v)), maxExt = Math.max(...pivots.map((e) => e.extent));
  const pos16 = new Uint16Array(W * H * 4), x8 = new Uint8ClampedArray(W * H * 4);
  pivots.forEach((e, i) => {
    for (let k = 0; k < 3; k++) { pos16[i * 4 + k] = Math.round(((e.pivot[k] - mn[k]) / size[k]) * 65535); x8[i * 4 + k] = Math.round((e.x[k] * 0.5 + 0.5) * 255); }
    pos16[i * 4 + 3] = e.parent; x8[i * 4 + 3] = Math.round((e.extent / maxExt) * 255);
  });
  const uvOf = (id) => [((id % W) + 0.5) / W, (Math.floor(id / W) + 0.5) / H];
  return { W, H, mn, size, maxExt, pos16, x8, uvOf };
}
// per-vertex Unity-style wind colours (Modular Tree convention): R = hierarchy depth (0 trunk → 1 leaves),
// G = how far along its branch the vertex is (0 pivot → 1 tip: the bend weight), B = per-branch random phase
export function unityWindColors(geom, pivots, isLeaf) {
  const P = geom.position, E = geom.elem, n = P.length / 3, C = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    const e = pivots[E ? E[v] | 0 : 0] || pivots[0];
    const t = Math.max(0, Math.min(1, ((P[v * 3] - e.pivot[0]) * e.x[0] + (P[v * 3 + 1] - e.pivot[1]) * e.x[1] + (P[v * 3 + 2] - e.pivot[2]) * e.x[2]) / e.extent));
    C[v * 4] = isLeaf ? 1 : Math.min(1, e.level / 3); C[v * 4 + 1] = isLeaf ? 1 : t; C[v * 4 + 2] = ((E ? E[v] : 0) * 0.618034) % 1; C[v * 4 + 3] = 1;
  }
  return C;
}
