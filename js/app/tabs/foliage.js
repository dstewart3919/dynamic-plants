// Trees & Bushes tabs: space colonization / L-system / recursive (EZ-Tree) trees, palms and succulents.
import * as THREE from 'three';
import { $, el, busy, debounce, slug } from '../dom.js';
import { state } from '../state.js';
import { windU, windify, setWindHeight, texFrom, setLook, setCrown, parallaxify } from '../shading.js';
import { setAsset, frameAsset } from '../view.js';
import { bakeImpostor, bakeOctaImpostor } from '../bake.js';
const impostorOf = (p, parts) => (p.impostorType === 'octa' ? bakeOctaImpostor(parts) : bakeImpostor(parts));
import { renderPanel, windSection, regenIfStale, refill } from '../panels.js';
import { growTree, trellisMesh, meshTree, generateWallIvy, wallMesh, TREE_PRESETS as CORE_TREES, BUSH_PRESETS as CORE_BUSHES } from '../../core/tree.js';
import { puffFromPoints, cardCenters } from '../../core/puff.js';
import { clusterCards, buildClumps } from '../../core/clumps.js';
import { paintAnime } from '../../core/anime.js';
import { generatePalm, PALM_PRESETS } from '../../core/palm.js';
import { buildSucculent, SUCCULENT_PRESETS } from '../../core/succulent.js';
import { leafAtlasCanvas, leafMapsFrom, barkMaps, barkMapsFull, BARK_STYLES, BARK_DEPTH } from '../../textures.js';

// palms + saguaro join the Trees list; the other succulents join Bushes
const DESERT_BUSHES = ['Barrel cactus', 'Agave', 'Prickly pear'];
const TREE_PRESETS = { ...CORE_TREES, ...PALM_PRESETS, 'Saguaro cactus': SUCCULENT_PRESETS['Saguaro cactus'], ...Object.fromEntries(DESERT_BUSHES.map((k) => [k, SUCCULENT_PRESETS[k]])) };
const BUSH_PRESETS = [...CORE_BUSHES, ...DESERT_BUSHES.filter((k) => !CORE_BUSHES.includes(k))];

