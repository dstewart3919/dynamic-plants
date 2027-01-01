// Tree & foliage generation: space colonization or 3D L-system -> node graph -> tube mesh + leaf cards.
// Wind data is baked per vertex as vec4 (see WIND_ENCODING).
import { shrinkTree, creep, opening } from './growth.js';
import { buriedCards, keepCards, leafOrders } from './crown.js';
import { shadowOf } from './leafshadow.js';
import { packMesh } from './packverts.js';
import { FRUIT_OF } from './fruit.js';
import { sagLimbs } from './sag.js';
import { agedTrunk, ageGirth, TRUNK_AGE } from './trunkage.js';
import { makeRng, shuffle, v3, Buf } from './rng.js';
import { growIvy, ivyLeafQuads } from './ivy.js';
import { growWeberPenn, WP_DEF } from './weberpenn.js';
import { WP_SPECIES } from './wpspecies.js';
import { LEAF_SHAPES } from './procleaf.js';
import { tubeFrames, arcLen, cutSockets, bridgeSocket } from './limbweld.js';

export const WIND_ENCODING = {
  r: 'hierarchy level (0 trunk, 0.33 branch, 0.66 twig, 1.0 leaf card)',
  g: 'secondary/branch bend weight, accumulated down the hierarchy (0 at trunk, ~1 at twig tips)',
  b: 'phase offset 0..1 (per branch, inherited + jittered by children/leaves)',
  a: 'primary/trunk bend weight = (height / treeHeight)^2',
};

// ---------- Growth: space colonization ----------
function sampleCrown(p, rng) {
  const R = p.crownRadius, Hh = p.crownHeight;
  for (let tries = 0; tries < 200; tries++) {
    let x = rng.signed(), y = rng.signed(), z = rng.signed();
    let ok = false;
    const rr = x * x + y * y + z * z;
    switch (p.crownShape) {
      case 'cone': { const t = (y + 1) / 2; ok = x * x + z * z <= (1 - t) * (1 - t); break; }
      case 'column': ok = x * x + z * z <= 1; break;
      case 'umbrella': ok = rr <= 1 && y > -0.15; break;
      case 'heart': { const t = (y + 1) / 2; const w = Math.sin(Math.PI * Math.pow(t, 0.7)); ok = x * x + z * z <= w * w; break; }
      case 'box': ok = x ** 4 + y ** 4 + z ** 4 <= 1; break; // rounded box (hedges)
      case 'dome': ok = rr <= 1 && y > -0.45; break; // low wide mound (bushes)
      default: ok = rr <= 1;
    }
    if (!ok) continue;
    if (p.hollow > 0 && rr < p.hollow * p.hollow && !['cone', 'column', 'box'].includes(p.crownShape)) continue;
    return [x * R, p.trunkHeight + (y + 1) * 0.5 * Hh, z * R];
  }
  return [0, p.trunkHeight + Hh * 0.5, 0];
}

export function growSpaceColonization(p) {
  const rng = makeRng(p.seed);
  const nodes = [];
  const di = p.influence, dk = p.kill, step = p.step;
  const cell = di;
  const grid = new Map();
  const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const add = (pos, parent) => {
    const i = nodes.length;
    nodes.push({ pos, parent, children: [] });
    if (parent >= 0) nodes[parent].children.push(i);
    const k = key(pos[0], pos[1], pos[2]);
    let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i);
    return i;
  };
  const near = (pos, cb) => {
    const cx = Math.floor(pos[0] / cell), cy = Math.floor(pos[1] / cell), cz = Math.floor(pos[2] / cell);
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) {
      const a = grid.get(`${x},${y},${z}`); if (a) for (const i of a) cb(i);
    }
  };

  const attr = [];
  for (let i = 0; i < p.attractors; i++) attr.push(sampleCrown(p, rng));
  let alive = attr.map(() => true);

  // trunk(s): one stem, or a multi-stem clump fanning out from a hidden root (bushes)
  const wob = p.trunkWobble ?? 0.05;
  const anyNear = (pos) => attr.some((a, i) => alive[i] && v3.dist(a, pos) < di);
  const stems = Math.max(1, Math.round(p.stems || 1));
  const lean = p.lean || 0, gnarl = p.gnarl || 0, ph1 = rng() * 6.28, ph2 = rng() * 6.28;
  const growStem = (start, outward, spreadLean) => {
    let cur = start, guard = 0;
    const tH = p.trunkHeight * (stems > 1 ? rng.range(0.6, 1.1) : 1);
    while ((nodes[cur].pos[1] < tH || !anyNear(nodes[cur].pos)) && guard++ < 400) {
      const pp = nodes[cur].pos, t = Math.min(1, pp[1] / Math.max(0.05, tH));
      const d = v3.norm([
        rng.signed() * wob + outward[0] * spreadLean * (1 - t) + lean * (1 - t * 0.7) + gnarl * Math.sin(pp[1] * 2.7 + ph1),
        1,
        rng.signed() * wob + outward[1] * spreadLean * (1 - t) + gnarl * Math.cos(pp[1] * 2.1 + ph2),
      ]);
      cur = add(v3.add(pp, v3.mul(d, step)), cur);
      nodes[cur].stem = true;
    }
  };
  const root = add([0, stems > 1 ? -0.02 : 0, 0], -1); nodes[root].stem = true;
  if (stems === 1) growStem(root, [0, 0], 0);
  else for (let s = 0; s < stems; s++) {
    const a = (s / stems) * Math.PI * 2 + rng.signed() * 0.4, rad = (p.stemSpread ?? 0.12) * rng.range(0.4, 1);
    const b = add([Math.cos(a) * rad, 0, Math.sin(a) * rad], root); nodes[b].stem = true;
    growStem(b, [Math.cos(a), Math.sin(a)], p.stemLean ?? 0.6);
  }

  const trop = [0, p.tropism, 0];
  let stale = 0;
  for (let iter = 0; iter < p.maxIter; iter++) {
    const acc = new Map();
    for (let a = 0; a < attr.length; a++) {
      if (!alive[a]) continue;
      const ap = attr[a];
      let best = -1, bd = di;
      near(ap, (i) => { const d = v3.dist(ap, nodes[i].pos); if (d < bd) { bd = d; best = i; } });
      if (best < 0) continue;
      const dir = v3.norm(v3.sub(ap, nodes[best].pos));
      const e = acc.get(best);
      if (e) { e[0] += dir[0]; e[1] += dir[1]; e[2] += dir[2]; } else acc.set(best, dir.slice());
    }
    if (acc.size === 0) break;
    const fresh = [];
    for (const [ni, sum] of acc) {
      if (v3.len(sum) < 1e-5) continue;
      let dir = v3.norm(sum);
      dir = v3.norm(v3.add(v3.add(dir, trop), v3.mul(rng.unitVec(), p.jitter)));
      const np = v3.add(nodes[ni].pos, v3.mul(dir, step));
      if (nodes[ni].children.some((c) => v3.dist(nodes[c].pos, np) < step * 0.35)) continue;
      if (np[1] < 0.05) continue;
      fresh.push(add(np, ni));
      if (nodes.length > p.maxNodes) break;
    }
    if (!fresh.length || nodes.length > p.maxNodes) break;
    let killed = 0;
    for (let a = 0; a < attr.length; a++) {
      if (!alive[a]) continue;
      for (const f of fresh) if (v3.dist(attr[a], nodes[f].pos) < dk) { alive[a] = false; killed++; break; }
    }
    stale = killed ? 0 : stale + 1;
    if (stale > 12) break;
  }
  return nodes;
}

// ---------- Growth: 3D L-system (turtle) ----------
export function growLSystem(p) {
  const rng = makeRng(p.seed);
  const rules = {};
  for (const line of String(p.rules).split(/[\n;]+/)) {
    const m = line.trim().match(/^(\S)\s*(?:=|->|→)\s*(.*)$/);
    if (m) rules[m[1]] = m[2].replace(/\s+/g, '');
  }
  let s = String(p.axiom).replace(/\s+/g, '');
  for (let i = 0; i < p.iterations; i++) {
    let o = '';
    for (const ch of s) { o += rules[ch] ?? ch; if (o.length > 400000) break; }
    s = o;
    if (s.length > 400000) break;
  }
  const d = (p.angle * Math.PI) / 180;
  const nodes = [{ pos: [0, 0, 0], parent: -1, children: [] }];
  let st = { pos: [0, 0, 0], H: [0, 1, 0], L: [1, 0, 0], U: [0, 0, -1], node: 0, len: p.stepLen };
  const stack = [];
  const jit = ((p.jitter || 0) * Math.PI) / 180;
  const trop = p.tropism || 0;
  const turn = (a, axis, others) => others.map((k) => { st[k] = v3.rot(st[k], st[axis], a); });
  for (const ch of s) {
    switch (ch) {
      case 'F': case 'G': case 'S': {
        if (ch === 'S' && !p.drawS) break;
        if (jit) { const ax = rng.unitVec(); st.H = v3.norm(v3.rot(st.H, ax, rng.signed() * jit)); }
        if (trop) st.H = v3.norm(v3.add(st.H, [0, trop, 0]));
        st.L = v3.norm(v3.sub(st.L, v3.mul(st.H, v3.dot(st.L, st.H))));
        st.U = v3.cross(st.H, st.L);
        st.pos = v3.add(st.pos, v3.mul(st.H, st.len));
        if (st.pos[1] < 0) st.pos[1] = 0;
        const i = nodes.length;
        nodes.push({ pos: st.pos.slice(), parent: st.node, children: [] });
        nodes[st.node].children.push(i);
        st.node = i;
        break;
      }
      case '+': turn(d, 'U', ['H', 'L']); break;
      case '-': turn(-d, 'U', ['H', 'L']); break;
      case '&': turn(d, 'L', ['H', 'U']); break;
      case '^': turn(-d, 'L', ['H', 'U']); break;
      case '\\': turn(d, 'H', ['L', 'U']); break;
      case '/': turn(-d, 'H', ['L', 'U']); break;
      case '|': turn(Math.PI, 'U', ['H', 'L']); break;
      case '[': stack.push({ ...st, pos: st.pos.slice() }); st.len *= p.lengthDecay; break;
      case ']': if (stack.length) st = stack.pop(); break;
      case 'L': nodes[st.node].leaf = true; break;
      default: break;
    }
    if (nodes.length > (p.maxNodes || 60000)) break;
  }
  return nodes;
}

// ---------- Meshing ----------
function computeRadii(nodes, p) {
  const r = new Float32Array(nodes.length);
  const e = p.pipeExp || 2.3;
  if (nodes[0].r !== undefined) { for (let i = 0; i < nodes.length; i++) r[i] = Math.max(p.twigRadius * 0.5, nodes[i].r * (p.thickness ?? 1)); return r; } // explicit radii (Weber & Penn)
  for (let i = nodes.length - 1; i >= 0; i--) {
    const ch = nodes[i].children;
    if (!ch.length) r[i] = p.twigRadius;
    else { let s = 0; for (const c of ch) s += Math.pow(r[c], e); r[i] = Math.max(p.twigRadius, Math.pow(s, 1 / e)); }
  }
  // optional global thickness scale
  if (p.thickness && p.thickness !== 1) for (let i = 0; i < r.length; i++) r[i] = p.twigRadius + (r[i] - p.twigRadius) * p.thickness;
  return r;
}

function buildChains(nodes, r) {
  const chains = [];
  const stack = [{ start: 0, level: 0, parentNode: -1 }];
  while (stack.length) {
    const { start, level, parentNode } = stack.pop();
    const list = [];
    let n = start;
    for (;;) {
      list.push(n);
      const ch = nodes[n].children;
      if (!ch.length) break;
      let main = ch[0];
      for (const c of ch) if (r[c] > r[main]) main = c;
      if (nodes[n].sid !== undefined) for (const c of ch) if (nodes[c].sid === nodes[n].sid) { main = c; break; } // W&P: the stem itself continues
      for (const c of ch) if (c !== main) stack.push({ start: c, level: nodes[c].stem ? level : level + 1, parentNode: n });
      n = main;
    }
    chains.push({ nodes: list, level, parentNode });
  }
  return chains;
}

// shape(i, ang) → radius multiplier for ring i at angle ang (thick trunks: buttress fins, fluting, twisted lobes,
// burls). With a shape the normals come from the surface itself (central differences), not from the ring.
// uvT = { s: ±1, du, dv }: the tube's UV chart turned / shifted (a joined limb continues its parent's chart)
function tubeMesh(out, pts, rad, segs, ringAttr, uRep, texWorld, shape = null, uvT = null) {
  const n = pts.length;
  if (n < 2) return;
  const F = tubeFrames(pts);
  let vAcc = 0;
  const base = out.vcount, row = segs + 1;
  const P = [], D = [], V = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) vAcc += v3.dist(pts[i], pts[i - 1]);
    const N = F.N[i], B = F.B[i];
    V.push(vAcc);
    for (let j = 0; j <= segs; j++) {
      const ang = (j / segs) * Math.PI * 2;
      const dir = v3.add(v3.mul(N, Math.cos(ang)), v3.mul(B, Math.sin(ang)));
      const k = shape ? shape(i, ang) : 1;
      P.push(v3.add(pts[i], v3.mul(dir, rad[i] * k))); D.push(dir);
    }
  }
  for (let i = 0; i < n; i++) {
    const [wr, wg, wb] = ringAttr(i);
    for (let j = 0; j <= segs; j++) {
      const q = i * row + j, pp = P[q];
      let nn = D[q];
      if (shape) { // surface normal: around × along, kept on the outward side
        const jl = j === 0 ? segs - 1 : j - 1, jr = j === segs ? 1 : j + 1;
        const du = v3.sub(P[i * row + jr], P[i * row + jl]), dv = v3.sub(P[Math.min(n - 1, i + 1) * row + j], P[Math.max(0, i - 1) * row + j]);
        const c = v3.cross(dv, du), l = v3.len(c);
        if (l > 1e-9) { nn = v3.mul(c, 1 / l); if (v3.dot(nn, D[q]) < 0) nn = v3.mul(nn, -1); }
      }
      out.pos.push(pp[0], pp[1], pp[2]);
      out.nrm.push(nn[0], nn[1], nn[2]);
      if (uvT) out.uv.push(uvT.s * (j / segs) * uRep + uvT.du, (uvT.s * V[i]) / texWorld + uvT.dv); else out.uv.push((j / segs) * uRep, V[i] / texWorld);
      out.wind.push(wr, wg, wb, 0); // alpha filled later from height
      out.vcount++;
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < segs; j++) {
    const a = base + i * row + j, b = a + 1, c = a + row, d = c + 1;
    out.idx.push(a, b, c, b, d, c);
  }
}

function newOut() { return { pos: new Buf(), nrm: new Buf(), uv: new Buf(), wind: new Buf(), idx: new Buf(Uint32Array), elem: new Buf(), vcount: 0 }; }
// elem (v19): per-vertex branch element id (index into meshTree's `pivots`), for Pivot Painter-style wind export
const fillElem = (o, id) => { while (o.elem.n < o.vcount) o.elem.push(id); };
function finish(o, H) {
  const pos = o.pos.out(), wind = o.wind.out();
  for (let v = 0; v < o.vcount; v++) { const h = Math.max(0, pos[v * 3 + 1]) / H; wind[v * 4 + 3] = Math.min(1, h * h); }
  fillElem(o, 0);
  return { position: pos, normal: o.nrm.out(), uv: o.uv.out(), wind, index: o.idx.out(), elem: o.elem.out() };
}

/**
 * nodes -> { bark, leaves, stats }. lod: 0..2 reduces radial segments, simplifies chains, culls twigs, thins leaf cards.
 */
