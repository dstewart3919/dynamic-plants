// Export: GLB (all LODs, optional per-LOD files), sprite sheet, instances.json, merged patch, shader snippets,
// manifest — zipped and saved through the downloads capability (or a plain download link outside Claude).
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { $, el, busy, toast, builder, slug } from './dom.js';
import { state } from './state.js';
import { windU, WIND_UNIFORMS, WIND_FUNCS, WIND_GLSL, FOL_FRAG, PARALLAX_GLSL, windPoseCPU } from './shading.js';
import { toGeometry, vertCount, trisOf, bakePatch } from './geometry.js';
import { byVariant, spriteOpt, bakeSprite, spriteKey, OCTA_GLSL } from './bake.js';
import { ensureLods, refreshLodButtons, updateStats, LOD_SCREEN } from './view.js';
import { bakeClose, CLOSE_GLSL } from './leafclose.js';
import { packGLB } from './packglb.js';
import { canCut } from './destruct.js';
import { chopExport } from './chopexport.js';
import { packOpt, buildPack, openPack } from './pack.js';
import { makeRig, riggedScene, dynamicWind, UNREAL_TXT } from './rig.js';
import { cutCards } from './leafcut.js';
import { makeZip } from '../core/zip.js';
import { WIND_ENCODING } from '../core/tree.js';
import { collisionFor, pivotData, unityWindColors } from './collision.js';
import { png16rgba, png8rgba } from '../core/png.js';