// panel-only settings (not part of a preset) per tab; a preset's own values win where it sets them
const FOL_UI = {
  trees: { season: 'summer', leafTrans: 0.5, barkHue: 28, flowerHue: 330, impostor: true, canopy: 'cards', puffLod: true, puffTris: 600, puffSize: 1, puffLump: 0.18, fillerShrink: 0.8, barkRelief: 1, crownShade: 1, impostorType: 'cards', clumpSize: 0, clumpFringe: 1, clumpSquash: 1, clumpLump: 0.22, animeShadow: 38, animeLight: 16, animeSat: 0.55, animeLift: 1, grove: { on: false, count: 9, variants: 4, spacing: 0.9, sizeVar: 0.2 } },
  bushes: { season: 'summer', leafTrans: 0.5, barkHue: 28, flowerHue: 330, impostor: true, canopy: 'cards', puffLod: true, puffTris: 400, puffSize: 1, puffLump: 0.18, fillerShrink: 0.8, barkRelief: 1, crownShade: 1, impostorType: 'cards', clumpSize: 0, clumpFringe: 1, clumpSquash: 1, clumpLump: 0.22, animeShadow: 38, animeLight: 16, animeSat: 0.55, animeLift: 1, grove: { on: false, count: 9, variants: 4, spacing: 0.9, sizeVar: 0.2 } },
};
// ui: the user's current panel-only settings, kept across preset switches
const folParams = (tab, name, ui = {}) => ({ preset: name, ...FOL_UI[tab], ...ui, ...structuredClone(TREE_PRESETS[name]) });
const FOL = { trees: folParams('trees', 'Broadleaf (oak)'), bushes: folParams('bushes', 'Rounded shrub') };
let treeP = FOL.trees;
const folKind = () => (state.tab === 'bushes' ? 'bush' : 'tree');
const treeMats = { bark: null, leaf: null, key: '' };
// parallax depth per bark style (core/texgen BARK_DEPTH: fraction of the tile width, trunk tile ≈ barkTexWorld/2 m
// around): deep furrows (cork, shagbark, redwood, oak) down to smooth skins (beech, birch). × barkRelief (panel).
const barkDepth = (tp) => (BARK_DEPTH[tp.barkStyle] ?? 0.04) * (tp.barkRelief ?? 1);
const setBarkRelief = (tp) => { if (treeMats.bark?.userData.pom) treeMats.bark.userData.pom.uPomScale.value = barkDepth(tp); };
function treeMaterials(tp, atlas = {}) {
  if (!treeMats.succ) { treeMats.succ = windify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 })); treeMats.succ.name = 'succulent'; }
  const key = [tp.leafStyle, tp.barkStyle, tp.leafHue, tp.flowerHue, tp.barkHue, JSON.stringify(atlas)].join('|');
  if (treeMats.key !== key) {
    for (const m of [treeMats.bark, treeMats.leaf]) { m?.map?.dispose(); m?.normalMap?.dispose(); m?.userData.pom?.uPomHeight.value.dispose(); m?.dispose(); }
    // bark material set (Parallax Texture Generator method): albedo, normal and 16-bit height from one texel program
    const bm = barkMaps(tp.barkStyle || 'oak', tp.barkHue), rep = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
    const bark = windify(new THREE.MeshStandardMaterial({ map: texFrom(bm.albedo, true), normalMap: rep(new THREE.CanvasTexture(bm.normal)), normalScale: new THREE.Vector2(1, 1), vertexColors: true, roughness: 0.92 }));
    bark.name = 'bark';
    parallaxify(bark, rep(new THREE.CanvasTexture(bm.height)), { scale: barkDepth(tp) });
    bark.userData.pom.maps = bm; // for export: AO, roughness, 16-bit height
    // v17: swap in the full 512 × 1024 set from the worker when it is ready (export waits for it)
    bark.userData.pom.ready = barkMapsFull(tp.barkStyle || 'oak', tp.barkHue).then((F) => {
      if (treeMats.bark !== bark) return;
      const old = [bark.map, bark.normalMap, bark.userData.pom.uPomHeight.value];
      bark.map = texFrom(F.albedo, true); bark.normalMap = rep(new THREE.CanvasTexture(F.normal)); bark.userData.pom.uPomHeight.value = rep(new THREE.CanvasTexture(F.height)); bark.userData.pom.uPomTexSize.value = F.W;
      bark.userData.pom.maps = F; bark.needsUpdate = true; old.forEach((t) => t?.dispose());
    }).catch(() => {});
    const leaf = windify(new THREE.MeshStandardMaterial({ map: texFrom(leafAtlasCanvas(tp.leafStyle || 'broadleaf', tp.leafHue, 3, tp.flowerHue, atlas)), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.78 }), 1, false, true);
    leaf.name = 'leaf';
    withLeafMaps(leaf);
    // average opaque colour of the leaf atlas (linear) -> colour of the puffed canopy
    const ac = leaf.map.image, ad = ac.getContext('2d').getImageData(0, 0, ac.width, ac.height).data, lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < ad.length; i += 16) if (ad[i + 3] > 128) { r += ad[i]; g += ad[i + 1]; b += ad[i + 2]; n++; }
    const leafAvg = n ? [lin(r / n / 255), lin(g / n / 255), lin(b / n / 255)] : [0.05, 0.15, 0.04];
    treeMats.puff?.dispose();
    const puff = windify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
    puff.name = 'canopy_puff';
    Object.assign(treeMats, { bark, leaf, puff, leafAvg, key, succ: treeMats.succ });
  }
  setBarkRelief(tp);
  return treeMats;
}
// anime bark (v17): soft painted streaks (no parallax); colour = bark brown painted into COLOR_0 (core/anime.js)
let barkAnimeMat = null;
function barkAnime() {
  if (barkAnimeMat) return barkAnimeMat;
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 26; i++) { const x = (i * 37) % 128 + 3 * Math.sin(i), w = 2 + (i % 4) * 2; g.fillStyle = `rgba(${i % 3 ? 255 : 120},${i % 3 ? 255 : 120},${i % 3 ? 255 : 120},${0.25 + (i % 5) * 0.06})`; g.beginPath(); g.ellipse(x, (i * 53) % 256, w, 40 + (i % 6) * 14, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(x, (i * 53) % 256 + 256, w, 40, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(x, (i * 53) % 256 - 256, w, 40, 0, 0, 7); g.fill(); }
  const t = texFrom(c, true); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  barkAnimeMat = windify(new THREE.MeshStandardMaterial({ map: t, vertexColors: true, roughness: 0.95 })); barkAnimeMat.name = 'bark_anime';
  return barkAnimeMat;
}
const ANIME_BARK = (p) => { const h = (p.barkHue ?? 28) / 360, l = 0.3, s = 0.22, k = (n) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)), lin = (x) => Math.pow(x, 2.2); return [lin(f(0)), lin(f(8)), lin(f(4))].map((x) => x * 2.6); };
// v17: normal + translucency maps made from the atlas (export: normal in the GLB, translucency as a PNG)
function withLeafMaps(m) {
  const lm = leafMapsFrom(m.map.image);
  m.normalMap = new THREE.CanvasTexture(lm.normal); m.normalScale = new THREE.Vector2(0.7, 0.7);
  m.userData.leafMaps = lm; m.needsUpdate = true;
  return m;
}
// ivy (v17): its own atlas (one lobed leaf per cell), double-sided cards with foliage shading
const ivyMats = { key: '', mat: null, wall: null };
function ivyMaterial(hue = 118) {
  if (ivyMats.key !== String(hue)) {
    ivyMats.mat?.map?.dispose(); ivyMats.mat?.dispose();
    ivyMats.mat = windify(new THREE.MeshStandardMaterial({ map: texFrom(leafAtlasCanvas('ivy', hue, 7)), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.55 }), 1, false, true);
    ivyMats.mat.name = 'ivy'; ivyMats.key = String(hue); withLeafMaps(ivyMats.mat);
  }
  if (!ivyMats.wall) { ivyMats.wall = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }); ivyMats.wall.name = 'wall'; }
  return ivyMats;
}
// clumped canopies (v16): realistic shell = tiling leaf-mass sheet (alpha-cut); anime = white silhouettes + solid
// white cell, all colour in COLOR_0 (painted gradient), no foliage shading tricks (works with any engine shader)
const canopyMats = { key: '', shell: null, anime: null };
function clumpMaterials(tp) {
  const key = [tp.leafStyle, tp.leafHue].join('|');
  if (canopyMats.key !== key) {
    canopyMats.shell?.map?.dispose(); canopyMats.shell?.dispose();
    const t = texFrom(leafAtlasCanvas(tp.leafStyle || 'broadleaf', tp.leafHue, 5, tp.flowerHue, { mass: true })); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const shell = windify(new THREE.MeshStandardMaterial({ map: t, vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 }), 1, false, true);
    shell.name = 'canopy_shell';
    if (!canopyMats.anime) { canopyMats.anime = windify(new THREE.MeshStandardMaterial({ map: texFrom(leafAtlasCanvas('broadleaf', 0, 9, 0, { anime: true })), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 })); canopyMats.anime.name = 'canopy_anime'; }
    Object.assign(canopyMats, { key, shell });
  }
  return canopyMats;
}
// canopy: 'cards' (normal leaves) | 'puff' (cartoon: one puffed canopy). Never both.
// "Inside-out bark": reverse the triangle winding but keep outward normals, so the near wall is culled and the
// far inner wall renders, lit as if it faced outward: a hollow, shell-like look. Done in the geometry (not the
// material side) so it exports and looks the same in any engine with normal back-face culling.
function flipWinding(g) {
  const I = g.index.slice();
  for (let t = 0; t < I.length; t += 3) { const b = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = b; }
  return { ...g, index: I };
}
function treeParts(m, mats, canopy = 'cards', puffGeom = null, inside = false, clumps = null) {
  const parts = [{ name: 'bark', geom: inside ? flipWinding(m.bark) : m.bark, materials: m.animeBark ? barkAnime() : mats.bark, role: 'bark', uvMode: 'none' }];
  if (m.ivy) parts.push({ name: 'ivy', geom: m.ivy, materials: ivyMaterial(m.ivyHue).mat, role: 'cards', uvMode: 'none' });
  if (clumps) { // clumped / anime canopy: shell + fringe cards
    const cm = clumpMaterials(clumps.p), anime = canopy === 'anime';
    if (clumps.g.shell) parts.push({ name: 'canopy_shell', geom: clumps.g.shell, materials: anime ? cm.anime : cm.shell, role: 'puff', uvMode: 'none' });
    if (clumps.g.fringe) parts.push({ name: 'canopy_fringe', geom: clumps.g.fringe, materials: anime ? cm.anime : mats.leaf, role: 'cards', uvMode: 'none' });
    return parts;
  }
  if (canopy !== 'puff' && m.leaves.index.length) parts.push({ name: 'leaves', geom: m.leaves, materials: mats.leaf, role: 'cards', uvMode: 'none' });
  if (canopy === 'puff' && puffGeom) parts.push({ name: 'canopy_puff', geom: puffGeom, materials: mats.puff, role: 'puff', uvMode: 'none' });
  return parts;
}
function makePuff(leaves, p, H, mats, { filler = false, scale = 1 } = {}) {
  const { centers, radii } = cardCenters(leaves);
  if (!centers.length) return null;
  return puffFromPoints(centers, radii, { H, size: p.puffSize ?? 1, shrink: filler ? (p.fillerShrink ?? 0.8) : 0, targetTris: Math.max(60, Math.round((p.puffTris ?? 600) * scale * (filler ? 0.6 : 1))), res: 28, lump: p.puffLump ?? 0.18, color: mats.leafAvg.map((c) => c * (filler ? 0.75 : 1)), ao: p.ao ?? 0.75 });
}