// ---------- recursive branching (EZ-Tree, dgreenheck, MIT — re-implemented) ----------
// Each level spawns `children` branches stratified along its parent from `start`, at `angle` from the parent,
// with radial slots shuffled so height and azimuth are uncorrelated. Sections drift by `gnarl` (stronger on thin
// wood), bend toward a growth `force` (phototropism / wind-swept / weeping with negative strength), and can be
// pulled onto a `trellis` grid (espalier). Deciduous: each branch continues from its tip as the next level;
// evergreen: no terminal shoot and child length shrinks toward the top (conical). Output = our node graph, so
// pipe-model radii, leaf cards, puffing, LODs and impostors all work unchanged.
export function trellisNearest(tr, q) {
  const x0 = -tr.width / 2, x1 = tr.width / 2, y0 = 0, y1 = tr.height;
  const cx = Math.max(x0, Math.min(x1, q[0])), cy = Math.max(y0, Math.min(y1, q[1]));
  const hy = Math.min(y1, Math.max(y0, Math.round(cy / tr.spacing) * tr.spacing));
  const vx = Math.min(x1, Math.max(x0, x0 + Math.round((cx - x0) / tr.spacing) * tr.spacing));
  const a = [cx, hy, tr.z], b = [vx, cy, tr.z];
  return v3.dist(q, a) < v3.dist(q, b) ? a : b;
}
export function growRecursive(p) {
  const rng = makeRng(p.seed * 31 + 7);
  const L = Math.max(0, Math.min(4, Math.round(p.levels ?? 3)));
  const len = p.lengths || [4, 2.5, 1.2, 0.4], kids = p.children || [7, 6, 4], ang = p.angles || [0, 60, 50, 45];
  const start = p.starts || [0, 0.35, 0.25, 0.2], gn = p.gnarls || [0.04, 0.08, 0.12, 0.15], secs = p.sections || [10, 7, 5, 3];
  const ever = p.treeType === 'evergreen', fdir = v3.norm(p.forceDir || [0, 1, 0]), fs = p.force ?? 0;
  const tr = p.trellis?.on ? p.trellis : null;
  const nodes = [{ pos: [0, 0, 0], parent: -1, children: [] }];
  const add = (pos, parent) => { const i = nodes.length; nodes.push({ pos, parent, children: [] }); nodes[parent].children.push(i); return i; };
  const rotTo = (d, target, step) => { const ax = v3.cross(d, target), s = v3.len(ax); if (s < 1e-6) return d; const full = Math.atan2(s, v3.dot(d, target)); return v3.norm(v3.rot(d, v3.mul(ax, 1 / s), Math.max(-full, Math.min(full, step)))); };
  const queue = [];
  const stems = Math.max(1, Math.round(p.stems ?? 1));
  for (let s = 0; s < stems; s++) {
    const az = s * 2.39996 + rng() * 0.5, spread = stems > 1 ? (p.stemSpread ?? 0.1) : 0;
    const base = stems > 1 ? add([Math.cos(az) * spread, 0, Math.sin(az) * spread], 0) : 0;
    const lean = (p.lean ?? 0) + (stems > 1 ? (p.stemLean ?? 0.5) * 0.5 : 0);
    queue.push({ node: base, dir: v3.norm([Math.cos(az) * Math.sin(lean), Math.cos(lean), Math.sin(az) * Math.sin(lean)]), length: len[0] * rng.range(0.85, 1.1), level: 0, rel: 1 });
  }
  let guard = 0;
  while (queue.length && nodes.length < 24000 && guard++ < 20000) {
    const b = queue.shift(), n = Math.max(2, Math.round(secs[Math.min(3, b.level)])), sl = b.length / n;
    let d = b.dir, node = b.node; const sec = [{ node, dir: d }];
    for (let i = 1; i <= n; i++) {
      const t = i / n, rr = b.rel * (1 - 0.7 * t); // relative radius proxy (thin wood bends more)
      const pos = v3.add(nodes[node].pos, v3.mul(d, sl));
      if (pos[1] < 0) pos[1] = 0;
      node = add(pos, node); sec.push({ node, dir: d });
      const g = gn[Math.min(3, b.level)] * Math.max(1, 1 / Math.sqrt(Math.max(0.05, rr)));
      d = v3.norm(v3.rot(d, v3.norm(v3.rot(v3.perp(d), d, rng() * 6.283)), rng.signed() * g));
      if (fs) d = rotTo(d, fs > 0 ? fdir : v3.mul(fdir, -1), Math.abs(fs) / Math.max(0.08, rr) * 0.6);
      if (b.level > 0 && (p.droop || p.climb)) { d = rotTo(d, [0, -1, 0], (p.droop ?? 0) * b.level * 0.06); d = rotTo(d, [0, 1, 0], (p.climb ?? 0) * t * t * 0.25); } // proctree: branches drop, tips climb back up
      if (tr) { const q = trellisNearest(tr, pos), dist = v3.dist(q, pos); if (dist > 1e-3 && dist < tr.maxDist) d = rotTo(d, v3.norm(v3.sub(q, pos)), tr.strength * (1 - dist / tr.maxDist) / Math.max(0.08, rr));
        if (tr.flatten) { const zz = d[2] * (1 - tr.flatten) + (tr.z + 0.06 - pos[2]) * tr.flatten * 0.8; d = v3.norm([d[0], d[1], zz]); } } // espalier: also train shoots into the trellis plane
    }
    if (b.level >= L) continue;
    const lv = b.level + 1, cnt = Math.max(0, Math.round(kids[Math.min(2, b.level)] * (b.level === 0 ? 1 : rng.range(0.8, 1.2))));
    const st = start[Math.min(3, lv)], slots = shuffle([...Array(cnt).keys()], rng), off = rng();
    for (let k = 0; k < cnt; k++) {
      const tpos = st + ((k + rng()) / cnt) * (1 - st), si = Math.min(sec.length - 1, Math.max(1, Math.round(tpos * (sec.length - 1))));
      const pd = sec[si].dir, az = 2 * Math.PI * (off + (slots[k] + rng.signed() * 0.5) / cnt);
      const side = v3.norm(v3.rot(v3.perp(pd), pd, az)), a = (ang[Math.min(3, lv)] * Math.PI) / 180 * rng.range(0.85, 1.15);
      const cd = v3.norm(v3.add(v3.mul(pd, Math.cos(a)), v3.mul(side, Math.sin(a))));
      queue.push({ node: sec[si].node, dir: cd, length: len[Math.min(3, lv)] * rng.range(0.8, 1.15) * (ever ? Math.max(0.15, 1 - tpos) : 1), level: lv, rel: b.rel * 0.6 * (1 - 0.7 * tpos) });
    }
    if (!ever) queue.push({ node: sec[sec.length - 1].node, dir: sec[sec.length - 1].dir, length: len[Math.min(3, lv)] * 0.8, level: lv, rel: b.rel * 0.3 });
  }
  return nodes;
}
// Whorled spruce (mode 'whorl'), after SmartCore's TreeGrower (github.com/SamG-Coder/SmartCoreScene1, MIT):
// one straight stem to the tip; whorls of boughs every ~0.4–0.56 m (scaled to the tree), long at the foot and
// short at the top. Low boughs droop under their own weight and lift at the tip, high ones reach up. Each bough
// carries short sprays slanting forward to either side and sprays hanging under it — a spruce's boughs are
// curtains, not shelves. Output = our node graph, so pipe radii, needle cards, LODs and impostors all work.
export function growWhorl(p) {
  const rng = makeRng(p.seed * 53 + 11), H = p.height ?? 12, S = p.spread ?? 5, k = H / 12;
  const nodes = [{ pos: [0, 0, 0], parent: -1, children: [] }];
  const add = (pos, parent) => { const i = nodes.length; nodes.push({ pos, parent, children: [] }); nodes[parent].children.push(i); return i; };
  const top = [rng.signed() * 0.01 * H, H, rng.signed() * 0.01 * H], segs = Math.max(8, Math.round(H / 0.6)), stem = [0];
  for (let i = 1; i <= segs; i++) stem.push(add(v3.mul(top, i / segs), stem[i - 1]));
  const droopK = p.droop ?? 0.42, hang = p.hanging ?? 1, pieces = 4;
  let turn = rng() * 6.283;
  for (let up = 0.09 * H; up < 0.985 * H; up += rng.range(0.38, 0.56) * k * (p.whorlStep ?? 1)) {
    const share = up / H, base = stem[Math.min(segs, Math.round(share * segs))], from = nodes[base].pos;
    const length = 0.5 * S * Math.pow(1 - share, 0.8) * rng.range(0.86, 1.1) + 0.18 * k, boughs = share > 0.9 ? 4 : Math.round(p.boughs ?? 6);
    turn += rng.range(0.3, 0.9);
    for (let b = 0; b < boughs; b++) {
      const hd = turn + (6.283 * (b + rng.range(-0.18, 0.18))) / boughs, out = [Math.cos(hd), 0, Math.sin(hd)];
      const lift = 0.55 * share - 0.1, droop = droopK * (1 - 0.6 * share);
      const at = (t) => v3.add(v3.add(from, v3.mul(out, length * t)), [0, length * (lift * t - droop * t * t + 0.22 * droop * t * t * t), 0]);
      let prev = base;
      for (let q = 1; q <= pieces; q++) {
        const t0 = (q - 1) / pieces, a = at(t0), bpos = at(q / pieces), way = v3.norm(v3.sub(bpos, a)), side = v3.norm(v3.cross([0, 1, 0], way));
        const i = add(bpos, prev), halfWide = (0.2 + 0.1 * (1 - share)) * k * (1 - 0.55 * t0);
        for (let h = 0; h < Math.round(2 * hang); h++) { // hanging curtain
          const down = v3.norm(v3.add(v3.add([0, -1, 0], v3.mul(way, rng.range(0.1, 0.5))), v3.mul(side, rng.range(-0.35, 0.35))));
          const hl = rng.range(0.45, 0.95) * (0.45 + 0.75 * (1 - share)) * (1 - 0.4 * t0) * 0.5 * k;
          add(v3.add(v3.add(v3.lerp(a, bpos, rng()), v3.mul(side, halfWide * rng.range(-0.8, 0.8))), v3.mul(down, hl)), i);
        }
        if (q > 1 || share < 0.7) for (const hand of [-1, 1]) { // sprays slanting forward to either side, hanging a little
          const sw = v3.norm(v3.add(v3.add(v3.mul(way, 0.75), v3.mul(side, hand * 0.85)), [0, -rng.range(0.25, 0.6), 0]));
          add(v3.add(a, v3.mul(sw, halfWide * rng.range(1.5, 2.3))), i);
        }
        prev = i;
      }
    }
  }
  for (let n = 0; n < 4; n++) add(v3.add(top, v3.mul(v3.norm(v3.add([0, 1, 0], v3.mul([rng.signed(), rng.signed(), rng.signed()], 0.35))), 0.4 * k)), stem[segs]); // leader sprays
  return nodes;
}

// trellis lattice as bark-like geometry (rigid: zero wind weights)
export function trellisMesh(tr, lod = 0) {
  const P = [], N = [], U = [], W = [], C = [], I = [], r = tr.radius ?? 0.02, seg = lod >= 2 ? 4 : 6;
  const bar = (a, b) => {
    const d = v3.norm(v3.sub(b, a)), e1 = v3.perp(d), e2 = v3.cross(d, e1), base = P.length / 3, Lb = v3.dist(a, b);
    for (const [q, v] of [[a, 0], [b, 1]]) for (let j = 0; j <= seg; j++) { const t = (j / seg) * Math.PI * 2, n = v3.add(v3.mul(e1, Math.cos(t)), v3.mul(e2, Math.sin(t))); const pp = v3.add(q, v3.mul(n, r)); P.push(...pp); N.push(...n); U.push(j / seg, v * Lb); W.push(0, 0, 0, 0); C.push(0.55, 0.38, 0.24); }
    for (let j = 0; j < seg; j++) { const a0 = base + j, b0 = base + j + 1, c0 = base + seg + 1 + j, d0 = c0 + 1; I.push(a0, b0, c0, b0, d0, c0); }
  };
  for (let y = 0; y <= tr.height + 1e-6; y += tr.spacing) bar([-tr.width / 2, y, tr.z], [tr.width / 2, y, tr.z]);
  for (let x = -tr.width / 2; x <= tr.width / 2 + 1e-6; x += tr.spacing) bar([x, 0, tr.z], [x, tr.height, tr.z]);
  return { position: new Float32Array(P), normal: new Float32Array(N), uv: new Float32Array(U), wind: new Float32Array(W), color: new Float32Array(C), index: new Uint32Array(I) };
}

// godot-vegetator idea: "interpolate" extra leaves between neighbouring leaf cards, so a sparse branch structure
// still gets a dense, continuous canopy. Copies a card, moves it to a midpoint between it and a nearby card, spins it.
export function interpolateLeaves(L, amount, seed = 1, grown = null) { // grown: the same cards on the grown tree, which settle who fills the gap between whom
  const stride = L.cardStride || 4, nCards = Math.floor(L.position.length / 3 / stride);
  if (!nCards || amount <= 0) return L;
  const ipc = Math.round(L.index.length / nCards), add = Math.round(nCards * amount), rng = makeRng(seed * 97 + 3);
  const cen = new Float32Array(nCards * 3);
  for (let c = 0; c < nCards; c++) for (let v = 0; v < stride; v++) for (let q = 0; q < 3; q++) cen[c * 3 + q] += L.position[(c * stride + v) * 3 + q] / stride;
  let ref = cen; if (grown?.length >= nCards * stride * 3) { ref = new Float32Array(nCards * 3); for (let c = 0; c < nCards; c++) for (let v = 0; v < stride; v++) for (let q = 0; q < 3; q++) ref[c * 3 + q] += grown[(c * stride + v) * 3 + q] / stride; }
  const cell = 0.25, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let c = 0; c < nCards; c++) { const k = key(ref[c * 3], ref[c * 3 + 1], ref[c * 3 + 2]); (grid.get(k) || grid.set(k, []).get(k)).push(c); }
  const P = Array.from(L.position), N = Array.from(L.normal), U = Array.from(L.uv), W = Array.from(L.wind), Cc = Array.from(L.color), I = Array.from(L.index), E = L.elem ? Array.from(L.elem) : null;
  for (let n = 0; n < add; n++) {
    const i = Math.floor(rng() * nCards), rx = ref[i * 3], ry = ref[i * 3 + 1], rz = ref[i * 3 + 2], cx = cen[i * 3], cy = cen[i * 3 + 1], cz = cen[i * 3 + 2];
    let j = -1, bd = 1e9;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const c of grid.get(`${Math.floor(rx / cell) + dx},${Math.floor(ry / cell) + dy},${Math.floor(rz / cell) + dz}`) || []) { if (c === i) continue; const d = (ref[c * 3] - rx) ** 2 + (ref[c * 3 + 1] - ry) ** 2 + (ref[c * 3 + 2] - rz) ** 2; if (d < bd && rng() < 0.7) { bd = d; j = c; } }
    if (j < 0) continue;
    const t = rng.range(0.35, 0.65), tx = (cen[j * 3] - cx) * t, ty = (cen[j * 3 + 1] - cy) * t, tz = (cen[j * 3 + 2] - cz) * t;
    const ang = rng.signed() * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang), sc = rng.range(0.8, 1.05), base = P.length / 3;
    for (let v = 0; v < stride; v++) {
      const o = (i * stride + v) * 3, lx = (P[o] - cx) * sc, ly = (P[o + 1] - cy) * sc, lz = (P[o + 2] - cz) * sc;
      P.push(cx + tx + lx * ca + lz * sa, cy + ty + ly, cz + tz - lx * sa + lz * ca);
      N.push(N[o] * ca + N[o + 2] * sa, N[o + 1], -N[o] * sa + N[o + 2] * ca);
      U.push(U[(i * stride + v) * 2], U[(i * stride + v) * 2 + 1]);
      for (let q = 0; q < 4; q++) W.push(W[(i * stride + v) * 4 + q]);
      for (let q = 0; q < 3; q++) Cc.push(Cc[o + q] * 0.88); // interpolated leaves sit inside → a touch darker
      if (E) E.push(E[i * stride + v]);
    }
    const first = Math.min(...Array.from({ length: ipc }, (_, k) => L.index[i * ipc + k]));
    for (let k = 0; k < ipc; k++) I.push(L.index[i * ipc + k] - first + base);
  }
  return { ...L, position: new Float32Array(P), normal: new Float32Array(N), uv: new Float32Array(U), wind: new Float32Array(W), color: new Float32Array(Cc), index: new Uint32Array(I), ...(E ? { elem: new Float32Array(E) } : {}) };
}
const ss01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// ---------- thick trunks (v16) ----------
// p.trunk = { form: 'oak' | 'baobab' | 'buttress' | 'gnarled', radius (m), flare, lobes, depth, lobeH (m), twist,
// lumps, limb, segs }. The trunk radius is set, not grown (the pipe model makes a thin trunk for a sparse crown):
// a profile up the trunk (flared foot, bottle swell, taper) × a cross-section shape (root buttresses / plank fins,
// twisting lobes and grooves, burls). Main limbs are thickened by `limb` toward their base, capped under the trunk.
function trunkForm(tk, seed) {
  if (!tk || !tk.form || tk.form === 'none') return null;
  const rng = makeRng(seed * 97 + 5), R = tk.radius ?? 0.6, form = tk.form;
  const n = Math.max(0, Math.round(tk.lobes ?? (form === 'buttress' ? 7 : form === 'gnarled' ? 4 : 5)));
  const depth = tk.depth ?? (form === 'buttress' ? 2.4 : form === 'gnarled' ? 0.5 : form === 'oak' ? 0.55 : 0);
  const lobeH = tk.lobeH ?? (form === 'buttress' ? 4.5 : 1.2), lumps = tk.lumps ?? 0.06, twist = tk.twist ?? 0, flare = tk.flare ?? 0.6;
  const fins = [...Array(n)].map((_, k) => ({ a: (2 * Math.PI * (k + rng.range(-0.3, 0.3))) / Math.max(1, n), h: rng.range(0.55, 1.05), w: rng.range(0.7, 1.3), c: rng.range(-0.25, 0.25) }));
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // radius up the trunk (y: height, top: where the crown starts)
  const radius = (y, top) => {
    const tb = Math.max(0, y) / Math.max(0.5, top), foot = Math.pow(Math.max(0, 1 - y / Math.max(0.3, lobeH * 0.6)), 2);
    let k = 1 + flare * foot;
    if (form === 'baobab') k *= (0.72 + 0.48 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + tb * 0.92)), 0.7)) * (1 - 0.5 * sm(0.78, 1.05, tb));
    else if (form === 'buttress') k *= 1 - 0.3 * sm(0, 1, tb);
    else k *= 1 - 0.32 * sm(0, 1, tb);
    return R * k;
  };
  // cross-section multiplier at height y, angle a
  const shape = (y, a) => {
    let k = 1;
    if (form === 'buttress' || form === 'oak') for (const f of fins) {
      const hh = f.h * lobeH, fall = Math.pow(Math.max(0, 1 - y / hh), form === 'buttress' ? 1.5 : 2.2);
      if (fall <= 0) continue;
      const d = wrap(a - f.a - f.c * Math.sin(y * 1.3)), g = Math.pow(Math.max(0, Math.cos(d)), form === 'buttress' ? 60 / f.w : 9 / f.w);
      k += depth * f.h * fall * g;
    }
    if (form === 'gnarled' && n) { const t = Math.pow(0.5 + 0.5 * Math.cos(n * (a - twist * y) + ph[0]), 1.6); k *= 1 + depth * (t - 0.4) * (0.75 + 0.25 * Math.sin(y * 2.1 + ph[1])); }
    if (form === 'baobab') k *= 1 + 0.05 * Math.cos(7 * a + ph[2] + 0.3 * y) + 0.03 * Math.cos(13 * a + ph[3]);
    if (lumps) k *= 1 + lumps * (0.5 * Math.sin(3 * a + ph[0] + 1.7 * y) + 0.3 * Math.sin(5 * a + ph[1] - 2.3 * y) + 0.2 * Math.sin(2 * a + ph[2] + 0.9 * y));
    return Math.max(0.35, k);
  };
  // hollow (v17): a cavity opening on one side (angle ph[3]), from 0.25 m up to 0.25 + hollow × 2.2 m: the wall dents
  // deep inward and is darkened (COLOR_0), reading as a rotten-out hollow without changing the topology
  const hol = tk.hollow ?? 0, hy0 = 0.25, hy1 = 0.25 + hol * 2.2;
  const cavity = (y, a) => { if (hol <= 0 || y < hy0 - 0.2 || y > hy1 + 0.2) return 0; const d = Math.abs(wrap(a - ph[3])), ey = Math.abs((y - (hy0 + hy1) / 2) / ((hy1 - hy0) / 2 + 0.1)); return ss01(1, 0.75, Math.hypot(d / (0.45 + 0.35 * hol), ey)); };
  const shape0 = shape;
  const shapeH = (y, a) => shape0(y, a) * (1 - 0.82 * cavity(y, a));
  const mean = form === 'buttress' ? 1 + depth * 0.12 : 1;
  return { radius, shape: shapeH, cavity, limb: tk.limb ?? 1.6, limbFrac: tk.limbFrac ?? 0, segs: tk.segs ?? (form === 'buttress' ? 44 : 30), mean };
}

