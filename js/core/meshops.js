// QEM mesh decimation (Garland-Heckbert edge collapse) on plain typed arrays — used to hit the puffed-canopy triangle budget.

// ---------- QEM decimation (Garland-Heckbert edge collapse) ----------
class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= k[i]) break; [k[p], k[i]] = [k[i], k[p]]; [v[p], v[i]] = [v[i], v[p]]; i = p; } }
  pop() {
    const k = this.k, v = this.v; if (!k.length) return null;
    const top = v[0], lk = k.pop(), lv = v.pop();
    if (k.length) { k[0] = lk; v[0] = lv; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < k.length && k[l] < k[m]) m = l; if (r < k.length && k[r] < k[m]) m = r; if (m === i) break; [k[m], k[i]] = [k[i], k[m]]; [v[m], v[i]] = [v[i], v[m]]; i = m; } }
    return top;
  }
  get size() { return this.k.length; }
}

export function decimate(position, index, targetTris, opts = {}) {
  const nv = position.length / 3, nf = index.length / 3;
  const maxError = opts.maxError;
  if (targetTris >= nf) return { position: position.slice(), index: index.slice() };
  const P = Float64Array.from(position);
  const F = Int32Array.from(index);
  const alive = new Uint8Array(nf).fill(1);
  const Q = new Float64Array(nv * 10);
  const vf = Array.from({ length: nv }, () => []);
  const addQ = (v, a, b, c, d, w) => { const q = v * 10; Q[q] += w * a * a; Q[q + 1] += w * a * b; Q[q + 2] += w * a * c; Q[q + 3] += w * a * d; Q[q + 4] += w * b * b; Q[q + 5] += w * b * c; Q[q + 6] += w * b * d; Q[q + 7] += w * c * c; Q[q + 8] += w * c * d; Q[q + 9] += w * d * d; };
  const plane = (f) => {
    const i0 = F[f * 3] * 3, i1 = F[f * 3 + 1] * 3, i2 = F[f * 3 + 2] * 3;
    const ux = P[i1] - P[i0], uy = P[i1 + 1] - P[i0 + 1], uz = P[i1 + 2] - P[i0 + 2], wx = P[i2] - P[i0], wy = P[i2 + 1] - P[i0 + 1], wz = P[i2 + 2] - P[i0 + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = Math.hypot(nx, ny, nz);
    if (l < 1e-20) return null; nx /= l; ny /= l; nz /= l;
    return [nx, ny, nz, -(nx * P[i0] + ny * P[i0 + 1] + nz * P[i0 + 2]), l / 2];
  };
  const edgeCount = new Map();
  const ek = (a, b) => (a < b ? a * nv + b : b * nv + a);
  for (let f = 0; f < nf; f++) {
    const pl = plane(f);
    for (let k = 0; k < 3; k++) vf[F[f * 3 + k]].push(f);
    if (!pl) continue;
    const fw = opts.areaWeight === false ? 1 : pl[4];
    for (let k = 0; k < 3; k++) addQ(F[f * 3 + k], pl[0], pl[1], pl[2], pl[3], fw);
    for (let k = 0; k < 3; k++) { const e = ek(F[f * 3 + k], F[f * 3 + (k + 1) % 3]); edgeCount.set(e, (edgeCount.get(e) || 0) + 1); }
  }
  // boundary preservation: penalty planes perpendicular to boundary edges
  const bw = opts.boundaryWeight ?? 1000;
  for (let f = 0; f < nf; f++) {
    const pl = plane(f); if (!pl) continue;
    for (let k = 0; k < 3; k++) {
      const a = F[f * 3 + k], b = F[f * 3 + (k + 1) % 3];
      if (edgeCount.get(ek(a, b)) !== 1) continue;
      const ex = P[b * 3] - P[a * 3], ey = P[b * 3 + 1] - P[a * 3 + 1], ez = P[b * 3 + 2] - P[a * 3 + 2];
      let nx = ey * pl[2] - ez * pl[1], ny = ez * pl[0] - ex * pl[2], nz = ex * pl[1] - ey * pl[0]; const l = Math.hypot(nx, ny, nz); if (l < 1e-20) continue;
      nx /= l; ny /= l; nz /= l; const d = -(nx * P[a * 3] + ny * P[a * 3 + 1] + nz * P[a * 3 + 2]);
      addQ(a, nx, ny, nz, d, bw); addQ(b, nx, ny, nz, d, bw);
    }
  }
  const ver = new Uint32Array(nv); const vAlive = new Uint8Array(nv).fill(1);
  const tmpQ = new Float64Array(10);
  const cost = (a, b) => {
    for (let i = 0; i < 10; i++) tmpQ[i] = Q[a * 10 + i] + Q[b * 10 + i];
    const [q0, q1, q2, q3, q4, q5, q6, q7, q8] = tmpQ;
    // solve 3x3 [q0 q1 q2; q1 q4 q5; q2 q5 q7] x = -[q3 q6 q8]
    const det = q0 * (q4 * q7 - q5 * q5) - q1 * (q1 * q7 - q5 * q2) + q2 * (q1 * q5 - q4 * q2);
    const cands = [];
    if (Math.abs(det) > 1e-10 && !opts.noOptimal) {
      const x = (-q3 * (q4 * q7 - q5 * q5) + q1 * (q6 * q7 - q5 * q8) - q2 * (q6 * q5 - q4 * q8)) / det;
      const y = (q0 * (-q6 * q7 + q5 * q8) + q3 * (q1 * q7 - q5 * q2) - q2 * (q1 * q8 - q6 * q2)) / det;
      const z = (q0 * (-q4 * q8 + q5 * q6) - q1 * (-q1 * q8 + q6 * q2) - q3 * (q1 * q5 - q4 * q2)) / det;
      // reject solutions far from the edge
      const mx = (P[a * 3] + P[b * 3]) / 2, my = (P[a * 3 + 1] + P[b * 3 + 1]) / 2, mz = (P[a * 3 + 2] + P[b * 3 + 2]) / 2;
      const el = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
      if (Math.hypot(x - mx, y - my, z - mz) < el * 2) cands.push([x, y, z]);
    }
    cands.push([P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], [(P[a * 3] + P[b * 3]) / 2, (P[a * 3 + 1] + P[b * 3 + 1]) / 2, (P[a * 3 + 2] + P[b * 3 + 2]) / 2]);
    let best = Infinity, bp = null;
    for (const c of cands) {
      const e = tmpQ[0] * c[0] * c[0] + 2 * tmpQ[1] * c[0] * c[1] + 2 * tmpQ[2] * c[0] * c[2] + 2 * tmpQ[3] * c[0] + tmpQ[4] * c[1] * c[1] + 2 * tmpQ[5] * c[1] * c[2] + 2 * tmpQ[6] * c[1] + tmpQ[7] * c[2] * c[2] + 2 * tmpQ[8] * c[2] + tmpQ[9];
      if (e < best) { best = e; bp = c; }
    }
    return [Math.max(0, best), bp];
  };
  const heap = new Heap();
  const pushEdge = (a, b) => { const [c, p] = cost(a, b); heap.push(c, [a, b, ver[a], ver[b], p, c]); };
  const seen = new Set();
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) { const a = F[f * 3 + k], b = F[f * 3 + (k + 1) % 3]; const e = ek(a, b); if (!seen.has(e)) { seen.add(e); pushEdge(a, b); } }
  seen.clear();

  let faces = nf;
  const neighbors = (v) => { const s = new Set(); for (const f of vf[v]) if (alive[f]) for (let k = 0; k < 3; k++) s.add(F[f * 3 + k]); s.delete(v); return s; };
  const minDot = opts.minDot ?? 0.2;
  while (faces > targetTris && heap.size) {
    const item = heap.pop();
    const [a, b, va, vb, p, c] = item;
    if (!vAlive[a] || !vAlive[b] || ver[a] !== va || ver[b] !== vb) continue;
    if (maxError !== undefined && c > maxError) break;
    // link condition
    const na = neighbors(a), nb = neighbors(b);
    if (!na.has(b)) continue;
    let shared = 0; for (const x of na) if (nb.has(x)) shared++;
    const isBoundary = edgeCount.get(ek(a, b)) === 1;
    if (shared > (isBoundary ? 1 : 2)) continue;
    if (na.size + nb.size - shared - 2 > (opts.maxValence ?? 16)) continue;
    // flip test
    let bad = false;
    for (const v of [a, b]) {
      for (const f of vf[v]) {
        if (!alive[f]) continue;
        const ids = [F[f * 3], F[f * 3 + 1], F[f * 3 + 2]];
        if (ids.includes(a) && ids.includes(b)) continue;
        const pts = ids.map((id) => (id === a || id === b ? p : [P[id * 3], P[id * 3 + 1], P[id * 3 + 2]]));
        const old = ids.map((id) => [P[id * 3], P[id * 3 + 1], P[id * 3 + 2]]);
        const n1 = cr(old), n2 = cr(pts);
        const l1 = Math.hypot(...n1), l2 = Math.hypot(...n2);
        if (l2 < 1e-14 || (l1 > 1e-14 && (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]) / (l1 * l2) < minDot)) { bad = true; break; }
      }
      if (bad) break;
    }
    if (bad) continue;
    // collapse b -> a
    P[a * 3] = p[0]; P[a * 3 + 1] = p[1]; P[a * 3 + 2] = p[2];
    for (let i = 0; i < 10; i++) Q[a * 10 + i] += Q[b * 10 + i];
    vAlive[b] = 0;
    for (const f of vf[b]) {
      if (!alive[f]) continue;
      const has = F[f * 3] === a || F[f * 3 + 1] === a || F[f * 3 + 2] === a;
      if (has) { alive[f] = 0; faces--; continue; }
      for (let k = 0; k < 3; k++) if (F[f * 3 + k] === b) F[f * 3 + k] = a;
      vf[a].push(f);
    }
    // inherit boundary flags for new edges
    for (const x of nb) if (x !== a) { const eb = edgeCount.get(ek(b, x)); if (eb !== undefined) { const ea = edgeCount.get(ek(a, x)); edgeCount.set(ek(a, x), ea === undefined ? eb : Math.min(2, ea + eb)); } }
    vf[a] = vf[a].filter((f) => alive[f]);
    ver[a]++;
    for (const x of neighbors(a)) pushEdge(a, x);
  }
  // compact
  const remap = new Int32Array(nv).fill(-1); const outP = [], outI = [];
  for (let f = 0; f < nf; f++) {
    if (!alive[f]) continue;
    const a = F[f * 3], b = F[f * 3 + 1], c = F[f * 3 + 2];
    if (a === b || b === c || a === c) continue;
    for (const v of [a, b, c]) { if (remap[v] < 0) { remap[v] = outP.length / 3; outP.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); } outI.push(remap[v]); }
  }
  return { position: new Float32Array(outP), index: new Uint32Array(outI) };
}
function cr(p) {
  const ux = p[1][0] - p[0][0], uy = p[1][1] - p[0][1], uz = p[1][2] - p[0][2], wx = p[2][0] - p[0][0], wy = p[2][1] - p[0][1], wz = p[2][2] - p[0][2];
  return [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
}

