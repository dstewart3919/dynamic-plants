// Tree & foliage generation: space colonization or 3D L-system -> node graph -> tube mesh + leaf cards.
// Wind data is baked per vertex as vec4 (see WIND_ENCODING).
import { makeRng, shuffle, v3, Buf } from './rng.js';
import { growIvy, ivyLeafQuads } from './ivy.js';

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
      for (const c of ch) if (c !== main) stack.push({ start: c, level: nodes[c].stem ? level : level + 1, parentNode: n });
      n = main;
    }
    chains.push({ nodes: list, level, parentNode });
  }
  return chains;
}

// shape(i, ang) → radius multiplier for ring i at angle ang (thick trunks: buttress fins, fluting, twisted lobes,
// burls). With a shape the normals come from the surface itself (central differences), not from the ring.
function tubeMesh(out, pts, rad, segs, ringAttr, uRep, texWorld, shape = null) {
  const n = pts.length;
  if (n < 2) return;
  const T = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    T.push(v3.norm(v3.sub(b, a)));
  }
  let N = v3.perp(T[0]);
  let vAcc = 0;
  const base = out.vcount, row = segs + 1;
  const P = [], D = [], V = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const ax = v3.cross(T[i - 1], T[i]);
      const l = v3.len(ax);
      if (l > 1e-6) N = v3.rot(N, v3.mul(ax, 1 / l), Math.atan2(l, v3.dot(T[i - 1], T[i])));
      N = v3.norm(v3.sub(N, v3.mul(T[i], v3.dot(N, T[i]))));
      vAcc += v3.dist(pts[i], pts[i - 1]);
    }
    const B = v3.cross(T[i], N);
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
      out.uv.push((j / segs) * uRep, V[i] / texWorld);
      out.wind.push(wr, wg, wb, 0); // alpha filled later from height
      out.vcount++;
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < segs; j++) {
    const a = base + i * row + j, b = a + 1, c = a + row, d = c + 1;
    out.idx.push(a, b, c, b, d, c);
  }
}