export function meshTree(nodes, p, lod = 0) {
  const rng = makeRng(p.seed * 7 + 13);
  const r = computeRadii(nodes, p);
  const chains = buildChains(nodes, p.grow?.r0 || r);
  /* v38: part-grown (core/growth.js): every fixed distance below shrinks with the plant, so the mesh keeps its structure */
  let H = 0.01; for (const n of nodes) H = Math.max(H, n.pos[1]); const realH = H, gr = p.grow || null, gk = gr?.k ?? 1; if (gr) H = gr.H * gk;
  // crown centre for spherical leaf normals
  let cc = [0, 0, 0], cn = 0;
  for (const n of nodes) if (!n.children.length) { cc = v3.add(cc, n.pos); cn++; }
  cc = cn ? v3.mul(cc, 1 / cn) : [0, H * 0.6, 0];

  // v23 wood budget: `detail` (1 = default) scales tube sides, how many rings a bend keeps, which twigs are drawn and
  // how many leaf cards there are; the per-LOD factors below are leaner than before (most of a broadleaf tree's
  // triangles were limb wood hidden in the leaves)
  const detail = Math.max(0.25, Math.min(2, p.detail ?? 1)), leafy = p.leaves !== false && (p.leafDensity ?? 0.5) > 0;
  const segMul = ([1, 0.5, 0.36, 0.3][lod] ?? 0.3) * Math.sqrt(detail);
  const woodBy = [0, 0, 0, 0, 0], woodSeg = new Array(12).fill(0); // triangles by branch level / by tube sides (stats)
  const simp = ((p.simplify || 4) * ([1.6, 3.2, 5.5, 8][lod] ?? 8) * Math.PI) / 180 / detail;
  const cullR = p.twigRadius * ((p.leafHang ? [1, 1.35, 1.9, 2.6].map((k) => k * (p.strandCull ?? 0)) : [p.cullTwigs ?? (leafy ? 1.12 : 0), 1.6, 2.2, 3.0])[lod] ?? 3.0) / Math.min(1.5, Math.max(0.6, detail)) * (p.canopy === 'clumps' || p.canopy === 'anime' ? 3 : 1); // clumped canopies hide the fine twigs
  const tf0 = trunkForm(p.trunk, p.seed), tf = tf0 && gr ? { ...tf0, radius: (y, top) => tf0.radius(y / gk, top / gk) * gr.r, shape: (y, a) => tf0.shape(y / gk, a), cavity: (y, a) => tf0.cavity(y / gk, a) } : tf0, finalR = new Float32Array(nodes.length);
  // v17: deadwood (dead limbs broken off part-way: no leaves, grey wood, nothing beyond the break), bark darkening
  // (hollows, dead wood) and the trunk's rings, kept for the ivy to climb on
  const drng = makeRng(p.seed * 5 + 3), removed = new Uint8Array(nodes.length), dead = new Uint8Array(nodes.length);
  const darkRanges = [], darkV = [];
  let trunkRings = null; const tAge = p.trunkAge ?? 0; // v35
  const markSub = (n0) => { const st = [n0]; while (st.length) { const n = st.pop(); removed[n] = 1; for (const c of nodes[n].children) st.push(c); } };
  const rootR = r[0];
  const info = new Array(nodes.length); // {g, phase, level}
  // sway weight gained along a chain of each level. The weight is the whole branch motion (v21.1: the shader no longer
  // multiplies it by the level), so a limb moves exactly with its parent where it is attached, and it grows as t^1.8:
  // a limb bends like a held rod — no hinge at its base.
  const levelK = [0, 0.35, 0.4, 0.25];
  const texWorld = p.barkTexWorld || 1;
  const bark = newOut();
  let tris = 0, chainCount = 0;
  // chains are produced parent-first (stack pop order guarantees parent node info exists before child chain)
  chains.sort((a, b) => a.level - b.level);
  // v19: every chain is a wind element (Pivot Painter): pivot = where it leaves its parent, x = toward its tip,
  // extent = its length, parent = the chain it grows from. Ids are fixed by the full chain list, so all LODs agree.
  const nodeChain = new Int32Array(nodes.length).fill(-1);
  chains.forEach((c, ci) => { for (const n of c.nodes) nodeChain[n] = ci; });
  const pivots = chains.map((c, ci) => {
    const ids = c.parentNode >= 0 ? [c.parentNode, ...c.nodes] : c.nodes, a = nodes[ids[0]].pos, b = nodes[ids[ids.length - 1]].pos;
    let ext = 0; for (let i = 1; i < ids.length; i++) ext += v3.dist(nodes[ids[i]].pos, nodes[ids[i - 1]].pos);
    const par = c.parentNode >= 0 ? nodeChain[c.parentNode] : -1;
    return { pivot: a.slice(), x: ext > 1e-6 ? v3.norm(v3.sub(b, a)) : [0, 1, 0], extent: Math.max(1e-3, ext), parent: par < 0 ? ci : par, level: c.level, path: ids.map((i) => nodes[i].pos) }; // path: the whole centreline (v39, for the skeleton)
  });
  const skeleton = [], cuts = []; // LOD-final centrelines (collision); sawn ends (props)
  // density-AO occluders come from the growth graph, not this LOD's mesh, so every LOD gets the same shading:
  // each wood segment (silhouette area 2r × length) and each leaf-bearing node (its expected leaf area at LOD0)
  const aoSamples = [];
  if ((p.aoMode ?? 'density') === 'density') {
    const s0 = p.leafSize ?? 0.3, la = s0 * s0 * (p.leafAspect ?? 1) * (p.crossedCards ? 1.4 : 1) * 0.5;
    for (let i = 1; i < nodes.length; i++) {
      const n = nodes[i], q = nodes[n.parent].pos, rr = (r[i] + r[n.parent]) * 0.5 * (tf && nodeChain[i] >= 0 && chains[nodeChain[i]].level === 0 ? 2 : 1);
      aoSamples.push((n.pos[0] + q[0]) / 2, (n.pos[1] + q[1]) / 2, (n.pos[2] + q[2]) / 2, 2 * rr * v3.dist(n.pos, q));
      if (p.leaves && !n.stem && ((!n.children.length || n.leaf) || r[i] < p.leafMaxRadius) && !(p.cardsAtTips && n.children.length)) {
        const k = Math.min(1, (p.leafDensity ?? 0.5) * (!n.children.length ? 1.6 : 1)) * (n.leafN ?? Math.max(1, Math.round(p.leavesPerNode || 1)));
        aoSamples.push(n.pos[0], n.pos[1] + s0 * 0.4, n.pos[2], la * k);
      }
    }
  }
  // v19.11 joined limbs (limbweld.js): at LOD0–1 side limbs grow out of a hole left in the parent instead of
  // overlapping it. Pass 1 prepares every chain's centreline as before; pass 2 meshes parent-first, so each parent
  // gets the rings its limbs' joints need, and each limb is joined to a parent that is already meshed.
  const weldOn = (p.weldLimbs ?? true) && lod <= 1;
  const weldMinR = (p.weldMin ?? 1) * (lod === 0 ? Math.max(2 * p.twigRadius, 0.055 * rootR, 0.0018 * H) : Math.max(3.2 * p.twigRadius, 0.11 * rootR, 0.008 * H)); // limbs on limbs: only the ones big enough to see
  const weldMinTrunk = (p.weldMin ?? 1) * (lod === 0 ? Math.max(1.25 * p.twigRadius, 0.012 * rootR) : Math.max(2.5 * p.twigRadius, 0.05 * rootR, 0.004 * H)); // limbs on the trunk: nearly all (a socket costs ~30 triangles)
  const prep = new Array(chains.length);
  for (let ci = 0; ci < chains.length; ci++) {
    const ch = chains[ci];
    const par = ch.parentNode >= 0 ? info[ch.parentNode] : null;
    const gAttach = par ? par.g : 0;
    const phase = par ? (ch.level === 1 ? rng() : (par.phase + rng.signed() * 0.12 + 1) % 1) : 0;
    // chain length
    const ids = ch.parentNode >= 0 ? [ch.parentNode, ...ch.nodes] : ch.nodes;
    let total = 0; const cum = [0];
    for (let i = 1; i < ids.length; i++) { total += v3.dist(nodes[ids[i]].pos, nodes[ids[i - 1]].pos); cum.push(total); }
    const k = levelK[Math.min(ch.level, 3)];
    ids.forEach((id, i) => {
      if (ch.parentNode >= 0 && i === 0) return;
      const t = total > 0 ? cum[i] / total : 0;
      info[id] = { g: ch.level === 0 ? 0 : Math.min(1, gAttach + Math.pow(t, 1.5) * k), phase, level: ch.level };
    });
    if (ch.level > 0 && r[ch.nodes[0]] < cullR) continue;
    if (ch.parentNode >= 0 && (removed[ch.parentNode] || dead[ch.parentNode])) { for (const id of ch.nodes) markSub(id); continue; }
    let isDead = false;
    if ((p.deadwood ?? 0) > 0 && ch.level >= 1 && ch.level <= 2 && ch.parentNode > 0 && drng() < p.deadwood * (ch.level === 1 ? 1 : 0.6)) {
      const cut = Math.max(1, Math.floor((ids.length - 1) * drng.range(0.25, 0.7)));
      for (let i = cut + 1; i < ids.length; i++) markSub(ids[i]);
      ids.length = cut + 1; for (let i = 1; i < ids.length; i++) dead[ids[i]] = 1; isDead = true;
    }
    // simplify: keep ends, branching points, bends
    const keep = [], NF = gr ? gr.full : nodes; // (v38: which rings a limb gets is settled on the full-grown tree)
    let skipped = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (i === 0 || i === ids.length - 1) { keep.push(i); continue; }
      const dir = v3.norm(v3.sub(NF[ids[i + 1]].pos, NF[id].pos));
      const prevKept = NF[ids[keep[keep.length - 1]]].pos;
      const dPrev = v3.norm(v3.sub(NF[id].pos, prevKept));
      const ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(dir, dPrev))));
      // a ring where a side branch leaves — only for branches thick enough to see where they start (the rest sit within a hair of the simplified line)
      const branching = lod === 0 && nodes[id].children.length > 1 && nodes[id].children.some((c) => c !== ids[i + 1] && r[c] > Math.max(1.6 * p.twigRadius, 0.3 * r[id]) * (gr ? 1.0001 : 1));
      const lvA = ch.level >= 2 ? 1.6 : 1; // twigs keep fewer rings
      if (ang > simp * lvA || skipped >= (lod ? 8 : 5) || branching || (ch.level === 0 && NF[id].pos[1] < (gr ? gr.H : H) * 0.08)) { keep.push(i); skipped = 0; } else skipped++;
    }
    const trunk = tf && (ch.level === 0 || ch.parentNode === 0); // thick-trunk chains (incl. extra stems from the root)
    let top = H; // where the crown starts on a trunk chain: its first branching node
    if (trunk) for (const id of ch.nodes) if (nodes[id].children.length > 1 && NF[id].pos[1] > 0.4) { top = NF[id].pos[1] * gk; break; }
    let pts = [], rad = [], attr = [], whole = gr?.live ? [] : null; // whole: the same points on the full-grown tree
    const parentR = ch.parentNode >= 0 ? (finalR[ch.parentNode] || r[ch.parentNode]) : 0;
    keep.forEach((i, kk) => {
      const id = ids[i];
      let rr = (ch.parentNode >= 0 && i === 0) ? r[ch.nodes[0]] : r[id];
      const y = NF[id].pos[1] * gk; // (a height on the grown tree, so a limb is as thick as it should be for its place)
      if (trunk) rr = Math.max(rr, y <= top ? tf.radius(y, top) : tf.radius(top, top) * Math.exp(-(y - top) / Math.max(0.6 * gk, 0.12 * H)));
      else if (ch.level === 0) rr *= 1 + (p.flare || 0) * Math.pow(Math.max(0, 1 - y / (0.18 * H)), 2);
      else if (tf && ch.parentNode >= 0) { // main limbs: thicker toward the base, never thicker than 0.8 × where they leave
        const t = keep.length > 1 ? kk / (keep.length - 1) : 0;
        const pr = parentR || rr;
        rr *= 1 + (tf.limb - 1) * Math.pow(1 - t, 1.2) * (ch.level === 1 ? 1 : 0.45);
        if (ch.level === 1 && tf.limbFrac) rr = Math.max(rr, tf.limbFrac * pr * Math.pow(1 - t, 1.3)); // limbs start as a share of the trunk
        rr = Math.min(rr, 0.8 * pr);
      }
      if (!(ch.parentNode >= 0 && i === 0)) rr *= (ch.level === 0 || trunk) ? (p.trunkScale ?? 1) * (tAge > 0 && !tf ? ageGirth(tAge) : 1) : Math.max(p.twigRadius / Math.max(1e-5, rr), (p.branchScale ?? 1) * (ch.level === 1 ? Math.sqrt(p.trunkScale ?? 1) : 1)); // v19 thickness controls (main limbs follow the trunk part-way)
      if (!(ch.parentNode >= 0 && i === 0)) finalR[id] = rr; // the joint node belongs to the parent chain
      pts.push(nodes[id].pos); whole?.push(NF[id].pos);
      rad.push(rr);
      const inf = info[id] || { g: gAttach };
      attr.push([Math.min(ch.level, 3) / 3, inf.g, phase]);
    });
    // v17 limb collar: where a limb leaves a thicker parent it swells into it (bark collar), over extra rings near
    // the joint, instead of poking out of the parent as a plain tube
    // v19 smooth stems (AMD's Hermite-spline stems): where a chain turns more than 12° at a point, add Catmull-Rom
    // points around it (2 per kinked segment at LOD0, 1 at LOD1) — gnarled limbs bend instead of kinking; straight
    // stretches get nothing, so it costs little
    if (!gr?.live && (p.splineStems ?? (p.mode === 'rec' || p.mode === 'wp')) && lod === 0 && !trunk && ch.level <= 2 && pts.length > 2) {
      const P2 = [pts[0]], R2 = [rad[0]], A2 = [attr[0]], nIns = 1;
      const turn = (i) => i <= 0 || i >= pts.length - 1 ? 0 : Math.acos(Math.max(-1, Math.min(1, v3.dot(v3.norm(v3.sub(pts[i], pts[i - 1])), v3.norm(v3.sub(pts[i + 1], pts[i]))))));
      for (let i = 0; i < pts.length - 1; i++) {
        if (Math.max(turn(i), turn(i + 1)) > 0.45 && v3.dist(pts[i], pts[i + 1]) > 6 * rad[i]) { // only long, sharply bent pieces
          const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
          for (let k = 1; k <= nIns; k++) { const t = k / (nIns + 1), t2 = t * t, t3 = t2 * t; P2.push([0, 1, 2].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3))); R2.push(rad[i] + (rad[i + 1] - rad[i]) * t); A2.push(attr[i]); }
        }
        P2.push(pts[i + 1]); R2.push(rad[i + 1]); A2.push(attr[i + 1]);
      }
      pts = P2; rad = R2; attr = A2;
    }
    // the centreline a joined limb uses (no collar: the joint's band and smoothing take its place)
    const wb = weldOn && !trunk && ch.parentNode > 0 && ch.level > 0 && pts.length > 1 ? { pts: pts.slice(), rad: rad.slice(), attr: attr.slice() } : null;
    const collar = gr?.live ? 0 : p.collar ?? 0.7;
    if (!trunk && ch.parentNode >= 0 && collar > 0 && lod < 3 && rad.length > 1) {
      const pr = parentR, rb = rad[Math.min(1, rad.length - 1)];
      if (pr > rb * 1.25 && rb > p.twigRadius * 2.5) {
        const reach = pr + 2.5 * rb, P2 = [pts[0]], R2 = [rad[0]], A2 = [attr[0]];
        let d0 = 0;
        for (let i = 1; i < pts.length; i++) {
          const L = v3.dist(pts[i - 1], pts[i]);
          if (d0 < reach) for (const D of [0.55 * pr, pr, pr + 0.6 * rb, pr + 1.4 * rb, reach]) { const t = (D - d0) / L; if (t > 0.02 && t < 0.98) { P2.push(v3.lerp(pts[i - 1], pts[i], t)); R2.push(rad[i - 1] + (rad[i] - rad[i - 1]) * t); A2.push(attr[i - 1]); } }
          d0 += L; P2.push(pts[i]); R2.push(rad[i]); A2.push(attr[i]);
        }
        let d = 0;
        for (let i = 0; i < P2.length; i++) {
          if (i) d += v3.dist(P2[i - 1], P2[i]);
          const w = 1 - ss01(pr * 0.9, reach, d), target = Math.min(0.92 * pr, R2[i] * (1 + collar * 1.3));
          R2[i] += (Math.max(R2[i], target) - R2[i]) * w;
        }
        pts = P2; rad = R2; attr = A2;
      }
    }
    if ((ch.level === 0 || trunk) && p.flatCut !== 'both') { pts.unshift(v3.add(pts[0], [0, (trunk ? -0.25 : -0.08) * gk, 0])); rad.unshift(rad[0]); attr.unshift(attr[0]); whole?.unshift(v3.add(whole[0], [0, trunk ? -0.25 : -0.08, 0])); }
    if (!(p.flatCut && (ch.level === 0 || trunk || nodes[ch.nodes[ch.nodes.length - 1]].cut))) { rad[rad.length - 1] *= isDead ? 0.8 : 0.35; if (wb) wb.rad[wb.rad.length - 1] *= isDead ? 0.8 : 0.35; } // broken stubs end blunt (v19 props: sawn ends stay full)
    if (trunk) { // finer rings up a shaped trunk (fins, lobes, swell need them)
      const step = Math.max(0.06 * gk, Math.min(0.5 * gk, H / 52)) / Math.sqrt(detail) * ([1, 1.8, 3, 4][lod] ?? 4), P2 = [], R2 = [], A2 = [];
      for (let i = 0; i < pts.length; i++) {
        P2.push(pts[i]); R2.push(rad[i]); A2.push(attr[i]);
        if (i === pts.length - 1) break;
        const m = Math.floor((whole ? v3.dist(whole[i], whole[i + 1]) * gk : v3.dist(pts[i], pts[i + 1])) / step + 1e-7);
        for (let q = 1; q < m; q++) { const t = q / m; P2.push(v3.lerp(pts[i], pts[i + 1], t)); R2.push(rad[i] + (rad[i + 1] - rad[i]) * t); A2.push(attr[i]); }
      }
      pts = P2; rad = R2; attr = A2;
    }
    const aged = tAge > 0 && ch.level === 0 && !trunk && !p.flatCut && lod < 3;
    if (aged) { // rings enough to show the ribs and swellings, up to where the crown closes round the stem
      const step = Math.max(0.08 * gk, H / (32 + 20 * tAge)) * ([1, 1.8, 3.2][lod] ?? 3), P2 = [], R2 = [], A2 = [];
      for (let i = 0; i < pts.length; i++) { P2.push(pts[i]); R2.push(rad[i]); A2.push(attr[i]); if (i === pts.length - 1 || (whole ? whole[i][1] * gk : pts[i][1]) > H * 0.62) continue; const m = Math.floor((whole ? v3.dist(whole[i], whole[i + 1]) * gk : v3.dist(pts[i], pts[i + 1])) / step + 1e-7); for (let q = 1; q < m; q++) { const t = q / m; P2.push(v3.lerp(pts[i], pts[i + 1], t)); R2.push(rad[i] + (rad[i + 1] - rad[i]) * t); A2.push(attr[i]); } }
      pts = P2; rad = R2; attr = A2;
    }
    const dedupe = (o) => { const keepI = [0]; for (let i = 1; i < o.pts.length; i++) if (v3.dist(o.pts[i], o.pts[keepI[keepI.length - 1]]) > 1e-4 * (gr ? 0.02 : 1)) keepI.push(i); if (keepI.length < o.pts.length) { o.pts = keepI.map((i) => o.pts[i]); o.rad = keepI.map((i) => o.rad[i]); o.attr = keepI.map((i) => o.attr[i]); } return o; }; // no zero-length pieces (bad normals)
    ({ pts, rad, attr } = dedupe({ pts, rad, attr }));
    if (pts.length < 2) continue;
    if (wb) dedupe(wb);
    const baseSegs = p.radialSegs || 10;
    let segs = Math.max(3, Math.round(baseSegs * segMul * Math.pow(0.66, Math.min(ch.level, 4)) * Math.max(0.6, Math.min(1.15, Math.sqrt(rad[0] / Math.max(1e-4, rootR)) * 1.6))));
    if (trunk) segs = Math.max(segs, Math.round(tf.segs * 0.8 * segMul)); // the bark's relief is in the texture; the shape needs fewer sides than v16 gave it
    if (aged) segs = Math.max(segs, Math.round((9 + 6 * Math.sqrt(tAge) + 5 * tAge * tAge) * segMul));
    const uRep = Math.max(1, Math.round((2 * Math.PI * rad[0] * (trunk ? tf.mean : 1)) / texWorld * 2));
    woodBy[Math.min(4, ch.level)] += 2 * segs * (pts.length - 1); woodSeg[Math.min(11, segs)] += 2 * segs * (pts.length - 1);
    prep[ci] = { pts, rad, attr, segs, uRep, trunk, aged, isDead, wb: wb && wb.pts.length > 1 ? wb : null };
  }
  // ----- pass 2: mesh parent-first; each parent gets a socket per joined limb, each joined limb its strip -----
  const kidsOf = chains.map(() => []), socks = new Map();
  if (weldOn) chains.forEach((c, ci) => { if (prep[ci]?.wb) { const pc = nodeChain[c.parentNode]; if (pc >= 0 && prep[pc]) kidsOf[pc].push(ci); } });
  const kneeSegs = 6; // limbs with fewer sides get the light joint: foot ring straight to the first ring, no knee ring
  const deadQuads = [], jointsAt = [], jointLog = []; // jointLog (debug): every candidate limb → 'ok' or why it kept the overlap
  let welded = 0;
  for (let ci = 0; ci < chains.length; ci++) {
    const pr = prep[ci];
    if (!pr) continue;
    const ch = chains[ci], { segs, uRep, trunk, isDead } = pr, sock = socks.get(ci);
    let { pts, rad, attr } = pr;
    if (sock) {
      ({ pts, rad, attr } = sock.kid);
      // wind: nothing may move apart at the joint. The limb's level weight (branch sway, leaf flutter) starts at its
      // parent's and reaches its own over three rings; a limb on another limb also takes that limb's phase, so the two
      // sway as one (a limb on the trunk keeps its own phase: the trunk's branch sway is 0). The whole-tree bend is
      // phase-free for trees (uBody in the wind shader).
      const pa = sock.foot[0].wd; // the parent's wind data where this limb stands on it
      attr = attr.map((a, i) => [pa[0] + (a[0] - pa[0]) * Math.min(1, i / 3), a[1], pa[0] > 0 ? pa[2] : a[2]]);
    }
    let old = null; if (pr.aged || (trunk && tAge > TRUNK_AGE && ch.level === 0)) { // v35 where its limbs leave, in the tube's own frame
      const F = tubeFrames(pts), limbs = []; for (let k = 0; k < chains.length; k++) { const q = chains[k]; if (!prep[k] || q.parentNode < 0 || nodeChain[q.parentNode] !== ci) continue; const at = nodes[q.parentNode].pos, d = v3.norm(v3.sub(nodes[q.nodes[Math.min(1, q.nodes.length - 1)]].pos, at)); let b = 0, bd = Infinity; for (let i = 0; i < pts.length; i++) { const e = v3.dist(pts[i], at); if (e < bd) { bd = e; b = i; } } const s = Math.min(0.8, prep[k].rad[Math.min(1, prep[k].rad.length - 1)] / Math.max(1e-4, rad[b])); if (s > 0.12) limbs.push({ y: at[1] / gk, a: Math.atan2(v3.dot(d, F.B[b]), v3.dot(d, F.N[b])), s }); }
      old = agedTrunk(trunk ? tAge - TRUNK_AGE : tAge, p.seed, H / gk, limbs); if (gr) { const f = old; old = (y, a) => 1 + (f(y / gk, a) - 1) * gr.old; }
    }
    const shapeY = trunk ? (old ? (y, a) => tf.shape(y, a) * old(y, a) : (y, a) => tf.shape(y, a)) : old;
    const before = bark.idx.n, v0 = bark.vcount;
    fillElem(bark, 0);
    tubeMesh(bark, pts, rad, segs, (i) => attr[i], uRep, texWorld, shapeY ? (i, a) => shapeY(pts[i][1], a) : null, sock ? sock.uvT : null);
    fillElem(bark, ci);
    if (weldOn && kidsOf[ci].length) {
      const rec = { pts, rad, shape: shapeY, S: arcLen(pts), F: tubeFrames(pts), segs, row: segs + 1, v0, idx0: before, n: pts.length, uRep, uvT: sock ? sock.uvT : null };
      const onTrunk = ch.level === 0 || trunk;
      const cut = cutSockets(bark, rec, kidsOf[ci].map((k) => ({ id: k, wb: prep[k].wb, segs: prep[k].segs, uRep: prep[k].uRep, knee: prep[k].segs >= kneeSegs })),
        { minR: onTrunk ? weldMinTrunk : weldMinR, flare: p.collar ?? 0.7, texWorld, log: (k, why) => jointLog.push({ elem: k, level: chains[k].level, parentLevel: ch.level, why }) });
      for (const [k, s] of cut.socks) socks.set(k, s);
      deadQuads.push(...cut.dead);
      fillElem(bark, ci);
    }
    if (sock) { // strip: foot ring (on the parent) → knee → this limb's first ring
      const vd0 = bark.vcount, a0 = attr[0];
      bridgeSocket(bark, sock, v0, (kind, wd) => (kind === 'ring' ? a0 : [a0[0], 0.5 * (wd[1] + a0[1]), a0[2]]));
      fillElem(bark, ci);
      jointsAt.push({ c0: sock.c0, axis: sock.T0, rc: sock.rc, rp: sock.Rp, elem: ci, dups: [vd0, bark.vcount], foot: sock.foot.map((q) => q.v), footX: sock.footX.flat().map((x) => x.v), sock });
      jointLog.push({ elem: ci, level: ch.level, parentLevel: chains[nodeChain[ch.parentNode]].level, why: 'ok' });
      welded++;
    }
    skeleton.push({ level: ch.level, elem: ci, pts: pts.map((q) => q.slice()), rad: rad.map((x) => x * (trunk ? tf.mean : 1)), trunk: !!trunk, dead: isDead });
    if (isDead) darkRanges.push([v0, bark.vcount]);
    if (old) for (let i = 0; i < pts.length; i++) { const K = Array.from({ length: segs + 1 }, (_, j) => old(pts[i][1], (j / segs) * Math.PI * 2)), mean = K.reduce((x, y) => x + y, 0) / K.length; K.forEach((k, j) => { const c = Math.min(0.6, (mean - k) * 1.9); if (c > 0.03) darkV.push(v0 + i * (segs + 1) + j, c); }); } // light does not reach into the furrows
    if (trunk && tf.cavity) for (let i = 0; i < pts.length; i++) for (let j = 0; j <= segs; j++) { const c = tf.cavity(pts[i][1], (j / segs) * Math.PI * 2); if (c > 0.02) darkV.push(v0 + i * (segs + 1) + j, c); }
    if (ch.level === 0 && !trunkRings) trunkRings = { v0, segs, pts: pts.slice(), rad: rad.slice() };
    if (p.flatCut && (ch.level === 0 || trunk || nodes[ch.nodes[ch.nodes.length - 1]].cut)) cuts.push({ v0, segs, n: pts.length, ends: ch.level === 0 && p.flatCut === 'both' ? [0, pts.length - 1] : [pts.length - 1] });
    tris += (bark.idx.n - before) / 3;
    chainCount++;
  }
  if (deadQuads.length) { // drop the parent quads the sockets replaced
    const I = bark.idx.a, dead = new Uint8Array(bark.idx.n / 3);
    for (const o of deadQuads) { dead[o / 3] = 1; dead[o / 3 + 1] = 1; }
    let w = 0;
    for (let t = 0; t < dead.length; t++) if (!dead[t]) { I[w++] = I[t * 3]; I[w++] = I[t * 3 + 1]; I[w++] = I[t * 3 + 2]; }
    tris -= (bark.idx.n - w) / 3; bark.idx.n = w;
  }

  // ----- leaves: cards grow from twigs (phyllotaxis), atlas variants, optional hanging strands -----
  const leaves = newOut();
  const leafVar = []; // per card: tint factor, isFlower
  let cards = 0;
  const densMul = ([1, 0.42, p.leafHang ? 0.22 : 0.32, 0.12][lod] ?? 0.12) * Math.min(1.5, Math.max(0.4, Math.pow(detail, 0.7)));
  const sizeMul = 1 / Math.sqrt(densMul) * (lod ? 0.85 : 1);
  const crossed = p.crossedCards && lod < 2;
  const stride = crossed ? 8 : 4;
  const per = Math.max(1, Math.round(p.leavesPerNode || 1));
  const GOLD = (137.508 * Math.PI) / 180;
  const leafAng = ((p.leafAngle ?? 50) * Math.PI) / 180;
  const aspect = p.leafAspect ?? 1;
  const cell = (v) => [(v % 2) * 0.5, Math.floor(v / 2) * 0.5];
  const strandOf = []; // v26 hanging strands: per card, the first card of its strand
  if (p.leaves && p.leafHang) hangStrands();
  // v26 weeping foliage: each strand is a ribbon that leaves its twig outward, arches over and hangs, `cellL` metres of
  // painted shoots per atlas cell (the cells tile end to end; cell 3 is the ragged end). _WIND.r runs 0 at the twig to
  // 0.86 at the tip, which is what the wind swings it by (uBody 4).
  function hangStrands() {
    const srng = makeRng(p.seed * 13 + 5), gl = gr?.leaf ?? 1, grow = [1, 1.5, 2.1, 2.8][lod] ?? 2.8, L0 = p.strandLen ?? 2.4, W0 = (p.strandWidth ?? 0.36) * grow * gl, cellT = (p.strandCell ?? 0.8) * grow, keep = Math.min(1, p.leafDensity * densMul), DOWN = [0, -1, 0];
    for (let i = 1; i < nodes.length; i++) {
      const n = nodes[i]; if (n.stem || removed[i] || dead[i]) continue; // strands stay where the twig under them is too thin to draw: they cover the gap
      const terminal = !n.children.length || n.leaf; if (!(terminal || r[i] < p.leafMaxRadius)) continue;
      const par = nodes[n.parent] || n, t = v3.norm(v3.sub(n.pos, par.pos)), hz = v3.norm([n.pos[0] - cc[0], 0, n.pos[2] - cc[2]]), inf = info[i] || { g: 1, phase: 0 };
      for (let k = 0; k < per; k++) {
        const R = [0, 0, 0, 0, 0, 0, 0].map(() => srng()); // the same draws at every level of detail, so the far tree is a thinned copy of the near one
        if (R[0] > keep * (terminal ? 1.5 : 1)) continue;
        const yaw = i * GOLD + k * 2.4 + R[1], side = [Math.cos(yaw), 0, Math.sin(yaw)];
        const d0 = v3.norm(v3.add(v3.add(v3.mul(t, 0.5), v3.mul(v3.norm(v3.add(side, v3.mul(hz, 0.6))), 0.9)), [0, 0.45, 0])), dn = v3.norm(v3.add(DOWN, v3.mul(side, 0.06 + 0.08 * R[2])));
        const len1 = Math.min(L0 * (0.45 + 0.75 * R[3]), (gr ? gr.full[i] : n).pos[1] - (p.strandClear ?? 0.35) - 0.5 * R[4]); if (len1 < 0.3) continue; const open = gr ? opening(gr.g, i * 16 + k, p.seed) : 1, len = gr ? Math.min(len1 * gl * open, Math.max(0.01, n.pos[1] - ((p.strandClear ?? 0.35) + 0.5 * R[4]) * gk)) : len1; /* (off the ground at every age) */
        const nC = Math.max(1, Math.round(len1 / cellT)), cl = len / nC, first = cards, tint = [srng.signed() * (p.leafTintVar ?? 0.25), srng.range(0.66, 1.12), false], ph = (inf.phase + R[5] * 0.35) % 1;
        const cuts = lod ? [0] : [0, 0.5]; for (let c = 1; c < nC; c++) cuts.push(c); if (!lod && nC === 1) cuts.push(0.75); cuts.push(nC);
        const rt0 = v3.rot(v3.norm(v3.cross(DOWN, hz)), DOWN, (R[6] - 0.5) * 2.2), tw = (R[2] - 0.5) * 1.1, rows = []; let q = n.pos;
        cuts.forEach((c, j) => { // the ribbon's edge points, shared by the cards either side of a cut
          if (j) { const mid = ((c + cuts[j - 1]) / 2) * cl, b = Math.min(1, mid / Math.min(0.75 * gl, len * 0.6)), d = v3.norm(v3.lerp(d0, dn, b * b * (3 - 2 * b))); q = v3.add(q, v3.mul(d, (c - cuts[j - 1]) * cl)); }
          const rt = v3.rot(rt0, DOWN, tw * c / nC), w = W0 * open ** 0.5 * (c === 0 ? 0.3 : 1), f = c / nC; let fn = v3.cross(rt, DOWN); if (v3.dot(fn, hz) < 0) fn = v3.mul(fn, -1);
          rows.push([v3.add(q, v3.mul(rt, -w / 2)), v3.add(q, v3.mul(rt, w / 2)), v3.norm(v3.lerp(fn, v3.norm(v3.add(hz, [0, 0.55 - 0.45 * f, 0])), p.normalBlend ?? 0.7)), f]);
        });
        const pick = Math.floor(R[1] * 97);
        for (let j = 0; j + 1 < rows.length; j++) {
          const c0 = Math.floor(cuts[j] + 1e-6), v0 = cuts[j] - c0, v1 = cuts[j + 1] - c0, [cu, cv] = cell(c0 === nC - 1 ? 3 : (pick + c0) % 3), base = leaves.vcount;
          for (const [a, vv] of [[rows[j], v0], [rows[j + 1], v1]]) for (const u of [0, 1]) { leaves.pos.push(...a[u]); leaves.nrm.push(...a[2]); leaves.uv.push(cu + 0.008 + u * 0.484, cv + 0.008 + vv * 0.484); leaves.wind.push(0.86 * a[3], inf.g, ph, 0); leaves.vcount++; }
          leaves.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3); fillElem(leaves, Math.max(0, nodeChain[i])); leafVar.push(tint); strandOf.push(first); cards++;
        }
      }
    }
  }
  if (p.leaves && !p.leafHang) {
    for (let i = 1; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.stem || removed[i] || dead[i]) continue;
      const terminal = !n.children.length || n.leaf;
      const twig = r[i] < p.leafMaxRadius;
      if (!(terminal || twig) || (p.cardsAtTips && !terminal)) continue;
      const par = nodes[n.parent] || n;
      const t = v3.norm(v3.sub(n.pos, par.pos));
      const out = v3.norm(v3.sub(n.pos, cc));
      const inf = info[i] || { g: 1, phase: rng() };
      const basePerp = v3.perp(t);
      const perN = n.leafN ?? per;
      for (let k = 0; k < perN; k++) {
        if (rng() > p.leafDensity * densMul * (terminal ? 1.6 : 1)) continue;
        const s1 = p.leafSize * rng.range(0.75, 1.25) * sizeMul * (n.leafK ?? 1);
        const side = v3.rot(basePerp, t, i * GOLD + (k * Math.PI * 2) / perN + rng.signed() * 0.3);
        let up = v3.norm(v3.add(v3.add(v3.mul(t, Math.cos(leafAng)), v3.mul(side, Math.sin(leafAng))), [rng.signed() * 0.15, -(p.leafDroop || 0) + rng.signed() * 0.1, rng.signed() * 0.15]));
        if (p.cardOut) up = v3.norm(v3.lerp(up, v3.norm(v3.add(out, [0, 0.35, 0])), p.cardOut)); // branch cards: spread over the crown surface, pointing out
        const want = v3.norm(v3.lerp([0, 1, 0], out, 0.55));
        let right = v3.cross(up, want); if (v3.len(right) < 1e-3) right = v3.perp(up);
        right = v3.norm(v3.rot(v3.norm(right), up, rng.signed() * 0.5));
        const quads = crossed ? [right, v3.norm(v3.cross(up, right))] : [right];
        const flower = (p.flowerRatio || 0) > 0 && rng() < p.flowerRatio;
        const variant = flower ? 3 : Math.floor(rng() * ((p.flowerRatio || 0) > 0 ? 3 : 4));
        const [cu, cv] = cell(variant);
        const s = gr ? s1 * opening(gr.g, i * 16 + k, p.seed, flower && p.flowerRatio < 0.9) : s1, w = s * aspect; // v38 a young tree's leaves open one by one
        const ph = (inf.phase + rng() * 0.1) % 1;
        const base0 = v3.add(n.pos, v3.mul(up, s * 0.04));
        for (const rt of quads) {
          let fn = v3.cross(rt, up);
          if (v3.dot(fn, want) < 0) fn = v3.mul(fn, -1);
          const base = leaves.vcount;
          const corners = [
            [v3.add(base0, v3.mul(rt, -w / 2)), 0, 0],
            [v3.add(base0, v3.mul(rt, w / 2)), 1, 0],
            [v3.add(v3.add(base0, v3.mul(rt, -w / 2)), v3.mul(up, s)), 0, 1],
            [v3.add(v3.add(base0, v3.mul(rt, w / 2)), v3.mul(up, s)), 1, 1],
          ];
          for (const [cp, u, vv] of corners) {
            const sn = v3.norm(v3.sub(cp, cc));
            const nn = v3.norm(v3.lerp(fn, sn, p.normalBlend ?? 0.7));
            leaves.pos.push(cp[0], cp[1], cp[2]);
            leaves.nrm.push(nn[0], nn[1], nn[2]);
            leaves.uv.push(cu + 0.008 + u * 0.484, cv + 0.008 + vv * 0.484);
            leaves.wind.push(1, inf.g, ph, 0);
            leaves.vcount++;
          }
          leaves.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
          fillElem(leaves, Math.max(0, nodeChain[i]));
          leafVar.push([rng.signed() * (p.leafTintVar ?? 0.25), rng.range(0.88, 1.08), flower]);
        }
        cards++;
      }
    }
  }
  // ----- surface roots (v17; v19 branching, after MTree's RootsFunction): roots run out from the foot, half sunk
  // and pulled to the ground, wandering, and split into thinner side roots (`rootSplits`), rigid -----
  const nRoots = Math.round((p.roots ?? 0) * ([1, 0.75, 0.5, 0.5][lod] ?? 0.5));
  if (nRoots > 0 && trunkRings) {
    const rr0 = (tf ? tf.radius(0, H) : trunkRings.rad[1] || 0.1) * 0.42, rk = gr?.r ?? 1, reach = (p.rootReach ?? 2.5) * rk, rrng = makeRng(p.seed * 11 + 9);
    const splits = (p.rootSplits ?? 0.6) * (lod >= 2 ? 0.4 : 1), stepL = 0.25 * rk * ([1, 1.6, 2.4, 3][lod] ?? 3);
    const root = (start, a, len, R0, depth, len0 = len) => {
      const n = Math.max(3, Math.round((gr ? len0 : len) / (gr ? stepL / rk : stepL))), pts = [start], rad = [R0];
      let ang = a, y = start[1];
      for (let i = 1; i <= n; i++) {
        const t = i / n, R = R0 * Math.pow(1 - t, 1.3) + 0.01 * rk;
        ang += rrng.signed() * 0.14;
        y += (R * 0.25 - y) * 0.45; // ground attraction: settle to a quarter of the radius above the soil (rest sunk)
        const q = pts[i - 1], L = len / n;
        pts.push([q[0] + Math.cos(ang) * L, y + 0.03 * rk * Math.sin(t * 9 + depth * 2 + a), q[2] + Math.sin(ang) * L]); rad.push(R);
        if (depth < 2 && i > 1 && i < n - 1 && rrng() < splits / n * 2.2) { // side root
          const side = rrng() < 0.5 ? -1 : 1;
          const yaw = ang + side * rrng.range(0.45, 0.95), share = (1 - t) * rrng.range(0.45, 0.75); root(pts[i], yaw, len * share, R * 0.72, depth + 1, len0 * share);
        }
      }
      const segs = Math.max(4, Math.round(7 * segMul * (depth ? 0.7 : 1))); // roots lie half in the soil: 7 sides is plenty
      const b = bark.idx.n;
      tubeMesh(bark, pts, rad, segs, () => [0, 0, 0], Math.max(1, Math.round((2 * Math.PI * R0) / texWorld * 2)), texWorld);
      tris += (bark.idx.n - b) / 3;
    };
    for (let k = 0; k < nRoots; k++) {
      const a0 = (2 * Math.PI * (k + rrng.range(-0.3, 0.3))) / nRoots, len = reach * rrng.range(0.6, 1.1);
      root([Math.cos(a0) * rr0 * 0.3, rr0 * 0.6, Math.sin(a0) * rr0 * 0.3], a0, len + rr0 * 1.2, rr0, 0, (len + rr0 * 1.2) / rk);
    }
  }
  // ----- ivy climbing the trunk (v17): vines walk over the trunk's own surface rings -----
  let ivyOut = null;
  if (p.ivy?.on && trunkRings && lod < 3) {
    const T = trunkRings, row = T.segs + 1, PA = bark.pos.a, NA = bark.nrm.a, nR = T.pts.length;
    const surf = (u, y) => {
      let i = 0; while (i < nR - 2 && T.pts[i + 1][1] < y) i++;
      const y0 = T.pts[i][1], y1 = T.pts[i + 1][1], f = Math.max(0, Math.min(1, (y - y0) / Math.max(1e-4, y1 - y0)));
      const at = (ri) => { const c = T.pts[ri]; let best = 0, bd = 9; for (let j = 0; j < T.segs; j++) { const q = (T.v0 + ri * row + j) * 3, d = Math.abs(Math.atan2(Math.sin(Math.atan2(PA[q + 2] - c[2], PA[q] - c[0]) - u), Math.cos(Math.atan2(PA[q + 2] - c[2], PA[q] - c[0]) - u))); if (d < bd) { bd = d; best = j; } } return (T.v0 + ri * row + best) * 3; };
      const qa = at(i), qb = at(i + 1), pos = [0, 1, 2].map((k) => PA[qa + k] + (PA[qb + k] - PA[qa + k]) * f), n = v3.norm([0, 1, 2].map((k) => NA[qa + k] + (NA[qb + k] - NA[qa + k]) * f));
      return { pos: v3.add(pos, v3.mul(n, 0.02)), n };
    };
    const topY = Math.min(T.pts[nR - 1][1], (p.ivy.height ?? 0.6) * H);
    const W = gr?.whole?.(lod), axis = (y) => { const Q = W.axis; let i = 0; while (i < Q.length - 2 && Q[i + 1][1] < y) i++; const t = Math.max(0, Math.min(1, (y - Q[i][1]) / Math.max(1e-6, Q[i + 1][1] - Q[i][1]))); return [Q[i][0] + (Q[i + 1][0] - Q[i][0]) * t, y, Q[i][2] + (Q[i + 1][2] - Q[i][2]) * t]; };
    const iv = W ? creep(W.iv, gr.ivy, W.ivyTop, (q) => { const c = axis(q[1]); return [c[0] * gk + (q[0] - c[0]) * gr.r, c[1] * gk, c[2] * gk + (q[2] - c[2]) * gr.r]; }, gk) : growIvy(surf, { seed: p.seed, vines: p.ivy.vines ?? 6, height: topY, y0: 0.02, uWrap: Math.PI * 2, du: (y) => 1 / Math.max(0.15, (tf ? tf.radius(y, H) : 0.3)), density: p.ivy.density ?? 22, leafSize: p.ivy.leafSize ?? 0.16, lod });
    if (gr?.keep) Object.assign(gr.keep, { iv, axis: T.pts.map((q) => q.slice()), ivyTop: topY });
    for (const st of iv.stems) { // v23: 3 sides and every second point (the end kept) — the stems are finger-thick and lie on the bark
      const pp = st.pts.filter((_, k) => k % 2 === 0 || k === st.pts.length - 1); if (pp.length < 2) continue;
      const b = bark.idx.n; tubeMesh(bark, pp, pp.map((_, k) => st.r * (1 - 0.6 * k / pp.length)), 3, () => [0, 0, 0], 1, texWorld); tris += (bark.idx.n - b) / 3; }
    ivyOut = newOut(); ivyLeafQuads(ivyOut, iv.leaves, H, 0.3);
  }
  // v19 props: sawn ends get a flat cap (own part, ring texture): a fan over the end ring of the tube
  let cut = null;
  if (cuts.length) {
    const PA = bark.pos.a, C = newOut();
    for (const c of cuts) for (const e of c.ends) {
      const row = c.segs + 1, ring = []; let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < c.segs; j++) { const q = (c.v0 + e * row + j) * 3; ring.push([PA[q], PA[q + 1], PA[q + 2]]); cx += PA[q]; cy += PA[q + 1]; cz += PA[q + 2]; }
      const cen = [cx / c.segs, cy / c.segs, cz / c.segs], a = ring[0], b = ring[Math.floor(c.segs / 4)];
      let nrm = v3.norm(v3.cross(v3.sub(a, cen), v3.sub(b, cen))); const along = e === 0 ? -1 : 1, prev = (c.v0 + (e === 0 ? row : (e - 1) * row)) * 3;
      if (v3.dot(nrm, v3.sub(cen, [PA[prev], PA[prev + 1], PA[prev + 2]])) < 0) nrm = v3.mul(nrm, -1);
      let Rm = 0; for (const q of ring) Rm = Math.max(Rm, v3.dist(q, cen));
      const ex = v3.norm(v3.sub(a, cen)), ey = v3.cross(nrm, ex), base = C.vcount;
      const pushV = (q) => { C.pos.push(...q); C.nrm.push(...nrm); const d = v3.sub(q, cen); C.uv.push(0.5 + v3.dot(d, ex) / (2.1 * Rm), 0.5 + v3.dot(d, ey) / (2.1 * Rm)); C.wind.push(0, 0, 0, 0); C.vcount++; };
      pushV(cen); for (const q of ring) pushV(q);
      for (let j = 0; j < c.segs; j++) { const i0 = base + 1 + j, i1 = base + 1 + ((j + 1) % c.segs); if (along > 0) C.idx.push(base, i0, i1); else C.idx.push(base, i1, i0); }
    }
    cut = finish(C, H); cut.color = new Float32Array(cut.position.length).fill(1);
    // wind order check: flip if the fan faces inward
    for (let t = 0; t < cut.index.length; t += 3) { const [i, j, k] = [cut.index[t], cut.index[t + 1], cut.index[t + 2]], P = cut.position, pa = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], fn = v3.cross(v3.sub([P[j * 3], P[j * 3 + 1], P[j * 3 + 2]], pa), v3.sub([P[k * 3], P[k * 3 + 1], P[k * 3 + 2]], pa)); if (v3.dot(fn, [cut.normal[i * 3], cut.normal[i * 3 + 1], cut.normal[i * 3 + 2]]) < 0) { cut.index[t + 1] = k; cut.index[t + 2] = j; } }
  }
  const barkOut = finish(bark, realH);
  barkOut.dark = { ranges: darkRanges, verts: darkV };
  const leafOut = finish(leaves, realH);
  leafOut.cardStride = p.leafHang ? 4 : stride; if (strandOf.length) leafOut.strandOf = strandOf;
  const age = barkAge(barkOut, skeleton, pivots, tf); if (tAge > 0 && tAge < TRUNK_AGE) { const add = 0.9 * (1 - tAge / TRUNK_AGE); for (let i = 0; i < age.length; i++) age[i] = Math.max(age[i], add); } // a sapling's trunk still wears its smooth young bark
  const occOf = bakeColors(barkOut, leafOut, leafVar, p, realH, aoSamples, age, jointsAt);
  const fill = (p.leafHang ? 0 : p.leafFill ?? 0) * (lod === 0 ? 1 : lod === 1 ? 0.5 : 0);
  let leavesF = fill > 0 ? Object.assign(interpolateLeaves(leafOut, fill, p.seed, gr?.g < 1 && gr.whole ? (gr.whole(lod).full || gr.whole(lod).leaves).position : null), { cardStride: stride }) : leafOut;
  if (fill > 0) cards = Math.floor(leavesF.position.length / 3 / stride);
  let buried = 0;
  if (p.cullInner > 0 && !p.leafHang && leavesF.position.length) { // v40 cards nobody can see (core/crown.js). Colours are baked already, so the rest looks the same; a growing tree loses the cards its grown self loses
    const n = leavesF.position.length / 12, W = gr && gr.g < 1 && gr.whole ? gr.whole(lod).kept : undefined; let keep = W?.length === n ? W : null;
    if (W === undefined) { const occ = occOf ? Float32Array.from({ length: n }, (_, q) => occOf(leavesF.position, leavesF.normal, q)) : null; keep = buriedCards(leavesF, { amount: p.cullInner, mask: p.leafMask, occ, wood: barkOut }); }
    if (gr?.keep) Object.assign(gr.keep, { kept: keep, full: leavesF });
    if (keep) { leavesF = keepCards(leavesF, keep); buried = n - leavesF.position.length / 12; cards = leavesF.position.length / 12; }
  }
  barkOut.extra = { bage: [age, 1] };
  if (p.canopy !== 'clumps' && p.canopy !== 'anime' && p.canopy !== 'puff') { // v25 true limb rotation: which two limbs carry each vertex, and how far out on them
    const pv = limbPivots(pivots, chains.map((c) => (c.parentNode >= 0 ? Math.max(finalR[c.parentNode] || 0, r[c.parentNode]) : 0)));
    Object.assign(barkOut.extra, pv(barkOut, 0)); leavesF.extra = pv(leavesF, 4);
  }
  if (p.leafOrder && leavesF.index.length) leavesF.leafOrder = leafOrders(leavesF); // v40 near cards first, six ways
  let ivy = null;
  if (ivyOut && ivyOut.vcount) { ivy = finish(ivyOut, H); const n = ivy.position.length / 3, c = new Float32Array(n * 3), ir = makeRng(p.seed + 77); for (let q = 0; q < n / 4; q++) { const k = ir.range(0.72, 1.0), t = ir.signed() * 0.08; for (let v = 0; v < 4; v++) { const o = (q * 4 + v) * 3; c[o] = Math.min(1, k * (1 + t)); c[o + 1] = k; c[o + 2] = Math.min(1, k * (1 - t)); } } ivy.color = c; ivy.cardStride = 4; }
  return {
    ...(p.shadowMesh && !(gr?.live && gr.g < 1) ? { shadow: shadowOf(leavesF, p, () => (lod < 1 ? meshTree(nodes, { ...p, leaves: false, shadowMesh: false, cullInner: 0, weldLimbs: false, ivy: null, roots: 0 }, 1).bark : barkOut)) } : {}), // v40 for the sun's shadow pass only
    ...(p.packed ? { packed: { bark: packMesh(barkOut), leaves: leavesF.index.length ? packMesh(leavesF) : null } } : {}), // v40
    bark: barkOut, leaves: leavesF, height: realH, crownCenter: cc, ivy, skeleton, pivots, cut, jointsAt, jointLog, woodBy, woodSeg,
    stats: { nodes: nodes.length, chains: chainCount, barkTris: tris, joints: welded, leafCards: cards, leafTris: leavesF.index.length / 3, buriedCards: buried },
  };
}

