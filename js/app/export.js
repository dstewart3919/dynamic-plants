// Export: GLB (all LODs, optional per-LOD files), sprite sheet, instances.json, merged patch, shader snippets,
// manifest — zipped and saved through the downloads capability (or a plain download link outside Claude).
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { $, el, busy, toast, builder, slug } from './dom.js';
import { state } from './state.js';
import { windU, WIND_UNIFORMS, WIND_FUNCS, WIND_GLSL, FOL_FRAG, PARALLAX_GLSL } from './shading.js';
import { toGeometry, vertCount, trisOf, bakePatch } from './geometry.js';
import { spriteOpt, bakeSprite, spriteKey, OCTA_GLSL } from './bake.js';
import { ensureLods, refreshLodButtons, updateStats, LOD_SCREEN } from './view.js';
import { makeZip } from '../core/zip.js';
import { WIND_ENCODING } from '../core/tree.js';
import { collisionFor, pivotData, unityWindColors } from './collision.js';
import { png16rgba, png8rgba } from '../core/png.js';

export const opt = { exportName: '', colorData: 'ao', splitLods: false, bakePatch: true, collision: 'capsules', colLevel: 1, colMinR: 0.04, colMax: 24, foliageCol: 'none', shadowProxy: true, pivotPainter: false };
let downloads = null;
try { window.claude?.use?.('downloads').then((d) => { downloads = d; }).catch(() => {}); } catch { /* not in Claude */ }
// plain copy for GLTFExporter: no shader patches, no preview-only userData (it would land in glTF extras).
// v17: one copy per source material for the whole export, so every LOD shares it (GLTFExporter writes a material
// once per object): smaller files and fewer materials for the engine to set up.
let matCache = new Map();
function exportMaterial(m) {
  const list = [].concat(m).map((x) => { if (x.userData?.exportAs) x = x.userData.exportAs; if (matCache.has(x)) return matCache.get(x); const ud = x.userData; x.userData = {}; const c = x.clone(); x.userData = ud; c.wireframe = false; c.onBeforeCompile = () => {}; matCache.set(x, c); return c; });
  return Array.isArray(m) ? list : list[0];
}
// v19: COLOR_0 = baked AO (default) | our _WIND | Unity-style wind colours; TEXCOORD_1 = Pivot Painter element texel
function geomFor(a, p) {
  const geo = toGeometry(p.geom, { windAsColor: opt.colorData === 'wind' && !!p.geom.wind });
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
    }
    root.add(g);
  }
  if (a.ground) { // one ground plane shared by every LOD
    const mesh = new THREE.Mesh(toGeometry(a.ground.geom), exportMaterial(a.ground.materials)); mesh.name = `${a.name}_ground`; root.add(mesh);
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
const toGLB = (obj) => new Promise((res, rej) => new GLTFExporter().parse(obj, (r) => res(new Uint8Array(r)), rej, { binary: true }));
const glbOf = async (scene) => { try { return await toGLB(scene); } finally { matCache = new Map(); } };
export async function exportAsset() {
  const a = state.asset; if (!a) return toast('Nothing to export', true);
  closeExport();
  await busy('Writing GLB…', async () => {
    ensureLods(a); refreshLodButtons(); updateStats();
    const name = slug(opt.exportName || a.name) || 'asset';
    const lodIdx = a.lods.map((_, i) => i);
    a.pp = opt.pivotPainter && a.pivots ? pivotData(a.pivots) : null;
    const files = [{ name: `${name}.glb`, data: await glbOf(sceneFor({ ...a, name }, lodIdx)) }];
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
      vertexData: hasWind ? { attribute: '_WIND (vec4 float)', mirroredTo: opt.colorData === 'wind' ? 'COLOR_0' : null, encoding: WIND_ENCODING, COLOR_0: { ao: 'baked AO + per-card tint (multiply into albedo)', wind: 'wind data = _WIND (do not multiply into albedo)', unity: 'Unity-style wind (Modular Tree convention): R = hierarchy depth (0 trunk … 1 leaves), G = position along its branch (0 pivot → 1 tip; bend weight), B = per-branch random phase, A = 1. Do not multiply into albedo.' }[opt.colorData] } : null,
      optimization: { lod0: a.optLog || null, lods: a.lodLog || null },
      info: a.info,
    };
    if (a.flowers) {
      manifest.instancing = { file: 'instances.json', variants: a.lods[0].map((p) => `${name}_${p.name}_LOD0`), note: 'Each variant mesh sits at the origin. Draw it instanced with the transforms/tints in instances.json (tint multiplies COLOR_0).' };
      const inst = { units: 'metres', up: '+Y', variants: a.lods[0].map((p, k) => ({ index: k, nodes: lodIdx.map((i) => `${name}_${p.name}_LOD${i}`), ...p.variant })), ...(a.tile ? { tile: a.tile } : {}), instances: a.flowers.instances.map((it) => ({ variant: it.variant, position: [+it.x.toFixed(4), 0, +it.z.toFixed(4)], rotationY: +it.yaw.toFixed(4), scale: +it.scale.toFixed(4), tint: it.tint.map((c) => +c.toFixed(3)) })) };
      files.push({ name: 'instances.json', data: JSON.stringify(inst, null, 1) });
      if (opt.bakePatch) {
        const mesh = new THREE.Mesh(toGeometry(bakePatch(a, 0), { windAsColor: false }), exportMaterial(a.lods[0][0].materials)); mesh.name = `${name}_patch`;
        files.push({ name: `${name}_patch.glb`, data: await glbOf(mesh) });
      }
    }
    const pom = parallaxMaterials(a);
    await Promise.all(pom.map((m) => m.userData.pom.ready).filter(Boolean)); // full-resolution bark (worker) before writing
    if (pom.length) {
      manifest.parallax = [];
      for (const m of pom) {
        const base = `textures/${name}_${m.name}`, S = m.userData.pom.maps;
        const entry = { material: m.name, albedo: `${base}_albedo.png`, normal: `${base}_normal_gl.png`, height16: `${base}_height16.png`, ao: `${base}_ao.png`, roughness: `${base}_roughness.png`, depth: +m.userData.pom.uPomScale.value.toFixed(4), size: [S.W, S.H] };
        files.push({ name: entry.albedo, data: await pngOf(S.albedo) }, { name: entry.normal, data: await pngOf(S.normal) }, { name: entry.height16, data: S.height16() }, { name: entry.ao, data: await pngOf(S.ao) }, { name: entry.roughness, data: await pngOf(S.roughness) });
        manifest.parallax.push(entry);
      }
      manifest.parallaxNote = 'Texture sets in the Parallax Texture Generator layout: albedo (sRGB, AO lightly baked in), normal (OpenGL, Y+; flip green for DirectX/Unreal), height16 (16-bit, white = high), ao, roughness. depth = relief as a fraction of the tile width: Unity HDRP / Unreal POM height ratio ≈ depth; Godot heightmap_scale ≈ depth × 16. Albedo and normal are also embedded in the GLB.';
      files.push({ name: 'parallax_fragment.glsl', data: `// DynamicPlants parallax occlusion mapping (three.js MeshStandardMaterial, GLSL ES 3.0 fragment).\n// Call pomApply(vMapUv, -vViewPosition, normalize(vNormal), dFdx(vMapUv), dFdy(vMapUv), uv, shade) before the map is sampled,\n// then sample map + normalMap at uv with textureGrad(..., dFdx(vMapUv), dFdy(vMapUv)) and multiply diffuse by shade.\n// uPomHeight = height16 packed into R (high byte) + G (low byte), uPomScale = depth (manifest.json), uPomShadow = 0..1, uPomTexSize = height map width, uPomFade = mip where parallax fades out (4.5), uPomSun = view-space sun direction.\n${PARALLAX_GLSL}` });
    }
    // v17 leaf maps: translucency PNG per leaf material (normal maps travel inside the GLB)
    const leafMats = new Set(); for (const p of a.lods.flat()) for (const m of [].concat(p.materials)) if (m?.userData?.leafMaps) leafMats.add(m);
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
    if (opt.shadowProxy && a.shadowProxy) {
      const sp = a.shadowProxy(), g = new THREE.Group(); g.name = `${name}_shadow`;
      const sm = new THREE.MeshBasicMaterial({ color: 0x404040 }); sm.name = 'shadow_only';
      for (const p of sp) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p.geom.position, 3)); geo.setIndex(new THREE.BufferAttribute(p.geom.index, 1)); const m = new THREE.Mesh(geo, sm); m.name = `${name}_shadow_${p.name}`; g.add(m); } // positions only: no textures, colours or wind
      files.push({ name: `${name}_shadow.glb`, data: await glbOf(g) });
      manifest.shadowProxy = { file: `${name}_shadow.glb`, tris: trisOf(sp), note: 'A cheap stand-in that only casts shadows: place it with the tree and set it to shadows-only (Unity: Cast Shadows = Shadows Only; Unreal: Hidden In Game + Cast Hidden Shadow; Godot: Cast Shadow = Shadows Only). Turn shadow casting off on the real LODs.' };
    }
    if (a.pp) {
      const P = a.pp;
      files.push({ name: `textures/${name}_pp_position.png`, data: png16rgba(P.pos16, P.W, P.H) }, { name: `textures/${name}_pp_xvector.png`, data: png8rgba(P.x8, P.W, P.H) });
      files.push({ name: 'pivots.json', data: JSON.stringify({ elements: a.pivots.length, texture: [P.W, P.H], boundsMin: P.mn.map((x) => +x.toFixed(4)), boundsSize: P.size.map((x) => +x.toFixed(4)), maxExtent: +P.maxExt.toFixed(4), items: a.pivots.map((e) => ({ pivot: e.pivot.map((x) => +x.toFixed(4)), x: e.x.map((x) => +x.toFixed(4)), extent: +e.extent.toFixed(4), parent: e.parent, level: e.level })) }) });
      manifest.pivotPainter = { textures: { position: `textures/${name}_pp_position.png`, xVector: `textures/${name}_pp_xvector.png` }, json: 'pivots.json', uv: 'TEXCOORD_1 = centre of the element\'s texel', note: 'Pivot Painter 2.0 data, one element per branch: position texture RGB = pivot (normalise back with boundsMin + rgb × boundsSize, metres, +Y up), A = parent element index (a root points at itself) as a 16-bit integer; x-vector texture RGB = branch direction × 0.5 + 0.5, A = extent / maxExtent. Unreal\'s PivotPainter2 material functions expect half-float textures in centimetres, Z up: convert with pivots.json (or sample these and rescale in the material). Leaves belong to the branch they grow on.' };
    }
    files.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) });
    if (a.lods.flat().some((p) => p.materials?.userData?.foliage || [].concat(p.materials).some((m) => m?.userData?.foliage))) files.push({ name: 'foliage_fragment.glsl', data: `// DynamicPlants foliage shading for MeshStandardMaterial (three.js). Needs from the vertex stage:\n//   varying float vFolH = sqrt(_WIND.a)  (0 root → 1 tip)   varying vec3 vFolW = world position\n// uniforms: uTrans (translucency, ${windU.uTrans.value.toFixed(2)} here), uDew (${windU.uDew.value.toFixed(2)}), uSheen (${windU.uSheen.value.toFixed(2)}), uSunV (view-space dir to sun), uSunC (sun colour × intensity / π)\nvarying float vFolH;\nvarying vec3 vFolW;\nuniform float uTrans;\nuniform float uDew;\nuniform float uSheen;\nuniform vec3 uSunV;\nuniform vec3 uSunC;\n${FOL_FRAG}\n` });
    if (hasWind) files.push({ name: 'wind_vertex.glsl', data: `// DynamicPlants wind v2 — three.js / GLSL ES 3.0 vertex snippet.\n// 1) declare: attribute vec4 wind (the _WIND attribute) + the uniforms below; uAmp = plant height in metres.\n// 2) add the functions before main(); 3) insert the block after #include <begin_vertex>.\n// Defaults: uWind 1, uDir (1,0,0.35), uGust 0.7, uGustScale 1/6, uGustSpeed 2.2, uFlutter 1, uFlutterSpeed 1, uBend 1.\n// Interaction: uTouch = world point to push away from (player / cursor), uTouchStr 0..1 (ease it for spring-back), uTouchR radius (m).\nattribute vec4 wind;\n${WIND_UNIFORMS}${WIND_FUNCS}\n// --- after <begin_vertex> ---${WIND_GLSL(false)}\n` });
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
  if (a.lods[0].some((p) => p.geom.wind) && !a.flowers) B.select('COLOR_0 holds', opt, 'colorData', [['ao', 'Baked AO + tint (default)'], ['wind', 'Our wind data (_WIND)'], ...(a.pivots ? [['unity', 'Unity wind colours (depth, bend, phase)']] : [])]);
  if (a.skeleton) {
    B.select('Collision (trunk + limbs)', opt, 'collision', [['capsules', 'Capsules (convex, UCX_)'], ['none', 'None']]);
    B.select('Collision up to', opt, 'colLevel', [[0, 'Trunk only'], [1, 'Trunk + main limbs'], [2, 'Trunk + 2 branch levels']]);
    B.text('Thinnest collision limb (m radius)', opt, 'colMinR');
    B.text('Most collision shapes (cheaper physics)', opt, 'colMax');
    B.select('Foliage collision', opt, 'foliageCol', [['none', 'None (walk-through)'], ['hull', 'One convex hull'], ['spheres', 'Spheres per leaf clump']]);
    B.check('Shadow proxy (_shadow.glb)', opt, 'shadowProxy');
    B.check('Pivot Painter wind data (TEXCOORD_1 + textures)', opt, 'pivotPainter');
  }
  if (a.flowers) { B.check('Also bake the whole patch into one mesh (_patch.glb)', opt, 'bakePatch'); B.note('Flowers export as variant meshes + <code>instances.json</code> (position, yaw, scale, tint per instance) for instanced rendering.'); }
  B.note(`${a.optLog || ''}<br>LODs are generated now; any level that saves less than 20% over the previous one is dropped.`);
  B.buttons(['Cancel', closeExport], ['Download .zip', exportAsset, 'primary']);
  document.body.append(el('div', { class: 'scrim', id: 'exportScrim', onclick: closeExport }), box);
}
export function closeExport() { $('#exportDlg')?.remove(); $('#exportScrim')?.remove(); }
