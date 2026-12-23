// Pre-cut trees in the export (v31): `sets` different ways the same tree comes apart, all in one GLB that shares its
// textures, plus chop.json with what a physics engine needs. Every piece's origin is its centre of mass.
import * as THREE from 'three';
import { bakeChop, pieceGeoms, woodTint } from './destruct.js';
import { capsuleHull } from './collision.js';
import { toGeometry } from './geometry.js';
import { bodyMass } from '../core/slice.js';
import { v3 } from '../core/rng.js';

const inner = new Map();
// end grain as an ordinary texture (the preview's version is a shader); the cut faces' UVs run from the pith outward
function innerMaterial(style) {
  if (inner.has(style)) return inner.get(style); const t = woodTint(style), N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N), R = N / 2 / 1.05;
  const h = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }, nz = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, e = y - j, u = f * f * (3 - 2 * f), v = e * e * (3 - 2 * e); return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; }, ss = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (x + 0.5 - N / 2) / R, dy = (y + 0.5 - N / 2) / R, q = Math.hypot(dx, dy), an = Math.atan2(dy, dx), wob = nz(dx * 3 + 9, dy * 3 + 9) - 0.5, ph = (q * 15 + wob * 1.4) % 1, late = ss(0.45, 0.95, ph) * (1 - ss(0.96, 1, ph)), heart = 1 - ss(0.5, 0.64, q + wob * 0.12), ray = ss(0.8, 0.96, nz(Math.cos(an) * 9 + 40, Math.sin(an) * 9 + 40)) * ss(0.75, 0.1, q) * heart;
    const k = (1 - 0.34 * late) * (0.92 + 0.16 * nz(x * 0.6, y * 0.6)) * (1 - 0.4 * ray) * (1 - 0.55 * ss(0.05, 0.015, q)), rim = ss(0.91, 0.95, q); for (let e = 0; e < 3; e++) im.data[(y * N + x) * 4 + e] = 255 * ((t[e] * (1 - heart) + t[e + 3] * heart) * k * (1 - rim) + [0.42, 0.33, 0.25][e] * rim); im.data[(y * N + x) * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0); const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; const m = new THREE.MeshStandardMaterial({ map, roughness: 0.85 }); m.name = 'wood_inside'; inner.set(style, m); return m;
}
const r4 = (x) => +x.toFixed(4), at = (p, c) => v3.sub(p, c).map(r4);
/** → { scene, json }: one node per set, one per piece inside it; mat turns a preview material into an export one */
export function chopExport(a, name, sets, rounds, mat) {
  const root = new THREE.Group(); root.name = `${name}_chop`; const col = new THREE.MeshBasicMaterial({ color: 0xff00ff }); col.name = 'collision'; const wood = innerMaterial(a.info?.params?.barkStyle), out = [];
  for (let s = 0; s < sets; s++) {
    const id = String.fromCharCode(65 + s), S = bakeChop(a, (a.seed || 1) * 10 + s + 1, rounds), G = new THREE.Group(); G.name = `${name}_chop_${id}`; root.add(G); const pieces = [];
    S.pieces.forEach((B, i) => {
      const M = bodyMass(B), g = pieceGeoms(B, S.src, false), node = new THREE.Group(), pn = `${name}_${id}_piece_${String(i).padStart(2, '0')}`; node.name = pn; node.position.fromArray(M.com); G.add(node); let tris = 0;
      const add = (geom, m, tag) => { const q = { ...geom }; delete q.extra; if (tag !== 'leaf') delete q.wind; const geo = toGeometry(q, { full: true }); geo.translate(-M.com[0], -M.com[1], -M.com[2]); const mesh = new THREE.Mesh(geo, mat(m)); mesh.name = `${pn}_${tag}`; node.add(mesh); tris += geom.index.length / 3; };
      if (g.bark) add(g.bark, S.src.bark, 'bark'); if (g.core) add(g.core, wood, 'inside'); g.foliage.forEach((f, k) => add(f.geom, f.mat, k ? `leaf${k}` : 'leaf'));
      const caps = [...B.caps].filter((c) => c.r > 0.008 && v3.dist(c.a, c.b) > 0.01).sort((x, y) => y.r * y.r * v3.dist(y.a, y.b) - x.r * x.r * v3.dist(x.a, x.b)).slice(0, 5).map((c) => ({ a: at(c.a, M.com), b: at(c.b, M.com), r: r4(c.r) }));
      caps.forEach((c, k) => { const h = capsuleHull(c, 6); h.deleteAttribute('uv'); const m = new THREE.Mesh(h, col); m.name = `UCX_${pn}_${String(k).padStart(2, '0')}`; node.add(m); });
      pieces.push({ node: pn, stump: S.stumps.includes(i), mass: +M.mass.toFixed(3), centreOfMass: M.com.map(r4), inertia: M.inertia.map((x) => +x.toPrecision(4)), tris, capsules: caps });
    });
    out.push({ set: id, node: G.name, pieces, bonds: S.bonds.map((b) => ({ a: b.a, b: b.b, at: b.p.map(r4), normal: b.n.map(r4), radius: r4(b.r), area: +b.area.toPrecision(4), breakForce: Math.round(b.area * 4e6), ...(b.stump ? { felling: true } : {}) })) });
  }
  return { scene: root, json: { units: 'metres, kilograms, newtons', up: '+Y', sets: out, note: 'Pick a set at random each time a tree is felled and hide the whole tree. Every piece is a rigid body whose origin is its centre of mass (inertia: xx yy zz xy xz yz about it). Join pieces a and b with a fixed joint for every bond; break the bond marked felling to bring the tree down, and let the others break past breakForce (scale it to taste, or add a random factor). UCX_ meshes are the convex colliders, the same shapes as capsules (piece space). The stump stays static. For far or many trees, use one body for everything above the stump until it lands.' } };
}