function newOut() { return { pos: new Buf(), nrm: new Buf(), uv: new Buf(), wind: new Buf(), idx: new Buf(Uint32Array), vcount: 0 }; }
function finish(o, H) {
  const pos = o.pos.out(), wind = o.wind.out();
  for (let v = 0; v < o.vcount; v++) { const h = Math.max(0, pos[v * 3 + 1]) / H; wind[v * 4 + 3] = Math.min(1, h * h); }
  return { position: pos, normal: o.nrm.out(), uv: o.uv.out(), wind, index: o.idx.out() };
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
export function interpolateLeaves(L, amount, seed = 1) {
  const stride = L.cardStride || 4, nCards = Math.floor(L.position.length / 3 / stride);
  if (!nCards || amount <= 0) return L;
  const ipc = Math.round(L.index.length / nCards), add = Math.round(nCards * amount), rng = makeRng(seed * 97 + 3);
  const cen = new Float32Array(nCards * 3);
  for (let c = 0; c < nCards; c++) for (let v = 0; v < stride; v++) for (let q = 0; q < 3; q++) cen[c * 3 + q] += L.position[(c * stride + v) * 3 + q] / stride;
  const cell = 0.25, grid = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let c = 0; c < nCards; c++) { const k = key(cen[c * 3], cen[c * 3 + 1], cen[c * 3 + 2]); (grid.get(k) || grid.set(k, []).get(k)).push(c); }
  const P = Array.from(L.position), N = Array.from(L.normal), U = Array.from(L.uv), W = Array.from(L.wind), Cc = Array.from(L.color), I = Array.from(L.index);
  for (let n = 0; n < add; n++) {
    const i = Math.floor(rng() * nCards), cx = cen[i * 3], cy = cen[i * 3 + 1], cz = cen[i * 3 + 2];
    let j = -1, bd = 1e9;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const c of grid.get(`${Math.floor(cx / cell) + dx},${Math.floor(cy / cell) + dy},${Math.floor(cz / cell) + dz}`) || []) { if (c === i) continue; const d = (cen[c * 3] - cx) ** 2 + (cen[c * 3 + 1] - cy) ** 2 + (cen[c * 3 + 2] - cz) ** 2; if (d < bd && rng() < 0.7) { bd = d; j = c; } }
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
    }
    const first = Math.min(...Array.from({ length: ipc }, (_, k) => L.index[i * ipc + k]));
    for (let k = 0; k < ipc; k++) I.push(L.index[i * ipc + k] - first + base);
  }
  return { ...L, position: new Float32Array(P), normal: new Float32Array(N), uv: new Float32Array(U), wind: new Float32Array(W), color: new Float32Array(Cc), index: new Uint32Array(I) };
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
  const chains = buildChains(nodes, r);
  let H = 0.01; for (const n of nodes) H = Math.max(H, n.pos[1]);
  // crown centre for spherical leaf normals
  let cc = [0, 0, 0], cn = 0;
  for (const n of nodes) if (!n.children.length) { cc = v3.add(cc, n.pos); cn++; }
  cc = cn ? v3.mul(cc, 1 / cn) : [0, H * 0.6, 0];

  const segMul = [1, 0.6, 0.4, 0.3][lod] ?? 0.3;
  const simp = ((p.simplify || 4) * ([1, 2.5, 5, 8][lod] ?? 8) * Math.PI) / 180;
  const cullR = p.twigRadius * ([0, 1.25, 2.0, 3.0][lod] ?? 3.0) * (p.canopy === 'clumps' || p.canopy === 'anime' ? 3 : 1); // clumped canopies hide the fine twigs
  const tf = trunkForm(p.trunk, p.seed), finalR = new Float32Array(nodes.length);
  // v17: deadwood (dead limbs broken off part-way: no leaves, grey wood, nothing beyond the break), bark darkening
  // (hollows, dead wood) and the trunk's rings, kept for the ivy to climb on
  const drng = makeRng(p.seed * 5 + 3), removed = new Uint8Array(nodes.length), dead = new Uint8Array(nodes.length);
  const darkRanges = [], darkV = [];
  let trunkRings = null;
  const markSub = (n0) => { const st = [n0]; while (st.length) { const n = st.pop(); removed[n] = 1; for (const c of nodes[n].children) st.push(c); } };
  const rootR = r[0];
  const info = new Array(nodes.length); // {g, phase, level}
  const levelK = [0, 0.6, 0.3, 0.15];
  const texWorld = p.barkTexWorld || 1;
  const bark = newOut();
  let tris = 0, chainCount = 0;
  // chains are produced parent-first (stack pop order guarantees parent node info exists before child chain)
  chains.sort((a, b) => a.level - b.level);
  for (const ch of chains) {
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
      info[id] = { g: ch.level === 0 ? 0 : Math.min(1, gAttach + t * k), phase, level: ch.level };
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
    const keep = [];
    let skipped = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (i === 0 || i === ids.length - 1) { keep.push(i); continue; }
      const dir = v3.norm(v3.sub(nodes[ids[i + 1]].pos, nodes[id].pos));
      const prevKept = nodes[ids[keep[keep.length - 1]]].pos;
      const dPrev = v3.norm(v3.sub(nodes[id].pos, prevKept));
      const ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(dir, dPrev))));
      const branching = nodes[id].children.length > 1;
      if (ang > simp || skipped >= (lod ? 8 : 4) || (branching && lod === 0) || (ch.level === 0 && nodes[id].pos[1] < H * 0.08)) { keep.push(i); skipped = 0; } else skipped++;
    }
    const trunk = tf && (ch.level === 0 || ch.parentNode === 0); // thick-trunk chains (incl. extra stems from the root)
    let top = H; // where the crown starts on a trunk chain: its first branching node
    if (trunk) for (const id of ch.nodes) if (nodes[id].children.length > 1 && nodes[id].pos[1] > 0.4) { top = nodes[id].pos[1]; break; }
    let pts = [], rad = [], attr = [];
    const parentR = ch.parentNode >= 0 ? (finalR[ch.parentNode] || r[ch.parentNode]) : 0;
    keep.forEach((i, kk) => {
      const id = ids[i];
      let rr = (ch.parentNode >= 0 && i === 0) ? r[ch.nodes[0]] : r[id];
      const y = nodes[id].pos[1];
      if (trunk) rr = Math.max(rr, y <= top ? tf.radius(y, top) : tf.radius(top, top) * Math.exp(-(y - top) / Math.max(0.6, 0.12 * H)));
      else if (ch.level === 0) rr *= 1 + (p.flare || 0) * Math.pow(Math.max(0, 1 - y / (0.18 * H)), 2);
      else if (tf && ch.parentNode >= 0) { // main limbs: thicker toward the base, never thicker than 0.8 × where they leave
        const t = keep.length > 1 ? kk / (keep.length - 1) : 0;
        const pr = parentR || rr;
        rr *= 1 + (tf.limb - 1) * Math.pow(1 - t, 1.2) * (ch.level === 1 ? 1 : 0.45);
        if (ch.level === 1 && tf.limbFrac) rr = Math.max(rr, tf.limbFrac * pr * Math.pow(1 - t, 1.3)); // limbs start as a share of the trunk
        rr = Math.min(rr, 0.8 * pr);
      }
      if (!(ch.parentNode >= 0 && i === 0)) finalR[id] = rr; // the joint node belongs to the parent chain
      pts.push(nodes[id].pos);
      rad.push(rr);
      const inf = info[id] || { g: gAttach };
      attr.push([Math.min(ch.level, 3) / 3, inf.g, phase]);
    });
    // v17 limb collar: where a limb leaves a thicker parent it swells into it (bark collar), over extra rings near
    // the joint, instead of poking out of the parent as a plain tube
    const collar = p.collar ?? 0.7;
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
    if (ch.level === 0 || trunk) { pts.unshift(v3.add(pts[0], [0, trunk ? -0.25 : -0.08, 0])); rad.unshift(rad[0]); attr.unshift(attr[0]); }
    rad[rad.length - 1] *= isDead ? 0.8 : 0.35; // broken stubs end blunt
    if (trunk) { // finer rings up a shaped trunk (fins, lobes, swell need them)
      const step = Math.max(0.06, Math.min(0.5, H / 70)) * ([1, 1.8, 3, 4][lod] ?? 4), P2 = [], R2 = [], A2 = [];
      for (let i = 0; i < pts.length; i++) {
        P2.push(pts[i]); R2.push(rad[i]); A2.push(attr[i]);
        if (i === pts.length - 1) break;
        const d = v3.dist(pts[i], pts[i + 1]), m = Math.floor(d / step);
        for (let q = 1; q < m; q++) { const t = q / m; P2.push(v3.lerp(pts[i], pts[i + 1], t)); R2.push(rad[i] + (rad[i + 1] - rad[i]) * t); A2.push(attr[i]); }
      }
      pts = P2; rad = R2; attr = A2;
    }
    const baseSegs = p.radialSegs || 10;
    let segs = Math.max(3, Math.round(baseSegs * segMul * Math.pow(0.72, Math.min(ch.level, 4)) * Math.max(0.6, Math.min(1.4, Math.sqrt(rad[0] / Math.max(1e-4, rootR)) * 1.6))));
    if (trunk) segs = Math.max(segs, Math.round(tf.segs * segMul));
    const uRep = Math.max(1, Math.round((2 * Math.PI * rad[0] * (trunk ? tf.mean : 1)) / texWorld * 2));
    const before = bark.idx.n, v0 = bark.vcount;
    tubeMesh(bark, pts, rad, segs, (i) => attr[i], uRep, texWorld, trunk ? (i, a) => tf.shape(pts[i][1], a) : null);
    if (isDead) darkRanges.push([v0, bark.vcount]);
    if (trunk && tf.cavity) for (let i = 0; i < pts.length; i++) for (let j = 0; j <= segs; j++) { const c = tf.cavity(pts[i][1], (j / segs) * Math.PI * 2); if (c > 0.02) darkV.push(v0 + i * (segs + 1) + j, c); }
    if (ch.level === 0 && !trunkRings) trunkRings = { v0, segs, pts: pts.slice(), rad: rad.slice() };
    tris += (bark.idx.n - before) / 3;
    chainCount++;
  }

  // ----- leaves: cards grow from twigs (phyllotaxis), atlas variants, optional hanging strands -----
  const leaves = newOut();
  const leafVar = []; // per card: tint factor, isFlower
  let cards = 0;
  const densMul = [1, 0.5, 0.25, 0.12][lod] ?? 0.12;
  const sizeMul = 1 / Math.sqrt(densMul) * (lod ? 0.85 : 1);
  const crossed = p.crossedCards && lod < 2;
  const stride = crossed ? 8 : 4;
  const per = Math.max(1, Math.round(p.leavesPerNode || 1));
  const GOLD = (137.508 * Math.PI) / 180;
  const leafAng = ((p.leafAngle ?? 50) * Math.PI) / 180;
  const aspect = p.leafAspect ?? 1;
  const cell = (v) => [(v % 2) * 0.5, Math.floor(v / 2) * 0.5];
  if (p.leaves) {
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
      for (let k = 0; k < per; k++) {
        if (rng() > p.leafDensity * densMul * (terminal ? 1.6 : 1)) continue;
        const s = p.leafSize * rng.range(0.75, 1.25) * sizeMul, w = s * aspect;
        const side = v3.rot(basePerp, t, i * GOLD + (k * Math.PI * 2) / per + rng.signed() * 0.3);
        let up;
        if (p.leafHang) up = v3.norm(v3.add([0, -1, 0], v3.mul(side, 0.12 + rng() * 0.15)));
        else up = v3.norm(v3.add(v3.add(v3.mul(t, Math.cos(leafAng)), v3.mul(side, Math.sin(leafAng))), [rng.signed() * 0.15, -(p.leafDroop || 0) + rng.signed() * 0.1, rng.signed() * 0.15]));
        if (p.cardOut) up = v3.norm(v3.lerp(up, v3.norm(v3.add(out, [0, 0.35, 0])), p.cardOut)); // branch cards: spread over the crown surface, pointing out
        const want = v3.norm(v3.lerp([0, 1, 0], out, 0.55));
        let right = v3.cross(up, want); if (v3.len(right) < 1e-3) right = v3.perp(up);
        right = v3.norm(v3.rot(v3.norm(right), up, rng.signed() * 0.5));
        const quads = crossed ? [right, v3.norm(v3.cross(up, right))] : [right];
        const flower = (p.flowerRatio || 0) > 0 && rng() < p.flowerRatio;
        const variant = flower ? 3 : Math.floor(rng() * ((p.flowerRatio || 0) > 0 ? 3 : 4));
        const [cu, cv] = cell(variant);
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
          leafVar.push([rng.signed() * (p.leafTintVar ?? 0.25), rng.range(0.88, 1.08), flower]);
        }
        cards++;
      }
    }
  }
  // ----- surface roots (v17): roots running out from the foot along the ground, half sunk, rigid -----
  const nRoots = Math.round((p.roots ?? 0) * ([1, 0.75, 0.5, 0.5][lod] ?? 0.5));
  if (nRoots > 0 && trunkRings) {
    const rr0 = (tf ? tf.radius(0, H) : trunkRings.rad[1] || 0.1) * 0.42, reach = p.rootReach ?? 2.5, rrng = makeRng(p.seed * 11 + 9);
    for (let k = 0; k < nRoots; k++) {
      const a0 = (2 * Math.PI * (k + rrng.range(-0.3, 0.3))) / nRoots, len = reach * rrng.range(0.6, 1.1), n = Math.max(4, Math.round(len / (0.25 * ([1, 1.6, 2.4, 3][lod] ?? 3))));
      const pts = [], rad = []; let a = a0;
      for (let i = 0; i <= n; i++) {
        const t = i / n, d = rr0 * 1.2 + len * t, R = rr0 * Math.pow(1 - t, 1.4) + 0.012;
        a += rrng.signed() * 0.12;
        pts.push([Math.cos(a) * d, R * (0.35 - 0.9 * t) + 0.04 * Math.sin(t * 9 + k), Math.sin(a) * d]); rad.push(R);
      }
      pts.unshift([Math.cos(a0) * rr0 * 0.3, rr0 * 0.6, Math.sin(a0) * rr0 * 0.3]); rad.unshift(rr0);
      const segs = Math.max(4, Math.round(10 * segMul));
      const b = bark.idx.n;
      tubeMesh(bark, pts, rad, segs, () => [0, 0, 0], Math.max(1, Math.round((2 * Math.PI * rr0) / texWorld * 2)), texWorld);
      tris += (bark.idx.n - b) / 3;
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
    const iv = growIvy(surf, { seed: p.seed, vines: p.ivy.vines ?? 6, height: topY, y0: 0.02, uWrap: Math.PI * 2, du: (y) => 1 / Math.max(0.15, (tf ? tf.radius(y, H) : 0.3)), density: p.ivy.density ?? 22, leafSize: p.ivy.leafSize ?? 0.16, lod });
    for (const st of iv.stems) { const b = bark.idx.n; tubeMesh(bark, st.pts, st.pts.map((_, k) => st.r * (1 - 0.6 * k / st.pts.length)), 4, () => [0, 0, 0], 1, texWorld); tris += (bark.idx.n - b) / 3; }
    ivyOut = newOut(); ivyLeafQuads(ivyOut, iv.leaves, H, 0.3);
  }
  const barkOut = finish(bark, H);
  barkOut.dark = { ranges: darkRanges, verts: darkV };
  const leafOut = finish(leaves, H);
  leafOut.cardStride = stride;
  bakeColors(barkOut, leafOut, leafVar, p, H);
  const fill = (p.leafFill ?? 0) * (lod === 0 ? 1 : lod === 1 ? 0.5 : 0);
  const leavesF = fill > 0 ? Object.assign(interpolateLeaves(leafOut, fill, p.seed), { cardStride: stride }) : leafOut;
  if (fill > 0) cards = Math.floor(leavesF.position.length / 3 / stride);
  let ivy = null;
  if (ivyOut && ivyOut.vcount) { ivy = finish(ivyOut, H); const n = ivy.position.length / 3, c = new Float32Array(n * 3), ir = makeRng(p.seed + 77); for (let q = 0; q < n / 4; q++) { const k = ir.range(0.72, 1.0), t = ir.signed() * 0.08; for (let v = 0; v < 4; v++) { const o = (q * 4 + v) * 3; c[o] = Math.min(1, k * (1 + t)); c[o + 1] = k; c[o + 2] = Math.min(1, k * (1 - t)); } } ivy.color = c; ivy.cardStride = 4; }
  return {
    bark: barkOut, leaves: leavesF, height: H, crownCenter: cc, ivy,
    stats: { nodes: nodes.length, chains: chainCount, barkTris: tris, leafCards: cards, leafTris: leaves.idx.n / 3 },
  };
}

