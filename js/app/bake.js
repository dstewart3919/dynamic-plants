// Render-to-texture bakers: 4-card impostors, 2-card tuft LODs and 2D sprites.
import * as THREE from 'three';
import { renderer, scene } from './viewport.js';
import { windU, windify, setWindHeight, texFrom } from './shading.js';
import { toGeometry, trisOf } from './geometry.js';

// ---- impostor: the full tree rendered from 4 angles onto 4 crossed cards (final, far-distance LOD) ----
export function bakeImpostor(parts, { views = 4, px = 512 } = {}) {
  const VIEWS = views, PX = px;
  // v28: the pictures hold the plant's own colour (with its baked shade) and its surface direction, not finished light, so the
  // cards are lit once, by the same sun and sky as the near tree (they used to be lit twice, which made far trees pale)
  const tmp = new THREE.Scene();
  const meshes = parts.map((p) => new THREE.Mesh(toGeometry(p.geom), p.materials));
  meshes.forEach((m) => tmp.add(m));
  const plain = (m, k) => (m?.userData?.windAmp ? m : k === 1 ? new THREE.MeshBasicMaterial({ map: m.map || null, color: m.color, vertexColors: m.vertexColors, alphaTest: m.alphaTest, side: m.side }) : new THREE.MeshNormalMaterial({ side: m.side }));
  const box = new THREE.Box3(); meshes.forEach((m) => box.expandByObject(m));
  const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  let rxz = 0.01; for (const p of parts) { const P = p.geom.position; for (let i = 0; i < P.length; i += 3) rxz = Math.max(rxz, Math.hypot(P[i] - c.x, P[i + 2] - c.z)); }
  const S = Math.max(2 * rxz, sz.y) * 1.02, cy = box.min.y + S / 2, W = PX * VIEWS;
  const cam = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 0.01, S * 6), buf = new Uint8Array(PX * PX * 4);
  const sheet = () => { const k = document.createElement('canvas'); k.width = W; k.height = PX; return k; }, atlas = sheet(), nAtlas = sheet(), img = atlas.getContext('2d').createImageData(W, PX), nImg = nAtlas.getContext('2d').createImageData(W, PX);
  const prevWind = windU.uWind.value, prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha(), prevOcean = windU.uOcean.value;
  windU.uWind.value = windU.uStrip.value = 0; windU.uOcean.value = 0; windU.uLodKeep.value.set(0, 2); windU.uLeafCover.value = windU.uCloseUp.value = 0; renderer.setClearColor(0x000000, 0);
  try {
    for (const [mode, D] of [[1, img.data], [2, nImg.data]]) {
      const rt = new THREE.WebGLRenderTarget(PX, PX); if (mode === 1) rt.texture.colorSpace = THREE.SRGBColorSpace;
      windU.uBake.value = mode; meshes.forEach((m, k) => { const q = parts[k].materials; m.material = Array.isArray(q) ? q.map((x) => plain(x, mode)) : plain(q, mode); for (const x of [].concat(m.material)) x.uniformsNeedUpdate = true; });
      for (let k = 0; k < VIEWS; k++) {
        const th = (k * Math.PI) / VIEWS, n = new THREE.Vector3(Math.sin(th), 0, Math.cos(th));
        cam.position.set(c.x, cy, c.z).addScaledVector(n, S * 2); cam.up.set(0, 1, 0); cam.lookAt(c.x, cy, c.z); cam.updateProjectionMatrix();
        renderer.setRenderTarget(rt); renderer.clear(); renderer.render(tmp, cam); renderer.readRenderTargetPixels(rt, 0, 0, PX, PX, buf);
        for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const si = (y * PX + x) * 4, di = ((PX - 1 - y) * W + k * PX + x) * 4; for (let q = 0; q < 4; q++) D[di + q] = buf[si + q]; }
      }
      rt.dispose();
    }
  } finally {
    renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevAlpha); windU.uBake.value = 0; windU.uWind.value = prevWind; windU.uOcean.value = prevOcean; windU.uLeafCover.value = windU.uCloseUp.value = 1;
    meshes.forEach((m) => m.geometry.dispose());
  }
  // spread the values into the transparent texels round the plant, so smaller mip levels don't pick up black
  dilate(img.data, W, PX, 6); dilate(nImg.data, W, PX, 6);
  for (let i = 0; i < nImg.data.length; i += 4) { if (!(nImg.data[i] + nImg.data[i + 1] + nImg.data[i + 2])) { nImg.data[i] = nImg.data[i + 1] = 128; nImg.data[i + 2] = 255; } nImg.data[i + 3] = 255; }
  atlas.getContext('2d').putImageData(img, 0, 0); nAtlas.getContext('2d').putImageData(nImg, 0, 0);
  // geometry: 4 vertical cards through the trunk axis
  const pos = [], nrm = [], uv = [], wind = [], col = [], idx = [];
  for (let k = 0; k < VIEWS; k++) {
    const th = (k * Math.PI) / VIEWS, t = [Math.cos(th), 0, -Math.sin(th)];
    const base = pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const x = c.x + t[0] * (u - 0.5) * S, z = c.z + t[2] * (u - 0.5) * S, y = cy - S / 2 + v * S;
      pos.push(x, y, z);
      nrm.push(Math.sin(th), 0, Math.cos(th)); // the card's own direction: the normal map (taken square on) turns it into the plant's
      uv.push((k + 0.002 + u * 0.996) / VIEWS, v);
      const hh = Math.max(0, y) / Math.max(0.01, box.max.y); wind.push(0, 0, 0, Math.min(1, hh * hh)); col.push(1, 1, 1);
    }
    idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const tex = texFrom(atlas);
  const mat = windify(new THREE.MeshStandardMaterial({ map: tex, normalMap: new THREE.CanvasTexture(nAtlas), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, vertexColors: true }), 1, false, true);
  mat.name = 'impostor'; setWindHeight(mat, box.max.y);
  return [{ name: 'impostor', geom: { position: new Float32Array(pos), normal: new Float32Array(nrm), uv: new Float32Array(uv), wind: new Float32Array(wind), color: new Float32Array(col), index: new Uint32Array(idx) }, materials: mat, role: 'impostor', uvMode: 'none' }];
}