const EVERGREEN = new Set(['needle', 'holly', 'small', 'sage', 'palm']);
function seasonize(raw) {
  const sn = raw.season || 'summer', p = structuredClone(raw), atlas = {};
  const ever = EVERGREEN.has(raw.leafStyle) || raw.mode === 'succ';
  if (sn === 'spring' && !ever) { p.leafHue = raw.leafHue + 8; if (!['flowering', 'hydrangea', 'holly', 'berry'].includes(raw.leafStyle)) atlas.blossom = true; p.flowerRatio = Math.max(raw.flowerRatio || 0, 0.32); }
  if (sn === 'autumn' && !ever) { p.leafHue = 30; atlas.hueOffsets = [0, 16, -22, 36]; p.leafDensity = raw.leafDensity * 0.8; p.leafTintVar = Math.max(0.6, raw.leafTintVar || 0); p.flowerRatio = 0; }
  if (sn === 'winter') { if (!ever) p.leaves = false; p.flowerRatio = 0; }
  return { p, atlas, snow: sn === 'winter' ? 1 : 0, season: sn };
}
// the crown as one ellipsoid (leaf-card bounds) for SmartCore's crown self-shade; density by kind (SmartTrees:
// broadleaf 0.36, spruce 0.55, bush 0.9 of the light stopped per metre) × the panel's "Crown self-shade"
let crownK = 0;
function crownOf(leaves, kind, p) {
  const L = leaves?.position; if (!L?.length) { setCrown(null); return; }
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < L.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], L[i + k]); mx[k] = Math.max(mx[k], L[i + k]); }
  crownK = kind === 'bush' ? 0.9 : ['needle'].includes(p.leafStyle) || p.mode === 'whorl' ? 0.55 : 0.36;
  const c = mn.map((v, k) => (v + mx[k]) / 2), r = mn.map((v, k) => Math.max(0.05, (mx[k] - v) / 2)), k = crownK * (p.crownShade ?? 1);
  setCrown(c, r, k);
  return { centre: c.map((x) => +x.toFixed(3)), radii: r.map((x) => +x.toFixed(3)), k: +k.toFixed(3) };
}
// panel params -> asset (sets the global look: snow, translucency). kind: 'tree' | 'bush'
// v18 grove preview: several trees of the same preset (different seeds, sizes and turns) on a jittered grid, so you
// can judge how a species reads as a stand. Preview only: the asset, LODs and export stay the single tree.
function buildFoliage(raw, kind) {
  const a = buildOne(raw, kind);
  const g = raw.grove;
  if (g?.on && (g.count ?? 9) > 1 && raw.mode !== 'wall') {
    const K = Math.max(1, Math.min(g.variants ?? 4, g.count ?? 9)), vars = [a];
    for (let i = 1; i < K; i++) vars.push(buildOne({ ...raw, seed: (raw.seed ?? 1) + i * 7919, grove: null }, kind));
    const box = (parts) => { let r = 0.5; for (const pt of parts) { const P = pt.geom.position; for (let v = 0; v < P.length; v += 3) r = Math.max(r, Math.hypot(P[v], P[v + 2])); } return r; };
    const R = Math.max(...vars.map((v) => box(v.lods[0]))), sp = R * 2 * (g.spacing ?? 0.9), n = g.count ?? 9, cols = Math.ceil(Math.sqrt(n)), rng = mulberry(raw.seed ?? 1);
    const items = [];
    for (let i = 0; i < n; i++) { const cx = (i % cols) - (cols - 1) / 2, cz = Math.floor(i / cols) - (Math.ceil(n / cols) - 1) / 2; if (cx === 0 && cz === 0 && n > 1 && cols % 2) continue; items.push({ v: i % K, x: (cx + (rng() - 0.5) * 0.6) * sp, z: (cz + (rng() - 0.5) * 0.6) * sp, yaw: rng() * Math.PI * 2, s: 1 + (rng() - 0.5) * 2 * (g.sizeVar ?? 0.2) }); }
    a.grove = { variants: vars.map((v) => v.lods[0]), items };
    a.statsLine = (a.statsLine || '') + ` · grove: ${items.length + 1} trees, ${K} seeds (preview only)`;
  }
  return a;
}
const mulberry = (s) => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
function buildOne(raw, kind) {
  const { p, atlas, snow, season } = seasonize(raw);
  setLook({ snow, trans: raw.leafTrans ?? 0.5 });
  if (p.mode === 'succ') return succulentAsset(p, season, kind);
  if (p.mode === 'wall') return wallIvyAsset(p, season, kind);
  const palm = p.mode === 'palm';
  const nodes = palm ? null : growTree(p);
  if (p.branch?.on) { atlas.branch = { leaves: p.branch.leaves, twigs: p.branch.twigs }; atlas.res = 2; } // leafy branch cards (1024² atlas)
  else if (p.sprig?.n > 0) atlas.sprig = p.sprig; // Arbor-style sprig cards
  const mats = treeMaterials(p, atlas);
  const grow = (lod) => { const m = palm ? generatePalm(p, lod) : meshTree(nodes, p, lod); if (m.ivy) m.ivyHue = p.ivy?.hue ?? 118; if (p.canopy === 'anime') { m.bark = paintAnime(m.bark, { base: ANIME_BARK(p), shadowShift: 20, lightShift: 6, sat: 1, shadow: 0.5, bright: 1.05, heightK: 0.15 }); m.animeBark = true; } return m; };
  const m0 = grow(0);
  for (const k of ['bark', 'leaf', 'puff']) setWindHeight(mats[k], m0.height);
  const crown = crownOf(m0.leaves, kind, p);
  const canopy = ['puff', 'clumps', 'anime'].includes(p.canopy) ? p.canopy : 'cards'; // old 'filler' saves fall back to normal leaves
  const clumpy = canopy === 'clumps' || canopy === 'anime';
  const cl = clumpy ? clusterCards(m0.leaves, { size: p.clumpSize || 0, seed: p.seed }) : null;
  const clumpsAt = (lod) => {
    if (!cl?.clumps.length) return null;
    const g = buildClumps(cl, { look: canopy, lod, H: m0.height, hue: p.leafHue, seed: p.seed, lump: p.clumpLump ?? 0.22, ao: p.ao ?? 0.75, fringe: (canopy === 'anime' ? 22 : 26) * (p.clumpFringe ?? 1), squash: p.clumpSquash ?? 1, shadowShift: p.animeShadow ?? 38, lightShift: p.animeLight ?? 22, sat: p.animeSat ?? 0.55, lift: p.animeLift ?? 1 });
    for (const k of ['shell', 'fringe']) if (g[k]) g[k].cardStride = 4;
    return { g, p };
  };
  const c0 = clumpy ? clumpsAt(0) : null;
  const puffCache = {};
  const puffFor = (filler, scale) => (puffCache[`${filler}|${scale}`] ??= makePuff(m0.leaves, p, m0.height, mats, { filler, scale }));
  const tr = p.trellis?.on && p.trellis.show !== false ? p.trellis : null;
  if (tr && !treeMats.trellis) { treeMats.trellis = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }); treeMats.trellis.name = 'trellis'; }
  const withTr = (parts, lod) => (tr ? [...parts, { name: 'trellis', geom: trellisMesh(tr, lod), materials: treeMats.trellis, role: 'bark', uvMode: 'none' }] : parts);
  const lod0 = withTr(treeParts(m0, mats, canopy, canopy === 'puff' ? puffFor(false, 1) : null, p.barkInside, c0), 0);
  const lodParts = (i) => withTr(lodParts0(i), i);
  const lodParts0 = (i) => {
    if (p.impostor && i === 3) return impostorOf(p, lod0.filter((q) => q.name !== 'trellis'));
    const m = grow(Math.min(3, i));
    if (clumpy) return treeParts(m, mats, canopy, null, p.barkInside, clumpsAt(i));
    if (canopy === 'puff') return treeParts(m, mats, 'puff', puffFor(false, i === 1 ? 0.6 : 0.35), p.barkInside);
    if (p.puffLod && i >= 2) return treeParts(m, mats, 'puff', puffFor(false, 0.5), p.barkInside);
    return treeParts(m, mats, canopy, null, p.barkInside);
  };
  return {
    name: slug(p.preset), kind, lods: [lod0], crown, // crown: SmartCore self-shade ellipsoid (exported in manifest.json)
    info: { generator: palm ? 'palm (trunk + fronds)' : p.mode === 'ls' ? 'L-system' : p.mode === 'rec' ? `recursive branching (EZ-Tree model)${p.trunk?.form && p.trunk.form !== 'none' ? ` + ${p.trunk.form} trunk` : ''}` : p.mode === 'whorl' ? 'whorled spruce (SmartCore model)' : 'space colonization', trellis: tr || undefined, season, params: p, stats: m0.stats },
    makeLod: lodParts,
    optLog: `${clumpy ? `${canopy === 'anime' ? 'anime' : 'clumped'} canopy (${cl.clumps.length} clumps) · ` : ''}${season !== 'summer' ? season + ' · ' : ''}${p.barkInside ? 'inside-out bark · ' : ''}LODs regenerate from the growth graph${p.puffLod && canopy === 'cards' ? '; LOD2 = puffed canopy' : ''}${p.impostor ? (p.impostorType === 'octa' ? '; last LOD = octahedral impostor (64 views)' : '; last LOD = 4-card impostor') : ''}${snow ? '; snow = shader effect (up-facing normals)' : ''}`,
    statsLine: palm ? `${m0.stats.nodes} fronds · ${m0.stats.leafCards} leaflets · ${m0.height.toFixed(1)} m tall` : `${m0.stats.nodes} nodes · ${m0.stats.chains} branches · ${c0 ? `${c0.g.stats.clumps} clumps (${c0.g.stats.fringeCards} fringe cards)` : `${m0.stats.leafCards} leaf cards`} · ${m0.height.toFixed(1)} m tall`,
  };
}
const regenTree = debounce(() => busy('Growing tree…', () => {
  const a = buildFoliage(treeP, folKind());
  setAsset(a); $('#treeStats').textContent = a.statsLine;
}), 140);
function wallIvyAsset(p, season, kind) {
  const mats = treeMaterials(p, {}), im = ivyMaterial(p.ivyHue ?? 118);
  const parts = (w) => [
    ...(p.showWall !== false ? [{ name: 'wall', geom: wallMesh(p), materials: im.wall, role: 'bark', uvMode: 'none' }] : []),
    { name: 'ivy_stems', geom: w.stems, materials: mats.bark, role: 'bark', uvMode: 'none' },
    { name: 'ivy', geom: w.leaves, materials: im.mat, role: 'cards', uvMode: 'none' },
  ];
  const w0 = generateWallIvy(p, 0);
  for (const m of [mats.bark, im.mat]) setWindHeight(m, w0.height);
  setCrown(null);
  return {
    name: slug(p.preset), kind, lods: [parts(w0)],
    info: { generator: 'ivy on a wall (v17)', season, params: p, stats: w0.stats },
    makeLod: (i) => parts(generateWallIvy(p, Math.min(2, i))),
    optLog: `ivy wall: ${w0.stats.vines} vine stems, ${w0.stats.leafCards} leaves; LODs thin the leaves and stems`,
    statsLine: `${w0.stats.vines} stems · ${w0.stats.leafCards} leaves · wall ${p.wallWidth} × ${p.wallHeight} m`,
  };
}
function succulentAsset(p, season, kind) {
  const mats = treeMaterials(p, {});
  const b0 = buildSucculent(p, 0);
  setWindHeight(mats.succ, b0.height);
  const part = (b) => [{ name: 'body', geom: b.body, materials: mats.succ, role: 'bark', uvMode: 'none' }];
  const lod0 = part(b0);
  return {
    name: slug(p.preset), kind, lods: [lod0],
    info: { generator: `succulent (${p.kind})`, season, params: p, stats: b0.stats },
    makeLod: (i) => (p.impostor && i === 3 ? impostorOf(p, lod0) : part(buildSucculent(p, Math.min(2, i)))),
    optLog: `succulent: vertex-coloured, rigid; LODs rebuild with fewer ribs/segments${p.impostor ? '; last LOD = impostor' : ''}`,
    statsLine: `${b0.stats.tris.toLocaleString()} tris · ${b0.height.toFixed(2)} m tall`,
  };
}