// Baked vertex colour (COLOR_0): ambient occlusion from depth inside the crown + per-card tint variation.
function bakeColors(bark, leaves, leafVar, p, H) {
  const ao = p.ao ?? 0.75;
  const L = leaves.position;
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < L.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], L[i + k]); mx[k] = Math.max(mx[k], L[i + k]); }
  const has = L.length > 0;
  const c = has ? mn.map((v, k) => (v + mx[k]) / 2) : [0, H * 0.6, 0];
  const e = has ? mn.map((v, k) => Math.max(0.05, (mx[k] - v) / 2)) : [1, 1, 1];
  const depth = (x, y, z) => Math.hypot((x - c[0]) / e[0], (y - c[1]) / e[1], (z - c[2]) / e[2]); // 0 centre .. ~1 crown surface
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lc = new Float32Array(L.length);
  for (let v = 0; v < L.length / 3; v++) {
    const [tv, br, flower] = leafVar[Math.floor(v / 4)] || [0, 1, false];
    let occ = 0.28 + 0.72 * sm(0.1, 1.0, depth(L[v * 3], L[v * 3 + 1], L[v * 3 + 2]));
    occ *= 0.85 + 0.15 * Math.min(1, L[v * 3 + 1] / H);
    const a = 1 - ao * (1 - occ) * (flower ? 0.5 : 1);
    const tint = flower ? [1, 1, 1] : [1 + 0.28 * tv, 1 + 0.1 * tv, 1 - 0.22 * tv];
    for (let k = 0; k < 3; k++) lc[v * 3 + k] = Math.min(1, a * br * tint[k]);
  }
  leaves.color = lc;
  const B = bark.position, BN = bark.normal, bc = new Float32Array(B.length), tv = p.barkTint ?? 0.5, alg = p.barkAlgae ?? 0.4;
  for (let v = 0; v < B.length / 3; v++) {
    const x = B[v * 3], y = B[v * 3 + 1], z = B[v * 3 + 2];
    let occ = has ? 0.45 + 0.55 * sm(0.2, 1.1, depth(x, y, z)) : 1;
    if (has) occ = Math.max(occ, 1 - sm(mn[1] - 0.4, mn[1] + 0.3, y)); // trunk below the crown stays lit
    occ *= 0.62 + 0.38 * Math.min(1, Math.max(0, y) / 0.35); // soil contact darkening
    const a = 1 - ao * (1 - occ);
    // v16: large-scale tone variation across the wood (breaks up the bark tile's repetition on big trunks) and a
    // green algae film low on the shaded (−z) side, darker and greener toward the ground
    const n = 0.5 * Math.sin(x * 1.7 + y * 0.9 + 1.3) * Math.sin(z * 1.9 - y * 0.6 + 0.4) + 0.3 * Math.sin(x * 4.1 - z * 3.3 + y * 2.2) + 0.2 * Math.sin(y * 5.3 + x * 2.9);
    const k = 1 - 0.18 * tv * n, g = alg * sm(1.8, 0.2, y) * sm(0.1, -0.7, BN ? BN[v * 3 + 2] : 0) * (0.6 + 0.4 * Math.sin(x * 3.1 + y * 2.3));
    bc[v * 3] = Math.min(1, a * k * (1 - 0.32 * g)); bc[v * 3 + 1] = Math.min(1, a * k * (1 - 0.04 * g)); bc[v * 3 + 2] = Math.min(1, a * k * (1 - 0.42 * g));
  }
  if (bark.dark) { // dead wood: paler, greyer; hollows: dark
    for (const [a, b] of bark.dark.ranges) for (let v = a; v < b; v++) { const m = (bc[v * 3] + bc[v * 3 + 1] + bc[v * 3 + 2]) / 3; bc[v * 3] = Math.min(1, m * 1.18); bc[v * 3 + 1] = Math.min(1, m * 1.15); bc[v * 3 + 2] = Math.min(1, m * 1.12); }
    const D = bark.dark.verts; for (let i = 0; i < D.length; i += 2) { const v = D[i], k = 1 - 0.85 * D[i + 1]; bc[v * 3] *= k; bc[v * 3 + 1] *= k * 0.97; bc[v * 3 + 2] *= k * 0.95; }
    delete bark.dark;
  }
  bark.color = bc;
}