// v19 density AO (after MTree's density ambient occlusion): occluders are point samples — every leaf card (weight =
// its area) and every wood segment (weight = its silhouette area). A point's occlusion sums, over samples within R,
// weight × clamp(n·dir + 0.5) × e^(−d / (R/2)) / d²: roughly the solid angle of what sits in front of its normal,
// fading with distance. Real crotches, dense crown cores and the shade under big limbs, instead of an ellipsoid guess.
export function occlusionField(S, R, soft = 0.17) {
  const s2 = soft * soft, cell = R, grid = new Map(), key = (i, j, k) => ((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) | 0, lam = R * 0.5, R2 = R * R;
  for (let s = 0; s < S.length; s += 4) { const k = key(Math.floor(S[s] / cell), Math.floor(S[s + 1] / cell), Math.floor(S[s + 2] / cell)); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(s); }
  return (x, y, z, nx, ny, nz) => {
    let occ = 0; const ci = Math.floor(x / cell), cj = Math.floor(y / cell), ck = Math.floor(z / cell);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
      const a = grid.get(key(ci + di, cj + dj, ck + dk)); if (!a) continue;
      for (let q = 0; q < a.length; q++) {
        const s = a[q], dx = S[s] - x, dy = S[s + 1] - y, dz = S[s + 2] - z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > R2 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), c = (nx * dx + ny * dy + nz * dz) / d + 0.5;
        if (c > 0) occ += S[s + 3] * Math.min(1.5, c) * Math.exp(-d / lam) / (d2 + s2);
      }
    }
    return occ;
  };
}
// Baked vertex colour (COLOR_0): ambient occlusion (density AO, v19; or depth inside the crown ellipsoid with
// aoMode 'crown') + per-card tint variation.
// v25 bark age per vertex: 0 = old trunk bark … 1 = smooth young bark, from the limb's own radius against the trunk's;
// a limb starts at its parent's age and reaches its own over a few radii, so there is no line at the joint
function barkAge(bark, skeleton, pivots, tf) {
  const P = bark.position, E = bark.elem, n = P.length / 3, out = new Float32Array(n), by = new Map(skeleton.map((s) => [s.elem, s])), trunk = skeleton.find((s) => s.trunk || s.level === 0) || skeleton[0];
  if (!trunk) return out;
  const R = trunk.rad.slice().sort((a, b) => a - b)[Math.floor(trunk.rad.length * 0.6)] * (tf ? 0.7 : 1), sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const ageOf = (rad) => 1 - sm(0.12 * R, 0.85 * R, rad);
  const near = (s, x, y, z) => { let bd = Infinity, rad = s.rad[0], along = 0, acc = 0; for (let i = 0; i + 1 < s.pts.length; i++) { const a = s.pts[i], b = s.pts[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L2 = dx * dx + dy * dy + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / L2)), ex = a[0] + dx * t - x, ey = a[1] + dy * t - y, ez = a[2] + dz * t - z, d = ex * ex + ey * ey + ez * ez, L = Math.sqrt(L2); if (d < bd) { bd = d; rad = s.rad[i] + (s.rad[i + 1] - s.rad[i]) * t; along = acc + L * t; } acc += L; } return [rad, along]; };
  const base = new Map(), baseAge = (e) => { // the parent's age where this limb leaves it
    if (base.has(e)) return base.get(e); base.set(e, 0); const pv = pivots[e], q = pv && by.get(pv.parent); let a = 0;
    if (q && pv.parent !== e) a = own(q, pv.parent, ...pv.pivot); base.set(e, a); return a; };
  const own = (s, e, x, y, z) => { const [rad, along] = near(s, x, y, z), a = ageOf(rad); if (s.level === 0) return a; return baseAge(e) + (a - baseAge(e)) * sm(0, 4 * s.rad[0], along); };
  for (let v = 0; v < n; v++) { const e = E[v] | 0, s = by.get(e); out[v] = s ? own(s, e, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]) : 0; }
  return out;
}
// v25 limb pivots for the wind: pivA = the main limb a vertex hangs on, pivB = the branch on that limb: xyz = where it
// joins its parent (rest pose, metres), w = 1 − how far out along it the vertex sits (so a missing attribute, which
// reads as (0, 0, 0, 1), means "does not turn"). Deeper twigs and leaf cards ride on both. Cards get one value each.
function limbPivots(pivots, baseR) {
  const par = (e, x, y, z) => { const q = pivots[e], o = Math.min(baseR[e], q.extent * 0.4); return Math.max(0, Math.min(1, ((x - q.pivot[0]) * q.x[0] + (y - q.pivot[1]) * q.x[1] + (z - q.pivot[2]) * q.x[2] - o) / Math.max(1e-3, q.extent - o))); };
  const path = pivots.map((q, e) => { const L = []; let c = e; for (let g = 0; g < 32 && pivots[c].level > 0; g++) { L.push(c); if (pivots[c].parent === c) break; c = pivots[c].parent; } return L.reverse(); }); // main limb first
  return (g, stride) => {
    const S = g.strandOf, P = g.position, n = P.length / 3, A = new Float32Array(n * 4), B = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) {
      const L = path[g.elem[v] | 0] || [], b = S ? S[Math.floor(v / 4)] * 4 : stride ? v - (v % stride) : v, x = stride ? (P[b * 3] + P[b * 3 + 3]) / 2 : P[v * 3], y = stride ? (P[b * 3 + 1] + P[b * 3 + 4]) / 2 : P[v * 3 + 1], z = stride ? (P[b * 3 + 2] + P[b * 3 + 5]) / 2 : P[v * 3 + 2];
      [A, B].forEach((O, k) => { const e = L[k]; if (e === undefined) { O[v * 4 + 3] = 1; return; } const q = pivots[e], nx = L[k + 1]; O.set(q.pivot, v * 4); O[v * 4 + 3] = 1 - (nx === undefined ? par(e, x, y, z) : par(e, ...pivots[nx].pivot)); });
    }
    return { pivA: [A, 4], pivB: [B, 4] };
  };
}
function bakeColors(bark, leaves, leafVar, p, H, woodSamples = [], age = null, joints = []) {
  const ao = p.ao ?? 0.75, dens = (p.aoMode ?? 'density') === 'density';
  const L = leaves.position;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < L.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], L[i + k]); mx[k] = Math.max(mx[k], L[i + k]); }
  const has = L.length > 0;
  const c = has ? mn.map((v, k) => (v + mx[k]) / 2) : [0, H * 0.6, 0];
  const e = has ? mn.map((v, k) => Math.max(0.05, (mx[k] - v) / 2)) : [1, 1, 1];
  const depth = (x, y, z) => Math.hypot((x - c[0]) / e[0], (y - c[1]) / e[1], (z - c[2]) / e[2]); // 0 centre .. ~1 crown surface
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lc = new Float32Array(L.length);
  // density AO: occluder samples = leaf cards + wood; evaluated once per card (at its centre, its own card excluded)
  let field = null, cardOcc = null, occOf = null;
  const AOK = p.aoDensityK ?? 0.14;
  if (dens && woodSamples.length) {
    const LN = leaves.normal, nq = Math.floor(L.length / 12);
    const R = Math.max(0.5, Math.min(3, 0.3 * (has ? Math.max(...e) : H * 0.4)));
    field = occlusionField(woodSamples, R, Math.max(0.08, (p.leafSize ?? 0.3) * 0.6));
    cardOcc = new Float32Array(nq);
    occOf = (L, LN, q) => { const o = q * 12; let nx = 0, ny = 0, nz = 0; for (let v = 0; v < 4; v++) { nx += LN[o + v * 3]; ny += LN[o + v * 3 + 1]; nz += LN[o + v * 3 + 2]; } const l = Math.hypot(nx, ny, nz) || 1; return Math.exp(-AOK * field((L[o] + L[o + 3] + L[o + 6] + L[o + 9]) / 4, (L[o + 1] + L[o + 4] + L[o + 7] + L[o + 10]) / 4, (L[o + 2] + L[o + 5] + L[o + 8] + L[o + 11]) / 4, nx / l, ny / l, nz / l)); };
    for (let q = 0; q < nq; q++) cardOcc[q] = occOf(L, LN, q);
  }
  const S = leaves.strandOf; // a strand is shaded as one: its cards' mean, deeper at the top, brighter toward the hanging end
  if (S && cardOcc) { const sum = new Map(); S.forEach((s, q) => { const e2 = sum.get(s) || [0, 0]; e2[0] += cardOcc[q]; e2[1]++; sum.set(s, e2); }); S.forEach((s, q) => { const [a, m] = sum.get(s); cardOcc[q] = a / m; }); }
  for (let v = 0; v < L.length / 3; v++) {
    const [tv, br, flower] = leafVar[Math.floor(v / 4)] || [0, 1, false];
    let occ = field ? 0.15 + 0.85 * cardOcc[Math.floor(v / 4)] : 0.28 + 0.72 * sm(0.1, 1.0, depth(L[v * 3], L[v * 3 + 1], L[v * 3 + 2]));
    occ *= 0.85 + 0.15 * Math.min(1, L[v * 3 + 1] / H);
    const a = (1 - ao * (1 - occ) * (flower ? 0.5 : 1)) * (S ? 0.74 + 0.36 * sm(0, 0.6, leaves.wind[v * 4]) : 1);
    const tint = flower ? [1, 1, 1] : [1 + 0.28 * tv, 1 + 0.1 * tv, 1 - 0.22 * tv];
    if (!flower) { const sun = sm(0.35, 0.85, field ? cardOcc[Math.floor(v / 4)] : occ), k = (p.leafWear ?? 0.5) * 2; tint[0] *= 1 + k * (0.09 - 0.16 * sun); tint[1] *= 1 + k * (0.05 - 0.08 * sun); tint[2] *= 1 - k * 0.1 * (1 - sun); } // v34: shade leaves are thin and pale yellow-green, sun leaves thick and deep green
    for (let k = 0; k < 3; k++) lc[v * 3 + k] = Math.min(1, a * br * tint[k]);
  }
  leaves.color = lc;
  const B = bark.position, BN = bark.normal, bc = new Float32Array(B.length), tv = p.barkTint ?? 0.5, alg = p.barkAlgae ?? 0.4;
  for (let v = 0; v < B.length / 3; v++) {
    const x = B[v * 3], y = B[v * 3 + 1], z = B[v * 3 + 2];
    let occ;
    if (field) occ = 0.3 + 0.7 * Math.exp(-AOK * field(x, y, z, BN[v * 3], BN[v * 3 + 1], BN[v * 3 + 2]));
    else { occ = has ? 0.45 + 0.55 * sm(0.2, 1.1, depth(x, y, z)) : 1; if (has) occ = Math.max(occ, 1 - sm(mn[1] - 0.4, mn[1] + 0.3, y)); } // trunk below the crown stays lit
    occ *= 0.62 + 0.38 * Math.min(1, Math.max(0, y) / 0.35); // soil contact darkening
    const a = 1 - ao * (1 - occ);
    // v16: large-scale tone variation across the wood (breaks up the bark tile's repetition on big trunks) and a
    // green algae film low on the shaded (−z) side, darker and greener toward the ground
    const n = 0.5 * Math.sin(x * 1.7 + y * 0.9 + 1.3) * Math.sin(z * 1.9 - y * 0.6 + 0.4) + 0.3 * Math.sin(x * 4.1 - z * 3.3 + y * 2.2) + 0.2 * Math.sin(y * 5.3 + x * 2.9);
    const k = 1 - 0.18 * tv * n, g = alg * sm(1.8, 0.2, y) * sm(0.1, -0.7, BN ? BN[v * 3 + 2] : 0) * (0.6 + 0.4 * Math.sin(x * 3.1 + y * 2.3));
    bc[v * 3] = Math.min(1, a * k * (1 - 0.32 * g)); bc[v * 3 + 1] = Math.min(1, a * k * (1 - 0.04 * g)); bc[v * 3 + 2] = Math.min(1, a * k * (1 - 0.42 * g));
  }
  // v25: rain-splashed soil at the foot, moss creeping up from it, shaded crotches, and a hint of the young bark's colour
  const dirt = p.barkDirt ?? 0.6, hs = Math.min(1.2, 0.09 * H + 0.1);
  for (let v = 0; v < B.length / 3; v++) {
    const x = B[v * 3], y = B[v * 3 + 1], z = B[v * 3 + 2], w = 0.5 + 0.5 * Math.sin(x * 9 + Math.sin(z * 7) * 2), d = dirt * (1 - sm(0.05 * hs, hs * (0.35 + 0.5 * w), y)), m = dirt * 0.8 * (1 - sm(hs * 0.4, hs * (1.2 + w), y)) * sm(0.45, 0.8, 0.5 + 0.5 * Math.sin(x * 5.3 + z * 4.1 + y * 3.7));
    const yg = (age ? age[v] : 0) * 0.14;
    bc[v * 3] *= (1 - 0.42 * d) * (1 - 0.45 * m) * (1 + yg * 0.6); bc[v * 3 + 1] *= (1 - 0.5 * d) * (1 - 0.12 * m) * (1 + yg); bc[v * 3 + 2] *= (1 - 0.6 * d) * (1 - 0.6 * m) * (1 + yg * 0.4);
  }
  for (const j of joints) { // the crotch: the parent and the limb's foot just round the joint, darkest above it
    const R = 2.6 * j.rc, c = j.c0; if (j.rc < 0.012) continue;
    for (let v = 0; v < B.length / 3; v++) { const dx = B[v * 3] - c[0], dy = B[v * 3 + 1] - c[1], dz = B[v * 3 + 2] - c[2]; if (Math.abs(dx) > R || Math.abs(dy) > R || Math.abs(dz) > R) continue; const d = Math.hypot(dx, dy, dz), k = 1 - 0.34 * ao * (1 - sm(0.9 * j.rc, R, d)) * (dy > 0 ? 1 : 0.55); bc[v * 3] *= k; bc[v * 3 + 1] *= k; bc[v * 3 + 2] *= k; }
  }
  for (let i = 0; i < bc.length; i++) bc[i] = Math.min(1, bc[i]);
  if (bark.dark) { // dead wood: paler, greyer; hollows: dark
    for (const [a, b] of bark.dark.ranges) for (let v = a; v < b; v++) { const m = (bc[v * 3] + bc[v * 3 + 1] + bc[v * 3 + 2]) / 3; bc[v * 3] = Math.min(1, m * 1.18); bc[v * 3 + 1] = Math.min(1, m * 1.15); bc[v * 3 + 2] = Math.min(1, m * 1.12); }
    const D = bark.dark.verts; for (let i = 0; i < D.length; i += 2) { const v = D[i], k = 1 - 0.85 * D[i + 1]; bc[v * 3] *= k; bc[v * 3 + 1] *= k * 0.97; bc[v * 3 + 2] *= k * 0.95; }
    delete bark.dark;
  }
  bark.color = bc; return occOf; // how open a card stands (1 … 0)
}