export { savePack };
export const opt = { skeleton: false, bones: 128, realLeaves: false, chopSets: 0, chopFine: 1, limbPivots: true, closeUp: false, packed: false, texSize: 0, jpeg: false, windLoop: false, loopSeconds: 4, exportName: '', colorData: 'ao', splitLods: false, bakePatch: true, collision: 'capsules', colLevel: 1, colMinR: 0.04, colMax: 24, foliageCol: 'none', shadowProxy: true, pivotPainter: false };
let downloads = null;
try { window.claude?.use?.('downloads').then((d) => { downloads = d; }).catch(() => {}); } catch { /* not in Claude */ }
// plain copy for GLTFExporter: no shader patches, no preview-only userData (it would land in glTF extras).
// v17: one copy per source material for the whole export, so every LOD shares it (GLTFExporter writes a material
// once per object): smaller files and fewer materials for the engine to set up.
let matCache = new Map();
function exportMaterial(m) {
  const list = [].concat(m).map((x) => { if (x.userData?.exportAs) x = x.userData.exportAs; if (matCache.has(x)) return matCache.get(x); const ud = x.userData; x.userData = {}; const c = x.clone(); x.userData = ud; c.wireframe = false; c.onBeforeCompile = () => {}; if (opt.jpeg && !x.alphaTest && !x.transparent) for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (c[k]) { c[k] = c[k].clone(); c[k].userData = { mimeType: 'image/jpeg' }; } matCache.set(x, c); return c; });
  return Array.isArray(m) ? list : list[0];
}
// v19: COLOR_0 = baked AO (default) | our _WIND | Unity-style wind colours; TEXCOORD_1 = Pivot Painter element texel
function geomFor(a, p) {
  const drop = (k) => (k.startsWith('piv') && !opt.limbPivots) || (k === 'leafc' && !opt.closeUp) || k === 'hroot', src = !Object.keys(p.geom.extra || {}).some(drop) ? p.geom : { ...p.geom, extra: Object.fromEntries(Object.entries(p.geom.extra).filter(([k]) => !drop(k))) };
  const geo = toGeometry(src, { full: true, windAsColor: opt.colorData === 'wind' && !!p.geom.wind });
  if (opt.colorData === 'unity' && a.pivots && p.geom.wind) geo.setAttribute('color', new THREE.BufferAttribute(unityWindColors(p.geom, a.pivots, p.role === 'cards'), 4));
  if (opt.pivotPainter && a.pp) { const n = p.geom.position.length / 3, uv = new Float32Array(n * 2), E = p.geom.elem; for (let v = 0; v < n; v++) { const [u, w] = a.pp.uvOf(E ? E[v] | 0 : 0); uv[v * 2] = u; uv[v * 2 + 1] = w; } geo.setAttribute('uv1', new THREE.BufferAttribute(uv, 2)); }
  return geo;
}
function sceneFor(a, lodIdx) {
  const root = new THREE.Group(); root.name = a.name;
  for (const i of lodIdx) {
    const g = new THREE.Group(); g.name = `${a.name}_LOD${i}`;
    for (const p of a.lods[i]) {
      const mesh = new THREE.Mesh(geomFor(a, p), exportMaterial(p.materials));
      mesh.name = `${a.name}_${p.name}_LOD${i}`; g.add(mesh);
      if (opt.windLoop && i === 0) bakeWindLoop(mesh, p);
    }
    root.add(g);
  }
  const looped = root.children.flatMap((g) => g.children).filter((m) => m.morphTargetInfluences?.length);
  if (looped.length) root.animations = [loopClip(looped)];
  if (a.ground) { // one ground plane shared by every LOD
    const mesh = new THREE.Mesh(toGeometry(a.ground.geom, { full: true }), exportMaterial(a.ground.materials)); mesh.name = `${a.name}_ground`; root.add(mesh);
  }
  return root;
}
const pngOf = async (canvas) => new Uint8Array(await (await new Promise((r) => canvas.toBlob(r, 'image/png'))).arrayBuffer());
// every material with parallax: its albedo / normal / height as tileable PNGs (glTF has no height map slot)
function parallaxMaterials(a) {
  const mats = new Set();
  for (const p of [...a.lods.flat(), ...(a.ground ? [a.ground] : [])]) for (const m of [].concat(p.materials)) if (m?.userData?.pom) mats.add(m);
  return [...mats];
}
// v39: the near tree for Unreal's newer foliage path: skinned to bones and / or with its leaves cut out as geometry
function engineTree(a, name) {
  const solid = new Map(), parts = a.lods[0].map((p) => {
    const plain = p.name === 'leaves' ? a.leaves0 : p.geom, mat = [].concat(p.materials)[0], cut = opt.realLeaves && p.role === 'cards' ? cutCards(plain, mat.map?.image) : null, q = cut ? { ...p, geom: cut } : p;
    let m = exportMaterial(p.materials); if (cut) { if (!solid.has(m)) { const c = m.clone(); c.alphaTest = 0; c.transparent = false; c.name = `${m.name}_solid`; solid.set(m, c); } m = solid.get(m); }
    const geo = toGeometry({ position: q.geom.position, normal: q.geom.normal, uv: q.geom.uv, color: q.geom.color, index: q.geom.index }, { full: true }), mesh = new THREE.Mesh(geo, m); mesh.name = `${name}_${p.name}`; return { name: p.name, role: p.role, geom: q.geom, mesh, cut: !!cut };
  });
  const tris = parts.reduce((s, p) => s + p.geom.index.length / 3, 0), rig = opt.skeleton ? makeRig(a.pivots, a.height, +opt.bones || 128) : null; let scene;
  if (rig) scene = riggedScene(name, rig, parts); else { scene = new THREE.Group(); scene.name = name; scene.add(...parts.map((p) => p.mesh)); }
  return { scene, rig, tris, cut: parts.filter((p) => p.cut).map((p) => p.name) };
}
const toGLB = (obj) => new Promise((res, rej) => new GLTFExporter().parse(obj, (r) => { const d = new Uint8Array(r); res(opt.packed ? packGLB(d) : d); }, rej, { binary: true, animations: obj.animations || [], maxTextureSize: +opt.texSize || Infinity }));
// v20 baked wind loop (after AstrobotanyJS's exporter): our wind replayed on the CPU (windPoseCPU) and stored as one
// blend shape per frame, played by a looping "WindLoop" clip — so an engine shows the motion with no shader of ours.
// The last 30% of the loop blends into its start, so it repeats without a jump. LOD0 only; frames drop for big meshes.
const LOOP_FADE = 0.3;
function loopFrames(n) { return Math.max(12, Math.min(24, Math.floor(30e6 / Math.max(1, n * 12)))); }
function bakeWindLoop(mesh, p) {
  const g = p.geom, mat = [].concat(p.materials)[0], amp = mat?.userData?.windH ?? mat?.userData?.windAmp?.value, body = mat?.userData?.windBody?.value || 0; // windH: the height when the preview has our wind off (alien 'Alive')
  if (!g.wind || !amp) return;
  const piv = mat.userData.windPivot?.value && g.extra?.pivA ? { a: g.extra.pivA[0], b: g.extra.pivB[0] } : null;
  const L = opt.loopSeconds, F = loopFrames(g.position.length / 3), W = L * LOOP_FADE, rest = g.position;
  const at = (t) => { const P = windPoseCPU(rest, g.wind, amp, t, null, 0, body, piv), s = Math.min(1, Math.max(0, (t - L + W) / W)); if (s > 0) { const Q = windPoseCPU(rest, g.wind, amp, t - L, null, 0, body, piv), k = s * s * (3 - 2 * s); for (let j = 0; j < P.length; j++) P[j] += (Q[j] - P[j]) * k; } return P; };
  mesh.geometry.morphAttributes.position = Array.from({ length: F }, (_, k) => { const P = at((k * L) / F); for (let j = 0; j < P.length; j++) P[j] -= rest[j]; const b = new THREE.BufferAttribute(P, 3); b.name = `wind ${k}`; return b; });
  mesh.geometry.morphTargetsRelative = true; mesh.updateMorphTargets(); loopBaked = true;
}
let loopBaked = false;
function loopClip(meshes) {
  const tracks = meshes.map((m) => {
    const F = m.morphTargetInfluences.length, times = [], values = [];
    for (let k = 0; k <= F; k++) { times.push((k * opt.loopSeconds) / F); for (let j = 0; j < F; j++) values.push(j === k % F ? 1 : 0); }
    return new THREE.NumberKeyframeTrack(`${m.name}.morphTargetInfluences`, times, values);
  });
  return new THREE.AnimationClip('WindLoop', opt.loopSeconds, tracks);
}
async function saveZip(name, files) {
  const zip = makeZip(files);
  const blob = new Blob([zip], { type: 'application/zip' });
  if (!downloads && window.claude?.use) { try { downloads = await window.claude.use('downloads'); } catch { /* ignore */ } }
  if (downloads) {
    try { await downloads.save({ filename: `${name}.zip`, data: blob }); toast(`Saved ${name}.zip`); }
    catch (e) { if (e?.code !== 'declined') toast(`Save failed: ${e?.message || e?.code}`, true); }
  } else {
    const url = URL.createObjectURL(blob); const link = el('a', { href: url, download: `${name}.zip` }); document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast(`Exported ${name}.zip (${(zip.length / 1024).toFixed(0)} KB)`);
  }
}
const savePack = async (picks) => { // v31
  const name = slug(packOpt.name) || 'pack', q = await buildPack(picks, name, packOpt.cell, exportMaterial, (t) => { $('#busy').textContent = `Building ${t}…`; }); await saveZip(name, [{ name: `${name}.glb`, data: await glbOf(q.scene) }, ...q.files, { name: 'pack.json', data: JSON.stringify(q.json, null, 1) }]);
};
const glbOf = async (scene) => { try { return await toGLB(scene); } finally { matCache = new Map(); } };
export async function exportAsset() {
  const a = state.asset; if (!a) return toast('Nothing to export', true);
  closeExport();
  await busy('Writing GLB…', async () => {
    ensureLods(a); refreshLodButtons(); updateStats();
    const name = slug(opt.exportName || a.name) || 'asset';
    const lodIdx = a.lods.map((_, i) => i);
    a.pp = opt.pivotPainter && a.pivots ? pivotData(a.pivots) : null;
    loopBaked = false;
    await Promise.all([...parallaxMaterials(a).map((m) => m.userData.pom.ready), ...a.lods.flat().flatMap((p) => [].concat(p.materials)).map((m) => m?.userData?.sheet?.ready)].filter(Boolean)); // the full-size skins and bark, before anything is written
    const files = [{ name: `${name}.glb`, data: await glbOf(sceneFor({ ...a, name }, lodIdx)) }];
    if (a.extraFiles) try { files.push(...await a.extraFiles(name)); } catch (e) { console.error(e); toast(`Extra export files skipped: ${e.message}`, true); } // v20: e.g. the alien tab's _alive.glb
    if (opt.splitLods && lodIdx.length > 1) for (const i of lodIdx) files.push({ name: `${name}_LOD${i}.glb`, data: await glbOf(sceneFor({ ...a, name }, [i])) });
    if (spriteOpt.view) {
      if (!a.sprite || a.sprite.key !== spriteKey(a)) a.sprite = bakeSprite(a);
      const png = await new Promise((r) => a.sprite.sheet.toBlob(r, 'image/png'));
      files.push({ name: `${name}_sprite.png`, data: new Uint8Array(await png.arrayBuffer()) });
      files.push({ name: `${name}_sprite.glb`, data: await glbOf(sceneFor({ ...a, name: `${name}_sprite`, lods: [a.sprite.parts], ground: null }, [0])) });
      files.push({ name: 'sprites.json', data: JSON.stringify({ image: `${name}_sprite.png`, size: [a.sprite.sheet.width, a.sprite.sheet.height], units: 'metres', tiltDeg: spriteOpt.tilt, sprites: a.sprite.parts.map((p) => p.cell) }, null, 1) });
    }
    const hasWind = a.lods[0].some((p) => p.geom.wind);
    const manifest = {
      generator: 'DynamicPlants', asset: name, kind: a.kind, units: 'metres', up: '+Y', created: new Date().toISOString(),
      lods: lodIdx.map((i) => ({ node: `${name}_LOD${i}`, tris: trisOf(a.lods[i]), verts: a.lods[i].reduce((s, p) => s + vertCount(p.geom), 0), parts: a.lods[i].map((p) => p.name) })),
      packing: opt.packed ? 'KHR_mesh_quantization: NORMAL int8, COLOR_0 uint8, _WIND uint16, TEXCOORD_0 uint16 where it stays in 0..1 — all normalized; POSITION float' : null,
      windLoop: loopBaked ? { clip: 'WindLoop', seconds: opt.loopSeconds, lod: 0, blendShapes: 'one per frame, relative', seamless: `last ${LOOP_FADE * 100}% blends into the start` } : null,
      vertexData: hasWind ? { attribute: '_WIND (vec4 float)', mirroredTo: opt.colorData === 'wind' ? 'COLOR_0' : null, encoding: WIND_ENCODING, COLOR_0: { ao: 'baked AO + per-card tint (multiply into albedo)', wind: 'wind data = _WIND (do not multiply into albedo)', unity: 'Unity-style wind (Modular Tree convention): R = hierarchy depth (0 trunk … 1 leaves), G = position along its branch (0 pivot → 1 tip; bend weight), B = per-branch random phase, A = 1. Do not multiply into albedo.' }[opt.colorData] } : null,
      optimization: { lod0: a.optLog || null, lods: a.lodLog || null },
      info: a.info,
    };
    if (a.flowers) {
      manifest.instancing = { file: 'instances.json', variants: byVariant(a.lods[0]).map(([p]) => `${name}_${p.name}_LOD0`), note: 'Each variant mesh sits at the origin. Draw it instanced with the transforms/tints in instances.json (tint multiplies COLOR_0).' };
      const inst = { units: 'metres', up: '+Y', variants: byVariant(a.lods[0]).map(([p, ...more], k) => ({ index: k, nodes: lodIdx.map((i) => `${name}_${p.name}_LOD${i}`), ...(more.length ? { fruit: more.map((q) => ({ name: q.name, nodes: lodIdx.filter((i) => a.lods[i].some((z) => z.name === q.name)).map((i) => `${name}_${q.name}_LOD${i}`) })) } : {}), ...p.variant })), ...(a.tile ? { tile: a.tile } : {}), instances: a.flowers.instances.map((it) => ({ variant: it.variant, position: [+it.x.toFixed(4), 0, +it.z.toFixed(4)], rotationY: +it.yaw.toFixed(4), scale: +it.scale.toFixed(4), tint: it.tint.map((c) => +c.toFixed(3)) })) };
      files.push({ name: 'instances.json', data: JSON.stringify(inst, null, 1) });
      if (opt.bakePatch) {
        const mesh = new THREE.Group(); mesh.name = `${name}_patch`; for (const m of new Set(a.lods[0].filter((p) => p.instances).map((p) => p.materials))) { const q = new THREE.Mesh(toGeometry(bakePatch({ lods: [a.lods[0].filter((p) => p.materials === m && p.instances)] }, 0), { full: true }), exportMaterial(m)); q.name = `${name}_patch_${m.name}`; mesh.add(q); }
        files.push({ name: `${name}_patch.glb`, data: await glbOf(mesh) });
      }
    }
    const pom = parallaxMaterials(a);
    await Promise.all(pom.map((m) => m.userData.pom.ready).filter(Boolean)); // full-resolution bark (worker) before writing
    const skins = new Set(); for (const p of a.lods.flat()) for (const m of [].concat(p.materials)) if (m?.userData?.sheet) skins.add(m);
    if (skins.size) { // v44 flowers: the same maps as files (colour, normal and the packed map are also inside the GLB)
      manifest.textures = [];
      for (const m of skins) { const S = m.userData.sheet.maps, f = (k) => `textures/${name}_${m.name}_${k}.png`, all = { albedo: S.albedo, normal_gl: S.normal, roughness: S.roughness, ao: S.ao, height: S.height, packed: S.orm }; for (const [k, c] of Object.entries(all)) files.push({ name: f(k), data: await pngOf(c) }); manifest.textures.push({ material: m.name, size: [S.W, S.H], ...Object.fromEntries(Object.keys(all).map((k) => [k, f(k)])), note: 'albedo multiplies COLOR_0. packed: R = shade (AO), G = roughness, B = light that comes through (use as thickness-inverse / transmission mask)' }); }
    }
    if (pom.length) {
      manifest.parallax = [];
      for (const m of pom) {
        const base = `textures/${name}_${m.name}`, S = m.userData.pom.maps;
        const entry = { material: m.name, albedo: `${base}_albedo.png`, normal: `${base}_normal_gl.png`, height16: `${base}_height16.png`, ao: `${base}_ao.png`, roughness: `${base}_roughness.png`, depth: +m.userData.pom.uPomScale.value.toFixed(4), size: [S.W, S.H] };
        files.push({ name: entry.albedo, data: await pngOf(S.albedo) }, { name: entry.normal, data: await pngOf(S.normal) }, { name: entry.height16, data: S.height16() }, { name: entry.ao, data: await pngOf(S.ao) }, { name: entry.roughness, data: await pngOf(S.roughness) });
        manifest.parallax.push(entry);
      }
      manifest.parallaxNote = 'Texture sets in the Parallax Texture Generator layout: albedo (sRGB, AO lightly baked in), normal (OpenGL, Y+; flip green for DirectX/Unreal), height16 (16-bit, white = high), ao, roughness. depth = relief as a fraction of the tile width: Unity HDRP / Unreal POM height ratio ≈ depth; Godot heightmap_scale ≈ depth × 16. Albedo and normal are also embedded in the GLB.';
      files.push({ name: 'parallax_fragment.glsl', data: `// DynamicPlants parallax occlusion mapping (three.js MeshStandardMaterial, GLSL ES 3.0 fragment).\n// uPomEdge (0.7): parallax hands over to the plain normal map where dot(normal, view) falls below it, so outlines stay clean.\n// Call pomApply(vMapUv, -vViewPosition, normalize(vNormal), dFdx(vMapUv), dFdy(vMapUv), uv, shade) before the map is sampled,\n// then sample map + normalMap at uv with textureGrad(..., dFdx(vMapUv), dFdy(vMapUv)) and multiply diffuse by shade.\n// uPomHeight = height16 packed into R (high byte) + G (low byte), uPomScale = depth (manifest.json), uPomShadow = 0..1, uPomTexSize = height map width, uPomFade = mip where parallax fades out (4.5), uPomSun = view-space sun direction.\n${PARALLAX_GLSL}` });
    }
    // v17 leaf maps: translucency PNG per leaf material (normal maps travel inside the GLB)
    const leafMats = new Set(); for (const p of a.lods.flat()) for (const m of [].concat(p.materials)) if (m?.userData?.leafMaps) leafMats.add(m);
    if (opt.closeUp) for (const m of leafMats) if (m.userData.closeUp) { // v27 close-up leaves: the sharp atlas, the leaf coordinates and one leaf's surface
      const q = await bakeClose(m.userData.closeUp), f = (k) => `textures/${name}_${m.name}_${k}.png`;
      files.push({ name: f('closeup'), data: await pngOf(q.atlas) }, { name: f('leafcoords'), data: await pngOf(q.coords) }, { name: f('leafdetail'), data: await pngOf(q.detail) });
      (manifest.closeUpLeaves ??= []).push({ material: m.name, closeup: f('closeup'), leafcoords: f('leafcoords'), leafdetail: f('leafdetail'), depth: m.userData.closeUp.depth, shader: 'leaf_closeup.glsl', note: 'closeup: the leaf atlas at higher resolution, same UVs (swap it in when near, or use it as the leaf texture)' });
      if (!files.some((x) => x.name === 'leaf_closeup.glsl')) files.push({ name: 'leaf_closeup.glsl', data: CLOSE_GLSL });
    }
    if (leafMats.size) {
      manifest.leafMaps = [];
      for (const m of leafMats) { const f = `textures/${name}_${m.name}_translucency.png`; files.push({ name: f, data: await pngOf(m.userData.leafMaps.translucency) }); manifest.leafMaps.push({ material: m.name, translucency: f, normal: 'embedded in the GLB (normalTexture, OpenGL Y+)', note: 'translucency: white = thin blade lets light through (use as SSS / transmission / thickness-inverse mask); same UV layout as the leaf atlas' }); }
    }
    // v17 octahedral impostor: atlas + layout + GLSL (the GLB holds a plain textured quad as a placeholder)
    const octa = a.lods.flat().map((p) => [].concat(p.materials)[0]?.userData?.octa).find(Boolean);
    if (octa) {
      files.push({ name: `textures/${name}_impostor_octa.png`, data: await pngOf(octa.atlas) }, { name: 'impostor_octahedral.glsl', data: OCTA_GLSL + '\n' });
      manifest.impostor = { type: 'octahedral (hemisphere)', atlas: `textures/${name}_impostor_octa.png`, grid: octa.grid, frame: octa.px, centre: octa.center, size: octa.size, note: 'One camera-facing quad of `size` metres centred on `centre`; sample with octaSample() in impostor_octahedral.glsl using the object-space direction to the camera. Lighting is baked. Views below the horizon reuse the horizon row.' };
    }
    manifest.lodScreenHeights = { thresholds: LOD_SCREEN, note: 'Switch to LOD i+1 when the asset\'s bounding height on screen falls below thresholds[i] (fraction of the screen height). The preview cross-fades each switch over 0.35 s with a screen-door dither (Unity LODGroup cross-fade / Unreal dithered LOD transition do the same).' };
    if (a.crown) manifest.crown = { ...a.crown, note: 'Crown self-shade (after SmartCore SmartTrees): sunlight reaching a leaf × exp(-k × metres of this ellipsoid crossed toward the sun). See foliage shading in DynamicPlants shading.js.' };
    if (a.ground) manifest.ground = { node: `${name}_ground`, tileMetres: +a.ground.tileM.toFixed(4), style: a.ground.style, tris: trisOf([a.ground]), note: 'One plane shared by all LODs. UVs = metres / tileMetres (tileable patches: the tile divides the square exactly). COLOR_0.rgb = contact shadow under clumps (multiply into albedo); COLOR_0.a = soft round edge (material is alpha-blended for round patches; opaque, alpha 1, on tileable squares).' };
    // v19 collision (Cosmo Tree Gen), shadow proxy, Pivot Painter data
    if (a.skeleton && (opt.collision !== 'none' || opt.foliageCol !== 'none')) {
      const col = collisionFor(a, name, opt);
      if (col.json.meshes) { files.push({ name: `${name}_collision.glb`, data: await glbOf(col.scene) }, { name: 'collision.json', data: JSON.stringify(col.json, null, 1) }); manifest.collision = { file: `${name}_collision.glb`, json: 'collision.json', capsules: col.json.capsules.length, meshes: col.json.meshes, tris: col.json.tris }; }
    }
    if (+opt.chopSets > 0 && a.skeleton && canCut(a)) { // v31 pre-cut sets
      const ch = chopExport(a, name, +opt.chopSets, +opt.chopFine || 1, exportMaterial); files.push({ name: `${name}_chop.glb`, data: await glbOf(ch.scene) }, { name: 'chop.json', data: JSON.stringify(ch.json, null, 1) });
      manifest.chop = { file: `${name}_chop.glb`, json: 'chop.json', sets: ch.json.sets.map((q) => ({ set: q.set, node: q.node, pieces: q.pieces.length, bonds: q.bonds.length, tris: q.pieces.reduce((n, x) => n + x.tris, 0) })) };
    }
    if (opt.shadowProxy && a.shadowProxy) {
      const sp = a.shadowProxy(), g = new THREE.Group(); g.name = `${name}_shadow`;
      const sm = new THREE.MeshBasicMaterial({ color: 0x404040 }); sm.name = 'shadow_only';
      for (const p of sp) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p.geom.position, 3)); geo.setIndex(new THREE.BufferAttribute(p.geom.index, 1)); const m = new THREE.Mesh(geo, sm); m.name = `${name}_shadow_${p.name}`; g.add(m); } // positions only: no textures, colours or wind
      files.push({ name: `${name}_shadow.glb`, data: await glbOf(g) });
      manifest.shadowProxy = { file: `${name}_shadow.glb`, tris: trisOf(sp), note: 'A cheap stand-in that only casts shadows: place it with the tree and set it to shadows-only (Unity: Cast Shadows = Shadows Only; Unreal: Hidden In Game + Cast Hidden Shadow; Godot: Cast Shadow = Shadows Only). Turn shadow casting off on the real LODs.' };
    }
    if (a.pivots && (opt.skeleton || opt.realLeaves)) {
      const E = engineTree(a, name), f = `${name}_${E.rig ? 'skeletal' : 'nanite'}.glb`; files.push({ name: f, data: await glbOf(E.scene) }, { name: 'UNREAL.txt', data: UNREAL_TXT(name, !!E.rig, opt.realLeaves) });
      manifest.engineTree = { file: f, tris: E.tris, leavesCutOut: E.cut, ...(E.rig ? { bones: E.rig.bones.length, clip: 'Sway', dynamicWind: 'dynamic_wind.json', hierarchy: E.rig.bones.map((b) => ({ name: b.name, parent: b.parent, group: b.group, position: b.pos.map((x) => +x.toFixed(4)) })) } : {}), note: 'The near tree only (no LODs). See UNREAL.txt.' };
      if (E.rig) files.push({ name: 'dynamic_wind.json', data: JSON.stringify(dynamicWind(E.rig), null, 1) });
    }
    if (a.pp) {
      const P = a.pp;
      files.push({ name: `textures/${name}_pp_position.png`, data: png16rgba(P.pos16, P.W, P.H) }, { name: `textures/${name}_pp_xvector.png`, data: png8rgba(P.x8, P.W, P.H) });
      files.push({ name: 'pivots.json', data: JSON.stringify({ elements: a.pivots.length, texture: [P.W, P.H], boundsMin: P.mn.map((x) => +x.toFixed(4)), boundsSize: P.size.map((x) => +x.toFixed(4)), maxExtent: +P.maxExt.toFixed(4), items: a.pivots.map((e) => ({ pivot: e.pivot.map((x) => +x.toFixed(4)), x: e.x.map((x) => +x.toFixed(4)), extent: +e.extent.toFixed(4), parent: e.parent, level: e.level })) }) });
      manifest.pivotPainter = { textures: { position: `textures/${name}_pp_position.png`, xVector: `textures/${name}_pp_xvector.png` }, json: 'pivots.json', uv: 'TEXCOORD_1 = centre of the element\'s texel', note: 'Pivot Painter 2.0 data, one element per branch: position texture RGB = pivot (normalise back with boundsMin + rgb × boundsSize, metres, +Y up), A = parent element index (a root points at itself) as a 16-bit integer; x-vector texture RGB = branch direction × 0.5 + 0.5, A = extent / maxExtent. Unreal\'s PivotPainter2 material functions expect half-float textures in centimetres, Z up: convert with pivots.json (or sample these and rescale in the material). Leaves belong to the branch they grow on.' };
    }
    files.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
    if (a.lods.flat().some((p) => p.materials?.userData?.foliage || [].concat(p.materials).some((m) => m?.userData?.foliage))) files.push({ name: 'foliage_fragment.glsl', data: `// DynamicPlants foliage shading for MeshStandardMaterial (three.js). Needs from the vertex stage:\n//   varying float vFolH = sqrt(_WIND.a)  (0 root → 1 tip)   varying vec3 vFolW = world position\n// uniforms: uTrans (translucency, ${windU.uTrans.value.toFixed(2)} here), uDew (${windU.uDew.value.toFixed(2)}), uSheen (${windU.uSheen.value.toFixed(2)}), uSunV (view-space dir to sun), uSunC (sun colour × intensity / π)\nvarying float vFolH;\nvarying vec3 vFolW;\nuniform float uTrans;\nuniform float uDew;\nuniform float uSheen;\nuniform vec3 uSunV;\nuniform vec3 uSunC;\n${FOL_FRAG}\n` });
    if (hasWind) files.push({ name: 'wind_vertex.glsl', data: `// DynamicPlants wind v2 — three.js / GLSL ES 3.0 vertex snippet.\n// uBody: 0 grass and flowers, 2 tree wood, 3 tree leaf cards, 4 hanging strands (willow; there _WIND.r runs 0 at the twig to 0.86 at the tip).\n// 1) declare: attribute vec4 wind (the _WIND attribute), pivA and pivB (_PIVA / _PIVB, trees: xyz = a limb's joint, w = 1 - how far out on it; uPivot 1 when present, else 0) + the uniforms below; uAmp = plant height in metres.\n// 2) add the functions before main(); 3) insert the block after #include <begin_vertex>.\n// Defaults: uWind 1, uDir (1,0,0.35), uGust 0.7, uGustScale 1/6, uGustSpeed 2.2, uFlutter 1, uFlutterSpeed 1, uBend 1.\n// uBody: ${a.lods[0].map((p) => [].concat(p.materials)[0]?.userData?.windBody?.value || 0).reduce((x, y) => Math.max(x, y), 0)} for this asset (0 = grass, flowers, underwater; 1 = the plant bends as one body and only branch sway / leaf flutter use the per-vertex phase; 2 = trees: as 1, and _WIND.g alone is the branch-sway weight — it already holds each limb's share, so a limb moves with its parent where they join).\n// Interaction: uTouch = world point to push away from (player / cursor), uTouchStr 0..1 (ease it for spring-back), uTouchR radius (m).\nattribute vec4 wind;\n${WIND_UNIFORMS}${WIND_FUNCS}\n// --- after <begin_vertex> ---${WIND_GLSL(false)}\n` });
    await saveZip(name, files);
  });
}