export const TREE_PRESETS = {
  // ---- trees ----
  'Broadleaf (oak)': { mode: 'sc', seed: 7, attractors: 1400, crownShape: 'ellipsoid', crownRadius: 3.2, crownHeight: 4.2, hollow: 0.45, trunkHeight: 2.2, influence: 1.6, kill: 0.42, step: 0.2, tropism: 0.02, jitter: 0.2, twigRadius: 0.012, thickness: 1.0, flare: 0.8, radialSegs: 12, leaves: true, crossedCards: true, normalBlend: 0.75, simplify: 4, maxIter: 220, maxNodes: 9000, pipeExp: 2.3, barkTexWorld: 1, ao: 0.75, leafTintVar: 0.25, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, lean: 0, stems: 1, leafSize: 0.36, leafDensity: 0.5, leafMaxRadius: 0.03, leafDroop: 0.1, gnarl: 0.12, leafStyle: 'broadleaf', barkStyle: 'oak', leafHue: 105 },
  'Autumn maple': { mode: 'sc', seed: 31, attractors: 1300, crownShape: 'ellipsoid', crownRadius: 2.8, crownHeight: 4.4, hollow: 0.4, trunkHeight: 2, influence: 1.5, kill: 0.4, step: 0.2, tropism: 0.03, jitter: 0.22, twigRadius: 0.012, thickness: 1.0, flare: 0.8, radialSegs: 12, leaves: true, crossedCards: true, normalBlend: 0.75, simplify: 4, maxIter: 220, maxNodes: 9000, pipeExp: 2.3, barkTexWorld: 1, ao: 0.75, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, lean: 0, gnarl: 0, stems: 1, leafSize: 0.34, leafDensity: 0.5, leafMaxRadius: 0.03, leafDroop: 0.05, leafTintVar: 0.9, leafStyle: 'maple', barkStyle: 'oak', leafHue: 24 },
  'Birch (tall)': { mode: 'sc', seed: 21, attractors: 900, crownShape: 'heart', crownRadius: 1.7, crownHeight: 5.5, hollow: 0.3, trunkHeight: 3.2, influence: 1.3, kill: 0.36, step: 0.18, tropism: -0.06, jitter: 0.25, leaves: true, crossedCards: true, normalBlend: 0.75, simplify: 4, maxIter: 220, maxNodes: 9000, barkTexWorld: 1, ao: 0.75, leafTintVar: 0.25, leavesPerNode: 2, leafAngle: 50, leafAspect: 1, gnarl: 0, stems: 1, twigRadius: 0.008, thickness: 0.8, flare: 0.4, radialSegs: 10, leafSize: 0.24, leafDensity: 0.55, leafMaxRadius: 0.022, leafDroop: 0.35, pipeExp: 2.5, lean: 0.12, leafStyle: 'broadleaf', barkStyle: 'birch', leafHue: 95 },
  'Weeping willow': { mode: 'sc', seed: 12, attractors: 1100, crownShape: 'umbrella', crownRadius: 3, crownHeight: 3.2, hollow: 0.5, trunkHeight: 2.4, influence: 1.5, kill: 0.4, step: 0.2, tropism: -0.1, jitter: 0.2, twigRadius: 0.012, thickness: 1.0, radialSegs: 12, leaves: true, crossedCards: true, simplify: 4, maxIter: 220, maxNodes: 9000, pipeExp: 2.3, barkTexWorld: 1, ao: 0.75, leafTintVar: 0.25, leafAngle: 50, lean: 0, stems: 1, leafSize: 1.1, leafDensity: 0.55, leafMaxRadius: 0.03, leafHang: true, leafAspect: 0.32, leavesPerNode: 2, normalBlend: 0.85, gnarl: 0.18, flare: 1, leafStyle: 'willow', barkStyle: 'oak', leafHue: 88 },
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
TREE_PRESETS['Spruce (whorled)'] = { ...TREE_PRESETS['Norway spruce (drop + climb)'], mode: 'whorl', seed: 17, height: 11, spread: 4.4, whorlStep: 1, boughs: 6, droop: 0.42, hanging: 1, leafSize: 0.55, leafDensity: 1, leafMaxRadius: 0.04, leavesPerNode: 3, leafAngle: 30, twigRadius: 0.005, simplify: 3, radialSegs: 6 };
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
TREE_PRESETS['Anime round bush'] = { ...TREE_PRESETS['Rounded shrub'], seed: 17, canopy: 'anime', leafHue: 115, clumpSize: 0.55, animeSat: 0.6 };
TREE_PRESETS['Anime azalea'] = { ...TREE_PRESETS['Azalea'], seed: 19, canopy: 'anime', leafHue: 328, clumpSize: 0.45, animeShadow: 26, animeLight: -12, animeSat: 0.5, animeLift: 2 };
TREE_PRESETS['Ivy wall'] = { mode: 'wall', seed: 7, wallWidth: 3, wallHeight: 2.4, cover: 0.85, vines: 9, density: 40, leafSize: 0.19, side: 2.4, branch: 0.9, showWall: true, ivyHue: 118, impostor: false, ao: 0.75, leafStyle: 'ivy', leafHue: 118, barkStyle: 'smooth' };
TREE_PRESETS['Ancient oak'] = { ...TREE_PRESETS['Ancient oak'], roots: 7, rootReach: 3, deadwood: 0.12, ivy: { on: true, height: 0.35, vines: 7, density: 22, leafSize: 0.16 }, trunk: { ...TREE_PRESETS['Ancient oak'].trunk, hollow: 0.55 } };
TREE_PRESETS['Kapok (rainforest giant)'] = { ...TREE_PRESETS['Kapok (rainforest giant)'], roots: 6, rootReach: 5 };
TREE_PRESETS['Old olive'] = { ...TREE_PRESETS['Old olive'], deadwood: 0.15, roots: 4, rootReach: 1.2, trunk: { ...TREE_PRESETS['Old olive'].trunk, hollow: 0.4 } };
TREE_PRESETS['Dead snag'] = TK({ seed: 113, leaves: false, deadwood: 0.6, lengths: [6, 3.2, 1.4, 0.4], children: [7, 4, 3], angles: [0, 55, 45, 40], starts: [0, 0.45, 0.3, 0.2], gnarls: [0.04, 0.1, 0.14, 0.15], sections: [10, 7, 5, 3], trunk: { form: 'oak', radius: 0.45, flare: 0.6, lobes: 5, depth: 0.4, lobeH: 1, lumps: 0.08, limb: 1.8, limbFrac: 0.35, hollow: 0.7 }, roots: 5, rootReach: 1.6, barkStyle: 'shagbark', barkHue: 10, ivy: { on: true, height: 0.55, vines: 5, density: 20, leafSize: 0.15 } });
export const BUSH_PRESETS = ['Rounded shrub', 'Boxwood hedge', 'Flowering bush', 'Fern clump', 'Juniper', 'Hydrangea', 'Holly', 'Blueberry', 'Rose bush', 'Sage scrub', 'Azalea', 'Hazel', 'Salal', 'Rosemary', 'Thorn scrub', 'Creosote bush', 'EZ bush (recursive)', 'Climbing rose (trellis)', 'Ivy wall', 'Anime round bush', 'Anime azalea'];

// ---- ivy wall (v17, Bushes → mode 'wall'): vines over a vertical wall plane (x across, y up, wall face at z = 0) ----
export function generateWallIvy(p, lod = 0) {
  const W = p.wallWidth ?? 3, Hh = p.wallHeight ?? 2.4, bark = newOut(), leaves = newOut();
  const iv = growIvy((u, y) => ({ pos: [u, y, 0.015], n: [0, 0, 1] }), { seed: p.seed, vines: p.vines ?? 7, height: Hh * (p.cover ?? 0.85), y0: 0.02, uSpan: [-W / 2, W / 2], density: p.density ?? 26, leafSize: p.leafSize ?? 0.15, side: p.side ?? 1.4, branch: p.branch ?? 0.5, lod });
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
  return p.mode === 'ls' ? growLSystem(p) : p.mode === 'rec' ? growRecursive(p) : p.mode === 'whorl' ? growWhorl(p) : growSpaceColonization(p);
}
export const generateTree = (p, lod = 0) => meshTree(growTree(p), p, lod);
