// Species pack (v31): several trees and bushes in one GLB that share their textures. Every leaf atlas and far-away picture
// goes into one sheet, each kind of bark is kept once, and everything that is only vertex-coloured uses one material, so
// an engine can draw a mixed wood with a handful of materials instead of two or three per species.
import * as THREE from 'three';
import { $, el, busy, toast, slug } from './dom.js';
import { TABS } from './panels.js';
import { ensureLods, LOD_SCREEN } from './view.js';
import { toGeometry, trisOf } from './geometry.js';
import { joinGeoms } from './combine.js';
import { WIND_ENCODING } from '../core/tree.js';

export const packOpt = { pick: new Set(['trees|Broadleaf (oak)', 'trees|Conifer', 'trees|European beech', 'bushes|Hazel']), cell: 512, name: 'forest_pack' };
const canvasOf = (W) => { const c = document.createElement('canvas'); c.width = c.height = W; return c; };
/** picks: ["tab|preset"] → { scene, json, files } */
export async function buildPack(picks, name, cell, exportMaterial, say = () => {}) {
  const sheet = [], barks = new Map(), species = [], used = new Set(); let before = 0; const px = (t) => (t?.image ? t.image.width * t.image.height : 0);
  const sheetMat = new THREE.MeshStandardMaterial({ vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, normalScale: new THREE.Vector2(0.7, 0.7) }); sheetMat.name = 'leaves_shared'; const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }); plain.name = 'plain_shared';
  const slot = (m) => { let i = sheet.findIndex((s) => s.map === m.map.image); if (i < 0) { i = sheet.length; sheet.push({ map: m.map.image, normal: m.normalMap?.image, trans: m.userData.leafMaps?.translucency, leaf: m.name === 'leaf' }); } return i; };
  // v35: from LOD2 on a tree is one mesh on the shared sheet. Its bark points at a small patch of that bark's average colour (patch 0 is white, for fruit)
  const dabs = canvasOf(256), dg = dabs.getContext('2d'), dabOf = new Map(); dg.fillStyle = '#fff'; dg.fillRect(0, 0, 256, 256); const dabUv = (k) => [((k % 4) + 0.5) / 4, 1 - (Math.floor(k / 4) + 0.5) / 4];
  const dab = (m) => { const id = m.map.image; if (!dabOf.has(id) && dabOf.size < 15) { const k = dabOf.size + 1, h = canvasOf(16), hg = h.getContext('2d'); hg.imageSmoothingQuality = 'high'; hg.drawImage(id, 0, 0, 16, 16); const d = hg.getImageData(0, 0, 16, 16).data, a = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) a[c] += d[i + c] / 256; dg.fillStyle = `rgb(${a.map(Math.round).join(',')})`; dg.fillRect((k % 4) * 64, Math.floor(k / 4) * 64, 64, 64); dabOf.set(id, k); } return dabOf.get(id) ?? 0; };
  const root = new THREE.Group(); root.name = name; const late = [];
  for (const key of picks) {
    const [tab, preset] = key.split('|'); say(preset); await new Promise((r) => setTimeout(r)); const a = TABS[tab].build(preset); ensureLods(a); let n = a.name, k = 2; while (used.has(n)) n = `${a.name}_${k++}`; used.add(n);
    const mats = new Set(a.lods.flat().flatMap((p) => [].concat(p.materials))); for (const m of mats) { await m.userData?.pom?.ready; before += px(m.map) + px(m.normalMap); }
    const G = new THREE.Group(); G.name = n; root.add(G); const names = new Set();
    a.lods.forEach((L, i) => { const g = new THREE.Group(); g.name = `${n}_LOD${i}`; G.add(g);
      const wood = L.find((p) => p.name === 'bark'), leaf = L.find((p) => p.name === 'leaves'), fruit = L.filter((p) => p.name === 'fruit'); let rest = L;
      if (i >= 2 && wood && leaf && [].concat(wood.materials)[0].map && leaf.materials.map && (wood.geom.colorSize || 3) === 3) {
        const list = [wood, leaf, ...fruit], J = joinGeoms(list.map((p) => ({ g: p.geom, kind: 0 }))); delete J.extra.bage; const geo = toGeometry(J, { full: true }), n0 = wood.geom.position.length / 3, n1 = n0 + leaf.geom.position.length / 3, k = dab([].concat(wood.materials)[0]);
        if (!sheet.some((q) => q.map === dabs)) sheet.push({ map: dabs }); late.push([geo, slot(leaf.materials), (v) => (v < n0 ? k : v >= n1 ? 0 : -1)]); names.add(sheetMat.name); const mesh = new THREE.Mesh(geo, sheetMat); mesh.name = `${n}_tree_LOD${i}`; g.add(mesh); rest = L.filter((p) => !list.includes(p));
      }
      for (const p of rest) {
        const m = [].concat(p.materials)[0], extra = Object.fromEntries(Object.entries(p.geom.extra || {}).filter(([q]) => q.startsWith('piv'))), geo = toGeometry({ ...p.geom, extra }, { full: true }); let out;
        if (m.map && m.alphaTest > 0 && m.map.wrapS !== THREE.RepeatWrapping) { late.push([geo, slot(m)]); out = sheetMat; }
        else if (!m.map) { geo.deleteAttribute('uv'); out = plain; }
        else { const id = `${m.name}|${m.name === 'bark' ? `${a.info?.params?.barkStyle}|${a.info?.params?.barkHue}` : m.uuid}`; if (!barks.has(id)) { const c = m.clone(); c.userData = {}; c.onBeforeCompile = () => {}; for (const t of ['map', 'normalMap']) if (m[t]) c[t] = m[t].clone(); c.name = m.name === 'bark' ? `bark_${slug(a.info?.params?.barkStyle || 'oak')}_${barks.size}` : m.name; barks.set(id, c); } out = barks.get(id); }
        names.add(out.name); const mesh = new THREE.Mesh(geo, out); mesh.name = `${n}_${p.name}_LOD${i}`; g.add(mesh);
      } });
    species.push({ node: n, preset, tab, height: +(a.height || 0).toFixed(2), materials: [...names], lods: a.lods.map((L, i) => ({ node: `${n}_LOD${i}`, tris: trisOf(L) })) });
  }
  // pictures drawn finer than one cell (leafy branches, hanging shoots) take 2 × 2 cells; the big ones are placed first
  for (const q of sheet) q.span = q.leaf && Math.max(q.map.width, q.map.height) > cell ? 2 : 1;
  const area = sheet.reduce((n, q) => n + q.span ** 2, 0), N = area <= 1 ? 1 : area <= 4 ? 2 : area <= 32 ? 4 : 8, W = N * cell, taken = new Set(), order = [...sheet].sort((a, b) => b.span - a.span); let rows = 1;
  for (const q of order) { seek: for (let y = 0; ; y++) for (let x = 0; x + q.span <= N; x++) { let ok = true; for (let v = 0; v < q.span; v++) for (let u = 0; u < q.span; u++) if (taken.has(`${x + u},${y + v}`)) ok = false; if (!ok) continue; for (let v = 0; v < q.span; v++) for (let u = 0; u < q.span; u++) taken.add(`${x + u},${y + v}`); q.x = x; q.y = y; rows = Math.max(rows, y + q.span); break seek; } }
  rows = 2 ** Math.ceil(Math.log2(rows)); // power-of-two sheets: every engine can compress and mipmap them
  const tall = (k) => { const c = canvasOf(W); c.height = rows * cell; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; if (k === 'normal') { g.fillStyle = 'rgb(128,128,255)'; g.fillRect(0, 0, W, c.height); } return [k, c, g]; }, T = ['map', 'normal', 'trans'].map(tall), C = Object.fromEntries(T.map(([k, c]) => [k, c])), X = Object.fromEntries(T.map(([k, , g]) => [k, g]));
  const cover = (d) => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 115) n++; return n / (d.length / 4); };
  for (const q of sheet) {
    const S = q.span * cell; for (const k of ['map', 'normal', 'trans']) if (q[k]) X[k].drawImage(q[k], q.x * cell, q.y * cell, S, S);
    const want = cover(q.map.getContext('2d').getImageData(0, 0, q.map.width, q.map.height).data), im = X.map.getImageData(q.x * cell, q.y * cell, S, S), A = new Uint32Array(256); for (let i = 3; i < im.data.length; i += 4) A[im.data[i]]++; // shrinking thins narrow leaves: raise their opacity until as much shows as before
    let t = 255, n = A[255]; while (t > 24 && n / (S * S) < want) n += A[--t]; if (t < 115) { const g = 118 / t; for (let i = 3; i < im.data.length; i += 4) im.data[i] = Math.min(255, im.data[i] * g); X.map.putImageData(im, q.x * cell, q.y * cell); }
  }
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }; sheetMat.map = tex(C.map, true); sheetMat.normalMap = tex(C.normal);
  const f = (x, e) => Math.max(e, Math.min(1 - e, x)); for (const [geo, i, patchOf] of late) { const A = geo.attributes.uv, u = new Float32Array(A.count * 2), dq = sheet.find((q) => q.map === dabs); for (let v = 0; v < A.count; v++) { const k = patchOf ? patchOf(v) : -1, q = k < 0 ? sheet[i] : dq, e = 0.5 / (q.span * cell), [x, y] = k < 0 ? [A.getX(v), A.getY(v)] : dabUv(k); u[v * 2] = (q.x + q.span * f(x, e)) / N; u[v * 2 + 1] = 1 - (q.y + q.span * (1 - f(y, e))) / rows; } geo.setAttribute('uv', new THREE.BufferAttribute(u, 2)); }
  for (const g of root.children) g.traverse((o) => { if (o.isMesh) o.material = exportMaterial(o.material); });
  const all = [sheetMat, plain, ...barks.values()].filter((m) => species.some((s) => s.materials.includes(m.name))), after = all.reduce((s, m) => s + px(m.map) + px(m.normalMap), 0), mb = (n) => +((n * 4 * 4) / 3 / 1048576).toFixed(1);
  const png = async (c) => new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
  return { scene: root, files: [{ name: `textures/${name}_leaves_translucency.png`, data: await png(C.trans) }], json: { generator: 'DynamicPlants species pack', units: 'metres', up: '+Y', species, materials: all.map((m) => m.name), sheet: { size: [W, rows * cell], cell, pictures: sheet.length }, textureMemoryMB: { separately: mb(before), shared: mb(after), note: 'uncompressed, with mipmaps' }, lodScreenHeights: LOD_SCREEN, wind: WIND_ENCODING, note: 'Every species stands at the origin: hide or move the nodes. From LOD2 on each tree is one mesh on leaves_shared (one draw call). leaves_shared holds all leaves and all far-away pictures; merge or instance freely across species that share a material. Wind data (_WIND, _PIVA, _PIVB) works with wind_vertex.glsl from any single export.' } };
}
export function openPack(save) {
  $('#packDlg')?.remove(); const box = el('div', { class: 'dlg', id: 'packDlg' }), shut = () => { box.remove(); scrim.remove(); }, scrim = el('div', { class: 'scrim', onclick: shut }), count = el('span', {}), go = el('button', { class: 'btn primary', onclick: async () => { const L = [...packOpt.pick]; if (!L.length) return; shut(); await busy('Building the pack…', () => save(L)); } }, 'Download pack (.zip)');
  const show = () => { count.textContent = `${packOpt.pick.size} chosen`; go.disabled = !packOpt.pick.size; }, list = el('div', { class: 'saved' });
  for (const tab of ['trees', 'bushes']) { list.append(el('p', { class: 'note' }, tab === 'trees' ? 'Trees' : 'Bushes')); for (const n of TABS[tab].presets()) { const k = `${tab}|${n}`, i = el('input', { type: 'checkbox', checked: packOpt.pick.has(k), onchange: () => { if (i.checked && packOpt.pick.size >= 16) { i.checked = false; toast('16 species is the most for one pack.', true); return; } i.checked ? packOpt.pick.add(k) : packOpt.pick.delete(k); show(); } }); list.append(el('label', { class: 'packRow' }, i, n)); } }
  const cell = el('select', { 'aria-label': 'Detail per species', onchange: () => { packOpt.cell = +cell.value; } }, ...[[256, 'Leaf sheet: 256 px per species'], [512, 'Leaf sheet: 512 px per species'], [1024, 'Leaf sheet: 1024 px per species']].map(([v, t]) => el('option', { value: v, selected: v === packOpt.cell }, t)));
  box.append(el('h3', {}, 'Species pack'), el('p', { class: 'note' }, 'Presets as they come, all detail levels, one file. They share one leaf sheet and one bark set per kind of bark: fewer textures and draw calls in a mixed forest.'), cell, list, el('div', { class: 'savedRow' }, count, el('button', { class: 'btn', onclick: shut }, 'Cancel'), go)); show(); document.body.append(scrim, box);
}
