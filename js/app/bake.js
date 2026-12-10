// Render-to-texture bakers: 4-card impostors, 2-card tuft LODs and 2D sprites.
import * as THREE from 'three';
import { renderer, scene } from './viewport.js';
import { windU, windify, setWindHeight, texFrom } from './shading.js';
import { toGeometry, trisOf } from './geometry.js';

// ---- impostor: the full tree rendered from 4 angles onto 4 crossed cards (final, far-distance LOD) ----
export function bakeImpostor(parts, { views = 4, px = 512 } = {}) {
  const VIEWS = views, PX = px;
  const tmp = new THREE.Scene();
  tmp.add(new THREE.HemisphereLight(0xe6eeff, 0x4a4030, 1.25));
  const dl = new THREE.DirectionalLight(0xfff2dd, 1.1); dl.position.set(2, 5, 3); tmp.add(dl);
  tmp.environment = scene.environment;
  const meshes = parts.map((p) => new THREE.Mesh(toGeometry(p.geom), p.materials));
  meshes.forEach((m) => tmp.add(m));
  const box = new THREE.Box3(); meshes.forEach((m) => box.expandByObject(m));
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  let rxz = 0.01; for (const p of parts) { const P = p.geom.position; for (let i = 0; i < P.length; i += 3) rxz = Math.max(rxz, Math.hypot(P[i] - c.x, P[i + 2] - c.z)); }
  const S = Math.max(2 * rxz, sz.y) * 1.02, cy = box.min.y + S / 2;
  const rt = new THREE.WebGLRenderTarget(PX, PX); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const cam = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 0.01, S * 6);
  const atlas = document.createElement('canvas'); atlas.width = PX * VIEWS; atlas.height = PX;
  const g2 = atlas.getContext('2d'), img = g2.createImageData(PX * VIEWS, PX);
  const buf = new Uint8Array(PX * PX * 4);
  const prevWind = windU.uWind.value, prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha(), prevTM = renderer.toneMapping;
  windU.uWind.value = 0; renderer.setClearColor(0x000000, 0);
  try {
    for (let k = 0; k < VIEWS; k++) {
      const th = (k * Math.PI) / VIEWS, n = new THREE.Vector3(Math.sin(th), 0, Math.cos(th));
      cam.position.set(c.x, cy, c.z).addScaledVector(n, S * 2); cam.up.set(0, 1, 0); cam.lookAt(c.x, cy, c.z); cam.updateProjectionMatrix();
      renderer.setRenderTarget(rt); renderer.clear(); windU.uLeafCover.value = 0; renderer.render(tmp, cam); windU.uLeafCover.value = 1;
      renderer.readRenderTargetPixels(rt, 0, 0, PX, PX, buf);
      for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const si = (y * PX + x) * 4, di = ((PX - 1 - y) * PX * VIEWS + k * PX + x) * 4; for (let q = 0; q < 4; q++) img.data[di + q] = buf[si + q]; }
    }
  } finally {
    renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevAlpha); renderer.toneMapping = prevTM; windU.uWind.value = prevWind;
    rt.dispose(); meshes.forEach((m) => m.geometry.dispose());
  }
  // dilate colour into transparent texels so mip-mapping doesn't halo black
  const W = PX * VIEWS, D = img.data, filled = new Uint8Array(W * PX);
  for (let i = 0; i < W * PX; i++) filled[i] = D[i * 4 + 3] > 0 ? 1 : 0;
  for (let pass = 0; pass < 6; pass++) {
    const nf = filled.slice();
    for (let y = 0; y < PX; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (filled[i]) continue;
      let r = 0, gg = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= PX) continue; const j = Y * W + X; if (filled[j]) { r += D[j * 4]; gg += D[j * 4 + 1]; b += D[j * 4 + 2]; n++; } }
      if (n) { D[i * 4] = r / n; D[i * 4 + 1] = gg / n; D[i * 4 + 2] = b / n; nf[i] = 1; }
    }
    filled.set(nf);
  }
  g2.putImageData(img, 0, 0);
  // geometry: 4 vertical cards through the trunk axis
  const pos = [], nrm = [], uv = [], wind = [], col = [], idx = [];
  for (let k = 0; k < VIEWS; k++) {
    const th = (k * Math.PI) / VIEWS, t = [Math.cos(th), 0, -Math.sin(th)];
    const base = pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const x = c.x + t[0] * (u - 0.5) * S, z = c.z + t[2] * (u - 0.5) * S, y = cy - S / 2 + v * S;
      pos.push(x, y, z);
      const o = new THREE.Vector3(x - c.x, 0, z - c.z).normalize().multiplyScalar(0.45).add(new THREE.Vector3(0, 0.9, 0)).normalize();
      nrm.push(o.x, o.y, o.z);
      uv.push((k + 0.002 + u * 0.996) / VIEWS, v);
      const hh = Math.max(0, y) / Math.max(0.01, box.max.y); wind.push(0, 0, 0, Math.min(1, hh * hh)); col.push(1, 1, 1);
    }
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const tex = texFrom(atlas);
  const mat = windify(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9, vertexColors: true }), 1, false, true);
  mat.name = 'impostor'; setWindHeight(mat, box.max.y);
  return [{ name: 'impostor', geom: { position: new Float32Array(pos), normal: new Float32Array(nrm), uv: new Float32Array(uv), wind: new Float32Array(wind), color: new Float32Array(col), index: new Uint32Array(idx) }, materials: mat, role: 'impostor', uvMode: 'none' }];
}