export const TREE_PRESETS = {
  // ---- trees ----
  'Broadleaf (oak)': { mode: 'sc', seed: 7, attractors: 1400, crownShape: 'ellipsoid', crownRadius: 3.2, crownHeight: 4.2, hollow: 0.45, trunkHeight: 2.2, influence: 1.6, kill: 0.42, step: 0.2, tropism: 0.02, jitter: 0.2, twigRadius: 0.012, thickness: 1.0, flare: 0.8, radialSegs: 12, leaves: true, crossedCards: true, normalBlend: 0.75, simplify: 4, maxIter: 220, maxNodes: 9000, pipeExp: 2.3, barkTexWorld: 1, ao: 0.75, leafTintVar: 0.25, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, lean: 0, stems: 1, leafSize: 0.36, leafDensity: 0.5, leafMaxRadius: 0.03, leafDroop: 0.1, gnarl: 0.12, leafStyle: 'broadleaf', barkStyle: 'oak', leafHue: 105 },
  'Autumn maple': { mode: 'sc', seed: 31, attractors: 1300, crownShape: 'ellipsoid', crownRadius: 2.8, crownHeight: 4.4, hollow: 0.4, trunkHeight: 2, influence: 1.5, kill: 0.4, step: 0.2, tropism: 0.03, jitter: 0.22, twigRadius: 0.012, thickness: 1.0, flare: 0.8, radialSegs: 12, leaves: true, crossedCards: true, normalBlend: 0.75, simplify: 4, maxIter: 220, maxNodes: 9000, pipeExp: 2.3, barkTexWorld: 1, ao: 0.75, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, lean: 0, gnarl: 0, stems: 1, leafSize: 0.34, leafDensity: 0.5, leafMaxRadius: 0.03, leafDroop: 0.05, leafTintVar: 0.9, leafStyle: 'maple', barkStyle: 'oak', leafHue: 24 },
  'Birch (tall)': { mode: 'sc', seed: 21, attractors: 900, crownShape: 'heart', crownRadius: 1.7, crownHeight: 5.5, hollow: 0.3, trunkHeight: 3.2, influence: 1.3, kill: 0.36, step: 0.18, tropism: -0.06, jitter: 0.25, leaves: true, crossedCards: true, normalBlend: 0.75, simplify: 4, maxIter: 220, maxNodes: 9000, barkTexWorld: 1, ao: 0.75, leafTintVar: 0.25, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, gnarl: 0, stems: 1, twigRadius: 0.008, thickness: 0.8, flare: 0.4, radialSegs: 10, leafSize: 0.24, leafDensity: 0.55, leafMaxRadius: 0.022, leafDroop: 0.35, pipeExp: 2.5, lean: 0.12, leafStyle: 'broadleaf', barkStyle: 'birch', leafHue: 95 },
  'Weeping willow': { mode: 'sc', seed: 12, attractors: 1300, crownShape: 'umbrella', crownRadius: 3.1, crownHeight: 3.2, hollow: 0.35, trunkHeight: 2.3, influence: 1.5, kill: 0.4, step: 0.2, tropism: -0.1, jitter: 0.2, twigRadius: 0.009, thickness: 1.25, radialSegs: 12, leaves: true, crossedCards: false, simplify: 4, maxIter: 220, maxNodes: 9000, pipeExp: 2.3, barkTexWorld: 1, ao: 0.75, leafTintVar: 0.25, lean: 0, stems: 1, leafSize: 0.6, leafDensity: 0.4, strandClear: 0.55, leafMaxRadius: 0.035, leafHang: true, strandLen: 3.4, strandWidth: 0.34, strandCull: 1.15, leavesPerNode: 2, normalBlend: 0.7, gnarl: 0.18, flare: 1, puffLod: false, leafStyle: 'willow', barkStyle: 'oak', leafHue: 82 },
  'Conifer': { mode: 'sc', seed: 3, attractors: 1600, crownShape: 'cone', crownRadius: 2.2, crownHeight: 7, hollow: 0, trunkHeight: 0.8, influence: 1.1, kill: 0.3, step: 0.16, tropism: -0.12, jitter: 0.12, leaves: true, crossedCards: true, simplify: 4, barkTexWorld: 1, ao: 0.75, leavesPerNode: 2, lean: 0, gnarl: 0, stems: 1, twigRadius: 0.008, thickness: 1.2, flare: 0.5, radialSegs: 10, leafSize: 0.5, leafDensity: 0.7, leafMaxRadius: 0.025, leafDroop: 0.35, leafAngle: 20, leafAspect: 0.85, normalBlend: 0.8, maxIter: 300, maxNodes: 12000, pipeExp: 2.2, leafStyle: 'needle', barkStyle: 'pine', leafHue: 130, leafTintVar: 0.12 },
  'L-system: ABOP tree': { mode: 'ls', seed: 5, axiom: 'FFFA', rules: 'A=[&FL!A]/////[&FL!A]///////[&FL!A]\nF=S/////F\nS=F', iterations: 6, angle: 22.5, stepLen: 0.2, lengthDecay: 0.86, jitter: 6, tropism: -0.03, thickness: 1.0, leaves: true, crossedCards: true, normalBlend: 0.75, maxIter: 220, barkTexWorld: 1, ao: 0.75, leafTintVar: 0.25, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, lean: 0, gnarl: 0, stems: 1, twigRadius: 0.01, flare: 0.6, radialSegs: 10, leafSize: 0.32, leafDensity: 0.55, leafMaxRadius: 0.03, leafDroop: 0.15, simplify: 3, pipeExp: 2.2, maxNodes: 60000, leafStyle: 'broadleaf', barkStyle: 'oak', leafHue: 110 },
  // ---- bushes ----
  'Rounded shrub': { mode: 'sc', seed: 11, attractors: 900, crownShape: 'dome', crownRadius: 1.1, crownHeight: 1.5, hollow: 0.45, trunkHeight: 0.12, influence: 0.8, kill: 0.2, step: 0.08, tropism: 0.02, jitter: 0.3, thickness: 1.0, leaves: true, crossedCards: true, normalBlend: 0.75, maxIter: 220, pipeExp: 2.3, ao: 0.75, leafTintVar: 0.25, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, lean: 0, gnarl: 0, twigRadius: 0.005, flare: 0.1, radialSegs: 7, simplify: 5, maxNodes: 9000, barkTexWorld: 0.4, leafSize: 0.2, leafDensity: 0.65, leafMaxRadius: 0.018, leafDroop: 0.05, stems: 5, stemSpread: 0.12, stemLean: 0.9, leafStyle: 'broadleaf', barkStyle: 'smooth', leafHue: 115 },
  'Boxwood hedge': { mode: 'sc', seed: 4, attractors: 1500, crownShape: 'box', crownRadius: 0.9, crownHeight: 1.2, hollow: 0, trunkHeight: 0.08, influence: 0.6, kill: 0.16, step: 0.07, tropism: 0.0, jitter: 0.35, thickness: 1.0, leaves: true, crossedCards: true, maxIter: 220, pipeExp: 2.3, ao: 0.75, leafAngle: 50, leafAspect: 1, lean: 0, gnarl: 0, twigRadius: 0.004, flare: 0.05, radialSegs: 6, simplify: 6, maxNodes: 12000, barkTexWorld: 0.3, leafSize: 0.13, leafDensity: 0.75, leafMaxRadius: 0.014, leavesPerNode: 3, normalBlend: 0.85, stems: 6, stemSpread: 0.25, stemLean: 0.5, leafStyle: 'small', barkStyle: 'smooth', leafHue: 120, leafTintVar: 0.15 },
  'Flowering bush': { mode: 'sc', seed: 19, attractors: 900, crownShape: 'dome', crownRadius: 1, crownHeight: 1.4, hollow: 0.4, trunkHeight: 0.1, influence: 0.8, kill: 0.2, step: 0.08, tropism: 0.03, jitter: 0.3, thickness: 1.0, leaves: true, crossedCards: true, normalBlend: 0.75, maxIter: 220, pipeExp: 2.3, ao: 0.75, leafTintVar: 0.25, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, lean: 0, gnarl: 0, twigRadius: 0.005, flare: 0.1, radialSegs: 7, simplify: 5, maxNodes: 9000, barkTexWorld: 0.4, leafSize: 0.22, leafDensity: 0.6, leafMaxRadius: 0.018, stems: 4, stemSpread: 0.1, stemLean: 0.8, flowerRatio: 0.3, leafStyle: 'flowering', barkStyle: 'smooth', leafHue: 110, flowerHue: 330 },
  'Fern clump': { mode: 'ls', seed: 2, axiom: '[&&X]/////[&&X]/////[&&&X]/////[&&X]/////[&&X]/////[&X]', rules: 'X=F+[[X]-X]-F[-FX]+X\nF=FF', iterations: 4, angle: 25, stepLen: 0.045, lengthDecay: 0.95, jitter: 5, tropism: 0.015, thickness: 1.0, leaves: true, maxIter: 220, ao: 0.75, lean: 0, gnarl: 0, stems: 1, twigRadius: 0.003, flare: 0, radialSegs: 5, leafSize: 0.13, leafDensity: 0.55, leafMaxRadius: 0.008, crossedCards: false, normalBlend: 0.5, leafAngle: 70, leafAspect: 0.8, leavesPerNode: 2, simplify: 6, pipeExp: 2.4, barkTexWorld: 0.3, maxNodes: 60000, leafStyle: 'fern', barkStyle: 'smooth', leafHue: 105, leafTintVar: 0.15 },
};
// bushes: every bush defaults to a short trunk (multi-stem clump from the ground)
export const BUSH_DEFAULTS = { mode: 'sc', trunkHeight: 0.1, stems: 5, stemSpread: 0.12, stemLean: 0.8, twigRadius: 0.005, flare: 0.1, radialSegs: 7, simplify: 5, maxNodes: 9000, barkTexWorld: 0.4, barkStyle: 'smooth', hollow: 0.4, influence: 0.8, kill: 0.2, step: 0.08, jitter: 0.3, tropism: 0.02 };
const B = (o) => ({ ...TREE_PRESETS['Rounded shrub'], ...BUSH_DEFAULTS, ...o });
Object.assign(TREE_PRESETS, {
  'Juniper': B({ seed: 41, attractors: 1200, crownShape: 'dome', crownRadius: 1.3, crownHeight: 1.1, hollow: 0.2, stems: 7, stemLean: 1.2, tropism: -0.02, leafStyle: 'needle', leafHue: 150, leafSize: 0.3, leafDensity: 0.75, leafAngle: 20, leafAspect: 0.85, leafTintVar: 0.1, leafMaxRadius: 0.018, barkStyle: 'pine' }),
  'Hydrangea': B({ seed: 23, attractors: 900, crownShape: 'dome', crownRadius: 1.0, crownHeight: 1.2, stems: 8, leafStyle: 'hydrangea', leafHue: 112, leafSize: 0.3, leafDensity: 0.5, leafMaxRadius: 0.02, flowerRatio: 0.28, flowerHue: 215 }),
  'Holly': B({ seed: 8, attractors: 1100, crownShape: 'cone', crownRadius: 0.9, crownHeight: 1.8, hollow: 0, stems: 3, stemLean: 0.3, leafStyle: 'holly', leafHue: 125, leafSize: 0.2, leafDensity: 0.7, leafMaxRadius: 0.016, flowerRatio: 0.15, flowerHue: 358, leafTintVar: 0.1 }),
  'Blueberry': B({ seed: 15, attractors: 800, crownShape: 'dome', crownRadius: 0.8, crownHeight: 0.9, stems: 6, gnarl: 0.15, leafStyle: 'berry', leafHue: 105, leafSize: 0.18, leafDensity: 0.6, leafMaxRadius: 0.014, flowerRatio: 0.22, flowerHue: 228 }),
  'Rose bush': B({ seed: 27, attractors: 850, crownShape: 'umbrella', crownRadius: 1.1, crownHeight: 1.3, stems: 6, stemLean: 1.5, tropism: -0.06, leafStyle: 'flowering', leafHue: 115, leafSize: 0.2, leafDensity: 0.55, leafMaxRadius: 0.016, flowerRatio: 0.3, flowerHue: 352 }),
  'Sage scrub': B({ seed: 33, attractors: 700, crownShape: 'dome', crownRadius: 1.2, crownHeight: 0.8, hollow: 0.3, stems: 9, stemLean: 1.4, gnarl: 0.3, barkStyle: 'oak', leafStyle: 'sage', leafHue: 95, leafSize: 0.22, leafDensity: 0.6, leafMaxRadius: 0.016, leafTintVar: 0.12, ao: 0.6 }),
  'Azalea': B({ seed: 52, attractors: 1000, crownShape: 'dome', crownRadius: 0.9, crownHeight: 1.0, hollow: 0.35, stems: 6, leafStyle: 'flowering', leafHue: 118, leafSize: 0.17, leafDensity: 0.7, leafMaxRadius: 0.015, leavesPerNode: 3, flowerRatio: 0.5, flowerHue: 318 }),
});
// ---- recursive-branching presets (EZ-Tree model) ----
const R = (o) => ({ ...TREE_PRESETS['Broadleaf (oak)'], mode: 'rec', treeType: 'deciduous', levels: 3, stems: 1, lean: 0, forceDir: [0, 1, 0], force: 0.01, trellis: { on: false }, simplify: 2, ...o });
const TR = (o) => ({ on: true, show: true, flatten: 0.6, z: -0.12, width: 3.2, height: 2.6, spacing: 0.5, strength: 0.07, maxDist: 1.4, radius: 0.018, ...o });
Object.assign(TREE_PRESETS, {
  'Ash (recursive)': R({ seed: 12, lengths: [4.5, 3.0, 1.3, 0.45], children: [8, 5, 4], angles: [0, 55, 50, 40], starts: [0, 0.45, 0.3, 0.2], gnarls: [0.03, 0.08, 0.12, 0.15], sections: [10, 7, 5, 3], leafSize: 0.32, leafDensity: 0.55, leafMaxRadius: 0.028 }),
  'Aspen (recursive)': R({ seed: 5, lengths: [8, 2.0, 0.9, 0.3], children: [16, 4, 3], angles: [0, 40, 45, 40], starts: [0, 0.5, 0.25, 0.2], gnarls: [0.02, 0.1, 0.14, 0.15], sections: [14, 6, 4, 3], barkStyle: 'aspen', leafHue: 85, leafSize: 0.26, leafMaxRadius: 0.024, pipeExp: 2.5 }),
  'Pine (evergreen recursive)': R({ seed: 9, treeType: 'evergreen', levels: 2, lengths: [9, 3.2, 0.7], children: [44, 7], angles: [0, 100, 45], starts: [0, 0.25, 0.1], gnarls: [0.015, 0.05, 0.1], sections: [16, 6, 3], force: -0.004, leafStyle: 'needle', barkStyle: 'pine', leafHue: 140, leafSize: 0.34, leafDensity: 0.7, leafAngle: 25, leafMaxRadius: 0.03, leafTintVar: 0.12 }),
  'Norway spruce (drop + climb)': R({ seed: 31, treeType: 'evergreen', levels: 2, lengths: [10, 3.4, 0.8], children: [48, 8], angles: [0, 95, 50], starts: [0, 0.2, 0.15], gnarls: [0.01, 0.04, 0.1], sections: [16, 8, 3], force: 0, droop: 0.9, climb: 0.8, leafStyle: 'needle', barkStyle: 'pine', leafHue: 135, leafSize: 0.34, leafDensity: 0.7, leafAngle: 25, leafMaxRadius: 0.03, leafTintVar: 0.12 }),
  'Coast redwood': R({ seed: 41, treeType: 'evergreen', levels: 2, lengths: [16, 3.0, 0.7], children: [60, 6], angles: [0, 95, 45], starts: [0, 0.35, 0.15], gnarls: [0.01, 0.05, 0.1], sections: [20, 6, 3], droop: 0.4, climb: 0.3, barkStyle: 'redwood', leafStyle: 'needle', leafHue: 128, leafSize: 0.4, leafDensity: 0.6, leafAngle: 25, leafMaxRadius: 0.035, pipeExp: 2.0, twigRadius: 0.014 }),
  'Eucalyptus': R({ seed: 43, lengths: [7, 3.5, 1.4, 0.5], children: [7, 4, 4], angles: [0, 35, 45, 40], starts: [0, 0.5, 0.3, 0.2], gnarls: [0.05, 0.1, 0.12, 0.15], sections: [12, 7, 5, 3], force: 0.008, barkStyle: 'eucalyptus', leafStyle: 'willow', leafHue: 150, leafTintVar: 0.2, leafSize: 0.3, leafDensity: 0.45, leafMaxRadius: 0.025 }),
  'London plane': R({ seed: 47, lengths: [5, 3.6, 1.6, 0.5], children: [7, 5, 4], angles: [0, 50, 48, 40], starts: [0, 0.4, 0.3, 0.2], gnarls: [0.04, 0.09, 0.12, 0.15], sections: [10, 8, 5, 3], force: 0.01, barkStyle: 'plane', leafStyle: 'maple', leafHue: 95, leafSize: 0.38, leafDensity: 0.5, leafMaxRadius: 0.03 }),
  'European beech': R({ seed: 53, lengths: [5.5, 3.2, 1.4, 0.5], children: [9, 5, 4], angles: [0, 50, 45, 45], starts: [0, 0.35, 0.25, 0.2], gnarls: [0.02, 0.06, 0.1, 0.12], sections: [10, 8, 5, 3], force: 0.004, droop: 0.25, barkStyle: 'beech', leafStyle: 'broadleaf', leafHue: 100, leafSize: 0.28, leafDensity: 0.6, leafMaxRadius: 0.026 }),
  'Cork oak': R({ seed: 59, lengths: [3, 3.2, 1.5, 0.45], children: [6, 5, 4], angles: [0, 60, 55, 45], starts: [0, 0.6, 0.3, 0.2], gnarls: [0.08, 0.14, 0.16, 0.16], sections: [8, 8, 5, 3], force: 0.006, barkStyle: 'cork', leafStyle: 'small', leafHue: 112, leafSize: 0.24, leafDensity: 0.6, leafMaxRadius: 0.024, pipeExp: 2.1 }),
  'Shagbark hickory': R({ seed: 61, lengths: [6.5, 3.0, 1.3, 0.45], children: [8, 5, 4], angles: [0, 45, 45, 40], starts: [0, 0.45, 0.3, 0.2], gnarls: [0.03, 0.08, 0.12, 0.14], sections: [12, 7, 5, 3], force: 0.01, barkStyle: 'shagbark', leafStyle: 'broadleaf', leafHue: 90, leafSize: 0.32, leafDensity: 0.5, leafMaxRadius: 0.028 }),
  'Wind-swept cypress': R({ seed: 17, lengths: [4, 2.4, 1.0, 0.35], children: [9, 5, 3], angles: [0, 45, 45, 40], starts: [0, 0.3, 0.2, 0.2], gnarls: [0.06, 0.12, 0.15, 0.15], sections: [10, 7, 5, 3], forceDir: [1, 0.15, 0.2], force: 0.03, lean: 0.25, leafStyle: 'needle', barkStyle: 'pine', leafHue: 135, leafSize: 0.3, leafDensity: 0.7, leafAngle: 25 }),
  'Weeping cherry (recursive)': R({ seed: 23, barkStyle: 'cherry', lengths: [2.6, 2.6, 1.6, 0.6], children: [7, 6, 5], angles: [0, 50, 40, 30], starts: [0, 0.5, 0.2, 0.2], gnarls: [0.04, 0.08, 0.1, 0.1], sections: [8, 8, 7, 4], force: -0.035, leafStyle: 'flowering', flowerRatio: 0.55, flowerHue: 335, leafHue: 110, leafSize: 0.26, barkHue: 28 }),
  'Espalier pear (trellis)': R({ seed: 4, lengths: [2.4, 1.6, 0.6, 0.25], children: [9, 4, 3], angles: [0, 72, 60, 50], starts: [0, 0.2, 0.2, 0.2], gnarls: [0.02, 0.04, 0.1, 0.12], sections: [10, 9, 5, 3], force: 0, trellis: TR({}), leafSize: 0.22, leafDensity: 0.6, leafMaxRadius: 0.02, twigRadius: 0.008 }),
  // ---- bushes on the recursive model ----
  'EZ bush (recursive)': R({ ...BUSH_DEFAULTS, mode: 'rec', canopy: 'cards', leafFill: 0.4, seed: 8, stems: 5, stemSpread: 0.1, stemLean: 0.7, lengths: [0.9, 0.7, 0.35, 0.12], children: [4, 3, 2], angles: [0, 35, 55, 50], starts: [0, 0.3, 0.25, 0.2], gnarls: [0.06, 0.1, 0.14, 0.15], sections: [6, 5, 4, 3], force: 0.006, leafSize: 0.18, leafDensity: 0.7, leafMaxRadius: 0.016, leavesPerNode: 2, sprig: { n: 7, shape: 'ovate', len: 0.3 } }),
  'Climbing rose (trellis)': R({ ...BUSH_DEFAULTS, mode: 'rec', canopy: 'cards', seed: 14, stems: 3, stemSpread: 0.08, stemLean: 0.25, lengths: [1.6, 0.8, 0.35, 0.12], children: [6, 4, 3], angles: [0, 55, 50, 45], starts: [0, 0.2, 0.2, 0.2], gnarls: [0.05, 0.08, 0.12, 0.12], sections: [9, 6, 4, 3], force: 0, trellis: TR({ width: 1.6, height: 2.0, spacing: 0.4, z: -0.1, strength: 0.09, maxDist: 1.0, radius: 0.012 }), leafStyle: 'flowering', flowerRatio: 0.4, flowerHue: 350, leafSize: 0.15, leafDensity: 0.65, leafMaxRadius: 0.012 }),
  // ---- Arbor shrubs: multi-stem clumps with sprig cards (one card = a twig of 6–16 leaves) ----
  'Hazel': B({ canopy: 'cards', leafFill: 0.35, seed: 61, attractors: 900, crownShape: 'ellipsoid', crownRadius: 0.9, crownHeight: 1.6, stems: 6, stemLean: 0.9, leafSize: 0.4, leafDensity: 0.35, leavesPerNode: 1, leafHue: 95, sprig: { n: 7, shape: 'ovate', len: 0.32, spread: 55 } }),
  'Salal': B({ canopy: 'cards', seed: 62, attractors: 800, crownShape: 'dome', crownRadius: 0.8, crownHeight: 1.0, stems: 5, leafSize: 0.28, leafDensity: 0.4, leavesPerNode: 1, leafHue: 118, sprig: { n: 8, shape: 'ovate', len: 0.3, spread: 55 } }),
  'Rosemary': B({ canopy: 'cards', seed: 63, attractors: 900, crownShape: 'ellipsoid', crownRadius: 0.55, crownHeight: 0.85, stems: 8, stemLean: 0.5, tropism: 0.05, leafSize: 0.22, leafDensity: 0.45, leavesPerNode: 1, leafHue: 120, leafTintVar: 0.1, sprig: { n: 16, shape: 'lance', len: 0.16, spread: 45, opposite: true, flowers: { n: 6, size: 0.08, hue: 230 } } }),
  'Thorn scrub': B({ canopy: 'cards', seed: 64, attractors: 700, crownShape: 'umbrella', crownRadius: 1.0, crownHeight: 1.2, stems: 4, stemLean: 1.0, gnarl: 0.25, jitter: 0.5, leafSize: 0.34, leafDensity: 0.35, leavesPerNode: 1, leafHue: 78, barkStyle: 'oak', sprig: { n: 6, shape: 'bipinnate', len: 0.3, spread: 55 } }),
  'Creosote bush': B({ canopy: 'cards', seed: 65, attractors: 800, crownShape: 'dome', crownRadius: 0.9, crownHeight: 1.2, stems: 7, stemLean: 1.1, leafSize: 0.24, leafDensity: 0.45, leavesPerNode: 1, leafHue: 82, leafTintVar: 0.2, sprig: { n: 14, shape: 'elliptic', len: 0.12, spread: 50, flowers: { n: 4, size: 0.08, hue: 52 } } }),
});
// whorled spruce (SmartCore TreeGrower): stem + whorls of drooping boughs hung with curtains of needle sprays
TREE_PRESETS['Spruce (whorled)'] = { ...TREE_PRESETS['Norway spruce (drop + climb)'], mode: 'whorl', seed: 17, height: 11, spread: 4.4, whorlStep: 1, boughs: 6, droop: 0.42, hanging: 1, leafSize: 0.78, leafDensity: 0.62, leafMaxRadius: 0.04, leavesPerNode: 2, leafAngle: 30, twigRadius: 0.005, simplify: 3, radialSegs: 6 };
// ---- thick trunks (v16): recursive growth + a set trunk form (see trunkForm) ----
const TK = (o) => R({ simplify: 2, radialSegs: 12, twigRadius: 0.014, pipeExp: 2.1, barkTexWorld: 2.2, ...o });
Object.assign(TREE_PRESETS, {
  'Ancient oak': TK({ seed: 71, lengths: [3.4, 7.5, 3.0, 1.1], children: [7, 7, 6], angles: [0, 64, 50, 45], starts: [0, 0.6, 0.25, 0.2], gnarls: [0.05, 0.1, 0.14, 0.16], sections: [8, 12, 6, 3], droop: 0.35, climb: 0.45, force: 0, trunk: { form: 'oak', radius: 0.8, flare: 0.9, lobes: 6, depth: 0.6, lobeH: 1.5, lumps: 0.09, limb: 2.4, limbFrac: 0.42 }, branch: { on: true, leaves: 48, twigs: 6 }, cardOut: 0.45, barkStyle: 'oak', leafStyle: 'broadleaf', leafHue: 100, leafSize: 1.45, leafDensity: 0.75, leavesPerNode: 2, leafMaxRadius: 0.04, leafTintVar: 0.3, crossedCards: false }),
  'Baobab': TK({ seed: 73, lengths: [7.5, 2.8, 1.3, 0.45], children: [9, 4, 3], angles: [0, 58, 42, 40], starts: [0, 0.9, 0.2, 0.2], gnarls: [0.01, 0.12, 0.18, 0.2], sections: [10, 6, 4, 3], force: 0.012, trunk: { form: 'baobab', radius: 1.45, flare: 0.25, lumps: 0.05, limb: 2.8, limbFrac: 0.42 }, barkStyle: 'smooth', barkHue: 18, barkTexWorld: 3, leafStyle: 'broadleaf', leafHue: 92, leafSize: 0.38, leafDensity: 0.6, leavesPerNode: 2, leafMaxRadius: 0.035 }),
  'Kapok (rainforest giant)': TK({ seed: 79, lengths: [24, 9, 3.4, 1.0], children: [7, 6, 5], angles: [0, 80, 55, 45], starts: [0, 0.82, 0.3, 0.2], gnarls: [0.008, 0.06, 0.12, 0.15], sections: [18, 10, 6, 3], droop: 0.25, climb: 0.35, force: 0, trunk: { form: 'buttress', radius: 1.25, flare: 0.3, lobes: 7, depth: 2.4, lobeH: 6, lumps: 0.03, limb: 2.0, limbFrac: 0.35 }, branch: { on: true, leaves: 44, twigs: 6 }, cardOut: 0.5, barkStyle: 'smooth', barkHue: 40, barkTexWorld: 2.6, leafStyle: 'broadleaf', leafHue: 108, leafSize: 1.9, leafDensity: 0.7, leavesPerNode: 2, leafMaxRadius: 0.045, crossedCards: false }),
  'Old olive': TK({ seed: 83, stems: 2, stemSpread: 0.3, stemLean: 0.9, lean: 0.15, lengths: [2.4, 2.6, 1.3, 0.45], children: [5, 5, 4], angles: [0, 52, 45, 40], starts: [0, 0.5, 0.3, 0.2], gnarls: [0.14, 0.18, 0.2, 0.2], sections: [9, 8, 5, 3], trunk: { form: 'gnarled', radius: 0.4, flare: 0.6, lobes: 4, depth: 0.6, twist: 1.1, lumps: 0.12, limb: 1.9, limbFrac: 0.32 }, barkStyle: 'oak', barkHue: 34, barkTexWorld: 1.4, leafStyle: 'sage', leafHue: 85, leafTintVar: 0.1, leafSize: 0.34, leafDensity: 0.85, leavesPerNode: 2, leafMaxRadius: 0.026 }),
  'Twisted juniper': TK({ seed: 89, lean: 0.3, forceDir: [1, 0.25, 0.1], force: 0.02, lengths: [3.2, 2.4, 1.0, 0.35], children: [7, 5, 3], angles: [0, 55, 48, 40], starts: [0, 0.35, 0.25, 0.2], gnarls: [0.12, 0.16, 0.18, 0.18], sections: [10, 7, 5, 3], trunk: { form: 'gnarled', radius: 0.34, flare: 0.5, lobes: 5, depth: 0.75, twist: 2.2, lumps: 0.1, limb: 1.8, limbFrac: 0.3 }, barkStyle: 'shagbark', barkHue: 22, barkTexWorld: 1.2, leafStyle: 'needle', leafHue: 150, leafSize: 0.34, leafDensity: 0.75, leafAngle: 22, leafAspect: 0.85, leafTintVar: 0.1, leafMaxRadius: 0.025 }),
});
// ---- full + fast (v16): leafy branch cards (one card = a painted branch) and clumped canopies ----
const BR = { on: true, leaves: 44, twigs: 5 };
Object.assign(TREE_PRESETS, {
  'Oak (branch cards)': { ...TREE_PRESETS['Broadleaf (oak)'], seed: 9, branch: BR, crossedCards: false, leafSize: 1.1, leafDensity: 0.6, leavesPerNode: 1, cardOut: 0.45, normalBlend: 0.8 },
  'Linden (branch cards)': R({ seed: 91, lengths: [5, 3.4, 1.5, 0.5], children: [10, 5, 4], angles: [0, 55, 48, 42], starts: [0, 0.3, 0.25, 0.2], gnarls: [0.02, 0.07, 0.11, 0.14], sections: [10, 8, 5, 3], force: 0.006, branch: { on: true, leaves: 36, twigs: 6 }, cardOut: 0.5, crossedCards: false, leafStyle: 'broadleaf', leafHue: 95, leafSize: 1.05, leafDensity: 0.7, leavesPerNode: 1, leafMaxRadius: 0.028, barkStyle: 'beech', barkHue: 22 }),
  'Chestnut (clumped)': R({ seed: 93, canopy: 'clumps', lengths: [4, 4, 1.8, 0.6], children: [8, 6, 4], angles: [0, 55, 48, 42], starts: [0, 0.35, 0.25, 0.2], gnarls: [0.04, 0.09, 0.12, 0.15], sections: [10, 8, 5, 3], force: 0.004, branch: { on: true, leaves: 40, twigs: 5 }, leafStyle: 'broadleaf', leafHue: 102, leafSize: 0.5, leafDensity: 0.6, leafMaxRadius: 0.03, barkStyle: 'oak', clumpSize: 0 }),
  'Elm (clumped)': R({ seed: 97, canopy: 'clumps', lengths: [3.2, 6, 2.2, 0.6], children: [5, 6, 4], angles: [0, 32, 45, 42], starts: [0, 0.8, 0.3, 0.2], gnarls: [0.03, 0.06, 0.12, 0.15], sections: [8, 10, 6, 3], force: 0.004, droop: 0.25, branch: { on: true, leaves: 40, twigs: 5 }, leafStyle: 'broadleaf', leafHue: 98, leafSize: 0.5, leafDensity: 0.6, leafMaxRadius: 0.03, barkStyle: 'oak', barkHue: 24 }),
  // ---- anime (painted clumps) ----
  'Anime oak': { ...TREE_PRESETS['Broadleaf (oak)'], seed: 15, canopy: 'anime', leafHue: 112, animeLight: 14, clumpSize: 1.5, clumpLump: 0.2 },
  'Anime camphor (round)': R({ seed: 101, canopy: 'anime', clumpSize: 1.4, lengths: [3, 4.2, 1.8, 0.6], children: [7, 6, 4], angles: [0, 48, 45, 40], starts: [0, 0.45, 0.25, 0.2], gnarls: [0.05, 0.09, 0.12, 0.15], sections: [9, 8, 5, 3], force: 0.006, leafHue: 112, leafSize: 0.36, leafDensity: 0.6, barkStyle: 'smooth', barkHue: 24, animeSat: 0.6, trunk: { form: 'oak', radius: 0.42, flare: 0.7, lobes: 5, depth: 0.45, lobeH: 0.9, lumps: 0.05, limb: 1.8, limbFrac: 0.3 } }),
  'Anime cherry blossom': R({ seed: 103, canopy: 'anime', clumpSize: 1.3, lengths: [2.4, 3.6, 1.6, 0.55], children: [6, 6, 4], angles: [0, 58, 48, 40], starts: [0, 0.5, 0.25, 0.2], gnarls: [0.06, 0.1, 0.13, 0.15], sections: [8, 8, 5, 3], force: -0.004, leafHue: 342, animeShadow: 28, animeLight: -14, animeSat: 0.5, animeLift: 2.1, leafSize: 0.32, leafDensity: 0.65, barkStyle: 'cherry', barkHue: 20, trunk: { form: 'gnarled', radius: 0.26, flare: 0.5, lobes: 3, depth: 0.3, twist: 0.6, lumps: 0.06, limb: 1.6, limbFrac: 0.3 } }),
  'Anime spruce': { ...TREE_PRESETS['Spruce (whorled)'], seed: 21, canopy: 'anime', leafHue: 150, clumpSize: 1.3, clumpSquash: 0.5, animeShadow: 45, animeLight: 30, animeSat: 0.5 },
});
// v19: species presets use their own procedural leaf (core/procleaf.js)
for (const [n, ln] of [['Broadleaf (oak)', 'oak'], ['European beech', 'beech'], ['Linden (branch cards)', 'linden'], ['Chestnut (clumped)', 'chestnut'], ['Elm (clumped)', 'elm'], ['Aspen (recursive)', 'aspen'], ['Birch (tall)', 'birch'], ['Shagbark hickory', 'elliptic'], ['Oak (branch cards)', 'oak'], ['Ancient oak', 'oak']]) Object.assign(TREE_PRESETS[n], { leafStyle: 'proc', leafShapeName: ln, leafShape: structuredClone(LEAF_SHAPES[ln]) });
TREE_PRESETS['Anime round bush'] = { ...TREE_PRESETS['Rounded shrub'], seed: 17, canopy: 'anime', leafHue: 115, clumpSize: 0.55, animeSat: 0.6 };
TREE_PRESETS['Anime azalea'] = { ...TREE_PRESETS['Azalea'], seed: 19, canopy: 'anime', leafHue: 328, clumpSize: 0.45, animeShadow: 26, animeLight: -12, animeSat: 0.5, animeLift: 2 };
TREE_PRESETS['Ivy wall'] = { mode: 'wall', seed: 7, wallWidth: 3, wallHeight: 2.4, cover: 0.85, vines: 9, density: 40, leafSize: 0.19, side: 2.4, branch: 0.9, showWall: true, ivyHue: 118, impostor: false, ao: 0.75, leafStyle: 'ivy', leafHue: 118, barkStyle: 'smooth' };
TREE_PRESETS['Ancient oak'] = { ...TREE_PRESETS['Ancient oak'], barkStyle: 'oak_thick', roots: 7, rootReach: 3, deadwood: 0.12, ivy: { on: true, height: 0.35, vines: 7, density: 22, leafSize: 0.16 }, trunk: { ...TREE_PRESETS['Ancient oak'].trunk, hollow: 0.55 } };
TREE_PRESETS['Kapok (rainforest giant)'] = { ...TREE_PRESETS['Kapok (rainforest giant)'], roots: 6, rootReach: 5 };
TREE_PRESETS['Old olive'] = { ...TREE_PRESETS['Old olive'], deadwood: 0.15, roots: 4, rootReach: 1.2, trunk: { ...TREE_PRESETS['Old olive'].trunk, hollow: 0.4 } };
TREE_PRESETS['Dead snag'] = TK({ seed: 113, leaves: false, deadwood: 0.6, lengths: [6, 3.2, 1.4, 0.4], children: [7, 4, 3], angles: [0, 55, 45, 40], starts: [0, 0.45, 0.3, 0.2], gnarls: [0.04, 0.1, 0.14, 0.15], sections: [10, 7, 5, 3], trunk: { form: 'oak', radius: 0.45, flare: 0.6, lobes: 5, depth: 0.4, lobeH: 1, lumps: 0.08, limb: 1.8, limbFrac: 0.35, hollow: 0.7 }, roots: 5, rootReach: 1.6, barkStyle: 'shagbark', barkHue: 10, ivy: { on: true, height: 0.55, vines: 5, density: 20, leafSize: 0.15 } });
// ---- Weber & Penn species (v19): the paper's generator with 20 species tables (core/wpspecies.js) ----
export const WP_PRESET_NAMES = [];
// (needle species keep the needle-spray atlas and cross their cards; broadleaves become sprig cards past the budget)
const WP_LEAF = { 'Quaking aspen': 'aspen', 'California black oak': 'oak', 'Black tupelo': 'tupelo', 'Cambridge oak': 'oak', Apple: 'elliptic', 'Hill cherry': 'cherry', Sassafras: 'sassafras', 'Silver birch': 'birch', 'Lombardy poplar': 'poplar', 'Weeping willow': 'willow', 'Weeping willow (paper original)': 'willow', Bamboo: 'willow', 'Sphere topiary': 'ovate' };
for (const [name, sp] of Object.entries(WP_SPECIES)) {
  const nm = `${name} (W&P)`; WP_PRESET_NAMES.push(nm);
  const ln = WP_LEAF[name]; // v19: each broadleaf species gets its own procedural leaf (sprig cards of it)
  TREE_PRESETS[nm] = { ...TREE_PRESETS['Broadleaf (oak)'], mode: 'wp', seed: 7, wp: { ...structuredClone(WP_DEF), ...structuredClone(sp.wp), leafBlosNum: sp.wp.leafBlosNum ?? sp.wp.leaves ?? WP_DEF.leafBlosNum }, wpDetail: 0.5, leafCards: 2600, wpScale: 1, wpLeafScale: 1.25, leafStyle: sp.leafStyle, barkStyle: sp.barkStyle, leafHue: sp.leafHue, sprigShape: sp.leafStyle === 'needle' ? null : ln ? 'proc' : sp.sprigShape, ...(ln ? { leafShapeName: ln, leafShape: structuredClone(LEAF_SHAPES[ln]), ...(sp.leafStyle !== 'flowering' ? { leafStyle: 'proc' } : {}) } : {}), leafDensity: 1, leavesPerNode: 1, leafMaxRadius: 0, twigRadius: 0.004, cullTwigs: 2.5, wpMaxNodes: 4500, radialSegs: 9, simplify: 3, barkTexWorld: 1.2, normalBlend: 0.7, leafAngle: 40, leafDroop: 0.1, leafHang: sp.leafStyle === 'willow' && !sp.barkHue, crossedCards: sp.leafStyle === 'needle', flowerRatio: sp.flowerRatio ?? 0, flowerHue: sp.flowerHue ?? 330, ...(sp.barkHue ? { barkHue: sp.barkHue } : {}) };
}
for (const k of ['Weeping willow (W&P)', 'Weeping willow (paper original) (W&P)']) Object.assign(TREE_PRESETS[k], { wpLevels: 2, leafStyle: 'willow', sprigShape: null, crossedCards: false, puffLod: false, leafHang: true, strandLen: 7, strandWidth: 0.7, strandCell: 1.6, strandClear: 0.6, strandCull: 3, wpMaxNodes: 2200, leavesPerNode: 1, leafDensity: 0.5, leafMaxRadius: 0.12, radialSegs: 9 }); // v26: the hanging twigs are strands
Object.assign(TREE_PRESETS['Weeping willow (W&P)'].wp, { gScale: 12, gScaleV: 1, shape: 2, baseSplits: 2, baseSize: [0.12, 0.25, 0.05, 0.05], splitAngle: [48, 35, 45, 0], segSplits: [0, 0.2, 0.1, 0], curve: [0, 30, 0, 0], curveBack: [30, 25, 0, 0], curveV: [50, 70, 0, 0], branches: [1, 22, 25, 75], downAngle: [0, 42, 30, 20], length: [0.8, 0.62, 2, 0.1], tropism: [0, 0, -1.3], pruneWidth: 0.85, pruneWidthPeak: 0.45, ratio: 0.034 }); Object.assign(TREE_PRESETS['Weeping willow (W&P)'], { seed: 31, strandLen: 5.5, leafDensity: 0.36, strandClear: 1 }); Object.assign(TREE_PRESETS['Weeping willow (paper original) (W&P)'], { strandLen: 5.5, leafDensity: 0.4, strandClear: 1 }); // v30: a wide dome of long arching limbs, with room to see in (it was a column of strands per upright stem)
export const BUSH_PRESETS = ['Rounded shrub', 'Boxwood hedge', 'Flowering bush', 'Fern clump', 'Juniper', 'Hydrangea', 'Holly', 'Blueberry', 'Rose bush', 'Sage scrub', 'Azalea', 'Hazel', 'Salal', 'Rosemary', 'Thorn scrub', 'Creosote bush', 'EZ bush (recursive)', 'Climbing rose (trellis)', 'Ivy wall', 'Anime round bush', 'Anime azalea'];