function panelFoliage(B) {
  const re = () => regenTree();
  {
    const sel = el('select', { onchange: () => {
      const ui = Object.fromEntries(Object.keys(FOL_UI[state.tab]).filter((k) => !/^(clump|anime)/.test(k) && (k !== 'canopy' || treeP.canopyByUser)).map((k) => [k, treeP[k]])); // clump/anime tuning belongs to the preset; the canopy look carries only once the user picked it
      if (treeP.canopyByUser) ui.canopyByUser = true;
      refill(treeP, folParams(state.tab, sel.value, ui)); state.autoFrameKind = null; renderPanel(); re();
    } });
    const grp = (label, names) => el('optgroup', { label }, names.map((n) => el('option', { value: n, selected: n === treeP.preset }, n)));
    sel.append(state.tab === 'bushes' ? grp('Bushes', BUSH_PRESETS) : grp('Trees', TREE_NAMES));
    B.row(el('label', {}, 'Preset'), sel);
  }
  B.row(el('span', { class: 'note', id: 'treeStats' }, ''));
  B.buttons(['🎲 New seed', () => { treeP.seed = (Math.random() * 1e6) | 0; re(); }], ['Frame', () => frameAsset()]);
  if (treeP.mode === 'sc') {
    const S = B.section('Space colonization');
    S.slider('Seed', treeP, 'seed', 1, 999, 1, re);
    S.slider('Attractors', treeP, 'attractors', 100, 4000, 50, re);
    S.select('Crown shape', treeP, 'crownShape', ['ellipsoid', 'cone', 'column', 'umbrella', 'heart', 'dome', 'box'], re);
    S.slider('Crown radius', treeP, 'crownRadius', 0.3, 8, 0.1, re);
    S.slider('Crown height', treeP, 'crownHeight', 0.3, 12, 0.1, re);
    S.slider('Hollow core', treeP, 'hollow', 0, 0.9, 0.01, re);
    S.slider('Trunk height', treeP, 'trunkHeight', 0, state.tab === 'bushes' ? 0.8 : 8, state.tab === 'bushes' ? 0.01 : 0.05, re);
    S.slider('Influence dist', treeP, 'influence', 0.3, 4, 0.05, re);
    S.slider('Kill dist', treeP, 'kill', 0.05, 1.5, 0.01, re);
    S.slider('Segment length', treeP, 'step', 0.04, 0.6, 0.01, re);
    S.slider('Tropism (↑/↓)', treeP, 'tropism', -0.4, 0.4, 0.01, re);
    S.slider('Jitter', treeP, 'jitter', 0, 1, 0.01, re);
    const T = B.section('Stems & trunk');
    T.slider('Stems', treeP, 'stems', 1, 12, 1, re);
    if (treeP.stems > 1) { T.slider('Stem spread (m)', treeP, 'stemSpread', 0, 1, 0.01, re); T.slider('Stem fan-out', treeP, 'stemLean', 0, 2, 0.05, re); }
    T.slider('Lean', treeP, 'lean', -0.8, 0.8, 0.01, re);
    T.slider('Gnarl', treeP, 'gnarl', 0, 0.6, 0.01, re);
    T.note('More than one stem makes a clump that fans out from the ground — the basis of the bush presets.');
  } else if (treeP.mode === 'rec') {
    const S = B.section('Recursive branching (EZ-Tree)');
    S.slider('Seed', treeP, 'seed', 1, 999, 1, re);
    S.select('Type', treeP, 'treeType', [['deciduous', 'Deciduous (terminal shoots)'], ['evergreen', 'Evergreen (conical, no terminal)']], re);
    S.slider('Levels', treeP, 'levels', 0, 4, 1, () => { renderPanel(); re(); });
    const names = ['Trunk', 'Level 1', 'Level 2', 'Level 3', 'Level 4'];
    for (let l = 0; l <= Math.min(3, treeP.levels); l++) {
      S.slider(`${names[l]} length (m)`, treeP.lengths, l, 0.05, 14, 0.05, re);
      if (l >= 1) { S.slider(`${names[l]} angle°`, treeP.angles, l, 0, 130, 1, re); S.slider(`${names[l]} start (0–1)`, treeP.starts, l, 0, 0.95, 0.01, re); }
      if (l < Math.min(3, treeP.levels)) S.slider(`${names[l]} → children`, treeP.children, l, 0, 60, 1, re);
      S.slider(`${names[l]} gnarl`, treeP.gnarls, l, 0, 0.4, 0.005, re);
      S.slider(`${names[l]} sections`, treeP.sections, l, 2, 18, 1, re);
    }
    const F = B.section('Growth force & stems');
    F.slider('Force strength (− droops)', treeP, 'force', -0.06, 0.06, 0.001, re);
    F.slider('Force X', treeP.forceDir, 0, -1, 1, 0.01, re); F.slider('Force Y', treeP.forceDir, 1, -1, 1, 0.01, re); F.slider('Force Z', treeP.forceDir, 2, -1, 1, 0.01, re);
    F.slider('Stems', treeP, 'stems', 1, 10, 1, () => { renderPanel(); re(); });
    if (treeP.stems > 1) { F.slider('Stem spread (m)', treeP, 'stemSpread', 0, 1, 0.01, re); F.slider('Stem fan-out', treeP, 'stemLean', 0, 2, 0.05, re); }
    F.slider('Lean', treeP, 'lean', -0.8, 0.8, 0.01, re);
    F.slider('Droop (proctree)', treeP, 'droop', 0, 2, 0.01, re); F.slider('Tip climb (proctree)', treeP, 'climb', 0, 2, 0.01, re);
    F.note('Droop pulls side branches down with depth and climb curls their tips back up (proctree.js), the classic spruce S-curve. Force bends every section toward (or, negative, away from) a direction — up for phototropism, sideways for wind-swept, negative for weeping. Thin wood bends more.');
    const T = B.section('Trellis / espalier', !!treeP.trellis?.on);
    treeP.trellis ??= { on: false };
    Object.assign(treeP.trellis, { show: true, flatten: 0.6, z: -0.12, width: 3, height: 2.5, spacing: 0.5, strength: 0.07, maxDist: 1.4, radius: 0.018, ...treeP.trellis });
    T.check('Train onto a trellis', treeP.trellis, 'on', () => { renderPanel(); re(); });
    if (treeP.trellis.on) {
      T.check('Include trellis mesh', treeP.trellis, 'show', re);
      T.slider('Width (m)', treeP.trellis, 'width', 0.5, 8, 0.1, re); T.slider('Height (m)', treeP.trellis, 'height', 0.5, 6, 0.1, re);
      T.slider('Grid spacing (m)', treeP.trellis, 'spacing', 0.15, 1.5, 0.05, re); T.slider('Distance behind (m)', treeP.trellis, 'z', -1, 0, 0.01, re);
      T.slider('Pull strength', treeP.trellis, 'strength', 0, 0.3, 0.005, re); T.slider('Reach (m)', treeP.trellis, 'maxDist', 0.2, 3, 0.05, re);
      T.slider('Flatten into plane', treeP.trellis, 'flatten', 0, 1, 0.01, re);
      T.note('Branches within reach steer toward the nearest trellis bar (EZ-Tree); <b>flatten</b> also trains shoots into the trellis plane for a true espalier. The lattice exports as its own <code>trellis</code> node.');
    }
  } else if (treeP.mode === 'whorl') {
    const Wh = B.section('Whorled spruce (SmartCore)');
    Wh.slider('Height (m)', treeP, 'height', 3, 30, 0.5, re);
    Wh.slider('Spread (m)', treeP, 'spread', 1, 10, 0.1, re);
    Wh.slider('Whorl spacing ×', treeP, 'whorlStep', 0.6, 2, 0.05, re);
    Wh.slider('Boughs per whorl', treeP, 'boughs', 3, 9, 1, re);
    Wh.slider('Bough droop', treeP, 'droop', 0, 1, 0.01, re);
    Wh.slider('Hanging sprays', treeP, 'hanging', 0, 2, 0.5, re);
    Wh.slider('Seed', treeP, 'seed', 1, 999, 1, re);
    Wh.note('One straight stem; whorls of boughs, long at the foot and short at the top. Low boughs droop and lift at the tip; sprays hang under them like curtains (after SmartCore\'s TreeGrower).');
  } else if (treeP.mode === 'wall') {
    const S = B.section('Ivy wall');
    S.slider('Seed', treeP, 'seed', 1, 999, 1, re);
    S.slider('Wall width (m)', treeP, 'wallWidth', 0.5, 10, 0.1, re); S.slider('Wall height (m)', treeP, 'wallHeight', 0.5, 6, 0.1, re);
    S.check('Include wall mesh', treeP, 'showWall', re);
    S.slider('Coverage (height)', treeP, 'cover', 0.1, 1, 0.01, re); S.slider('Vines', treeP, 'vines', 1, 20, 1, re);
    S.slider('Branching', treeP, 'branch', 0, 1.5, 0.01, re); S.slider('Side shoots', treeP, 'side', 0, 3, 0.05, re);
    S.slider('Leaves per metre', treeP, 'density', 4, 60, 1, re); S.slider('Leaf size (m)', treeP, 'leafSize', 0.05, 0.4, 0.005, re);
    S.slider('Ivy hue', treeP, 'ivyHue', 60, 160, 1, re);
    S.note('Vines walk up the wall, drifting sideways, branching and sending out short side shoots; leaves lie flat against the wall, tilted up, bigger low down. Stems use the bark material, leaves the <code>ivy</code> material.');
  } else if (treeP.mode === 'palm') {
    const S = B.section('Palm');
    S.slider('Seed', treeP, 'seed', 1, 999, 1, re);
    S.slider('Trunk height (m)', treeP, 'trunkHeight', 0.5, 15, 0.1, re);
    S.slider('Lean / curve', treeP, 'lean', 0, 0.8, 0.01, re);
    S.slider('Trunk radius', treeP, 'trunkRadius', 0.05, 0.5, 0.005, re);
    S.slider('Top / base radius', treeP, 'topRatio', 0.3, 1.2, 0.01, re);
    S.slider('Leaf-scar rings', treeP, 'rings', 0, 80, 1, re);
    S.slider('Ring bulge', treeP, 'ringBulge', 0, 0.3, 0.005, re);
    S.slider('Root flare', treeP, 'flare', 0, 2, 0.05, re);
    const F = B.section('Fronds');
    F.slider('Fronds', treeP, 'fronds', 3, 40, 1, re);
    F.slider('Frond length (m)', treeP, 'frondLen', 0.3, 5, 0.05, re);
    F.slider('Frond droop', treeP, 'frondDroop', 0, 1.5, 0.01, re);
    F.slider('Top elevation°', treeP, 'elevTop', 20, 90, 1, re);
    F.slider('Low elevation°', treeP, 'elevLow', -60, 40, 1, re);
    F.slider('Leaflets per side', treeP, 'leaflets', 4, 50, 1, re);
    F.slider('Leaflet length', treeP, 'leafletLen', 0.1, 1.5, 0.01, re);
    F.slider('Leaflet angle°', treeP, 'leafletAngle', 5, 90, 1, re);
    F.slider('Leaflet droop', treeP, 'leafletDroop', 0, 1.2, 0.01, re);
    F.slider('V-fold', treeP, 'fold', 0, 1.2, 0.01, re);
    F.slider('Fruit', treeP, 'fruit', 0, 30, 1, re);
    F.slider('Leaf hue', treeP, 'leafHue', 60, 150, 1, re);
    F.slider('Bark relief (parallax)', treeP, 'barkRelief', 0, 2.5, 0.05, () => setBarkRelief(treeP));
    F.check('Inside-out trunk (stylized)', treeP, 'barkInside', re);
    F.note('Fronds = an arching rachis carrying paired leaflet cards (SpeedTree-style frond generator). Young fronds stand up, old ones droop.');
  } else if (treeP.mode === 'succ') {
    const S = B.section(`Succulent (${treeP.kind})`);
    S.slider('Seed', treeP, 'seed', 1, 999, 1, re);
    if (['saguaro', 'barrel'].includes(treeP.kind)) {
      S.slider('Height (m)', treeP, 'trunkHeight', 0.1, 12, 0.05, re); S.slider('Radius (m)', treeP, 'trunkRadius', 0.05, 0.8, 0.005, re);
      S.slider('Ribs', treeP, 'ribs', 4, 32, 1, re); S.slider('Rib depth', treeP, 'ribDepth', 0, 0.3, 0.005, re);
      if (treeP.kind === 'saguaro') S.slider('Arms', treeP, 'arms', 0, 8, 1, re);
      S.slider('Flowers on top', treeP, 'flowers', 0, 16, 1, re);
    } else if (treeP.kind === 'agave') {
      S.slider('Leaves', treeP, 'leaves', 6, 60, 1, re); S.slider('Leaf length (m)', treeP, 'leafLen', 0.1, 2, 0.01, re); S.slider('Leaf half-width', treeP, 'leafWid', 0.02, 0.3, 0.005, re);
      S.slider('Thickness (puff)', treeP, 'thickness', 0.1, 1, 0.01, re); S.slider('Leaf curl', treeP, 'leafCurl', -0.5, 1.2, 0.01, re);
      S.slider('Outer elevation°', treeP, 'elevLow', -10, 60, 1, re); S.slider('Inner elevation°', treeP, 'elevHigh', 30, 90, 1, re);
    } else {
      S.slider('Pad size (m)', treeP, 'padSize', 0.05, 0.4, 0.005, re); S.slider('Pad width ratio', treeP, 'padAspect', 0.4, 1.2, 0.01, re); S.slider('Pad thickness (puff)', treeP, 'padThick', 0.05, 0.5, 0.01, re);
      S.slider('Generations', treeP, 'depth', 1, 6, 1, re); S.slider('Branching', treeP, 'branching', 1, 4, 0.1, re); S.slider('Base pads', treeP, 'stems', 1, 5, 1, re); S.check('Fruit', treeP, 'fruit', re);
    }
    S.slider('Body hue', treeP.bodyColor, 'h', 60, 200, 1, re); S.slider('Body lightness', treeP.bodyColor, 'l', 0.1, 0.7, 0.01, re);
    S.note('Cacti are ribbed tubes (rib profile sharpened, areoles baked as vertex-colour dots); agave leaves and prickly-pear pads are low-poly <b>puffed</b> volumes. Vertex colours only — one material, no textures.');
  } else {
    const S = B.section('L-system');
    S.text('Axiom', treeP, 'axiom', re);
    S.note('Rules (one per line, <code>X=…</code>). Symbols: <code>F G</code> grow · <code>+ -</code> yaw · <code>&amp; ^</code> pitch · <code>\\ /</code> roll · <code>|</code> turn · <code>[ ]</code> branch · <code>L</code> leaf');
    S.area(treeP, 'rules', 4, re);
    S.slider('Iterations', treeP, 'iterations', 1, 9, 1, re);
    S.slider('Angle°', treeP, 'angle', 5, 60, 0.5, re);
    S.slider('Step length', treeP, 'stepLen', 0.01, 1, 0.01, re);
    S.slider('Length decay', treeP, 'lengthDecay', 0.5, 1, 0.01, re);
    S.slider('Jitter°', treeP, 'jitter', 0, 30, 0.5, re);
    S.slider('Tropism (↑/↓)', treeP, 'tropism', -0.3, 0.3, 0.005, re);
    S.slider('Seed', treeP, 'seed', 1, 999, 1, re);
  }
  if (treeP.mode !== 'succ' && treeP.mode !== 'palm' && treeP.mode !== 'wall') {
  const W = B.section('Wood');
  W.slider('Twig radius', treeP, 'twigRadius', 0.002, 0.05, 0.001, re);
  W.slider('Pipe exponent', treeP, 'pipeExp', 1.6, 3.2, 0.05, re);
  W.slider('Thickness', treeP, 'thickness', 0.3, 2.5, 0.05, re);
  W.slider('Root flare', treeP, 'flare', 0, 2, 0.05, re);
  W.slider('Radial segments', treeP, 'radialSegs', 3, 24, 1, re);
  treeP.trunk ??= { form: 'none' };
  W.select('Thick trunk', treeP.trunk, 'form', [['none', 'Off (grown thickness)'], ['oak', 'Ancient (flared roots, burls)'], ['baobab', 'Bottle (baobab)'], ['buttress', 'Buttress fins (rainforest)'], ['gnarled', 'Gnarled / twisted']], () => { const d = { oak: { radius: 0.8, flare: 0.9, lobes: 6, depth: 0.6, lobeH: 1.5, lumps: 0.09, limb: 2.4, limbFrac: 0.3 }, baobab: { radius: 1.45, flare: 0.25, lumps: 0.05, limb: 2.8, limbFrac: 0.3 }, buttress: { radius: 0.95, flare: 0.3, lobes: 7, depth: 2.6, lobeH: 5, lumps: 0.03, limb: 2, limbFrac: 0.25 }, gnarled: { radius: 0.4, flare: 0.6, lobes: 4, depth: 0.6, twist: 1.1, lumps: 0.12, limb: 1.9, limbFrac: 0.3 } }[treeP.trunk.form]; if (d) Object.assign(treeP.trunk, { ...d, form: treeP.trunk.form }); renderPanel(); re(); });
  if (treeP.trunk.form && treeP.trunk.form !== 'none') {
    const tk = treeP.trunk;
    W.slider('Trunk radius (m)', tk, 'radius', 0.1, 3, 0.01, re);
    W.slider('Foot flare', tk, 'flare', 0, 2, 0.05, re);
    if (tk.form !== 'baobab') { W.slider(tk.form === 'gnarled' ? 'Lobes' : 'Root fins', tk, 'lobes', 0, 12, 1, re); W.slider(tk.form === 'gnarled' ? 'Lobe depth' : 'Fin reach (× radius)', tk, 'depth', 0, tk.form === 'buttress' ? 4 : 1.2, 0.01, re); }
    if (tk.form === 'oak' || tk.form === 'buttress') W.slider('Fin height (m)', tk, 'lobeH', 0.3, 10, 0.1, re);
    if (tk.form === 'gnarled') W.slider('Twist (turns/m)', tk, 'twist', -3, 3, 0.05, re);
    W.slider('Burls / lumps', tk, 'lumps', 0, 0.3, 0.005, re);
    W.slider('Hollow (cavity)', tk, 'hollow', 0, 1, 0.01, re);
    W.slider('Main limb thickness ×', tk, 'limb', 1, 4, 0.05, re);
    W.slider('Limbs start at (× trunk)', tk, 'limbFrac', 0, 0.6, 0.01, re);
    W.note('Thick trunks set the trunk radius instead of growing it: a profile up the trunk (flared foot, bottle swell, taper) × a cross-section shape (root buttresses or plank fins, twisting lobes, burls). Main limbs thicken toward the trunk. Raise <b>Bark tile (m)</b> on big trunks.');
  }
  W.slider('Bark tile (m)', treeP, 'barkTexWorld', 0.2, 4, 0.05, re);
  W.slider('Limb collars', treeP, 'collar', 0, 1.5, 0.01, re);
  W.slider('Dead branches (broken stubs)', treeP, 'deadwood', 0, 0.8, 0.01, re);
  W.slider('Surface roots', treeP, 'roots', 0, 14, 1, re);
  if ((treeP.roots ?? 0) > 0) W.slider('Root reach (m)', treeP, 'rootReach', 0.3, 8, 0.05, re);
  W.note('<b>Limb collars</b> swell each branch into its parent where they meet. <b>Dead branches</b> breaks a share of limbs off part-way: no leaves, paler grey wood, blunt ends. <b>Surface roots</b> run out along the ground, half sunk.');
  treeP.ivy ??= { on: false, height: 0.5, vines: 6, density: 22, leafSize: 0.16, hue: 118 };
  const Iv = B.section('Ivy on the trunk', !!treeP.ivy.on);
  Iv.check('Ivy climbs the trunk', treeP.ivy, 'on', () => { renderPanel(); re(); });
  if (treeP.ivy.on) { Iv.slider('Height (share of tree)', treeP.ivy, 'height', 0.05, 1, 0.01, re); Iv.slider('Vines', treeP.ivy, 'vines', 1, 16, 1, re); Iv.slider('Leaves per metre', treeP.ivy, 'density', 4, 60, 1, re); Iv.slider('Leaf size (m)', treeP.ivy, 'leafSize', 0.05, 0.4, 0.005, re); Iv.slider('Ivy hue', treeP.ivy, 'hue', 60, 160, 1, re); Iv.note('Vines walk over the trunk\'s own surface (they follow fins, lobes and hollows), drifting around it and branching; stems join the bark mesh, leaves export as the <code>ivy</code> part.'); }
  W.slider('Simplify°', treeP, 'simplify', 0, 20, 0.5, re);
  W.select('Bark', treeP, 'barkStyle', BARK_STYLES, re);
  W.slider('Bark hue', treeP, 'barkHue', 0, 60, 1, re);
  W.slider('Bark relief (parallax)', treeP, 'barkRelief', 0, 2.5, 0.05, () => setBarkRelief(treeP));
  W.check('Inside-out bark (stylized)', treeP, 'barkInside', re);
  const L = B.section('Leaf cards');
  L.check('Leaves', treeP, 'leaves', re);
  L.select('Leaf style', treeP, 'leafStyle', ['broadleaf', 'maple', 'willow', 'needle', 'fern', 'small', 'flowering', 'holly', 'berry', 'hydrangea', 'sage', 'palm'], () => { renderPanel(); re(); });
  treeP.branch ??= { on: false, leaves: 40, twigs: 5 };
  L.check('Leafy branch cards (one card = a whole branch)', treeP.branch, 'on', () => { renderPanel(); re(); });
  if (treeP.branch.on) { L.slider('Branch: leaves per card', treeP.branch, 'leaves', 12, 80, 1, re); L.slider('Branch: side twigs', treeP.branch, 'twigs', 2, 9, 1, re); L.check('Cards at branch tips only', treeP, 'cardsAtTips', re); L.slider('Cards point outward', treeP, 'cardOut', 0, 1, 0.01, re); L.note('Each card is a painted branch of 20–80 leaves on a 1024² atlas, so a crown needs a fraction of the cards. Raise Card size and lower Density to match.'); }
  treeP.sprig ??= { n: 0, shape: 'ovate', len: 0.3, spread: 50 };
  L.slider('Sprig: leaves per card (0 = one leaf)', treeP.sprig, 'n', 0, 18, 1, () => { renderPanel(); re(); });
  if (treeP.sprig.n > 0) { L.select('Sprig leaf shape', treeP.sprig, 'shape', ['ovate', 'elliptic', 'lance', 'round', 'bipinnate', 'needle'], re); L.slider('Sprig leaf length', treeP.sprig, 'len', 0.06, 0.45, 0.01, re); L.check('Opposite leaves', treeP.sprig, 'opposite', re); L.note('Sprig cards (Arbor): each card is a twig carrying many leaves, so far fewer cards read as a dense bush — lower Density when you raise this.'); }
  L.slider('Card size', treeP, 'leafSize', 0.05, 1.5, 0.01, re);
  L.slider('Fill between leaves', treeP, 'leafFill', 0, 1.5, 0.01, re);
  L.slider('Card width ratio', treeP, 'leafAspect', 0.2, 1.5, 0.01, re);
  L.slider('Density', treeP, 'leafDensity', 0, 1, 0.01, re);
  L.slider('Cards per twig node', treeP, 'leavesPerNode', 1, 4, 1, re);
  L.slider('Angle from twig°', treeP, 'leafAngle', 0, 90, 1, re);
  L.check('Hanging strands (willow)', treeP, 'leafHang', re);
  L.slider('Colour variation', treeP, 'leafTintVar', 0, 1, 0.01, re);
  if (['flowering', 'holly', 'berry', 'hydrangea'].includes(treeP.leafStyle)) { L.slider('Flower share', treeP, 'flowerRatio', 0, 0.8, 0.01, re); L.slider('Flower hue', treeP, 'flowerHue', 0, 360, 1, re); }
  L.slider('Max twig radius', treeP, 'leafMaxRadius', 0.003, 0.08, 0.001, re);
  L.check('Crossed cards (X)', treeP, 'crossedCards', re);
  L.slider('Normal → sphere', treeP, 'normalBlend', 0, 1, 0.01, re);
  L.slider('Droop', treeP, 'leafDroop', -0.5, 1, 0.01, re);
  L.slider('Leaf hue', treeP, 'leafHue', 0, 360, 1, re);
  }
  if (treeP.mode !== 'succ' && treeP.mode !== 'wall') {
  const Pf = B.section('Canopy look');
  Pf.select('Look', treeP, 'canopy', [['cards', 'Normal (leaf cards)'], ['clumps', 'Clumped (leafy shells, fast)'], ['anime', 'Anime (painted clumps)'], ['puff', 'Cartoon (puffed canopy)']], () => { treeP.canopyByUser = true; renderPanel(); re(); });
  if (treeP.canopy === 'clumps' || treeP.canopy === 'anime') {
    Pf.slider('Clump size (m, 0 = auto)', treeP, 'clumpSize', 0, 6, 0.05, re);
    Pf.slider('Fringe cards ×', treeP, 'clumpFringe', 0, 2.5, 0.05, re);
    Pf.slider('Clump lumpiness', treeP, 'clumpLump', 0, 0.45, 0.01, re);
    Pf.slider('Clump height ×', treeP, 'clumpSquash', 0.3, 1.4, 0.01, re);
    if (treeP.canopy === 'anime') { Pf.slider('Shadow hue shift°', treeP, 'animeShadow', 0, 90, 1, re); Pf.slider('Light hue shift°', treeP, 'animeLight', -20, 60, 1, re); Pf.slider('Saturation', treeP, 'animeSat', 0.1, 1, 0.01, re); Pf.slider('Brightness', treeP, 'animeLift', 0.5, 2.6, 0.01, re); }
    Pf.note(treeP.canopy === 'anime' ? '<b>Anime</b>: the leaves are grouped into clumps; each is a soft shell fringed with leaf-cluster cards. Its colour is painted into <code>COLOR_0</code> — cool shadow, leaf mid-tone, warm light, pale rim — and the normals blend each clump with the whole crown, so it reads as a few big painted masses in any engine (lit, unlit or toon).' : '<b>Clumped</b>: leaf-textured shells fringed with the tree\'s own leaf cards. A full crown at a fraction of the cards (about 2k triangles for an oak instead of 10k); LOD1 halves the fringe, LOD2 drops it.');
  } else {
    Pf.check('Puffed canopy for LOD2 (far)', treeP, 'puffLod', re);
    Pf.slider('Puff triangles', treeP, 'puffTris', 80, 2000, 10, re);
    Pf.slider('Puff size', treeP, 'puffSize', 0.4, 2.5, 0.05, re);
    Pf.slider('Lumpiness', treeP, 'puffLump', 0, 0.6, 0.01, re);
    Pf.note('<b>Normal</b> = leaf cards. <b>Cartoon</b> = the leaf positions inflated into one soft low-poly canopy (voxel field → Surface Nets → smoothing → QEM to the triangle budget). The LOD2 option uses that puffed canopy only for the far LOD of a normal plant, where it replaces thousands of cards with a few hundred triangles.');
  }
  }
  const Sh = B.section('Shading & LOD');
  Sh.select('Season', treeP, 'season', [['spring', 'Spring (blossom)'], ['summer', 'Summer'], ['autumn', 'Autumn'], ['winter', 'Winter (bare + snow)']], re);
  Sh.slider('Baked AO', treeP, 'ao', 0, 1, 0.01, re);
  Sh.slider('Leaf translucency', treeP, 'leafTrans', 0, 1.5, 0.01, () => { windU.uTrans.value = treeP.leafTrans; });
  Sh.slider('Crown self-shade', treeP, 'crownShade', 0, 2.5, 0.05, () => { windU.uCrownK.value = crownK * treeP.crownShade; });
  treeP.grove ??= { on: false, count: 9, variants: 4, spacing: 0.9, sizeVar: 0.2 };
  const Gv = B.section('Grove preview (many of this tree)', !!treeP.grove.on);
  Gv.check('Show a grove of this preset', treeP.grove, 'on', () => { state.autoFrameKind = null; renderPanel(); re(); });
  if (treeP.grove.on) { Gv.slider('Trees', treeP.grove, 'count', 2, 36, 1, re); Gv.slider('Different seeds', treeP.grove, 'variants', 1, 8, 1, re); Gv.slider('Spacing (× crown width)', treeP.grove, 'spacing', 0.4, 2, 0.01, re); Gv.slider('Size variation', treeP.grove, 'sizeVar', 0, 0.5, 0.01, re); Gv.note('Grows a few seeds of this preset and plants them on a jittered grid with random turns and sizes, to judge how the species reads as a stand. Preview only: export, LODs and stats stay the single tree in the middle.'); }
  Sh.check('Impostor as last LOD', treeP, 'impostor', () => { renderPanel(); re(); });
  if (treeP.impostor) Sh.select('Impostor type', treeP, 'impostorType', [['cards', '4 crossed cards (any engine)'], ['octa', 'Octahedral (64 views, needs its shader)']], re);
  Sh.note('AO + per-card tint are baked into <code>COLOR_0</code>, so the tree keeps its depth in any engine or viewer. The impostor renders the full tree from 4 angles into a 2048×512 atlas — press <b>LODs</b> in the viewport to see the chain.');
  windSection(B);
  regenIfStale(folKind(), re);
}

const TREE_NAMES = Object.keys(TREE_PRESETS).filter((n) => !BUSH_PRESETS.includes(n));
export const treesTab = { panel: (B) => { treeP = FOL.trees; panelFoliage(B); }, presets: () => TREE_NAMES, build: (name) => buildFoliage(folParams('trees', name), 'tree') };
export const bushesTab = { panel: (B) => { treeP = FOL.bushes; panelFoliage(B); }, presets: () => BUSH_PRESETS, build: (name) => buildFoliage(folParams('bushes', name), 'bush') };