// ---- octahedral impostor (v17): the tree photographed from grid × grid directions over the upper hemisphere
// (hemi-octahedral layout), shown on one camera-facing quad that blends the 4 nearest views — no flat-card look
// from any angle. Preview = ShaderMaterial; export = the atlas + JSON + GLSL (and a plain textured quad in the GLB).
const hemiDecode = (u, v) => { const ox = u * 2 - 1, oy = v * 2 - 1, x = (ox + oy) / 2, z = (oy - ox) / 2, y = 1 - Math.abs(x) - Math.abs(z); return new THREE.Vector3(x, Math.max(0, y), z).normalize(); };
export const OCTA_GLSL = `// DynamicPlants octahedral impostor (hemisphere, y up). Atlas = grid × grid views; view (i, j) looks from
// hemiDecode((i + 0.5) / grid, (j + 0.5) / grid) toward the centre, camera up = +Y (or -Z when looking straight down).
// Draw one quad per tree: corners = centre + (right * (uv.x - 0.5) + up * (uv.y - 0.5)) * size, facing the camera.
vec2 hemiEncode(vec3 d) { d.y = max(d.y, 0.0); d /= (abs(d.x) + abs(d.y) + abs(d.z)); return vec2(d.x - d.z, d.x + d.z) * 0.5 + 0.5; }
vec4 octaSample(sampler2D atlas, float grid, vec3 dirToCamObj, vec2 quadUv) {
  vec2 g = hemiEncode(normalize(dirToCamObj)) * grid - 0.5, i0 = clamp(floor(g), 0.0, grid - 1.0), f = clamp(g - i0, 0.0, 1.0), i1 = min(i0 + 1.0, grid - 1.0);
  vec4 a = texture(atlas, (vec2(i0.x, i0.y) + quadUv) / grid), b = texture(atlas, (vec2(i1.x, i0.y) + quadUv) / grid);
  vec4 c = texture(atlas, (vec2(i0.x, i1.y) + quadUv) / grid), d = texture(atlas, (vec2(i1.x, i1.y) + quadUv) / grid);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}`;
