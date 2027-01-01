// Skeleton export (v39): a tree's trunk and limbs as bones, its mesh skinned to them, and the file Unreal's Dynamic Wind
// reads to know which bones are trunk and which are branches. The same GLB works as a skinned mesh in any engine.
import * as THREE from 'three';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), cl = (x) => Math.max(0, Math.min(1, x));
/** limbs: meshTree's pivots (with path). → { bones: [{ name, parent, pos, group, chain, k }], chains, weigh(elem, point) } */
export function makeRig(limbs, H, max = 128) {
  const len = limbs.map((c) => { const L = [0]; for (let i = 1; i < c.path.length; i++) L.push(L[i - 1] + dist(c.path[i], c.path[i - 1])); return L; });
  const at = (c, s) => { const L = len[c], P = limbs[c].path; let i = 0; while (i < L.length - 2 && L[i + 1] < s) i++; const t = L.length > 1 ? cl((s - L[i]) / Math.max(1e-9, L[i + 1] - L[i])) : 0, q = P[Math.min(i + 1, P.length - 1)]; return P[i].map((x, k) => x + (q[k] - x) * t); };
  const near = (c, p) => { const L = len[c], P = limbs[c].path; let b = Infinity, s = 0; if (P.length < 2) return 0; for (let i = 1; i < P.length; i++) { const A = P[i - 1], d = P[i].map((x, k) => x - A[k]), m = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], t = m ? cl(((p[0] - A[0]) * d[0] + (p[1] - A[1]) * d[1] + (p[2] - A[2]) * d[2]) / m) : 0, e = dist(p, A.map((x, k) => x + d[k] * t)); if (e < b) { b = e; s = L[i - 1] + t * (L[i] - L[i - 1]); } } return s; };
  const up = (c) => (limbs[c].parent === c ? -1 : limbs[c].parent), total = (c) => len[c][len[c].length - 1];
  const want = (c) => { const l = total(c) / H, lv = limbs[c].level; return lv === 0 ? Math.max(3, Math.min(8, Math.round(l * 7))) : lv === 1 ? Math.max(1, Math.min(4, Math.round(l * 9))) : Math.max(1, Math.min(2, Math.round(l * 9))); };
  // trunks first, then the longest limbs whose parent already has bones, until the count is reached (each limb also gets an end bone)
  const taken = new Map(); let count = 1; const order = limbs.map((_, c) => c).filter((c) => limbs[c].level <= 2 && total(c) > 0.04 * H).sort((a, b) => limbs[a].level - limbs[b].level || total(b) - total(a));
  for (const c of order) { const n = want(c), q = up(c); if ((q >= 0 && !taken.has(q)) || count + n + 1 > max) continue; taken.set(c, { n }); count += n + 1; }
  const bones = [{ name: 'Root', parent: -1, pos: [0, 0, 0], group: 0 }], tally = [0, 0, 0];
  for (const [c, T] of taken) { // parents come first in `order`
    const q = up(c), lv = limbs[c].level, no = ++tally[lv], stem = `${['Trunk', 'Limb', 'Branch'][lv]}_${no}`; let parent = 0; if (q >= 0) { const Q = taken.get(q); parent = Q.first + Math.min(Q.n - 1, Math.floor((near(q, limbs[c].pivot) / Math.max(1e-9, total(q))) * Q.n)); }
    T.first = bones.length; T.up = parent; for (let k = 0; k <= T.n; k++) bones.push({ name: k < T.n ? `${stem}_${k + 1}` : `${stem}_End`, parent: k ? bones.length - 1 : parent, pos: at(c, (total(c) * k) / T.n), group: lv, chain: c, k, end: k === T.n });
  }
  const weigh = (e, p) => { // at most two bones: halves meet in the middle of each joint, and a limb's foot moves with what it grows on
    let c = e, q = p; for (let g = 0; g < 64 && !taken.has(c); g++) { const n = up(c); if (n < 0) return [0, 1, 0, 0]; q = limbs[c].pivot; c = n; }
    const T = taken.get(c); if (!T) return [0, 1, 0, 0]; const f = (near(c, q) / Math.max(1e-9, total(c))) * T.n, j = Math.min(T.n - 1, Math.floor(f)), u = f - j, b = T.first + j;
    if (j === 0 && u < 0.5) return [b, 2 * u, T.up, 1 - 2 * u]; if (u < 0.5) return [b, 0.5 + u, b - 1, 0.5 - u]; return j === T.n - 1 ? [b, 1, 0, 0] : [b, 1.5 - u, b + 1, u - 0.5];
  };
  return { bones, weigh, limbs, tally };
}
// pieces that hang on the tree without saying where (fruit, canopy clumps): each loose piece goes, whole, with the nearest wood
function piecesOf(g) {
  const n = g.position.length / 3, f = new Int32Array(n).map((_, i) => i), root = (i) => { while (f[i] !== i) i = f[i] = f[f[i]]; return i; }, seen = new Map();
  for (let v = 0; v < n; v++) { const k = `${Math.round(g.position[v * 3] * 2e4)},${Math.round(g.position[v * 3 + 1] * 2e4)},${Math.round(g.position[v * 3 + 2] * 2e4)}`, o = seen.get(k); if (o === undefined) seen.set(k, v); else f[root(v)] = root(o); }
  for (let t = 0; t < g.index.length; t += 3) { const a = root(g.index[t]); f[root(g.index[t + 1])] = a; f[root(g.index[t + 2])] = a; }
  return { n, of: root };
}
export function skinOf(rig, part) {
  const g = part.geom, n = g.position.length / 3, J = new Uint16Array(n * 4), W = new Float32Array(n * 4), P = (v) => [g.position[v * 3], g.position[v * 3 + 1], g.position[v * 3 + 2]], put = (v, [a, x, b, y]) => { if (x < 1e-4) { a = b; x = 1; y = 0; } J[v * 4] = a; W[v * 4] = x; if (y > 1e-4) { J[v * 4 + 1] = b; W[v * 4 + 1] = y; } else W[v * 4] = 1; };
  const wood = []; const nearest = (p) => { if (!wood.length) rig.limbs.forEach((c, e) => c.path.forEach((q) => wood.push([e, q]))); let b = Infinity, r = null; for (const w of wood) { const d = dist(w[1], p); if (d < b) { b = d; r = w; } } return r ? rig.weigh(r[0], r[1]) : [0, 1, 0, 0]; };
  if (part.name === 'trellis' || part.name === 'cut') for (let v = 0; v < n; v++) put(v, [0, 1, 0, 0]);
  else if (g.elem && part.role === 'cards') { // a leaf, or a whole hanging strand, moves as one piece with the spot it grows from
    let of = g.card ? (v) => g.card[v] : g.strandOf ? (v) => g.strandOf[v >> 2] : null; if (!of) { const f = new Int32Array(n).map((_, i) => i), root = (i) => { while (f[i] !== i) i = f[i] = f[f[i]]; return i; }; for (let t = 0; t < g.index.length; t += 3) { const a = root(g.index[t]); f[root(g.index[t + 1])] = a; f[root(g.index[t + 2])] = a; } of = root; }
    const M = new Map(); for (let v = 0; v < n; v++) { const c = of(v); let w = M.get(c); if (!w) M.set(c, (w = rig.weigh(g.elem[v] | 0, g.foot ? g.foot(c) : P(v)))); put(v, w); }
  } else if (g.elem) for (let v = 0; v < n; v++) put(v, rig.weigh(g.elem[v] | 0, P(v)));
  else if (part.name === 'ivy') for (let v = 0; v < n; v++) put(v, rig.weigh(0, P(v)));
  else { const Q = piecesOf(g), C = new Map(); for (let v = 0; v < n; v++) { const r = Q.of(v), c = C.get(r) || [0, 0, 0, 0]; c[0]++; const p = P(v); for (let k = 0; k < 3; k++) c[k + 1] += p[k]; C.set(r, c); } const A = new Map(); for (const [r, c] of C) A.set(r, c[0] > 0.5 * n && n > 300 ? null : nearest([c[1] / c[0], c[2] / c[0], c[3] / c[0]])); for (let v = 0; v < n; v++) put(v, A.get(Q.of(v)) || nearest(P(v))); }
  return { J, W };
}
/** parts: [{ name, geom, role, mesh }] with mesh = a THREE.Mesh ready for export → one skinned scene with a looping sway. */
export function riggedScene(name, rig, parts) {
  const root = new THREE.Group(); root.name = name; const B = rig.bones.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o; });
  rig.bones.forEach((b, i) => { const q = b.parent < 0 ? [0, 0, 0] : rig.bones[b.parent].pos; B[i].position.set(b.pos[0] - q[0], b.pos[1] - q[1], b.pos[2] - q[2]); if (b.parent >= 0) B[b.parent].add(B[i]); });
  root.add(B[0]); root.updateMatrixWorld(true); const S = new THREE.Skeleton(B);
  for (const p of parts) { const { J, W } = skinOf(rig, p), g = p.mesh.geometry; g.setAttribute('skinIndex', new THREE.BufferAttribute(J, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4)); const m = new THREE.SkinnedMesh(g, p.mesh.material); m.name = p.mesh.name; root.add(m); m.bind(S, new THREE.Matrix4()); }
  // a gentle sway every engine can play: whole turns of each sine in the loop, so it repeats with no jump
  const T = 8, F = 32, times = Array.from({ length: F + 1 }, (_, i) => (i * T) / F), tracks = [], q = new THREE.Quaternion(), ax = new THREE.Vector3();
  rig.bones.forEach((b, i) => { if (!i || b.end) return; const h = (i * 0.618034) % 1, amp = [0.012, 0.035, 0.05][b.group] ?? 0.05, c = b.group ? 2 + Math.floor(h * 3) : 1, ph = (b.group ? h : 0) * Math.PI * 2, v = []; for (let k = 0; k <= F; k++) { const t = (k / F) * Math.PI * 2; ax.set(0.33, 0, -0.94); q.setFromAxisAngle(ax, amp * (0.45 + 0.7 * Math.sin(t * c + ph) + 0.25 * Math.sin(t * c * 2 + ph * 2))); v.push(q.x, q.y, q.z, q.w); } tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, v)); });
  root.animations = [new THREE.AnimationClip('Sway', T, tracks)]; return root;
}
/** What Unreal's Dynamic Wind imports for the skeletal mesh. */
export const dynamicWind = (rig) => { const used = Math.max(...rig.bones.map((b) => b.group)) + 1; return { Joints: rig.bones.map((b) => ({ JointName: b.name, SimulationGroupIndex: b.group })), SimulationGroups: [{ bUseDualInfluence: false, Influence: 1, bIsTrunkGroup: true }, { bUseDualInfluence: true, MinInfluence: 0.25, MaxInfluence: 0.6, ShiftTop: 0.2, bIsTrunkGroup: false }, { bUseDualInfluence: true, MinInfluence: 0.6, MaxInfluence: 1, ShiftTop: 0, bIsTrunkGroup: false }].slice(0, used), bIsGroundCover: false, GustAttenuation: 0.25 }; };
export const UNREAL_TXT = (n, rigged, real) => `Bringing ${n} into Unreal Engine (5.7 or later; Nanite Foliage and Dynamic Wind are experimental there)\n\n1. Edit > Plugins: turn on Dynamic Wind${real ? '. Project Settings > Engine > Rendering: turn on Nanite Foliage' : ''}. Restart.\n2. Import ${n}_${rigged ? 'skeletal' : 'nanite'}.glb (Interchange)${rigged ? ' as a SKELETAL mesh, with its parts combined into one' : ''}.${real ? ' Turn on Nanite for it. Its leaves are real geometry and the leaf material is opaque: leave it that way.' : ''}\n${rigged ? `3. Right-click the skeletal mesh in the Content Browser, run Dynamic Wind's scripted action that imports a JSON file, and pick dynamic_wind.json.\n4. Place it with an Instanced Skinned Mesh component and set its Transform Provider to a Dynamic Wind Data asset.\n\nBones: Root, Trunk_n_k, Limb_n_k, Branch_n_k, and an _End bone where each one stops. Groups: 0 trunk, 1 main limbs, 2 branches.\nThe clip "Sway" in the GLB is a simple loop for engines without a wind system. Unreal does not need it.\nDo not also use the wind shader, Pivot Painter data or the baked wind loop on this mesh.\n\nThis file was written from Epic's documentation and has not been tried in the editor by DynamicPlants.\n` : ''}`;
