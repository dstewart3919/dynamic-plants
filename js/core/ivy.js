// Ivy / climbing vines (v17): vines grow over a surface given as a function (u, y) → { pos, normal } — a trunk
// (u = angle around it) or a wall (u = metres across). Each vine is a random walk upward that drifts sideways,
// branches now and then and sheds short side shoots; leaves sit along the stems, pressed flat to the surface and
// tilted up, larger low down (ivy's adult leaves) and smaller toward the growing tips. Pure JS.
import { makeRng, v3 } from './rng.js';

/**
 * surf(u, y) → { pos:[x,y,z], n:[x,y,z] } on the surface; opts: { seed, vines, height (m), y0, uSpan [u0,u1], uWrap
 * (period for u, e.g. 2π), du (u units per metre sideways at y), density (leaves per metre of stem), leafSize, side
 * (side shoots per metre), lod }
 * Returns { stems: [{ pts, r }], leaves: [{ pos, n, up, size, v }] } — v = atlas variant 0..3.
 */
export function growIvy(surf, o) {
  const rng = makeRng((o.seed ?? 1) * 29 + 17), lod = o.lod ?? 0;
  const stems = [], leaves = [];
  const step = 0.08 * ([1, 1.6, 2.5][lod] ?? 2.5), dens = (o.density ?? 22) * ([1, 0.5, 0.25][lod] ?? 0.2);
  const du = o.du || (() => 1);
  const H = o.height ?? 3, y0 = o.y0 ?? 0;
  const addLeaves = (pts, frac0) => {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const L = v3.dist(pts[i - 1].pos, pts[i].pos); acc += L * dens;
      while (acc >= 1) {
        acc -= 1;
        const q = pts[i], t = (q.y - y0) / Math.max(0.1, H), size = (o.leafSize ?? 0.16) * (1.15 - 0.5 * t) * rng.range(0.75, 1.2) * (frac0 ? 0.8 : 1);
        const n = q.n, side = v3.norm(v3.cross([0, 1, 0], n)), sgn = rng() < 0.5 ? -1 : 1;
        const up = v3.norm(v3.add(v3.add([0, 1, 0], v3.mul(side, sgn * rng.range(0.3, 1.1))), v3.mul(n, rng.range(0.3, 0.8))));
        leaves.push({ pos: v3.add(v3.add(q.pos, v3.mul(n, 0.015 + rng() * 0.02)), v3.mul(side, sgn * size * 0.25)), n, up, size, v: Math.floor(rng() * 4) });
      }
    }
  };
  const walk = (u, y, len, r0, depth) => {
    const pts = []; let drift = rng.signed() * 0.6;
    for (let d = 0; d <= len && y <= y0 + H; d += step) {
      const s = surf(u, y); pts.push({ pos: s.pos, n: s.n, y });
      drift += rng.signed() * 0.5; drift *= 0.9;
      const ang = Math.max(-1.3, Math.min(1.3, drift * 1.2)), dy = step * Math.cos(ang), dx = step * Math.sin(ang);
      y += dy; u += dx * du(y);
      if (o.uSpan && !o.uWrap) u = Math.max(o.uSpan[0], Math.min(o.uSpan[1], u));
      if (depth < 2 && rng() < step * (o.branch ?? 0.35)) walk(u, y, len * rng.range(0.3, 0.7), r0 * 0.7, depth + 1);
      if (rng() < step * (o.side ?? 1.2) * (lod ? 0.5 : 1)) { // short side shoot hugging the surface
        const sp = []; let su = u, sy = y; const sd = rng() < 0.5 ? -1 : 1;
        const sl = 4 + Math.floor(rng() * 4);
        for (let k = 0; k < sl; k++) { const ss = surf(su, sy); sp.push({ pos: ss.pos, n: ss.n, y: sy }); su += sd * step * 0.9 * du(sy); if (o.uSpan && !o.uWrap) su = Math.max(o.uSpan[0], Math.min(o.uSpan[1], su)); sy += step * rng.range(-0.3, 0.5); }
        stems.push({ pts: sp.map((q) => q.pos), r: r0 * 0.45 }); addLeaves(sp, true);
      }
    }
    if (pts.length > 1) { stems.push({ pts: pts.map((q) => q.pos), r: r0 }); addLeaves(pts, false); }
  };
  const V = Math.max(1, Math.round((o.vines ?? 6) * (lod > 1 ? 0.6 : 1)));
  for (let i = 0; i < V; i++) {
    const u = o.uWrap ? (i / V) * o.uWrap + rng.signed() * 0.3 : (o.uSpan ? o.uSpan[0] + (o.uSpan[1] - o.uSpan[0]) * (i + rng()) / V : 0);
    walk(u, y0 + rng() * 0.1, H * rng.range(0.55, 1.15) * 1.4, o.stemR ?? 0.012, 0);
  }
  return { stems, leaves };
}

// stems → tube polylines are meshed by the caller; leaves → quads (4 verts, 2 tris) into a mesh buffer object
export function ivyLeafQuads(out, leaves, H, phase = 0) {
  for (const L of leaves) {
    const up = L.up, n = L.n, right = v3.norm(v3.cross(up, n)), s = L.size, cu = (L.v % 2) * 0.5, cv = Math.floor(L.v / 2) * 0.5;
    const nn = v3.norm(v3.add(n, v3.mul(up, 0.25)));
    const base = out.vcount, root = v3.sub(L.pos, v3.mul(up, s * 0.15));
    for (const [u, w] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const p = v3.add(v3.add(root, v3.mul(right, (u - 0.5) * s)), v3.mul(up, w * s));
      out.pos.push(p[0], p[1], p[2]); out.nrm.push(nn[0], nn[1], nn[2]);
      out.uv.push(cu + 0.008 + u * 0.484, cv + 0.008 + w * 0.484);
      out.wind.push(1, 0.25, (phase + L.pos[0] * 0.37 + L.pos[1] * 0.11) % 1, 0); out.vcount++;
    }
    out.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
}