// crossed tuft cards as the last LOD for any instanced asset, only when they save triangles
export function tuftCardsLod(l2, l0) {
  if (4 * l2.length > trisOf(l2) * 0.8) return l2;
  return l0.map((q) => { const [imp] = bakeImpostor([q], { views: 2, px: 256 }); return { ...imp, name: q.name, instances: q.instances, variant: q.variant }; });
}

// ============ 2D SPRITE MODE ============
// Renders the plant once, straight on, with an orthographic camera into a tight transparent image and puts it on a
// quad (bottom-centre pivot, real size in metres). Instanced kinds give one sprite per variant → a sprite sheet.
// The quad keeps a _WIND attribute (a = v²), so it can still sway in-engine.
export const spriteOpt = { px: 512, tilt: 0, view: false };
export function bakeSprite(a) {
  const groups = a.flowers ? a.lods[0].map((p) => [p]) : [a.lods[0]];
  const tmp = new THREE.Scene();
  tmp.add(new THREE.HemisphereLight(0xe6eeff, 0x4a4030, 1.3));
  const dl = new THREE.DirectionalLight(0xfff2dd, 1.2); dl.position.set(1.5, 4, 4); tmp.add(dl);
  tmp.environment = scene.environment;
  const prevWind = windU.uWind.value, prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  windU.uWind.value = 0; renderer.setClearColor(0x000000, 0);
  const shots = [];
  try {
    for (const g of groups) {
      const meshes = g.map((p) => new THREE.Mesh(toGeometry(p.geom), p.materials)); meshes.forEach((m) => tmp.add(m));
      const tilt = (spriteOpt.tilt * Math.PI) / 180, dir = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
      const box = new THREE.Box3(); meshes.forEach((m) => box.expandByObject(m));
      const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      const w = Math.max(sz.x, 0.01) * 1.04, h = Math.max(sz.y * Math.cos(tilt) + sz.z * Math.sin(tilt), 0.01) * 1.04, R = sz.length() + 1;
      const k = spriteOpt.px / Math.max(w, h), W = Math.max(8, Math.round(w * k)), Hh = Math.max(8, Math.round(h * k));
      const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.01, R * 4);
      cam.position.copy(c).addScaledVector(dir, R * 2); cam.lookAt(c); cam.updateProjectionMatrix();
      const W2 = W * 2, H2 = Hh * 2; // render at 2× and downsample = anti-aliased edges
      const rt = new THREE.WebGLRenderTarget(W2, H2); rt.texture.colorSpace = THREE.SRGBColorSpace;
      renderer.setRenderTarget(rt); renderer.clear(); windU.uLeafCover.value = 0; renderer.render(tmp, cam); windU.uLeafCover.value = 1;
      const buf = new Uint8Array(W2 * H2 * 4); renderer.readRenderTargetPixels(rt, 0, 0, W2, H2, buf); rt.dispose();
      const big = document.createElement('canvas'); big.width = W2; big.height = H2; const bg = big.getContext('2d'), img = bg.createImageData(W2, H2);
      for (let y = 0; y < H2; y++) img.data.set(buf.subarray((H2 - 1 - y) * W2 * 4, (H2 - y) * W2 * 4), y * W2 * 4);
      bg.putImageData(img, 0, 0);
      shots.push({ W, Hh, big, w, h, cx: c.x, y0: box.min.y, name: g[0].name, variant: g[0].variant });
      meshes.forEach((m) => { tmp.remove(m); m.geometry.dispose(); });
    }
  } finally { renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevAlpha); windU.uWind.value = prevWind; }
  // pack side by side into one sheet
  const SW = shots.reduce((s, q) => s + q.W + 4, 0), SH = Math.max(...shots.map((q) => q.Hh));
  const sheet = document.createElement('canvas'); sheet.width = SW; sheet.height = SH;
  const g2 = sheet.getContext('2d'); let x = 0; const cells = [];
  for (const q of shots) {
    g2.imageSmoothingQuality = 'high'; g2.drawImage(q.big, x, SH - q.Hh, q.W, q.Hh); cells.push({ ...q, big: null, x, y: SH - q.Hh }); x += q.W + 4;
  }
  const tex = texFrom(sheet); tex.anisotropy = 4;
  const mat = windify(new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true }), 1); mat.name = 'sprite';
  let off = 0; const gap = Math.max(...cells.map((q) => q.w)) * 0.15;
  const parts = cells.map((q, i) => {
    const u0 = q.x / SW, u1 = (q.x + q.W) / SW, v0 = 1 - (q.y + q.Hh) / SH, v1 = 1 - q.y / SH;
    const x0 = cells.length > 1 ? off : q.cx - q.w / 2; off += q.w + gap;
    const pos = [x0, 0, 0, x0 + q.w, 0, 0, x0, q.h, 0, x0 + q.w, q.h, 0];
    return { name: cells.length > 1 ? `sprite_${q.name}` : 'sprite', role: 'impostor', uvMode: 'none', materials: mat,
      geom: { position: new Float32Array(pos), normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), uv: new Float32Array([u0, v0, u1, v0, u0, v1, u1, v1]), color: new Float32Array(12).fill(1), wind: new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0, 1, 0.5, 0.5, 0, 1]), index: new Uint32Array([0, 1, 2, 2, 1, 3]) },
      cell: { name: q.name, x: q.x, y: q.y, w: q.W, h: q.Hh, sizeM: [+q.w.toFixed(4), +q.h.toFixed(4)], pivot: 'bottom-centre', variant: q.variant } };
  });
  setWindHeight(mat, Math.max(...cells.map((q) => q.h)));
  return { sheet, parts, key: spriteKey(a) };
}
export const spriteKey = (a) => `${a.lods[0].map((p) => p.geom.index.length).join(',')}|${spriteOpt.px}|${spriteOpt.tilt}`;