// ---- ivy wall (v17, Bushes → mode 'wall'): vines over a vertical wall plane (x across, y up, wall face at z = 0) ----
export function generateWallIvy(p, lod = 0) {
  const W = p.wallWidth ?? 3, Hh = p.wallHeight ?? 2.4, bark = newOut(), leaves = newOut();
  let iv = growIvy((u, y) => ({ pos: [u, y, 0.015], n: [0, 0, 1] }), { seed: p.seed, vines: p.vines ?? 7, height: Hh * (p.cover ?? 0.85), y0: 0.02, uSpan: [-W / 2, W / 2], density: p.density ?? 26, leafSize: p.leafSize ?? 0.15, side: p.side ?? 1.4, branch: p.branch ?? 0.5, lod });
  if (p.growth < 1) iv = creep(iv, p.growth, Hh * (p.cover ?? 0.85)); // v38
  for (const st of iv.stems) tubeMesh(bark, st.pts, st.pts.map((_, k) => st.r * (1 - 0.6 * k / st.pts.length)), 4, () => [0.5, 0.1, 0], 1, 0.3);
  ivyLeafQuads(leaves, iv.leaves, Hh, 0.1);
  const b = finish(bark, Hh), l = finish(leaves, Hh);
  b.color = new Float32Array(b.position.length).fill(0.8);
  const n = l.position.length / 3, c = new Float32Array(n * 3), ir = makeRng(p.seed + 77);
  for (let q = 0; q < n / 4; q++) { const k = ir.range(0.7, 1.0), t = ir.signed() * 0.08; for (let v = 0; v < 4; v++) { const o = (q * 4 + v) * 3; c[o] = Math.min(1, k * (1 + t)); c[o + 1] = k; c[o + 2] = Math.min(1, k * (1 - t)); } }
  l.color = c; l.cardStride = 4;
  return { stems: b, leaves: l, height: Hh, stats: { vines: iv.stems.length, leafCards: n / 4, tris: (b.index.length + l.index.length) / 3 } };
}
// a simple stone wall behind the ivy (optional part): one box, vertex-coloured courses of stones
export function wallMesh(p) {
  const W = p.wallWidth ?? 3, Hh = p.wallHeight ?? 2.4, D = 0.25, rng = makeRng(p.seed + 5), P = [], N = [], C = [], I = [], UV = [], WD = [];
  const quad = (a, b, c, d, n, col) => { const o = P.length / 3; for (const q of [a, b, c, d]) { P.push(...q); N.push(...n); C.push(...col); UV.push(0, 0); WD.push(0, 0, 0, 0); } I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); };
  const rows = Math.round(Hh / 0.3);
  for (let r = 0; r < rows; r++) { let x = -W / 2; const y0 = (r / rows) * Hh, y1 = ((r + 1) / rows) * Hh; while (x < W / 2) { const w = Math.min(W / 2 - x, rng.range(0.35, 0.7)), k = rng.range(0.16, 0.27); quad([x, y0, 0], [x + w, y0, 0], [x, y1, 0], [x + w, y1, 0], [0, 0, 1], [k, k * 0.95, k * 0.86]); x += w; } }
  const g = 0.2; quad([-W / 2, Hh, -D], [W / 2, Hh, -D], [-W / 2, Hh, 0], [W / 2, Hh, 0], [0, 1, 0], [g, g, g]);
  quad([W / 2, 0, -D], [-W / 2, 0, -D], [W / 2, Hh, -D], [-W / 2, Hh, -D], [0, 0, -1], [g, g, g]);
  quad([-W / 2, 0, -D], [-W / 2, 0, 0], [-W / 2, Hh, -D], [-W / 2, Hh, 0], [-1, 0, 0], [g, g, g]);
  quad([W / 2, 0, 0], [W / 2, 0, -D], [W / 2, Hh, 0], [W / 2, Hh, -D], [1, 0, 0], [g, g, g]);
  return { position: new Float32Array(P), normal: new Float32Array(N), color: new Float32Array(C), uv: new Float32Array(UV), wind: new Float32Array(WD), index: new Uint32Array(I) };
}
// grow the branch graph of a tree preset (mode 'sc' | 'ls' | 'rec' | 'whorl'; palms and succulents have their own builders)
export function growTree(p) {
  if (p.mode === 'wall') return null;
  const nodes = p.mode === 'ls' ? growLSystem(p) : p.mode === 'rec' ? growRecursive(p) : p.mode === 'whorl' ? growWhorl(p) : p.mode === 'wp' ? growWeberPenn(p) : growSpaceColonization(p);
  if (p.mode === 'whorl' || p.trellis?.on || !nodes?.length) return nodes; // v34 (the whorled spruce has its own droop)
  return sagLimbs(nodes, computeRadii(nodes, p), p.sag ?? 0.4);
}
/** How each node's wood grows (v38): its branch level (stems that rise straight from the root count as trunks), and for a
 *  trunk how much of a leader it still is, 1 … 0. Where a trunk forks into equals, or leans away into the crown, the piece
 *  called "trunk" is only one limb of many and has to grow like the others, or it sticks out of the young tree. */