export function openExport() {
  const a = state.asset; if (!a) return toast('Nothing to export yet', true);
  closeExport();
  opt.exportName = a.name;
  const box = el('div', { class: 'dlg', id: 'exportDlg' });
  const B = builder(box);
  box.append(el('h3', {}, 'Export'));
  B.text('File name', opt, 'exportName');
  B.check('Also write one .glb per LOD', opt, 'splitLods');
  if (a.lods[0].some((p) => p.geom.extra?.pivA)) B.check('Limb pivots for our wind shader (_PIVA / _PIVB)', opt, 'limbPivots');
  B.check('Close-up leaf textures (sharp atlas, leaf depth, veins + shader)', opt, 'closeUp');
  B.check('Packed vertex data (30–45% smaller meshes)', opt, 'packed');
  B.check('Bark as JPEG (smaller file)', opt, 'jpeg');
  B.select('Largest texture in the GLB', opt, 'texSize', [[0, 'As made'], [1024, '1024 px'], [512, '512 px'], [256, '256 px']]);
  if (a.lods[0].some((p) => p.geom.wind) && !a.flowers) B.select('COLOR_0 holds', opt, 'colorData', [['ao', 'Baked AO + tint (default)'], ['wind', 'Our wind data (_WIND)'], ...(a.pivots ? [['unity', 'Unity wind colours (depth, bend, phase)']] : [])]);
  if (a.skeleton) {
    B.select('Collision (trunk + limbs)', opt, 'collision', [['capsules', 'Capsules (convex, UCX_)'], ['none', 'None']]);
    B.select('Collision up to', opt, 'colLevel', [[0, 'Trunk only'], [1, 'Trunk + main limbs'], [2, 'Trunk + 2 branch levels']]);
    B.text('Thinnest collision limb (m radius)', opt, 'colMinR');
    B.text('Most collision shapes (cheaper physics)', opt, 'colMax');
    B.select('Foliage collision', opt, 'foliageCol', [['none', 'None (walk-through)'], ['hull', 'One convex hull'], ['spheres', 'Spheres per leaf clump']]);
    if (canCut(a)) { B.select('Chop sets: pre-cut pieces with collision', opt, 'chopSets', [[0, 'None'], [1, '1'], [3, '3 different ways'], [5, '5 different ways']]); B.select('Chop pieces', opt, 'chopFine', [[0.5, 'Few, large'], [1, 'Normal'], [2, 'Many, small']]); }
    B.check('Skeleton: bones for trunk and limbs (Unreal Dynamic Wind, Unity, Godot, Blender)', opt, 'skeleton');
    B.select('Most bones', opt, 'bones', [[64, '64 (phones)'], [128, '128'], [256, '256 (big trees)']]);
    B.check('Real leaves instead of cards (Unreal Nanite; very large)', opt, 'realLeaves');
    B.check('Shadow proxy (_shadow.glb)', opt, 'shadowProxy');
    B.check('Pivot Painter wind data (TEXCOORD_1 + textures)', opt, 'pivotPainter');
  }
  if (a.lods[0].some((p) => p.geom.wind)) { B.check('Baked wind loop (blend shapes + "WindLoop" clip, LOD0)', opt, 'windLoop'); B.note('Plays our wind in any engine with no custom shader: one blend shape per frame, looping seamlessly. Uses the Wind panel as it is now. Adds roughly frames × vertices × 12 bytes.'); }
  if (a.flowers) { B.check('Also bake the whole patch into one mesh (_patch.glb)', opt, 'bakePatch'); B.note('Flowers export as variant meshes + <code>instances.json</code> (position, yaw, scale, tint per instance) for instanced rendering.'); }
  B.note(`${a.optLog || ''}<br>LODs are generated now; any level that saves less than 20% over the previous one is dropped.`);
  B.buttons(['🌳 Several species in one shared pack…', () => { closeExport(); openPack(savePack); }]);
  B.buttons(['Cancel', closeExport], ['Download .zip', exportAsset, 'primary']);
  document.body.append(el('div', { class: 'scrim', id: 'exportScrim', onclick: closeExport }), box);
}
export function closeExport() { $('#exportDlg')?.remove(); $('#exportScrim')?.remove(); }