export function bakeOctaImpostor(parts, { grid = 8, px = 256 } = {}) {
  const tmp = new THREE.Scene();
  tmp.add(new THREE.HemisphereLight(0xe6eeff, 0x4a4030, 1.25));
  const dl = new THREE.DirectionalLight(0xfff2dd, 1.1); dl.position.set(2, 5, 3); tmp.add(dl);
  tmp.environment = scene.environment;
  const meshes = parts.map((p) => new THREE.Mesh(toGeometry(p.geom), p.materials)); meshes.forEach((m) => tmp.add(m));
  const box = new THREE.Box3(); meshes.forEach((m) => box.expandByObject(m));
  const c = box.getCenter(new THREE.Vector3()), R = box.getSize(new THREE.Vector3()).length() / 2 * 1.02;
  const N = grid, W = N * px, rt = new THREE.WebGLRenderTarget(px, px); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const cam = new THREE.OrthographicCamera(-R, R, R, -R, 0.01, R * 8);
  const atlas = document.createElement('canvas'); atlas.width = atlas.height = W;
  const g2 = atlas.getContext('2d'), img = g2.createImageData(W, W), buf = new Uint8Array(px * px * 4);
  const prevWind = windU.uWind.value, prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  windU.uWind.value = windU.uStrip.value = 0; const prevOcean = windU.uOcean.value; windU.uOcean.value = 0; /* no caustics / haze in baked images */ windU.uLodKeep.value.set(0, 2); for (const m of meshes || []) for (const q of [].concat(m.material)) if (q) q.uniformsNeedUpdate = true; renderer.setClearColor(0x000000, 0);
  try {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const d = hemiDecode((i + 0.5) / N, (j + 0.5) / N);
      cam.position.copy(c).addScaledVector(d, R * 3); cam.up.set(...(Math.abs(d.y) > 0.999 ? [0, 0, -1] : [0, 1, 0])); cam.lookAt(c); cam.updateProjectionMatrix();
      renderer.setRenderTarget(rt); renderer.clear(); windU.uLeafCover.value = windU.uCloseUp.value = 0; renderer.render(tmp, cam); windU.uLeafCover.value = windU.uCloseUp.value = 1;
      renderer.readRenderTargetPixels(rt, 0, 0, px, px, buf);
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const si = (y * px + x) * 4, di = (((N - 1 - j) * px + (px - 1 - y)) * W + i * px + x) * 4; for (let q = 0; q < 4; q++) img.data[di + q] = buf[si + q]; }
    }
  } finally {
    renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevAlpha); windU.uWind.value = prevWind; windU.uOcean.value = prevOcean;
    rt.dispose(); meshes.forEach((m) => m.geometry.dispose());
  }
  dilate(img.data, W, W, 4);
  g2.putImageData(img, 0, 0);
  const tex = texFrom(atlas);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uAtlas: { value: tex }, uGrid: { value: N }, uCenter: { value: c.clone() }, uSize: { value: 2 * R }, uLodKeep: windU.uLodKeep },
    vertexShader: `uniform vec3 uCenter; uniform float uSize; attribute vec2 lodF; varying vec2 vLodF; varying vec2 vUv; varying vec3 vDir;
      void main() { vLodF = lodF; mat4 mM = modelMatrix;
#ifdef USE_INSTANCING
        mM = mM * instanceMatrix;
#endif
        float sc = length(mM[1].xyz); vec3 cW = (mM * vec4(uCenter, 1.0)).xyz; vec3 f = normalize(cameraPosition - cW);
        vec3 up = abs(f.y) > 0.999 ? vec3(0.0, 0.0, -1.0) : vec3(0.0, 1.0, 0.0); vec3 r = normalize(cross(up, f)), u = cross(f, r);
        vec2 q = uv - 0.5; vUv = uv; vDir = transpose(mat3(mM)) * f; gl_Position = projectionMatrix * viewMatrix * vec4(cW + (r * q.x + u * q.y) * uSize * sc, 1.0); }`,
    fragmentShader: `uniform sampler2D uAtlas; uniform float uGrid; uniform vec2 uLodKeep; varying vec2 vLodF; varying vec2 vUv; varying vec3 vDir;
      ${OCTA_GLSL}
      void main() { float dz = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (dz < uLodKeep.x + vLodF.x || dz >= uLodKeep.y + vLodF.y) discard;
        vec4 col = octaSample(uAtlas, uGrid, vDir, vUv); if (col.a < 0.5) discard; gl_FragColor = vec4(col.rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  mat.name = 'impostor_octa';
  const basic = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide }); basic.name = 'impostor_octa';
  mat.userData.exportAs = basic; mat.userData.octa = { atlas, grid: N, px, center: c.toArray().map((x) => +x.toFixed(4)), size: +(2 * R).toFixed(4) };
  // the quad's vertices sit where a front-facing card would (sane bounds); the shader re-places them every frame
  const P = [], UV = [];
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { P.push(c.x + (u - 0.5) * 2 * R, c.y + (v - 0.5) * 2 * R, c.z); UV.push(u, v); }
  const geom = { position: new Float32Array(P), normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), uv: new Float32Array(UV), wind: new Float32Array(16), color: new Float32Array(12).fill(1), index: new Uint32Array([0, 1, 2, 2, 1, 3]) };
  return [{ name: 'impostor', geom, materials: mat, role: 'impostor', uvMode: 'none', noShadow: true }];
}
function dilate(D, W, H, passes) {
  const filled = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) filled[i] = D[i * 4 + 3] > 0 ? 1 : 0;
  for (let pass = 0; pass < passes; pass++) {
    const nf = filled.slice();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (filled[i]) continue;
      let r = 0, gg = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const j = Y * W + X; if (filled[j]) { r += D[j * 4]; gg += D[j * 4 + 1]; b += D[j * 4 + 2]; n++; } }
      if (n) { D[i * 4] = r / n; D[i * 4 + 1] = gg / n; D[i * 4 + 2] = b / n; nf[i] = 1; }
    }
    filled.set(nf);
  }
}

// crossed tuft cards as the last LOD for any instanced asset, only when they save triangles
// v37 a variant and what hangs on it (parts with `of`) are one picture
export const byVariant = (parts) => parts.filter((p) => !p.of).map((p) => [p, ...parts.filter((q) => q.of === p.name)]);
export function tuftCardsLod(l2, l0) {
  if (4 * byVariant(l2).length > trisOf(l2) * 0.8) return l2;
  return byVariant(l0).map((G) => { const q = G[0], [imp] = bakeImpostor(G.filter((p) => p.role !== 'hair'), { views: 2, px: 256 }); return { ...imp, name: q.name, instances: q.instances, variant: q.variant }; });
}

// ============ 2D SPRITE MODE ============
// Renders the plant once, straight on, with an orthographic camera into a tight transparent image and puts it on a
// quad (bottom-centre pivot, real size in metres). Instanced kinds give one sprite per variant → a sprite sheet.
// The quad keeps a _WIND attribute (a = v²), so it can still sway in-engine.
export const spriteOpt = { px: 512, tilt: 0, view: false };
export function bakeSprite(a) {
  const groups = a.flowers ? byVariant(a.lods[0]) : [a.lods[0]];
  const tmp = new THREE.Scene();
  tmp.add(new THREE.HemisphereLight(0xe6eeff, 0x4a4030, 1.3));
  const dl = new THREE.DirectionalLight(0xfff2dd, 1.2); dl.position.set(1.5, 4, 4); tmp.add(dl);
  tmp.environment = scene.environment;
  const prevWind = windU.uWind.value, prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  windU.uWind.value = windU.uStrip.value = 0; const prevOcean = windU.uOcean.value; windU.uOcean.value = 0; /* no caustics / haze in baked images */ windU.uLodKeep.value.set(0, 2); for (const p of a.lods[0]) for (const q of [].concat(p.materials)) if (q) q.uniformsNeedUpdate = true; renderer.setClearColor(0x000000, 0);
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
      renderer.setRenderTarget(rt); renderer.clear(); windU.uLeafCover.value = windU.uCloseUp.value = 0; renderer.render(tmp, cam); windU.uLeafCover.value = windU.uCloseUp.value = 1;
      const buf = new Uint8Array(W2 * H2 * 4); renderer.readRenderTargetPixels(rt, 0, 0, W2, H2, buf); rt.dispose();
      const big = document.createElement('canvas'); big.width = W2; big.height = H2; const bg = big.getContext('2d'), img = bg.createImageData(W2, H2);
      for (let y = 0; y < H2; y++) img.data.set(buf.subarray((H2 - 1 - y) * W2 * 4, (H2 - y) * W2 * 4), y * W2 * 4);
      bg.putImageData(img, 0, 0);
      shots.push({ W, Hh, big, w, h, cx: c.x, y0: box.min.y, name: g[0].name, variant: g[0].variant });
      meshes.forEach((m) => { tmp.remove(m); m.geometry.dispose(); });
    }
  } finally { renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevAlpha); windU.uWind.value = prevWind; windU.uOcean.value = prevOcean; }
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