export function nodeLevels(nodes, p) {
  const r = computeRadii(nodes, p), L = new Uint8Array(nodes.length), root = new Uint8Array(nodes.length), lead = new Float32Array(nodes.length).fill(1);
  for (const c of buildChains(nodes, r).sort((a, b) => a.level - b.level)) {
    const up = c.parentNode, stem = up <= 0, base = stem ? 0 : root[up] ? Math.max(1, c.level - 1) : c.level; for (const n of c.nodes) { L[n] = Math.min(3, base); root[n] = up < 0 ? 0 : stem ? 1 : root[up]; }
    if (!stem) continue; const tip = nodes[c.nodes[c.nodes.length - 1]].pos; let w = 1, forked = false;
    c.nodes.forEach((n, i) => {
      lead[n] = w; const next = c.nodes[i + 1], ch = nodes[n].children; if (next === undefined || ch.length < 2 || n === 0) return;
      let side = 0; for (const q of ch) if (q !== next) side = Math.max(side, r[q]); if (!forked && side > 0.2 * r[next]) { forked = true; w *= ss01(0.6, 0.9, v3.norm(v3.sub(tip, nodes[n].pos))[1]); }
      w *= 1 - ss01(0.5, 0.8, side / Math.max(1e-6, r[next]));
    });
  }
  return { L, lead };
}
/** A full-grown tree's nodes → the tree at growth g, ready for meshTree. memo: kept by the caller for as long as the tree is the same. */
export function growStage(nodes, p, g, live = false, memo = {}) {
  memo.level ??= nodeLevels(nodes, p); memo.r0 ??= computeRadii(nodes, p); const S = shrinkTree(nodes, p, g, memo.level, live), full = shrinkTree(nodes, p, 1, memo.level, live); full.p.grow.keep = {}; S.p.grow.r0 = full.p.grow.r0 = memo.r0; /* limbs keep the order of thickness they end up with */
  S.p.grow.whole = (lod) => ((memo.mesh ??= {})[lod] ??= { ...meshTree(full.nodes, full.p, lod), ...full.p.grow.keep }); if (S.p.fruit) S.p.fruit.whole = () => S.p.grow.whole(0).leaves; return S; // the grown tree: fruit and ivy keep the places they will have on it
}
export const generateTree = (p, lod = 0) => meshTree(growTree(p), p, lod);

// ---------- v19: flat shading (low-poly / PSX look): unweld so every triangle has its own face normal ----------
export function flatShade(g) {
  const I = g.index, n = I.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), out = { position: P, normal: N, index: new Uint32Array(n).map((_, i) => i) };
  for (const [k, w] of [['uv', 2], ['wind', 4], ['color', g.colorSize || 3], ['elem', 1]]) if (g[k]) { const A = new Float32Array(n * w); for (let i = 0; i < n; i++) for (let c = 0; c < w; c++) A[i * w + c] = g[k][I[i] * w + c]; out[k] = A; }
  if (g.colorSize) out.colorSize = g.colorSize;
  if (g.extra) { out.extra = {}; for (const [k, [src, w]] of Object.entries(g.extra)) { const A = new Float32Array(n * w); for (let i = 0; i < n; i++) for (let c = 0; c < w; c++) A[i * w + c] = src[I[i] * w + c]; out.extra[k] = [A, w]; } }
  for (let t = 0; t < n; t += 3) {
    for (let v = 0; v < 3; v++) for (let c = 0; c < 3; c++) P[(t + v) * 3 + c] = g.position[I[t + v] * 3 + c];
    const a = [P[t * 3], P[t * 3 + 1], P[t * 3 + 2]], fn = v3.norm(v3.cross(v3.sub([P[t * 3 + 3], P[t * 3 + 4], P[t * 3 + 5]], a), v3.sub([P[t * 3 + 6], P[t * 3 + 7], P[t * 3 + 8]], a)));
    for (let v = 0; v < 3; v++) N.set(fn, (t + v) * 3);
  }
  return { ...g, ...out, cardStride: g.cardStride };
}
// ---------- v19: age (0.15 sapling … 1 mature) as a parameter transform; season-free ----------
export function ageParams(p) {
  const a = Math.max(0.1, Math.min(1, p.age ?? 1)); if (a >= 0.999) return p;
  const q = structuredClone(p), k = 0.3 + 0.7 * a;
  if (q.mode === 'rec') {
    q.lengths = q.lengths.map((l, i) => l * (i === 0 ? k : 0.35 + 0.65 * a)); q.children = q.children.map((c, i) => Math.max(1, Math.round(c * (i === 0 ? 0.5 + 0.5 * a : 0.4 + 0.6 * a))));
    if (a < 0.45) q.levels = Math.max(1, (q.levels ?? 3) - 1);
    q.gnarls = q.gnarls.map((g) => g * (0.5 + 0.5 * a));
  } else if (q.mode === 'sc') { q.crownRadius *= k; q.crownHeight *= k; q.trunkHeight *= k; q.attractors = Math.round(q.attractors * (0.35 + 0.65 * a)); q.influence *= 0.6 + 0.4 * a; }
  else if (q.mode === 'whorl') { q.height *= k; q.spread *= k; }
  if (q.trunk?.form && q.trunk.form !== 'none') q.trunk = { ...q.trunk, radius: q.trunk.radius * (0.2 + 0.8 * a * a), lobeH: (q.trunk.lobeH ?? 1.2) * k, hollow: a < 0.6 ? 0 : q.trunk.hollow };
  if (a < 0.6) { q.deadwood = 0; q.roots = Math.round((q.roots ?? 0) * a); if (q.ivy) q.ivy = { ...q.ivy, on: false }; }
  q.leafSize *= 0.75 + 0.25 * a;
  return q;
}
// ---------- v19 props from any tree: a stump (trunk sawn at `cutHeight`) or a fallen log (trunk + broken limb stubs,
// sawn at both ends), after Infinigen's deformed trees and Cosmo Tree Gen's stump roadmap ----------
export function propNodes(nodes, p) {
  const r = computeRadii(nodes, p), out = [], H = nodes.reduce((m, n) => Math.max(m, n.pos[1]), 0.1);
  const add = (pos, parent, rr, extra = {}) => { const i = out.length; out.push({ pos, parent, children: [], r: rr, ...extra }); if (parent >= 0) out[parent].children.push(i); return i; };
  const next = (n) => { const ch = nodes[n].children; if (!ch.length) return -1; const s = ch.find((c) => nodes[c].sid !== undefined && nodes[c].sid === nodes[n].sid); if (s !== undefined) return s; let m = ch[0]; for (const c of ch) if (r[c] > r[m]) m = c; return m; };
  const top = p.prop === 'stump' ? (p.cutHeight ?? 0.6) : Math.min(H * 0.8, p.logLength ?? 4);
  let n = 0, cur = add(nodes[0].pos.slice(), -1, r[0], { sid: 1 });
  while (true) {
    const m = next(n); if (m < 0) break;
    const a = nodes[n].pos, b = nodes[m].pos;
    if (b[1] >= top) { const t = (top - a[1]) / Math.max(1e-4, b[1] - a[1]); add(v3.lerp(a, b, Math.max(0, Math.min(1, t))), cur, r[n] + (r[m] - r[n]) * t, { sid: 1 }); break; }
    if (p.prop === 'log') for (const c of nodes[n].children) if (c !== m && r[c] > p.twigRadius * 3) { // broken limb stubs
      const d = v3.norm(v3.sub(nodes[c].pos, a)), L = Math.min(0.5, 0.15 + 2.5 * r[c]);
      const s0 = add(v3.add(a, v3.mul(d, r[n] * 0.6)), cur, r[c], { sid: 100 + c }); add(v3.add(a, v3.mul(d, r[n] * 0.6 + L)), s0, r[c] * 0.9, { sid: 100 + c, cut: true });
    }
    cur = add(b.slice(), cur, r[m], { sid: 1 }); n = m;
  }
  for (const q of out) q.leafN = 0;
  return out;
}
// lay a log's geometry on the ground: trunk axis (y) → along x, sunk by a fifth of its radius
export function layDown(g, R) {
  const P = g.position, N = g.normal, out = { ...g, position: new Float32Array(P.length), normal: N ? new Float32Array(N.length) : undefined, wind: g.wind ? new Float32Array(g.wind.length) : undefined };
  for (let i = 0; i < P.length; i += 3) { out.position[i] = P[i + 1]; out.position[i + 1] = -P[i] + R * 0.8; out.position[i + 2] = P[i + 2]; if (N) { out.normal[i] = N[i + 1]; out.normal[i + 1] = -N[i]; out.normal[i + 2] = N[i + 2]; } }
  return out;
}

// v25 real leaf scale: the everyday broadleaf trees carry cards painted as small leafy branches (many leaves of a
// believable size) instead of one giant leaf per card. Set here, after every preset that copies one of these.
for (const [n, size, density, leaves, twigs] of [['Broadleaf (oak)', 0.95, 0.62, 30, 6], ['Autumn maple', 0.9, 0.6, 26, 5], ['Birch (tall)', 0.66, 0.65, 34, 6], ['L-system: ABOP tree', 0.8, 0.6, 28, 5], ['Ash (recursive)', 0.85, 0.65, 32, 6], ['Aspen (recursive)', 0.72, 0.62, 30, 6],
  ['London plane', 1.0, 0.6, 26, 5], ['European beech', 0.78, 0.7, 34, 6], ['Shagbark hickory', 0.85, 0.62, 28, 5], ['Baobab', 0.9, 0.7, 28, 5], ['Espalier pear (trellis)', 0.42, 0.6, 20, 4]]) Object.assign(TREE_PRESETS[n], { branch: { on: true, leaves, twigs }, crossedCards: false, leavesPerNode: 1, leafSize: size, leafDensity: density, cardOut: 0.4, normalBlend: 0.8 });
TREE_PRESETS['Autumn maple'].leafHues = [-20, 2, 24, 10]; // red, orange, gold
// v31 thin crowns: the Weber & Penn broadleaves had a few giant sprigs, Cork oak and Eucalyptus single tiny leaves
for (const [n, size, density, leaves, twigs, more] of [['Cambridge oak (W&P)', 1.15, 0.6, 34, 6], ['Sassafras (W&P)', 1.15, 0.3, 26, 5], ['Black tupelo (W&P)', 1.2, 0.26, 34, 6], ['Silver birch (W&P)', 1.0, 0.3, 40, 7], ['Acer (maple) (W&P)', 1.0, 0.42, 26, 5],
  ['California black oak (W&P)', 1.1, 0.3, 32, 6], ['Hill cherry (W&P)', 0.95, 0.32, 34, 6], ['Lombardy poplar (W&P)', 1.1, 0.26, 40, 7], ['Apple (W&P)', 0.9, 0.3, 34, 6], ['Quaking aspen (W&P)', 1.0, 0.28, 38, 6],
  ['Cork oak', 0.72, 0.72, 40, 6, { leafMaxRadius: 0.04, leafStyle: 'proc', leafShapeName: 'elliptic', leafShape: structuredClone(LEAF_SHAPES.elliptic) }], ['Eucalyptus', 0.8, 0.75, 24, 5, { leafMaxRadius: 0.032 }]])
  if (TREE_PRESETS[n]) Object.assign(TREE_PRESETS[n], { branch: { on: true, leaves, twigs }, sprigShape: null, crossedCards: false, leafSize: size, leafAspect: 1, leafDensity: density, cardOut: 0.4, normalBlend: 0.8 }, more || {});
Object.assign(TREE_PRESETS['Rosemary'], { leafDensity: 0.85, leavesPerNode: 2, leafMaxRadius: Math.max(0.02, (TREE_PRESETS['Rosemary'].leafMaxRadius || 0) * 1.6) }); Object.assign(TREE_PRESETS['Creosote bush'], { leafDensity: 0.7, leavesPerNode: 2 }); Object.assign(TREE_PRESETS['Fern clump'], { leafDensity: 0.75 });
for (const [n, b1, b2, d] of [['Cambridge oak (W&P)', 50, 40, 1], ['Silver birch (W&P)', 46, 60, 0.6]]) { const q = TREE_PRESETS[n]; q.wp.branches[1] = b1; q.wp.branches[2] = b2; q.wpDetail = d; if (b1 === 50) Object.assign(q.wp, { curveV: [70, 120, 140, 60], splitAngle: [24, 30, 30, 0], segSplits: [0.3, 0, 0, 0], length: [1, 0.42, 0.45, 0.2] }); } // the oak forked so much that the node limit threw its side branches away // the paper's counts are for full twig levels we fold into cards
Object.assign(TREE_PRESETS['Cambridge oak (W&P)'], { seed: 8 }); Object.assign(TREE_PRESETS['Acer (maple) (W&P)'], { seed: 5 }); Object.assign(TREE_PRESETS['Small pine (W&P)'], { wpMaxNodes: 3400 });
// v31 what each tree bears
for (const [n, p] of Object.entries(TREE_PRESETS)) { const f = !BUSH_PRESETS.includes(n) && !['succ', 'wall', 'palm'].includes(p.mode) && p.leaves !== false && !['anime', 'puff'].includes(p.canopy) && FRUIT_OF.find(([re]) => re.test(n)); if (f) p.fruit = { on: true, kind: f[1], count: f[2], size: f[3] }; }
// v34 lighter conifers: single leafy branch cards of needles in place of crossed pairs of small sprays
for (const [n, size, cards, leaves, twigs] of [['Balsam fir (W&P)', 1.05, 1250, 74, 9], ['Douglas fir (W&P)', 1.35, 1250, 74, 9], ['European larch (W&P)', 0.95, 1150, 64, 8], ['Small pine (W&P)', 0.85, 900, 64, 8]]) Object.assign(TREE_PRESETS[n], { branch: { on: true, leaves, twigs }, crossedCards: false, leafCards: cards, leafSize: size, leafAspect: 0.9, cardOut: 0.3 });
for (const n of ['Balsam fir (W&P)', 'Douglas fir (W&P)', 'European larch (W&P)', 'Small pine (W&P)']) TREE_PRESETS[n].fruit.count = 22;
TREE_PRESETS['Bamboo (W&P)'].sag = 0.2;
// v35 pointed crowns: boughs shorten evenly to the leader, and the cards up there shrink with them
for (const [n, wp] of [['Douglas fir (W&P)', { length: [1, 0.17, 0.4, 0] }], ['European larch (W&P)', { length: [1, 0.3, 0.3, 0] }], ['Small pine (W&P)', { length: [1, 0.4, 0, 0] }], ['Balsam fir (W&P)', {}]]) Object.assign(TREE_PRESETS[n].wp, { shape: 9 }, wp);

