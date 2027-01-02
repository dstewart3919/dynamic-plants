// Grass tab: Bezier blades in Voronoi clumps (+ seed heads), K variants scattered as instances; optional meadow mix.
import { grownParams } from '../../core/growth.js';
import * as THREE from 'three';
import { busy, debounce, slug } from '../dom.js';
import { windU, windify, setWindHeight, setLook, texFrom, parallaxify } from '../shading.js';
import { setAsset } from '../view.js';
import { perVariant } from '../geometry.js';
import { tuftCardsLod } from '../bake.js';
import { renderPanel, windSection, speciesHeader, regenIfStale, animeSection, animeOpts } from '../panels.js';
import { paintAnime } from '../../core/anime.js';
import { GRASS_PRESETS, makeGrassVariants, buildGrass, scatterGrass } from '../../core/grass.js';
import { flowerMaterial } from '../flowermat.js';
import { FLOWER_PRESETS, makeVariants, buildFlower, scatter } from '../../core/flower.js';
import { groundMaps, hslRgb, GROUND_STYLES, GROUND_DEPTH } from '../../textures.js';

// panel-only ground settings: not in the presets, kept across species switches
const GROUND_UI = { ground: true, groundStyle: 'auto', groundCover: 0.85, groundTile: 1, groundRelief: 1, groundAO: 0.5, groundThatch: 0, groundLeaves: 0, groundStones: 0, groundWeeds: 0 };
const grassP = { species: 'Meadow grass', ...GROUND_UI, ...structuredClone(GRASS_PRESETS['Meadow grass']) };
const grassMat = windify(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 }), 0.5, false, true);
grassMat.name = 'grass';
const mixMat = windify(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.72 }), 0.4, false, true);
mixMat.name = 'meadow_flowers';
// ---------- ground plane ----------
// A textured ground under the patch (soil + painted blades in the species' colours) with parallax relief, so the
// patch reads as full turf instead of blades on a grid. Material cached by everything the texture depends on.
const ground = { key: null, mat: null };
// parallax depth: core/texgen GROUND_DEPTH per style (fraction of the tile: 1 m tile → ~5 cm) × groundRelief
const groundDepth = (P) => (GROUND_DEPTH[P.groundStyle] ?? 0.05) * (P.groundRelief ?? 1);
const setGroundRelief = () => { if (ground.mat) ground.mat.userData.pom.uPomScale.value = groundDepth(grassP); };
function groundMaterial(P) {
  // Parallax Texture Generator ground recipe: three-tone soil + Voronoi grass tufts in this species' colours
  const o = { style: P.groundStyle || 'auto', cg: hslRgb(P.baseColor), ct: hslRgb(P.tipColor), dry: hslRgb(P.dryColor || { h: 42, s: 0.45, l: 0.62 }), dryFrac: P.dryTips ?? 0.2, cover: P.groundCover ?? 0.85, short: (P.heightMax ?? 0.5) < 0.2, seed: P.seed,
    thatch: P.groundThatch ?? 0, leaves: P.groundLeaves ?? 0, stones: P.groundStones ?? 0, weeds: P.groundWeeds ?? 0 };
  const key = JSON.stringify(o);
  if (ground.key !== key) {
    ground.mat?.map.dispose(); ground.mat?.normalMap.dispose(); ground.mat?.userData.pom.uPomHeight.value.dispose(); ground.mat?.dispose();
    const gm = groundMaps(o), rep = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
    const mat = new THREE.MeshStandardMaterial({ map: rep(texFrom(gm.albedo, true)), normalMap: rep(new THREE.CanvasTexture(gm.normal)), roughness: o.style === 'mud' ? 0.7 : 0.95, vertexColors: true });
    mat.name = 'ground';
    parallaxify(mat, rep(new THREE.CanvasTexture(gm.height)), { scale: groundDepth(P) });
    mat.userData.pom.maps = gm;
    Object.assign(ground, { key, mat });
  }
  ground.mat.userData.pom.uPomScale.value = groundDepth(P);
  if (ground.mat.transparent !== !P.tileable) { ground.mat.transparent = !P.tileable; ground.mat.needsUpdate = true; } // round patches fade out at the edge
  return ground.mat;
}
// 32×32 grid. UVs in metres / tile (for tileable patches the tile is fitted so the square repeats seamlessly).
// COLOR_0.rgb = contact shadow from the clump/flower footprints, COLOR_0.a = soft, wavy round edge (round patches, alpha-blended).
function groundGeom(P, all) {
  const R = P.patchRadius, tileable = !!P.tileable, ext = tileable ? R : R * 1.2, N = 32;
  const tileM = tileable ? (2 * R) / Math.max(1, Math.round((2 * R) / (P.groundTile || 1))) : (P.groundTile || 1);
  const n = (N + 1) * (N + 1), pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 4);
  const ph = (P.seed % 97) * 0.37, ao = P.groundAO ?? 0.5;
  for (let j = 0, v = 0; j <= N; j++) for (let i = 0; i <= N; i++, v++) {
    const x = -ext + (2 * ext * i) / N, z = -ext + (2 * ext * j) / N;
    pos.set([x, 0, z], v * 3); nrm.set([0, 1, 0], v * 3); uv.set([x / tileM, -z / tileM], v * 2);
    let dens = 0;
    for (const it of all) {
      let dx = x - it.x, dz = z - it.z;
      if (tileable) { dx -= 2 * R * Math.round(dx / (2 * R)); dz -= 2 * R * Math.round(dz / (2 * R)); }
      const sg = (P.clumpRadius ?? 0.05) * (it.scale ?? 1) * 1.6 + 0.025;
      dens += Math.exp(-(dx * dx + dz * dz) / (2 * sg * sg));
    }
    const sh = 1 - ao * 0.55 * Math.min(1, dens);
    let a = 1;
    if (!tileable) { const r = Math.hypot(x, z), t = Math.atan2(z, x), edge = R * (1.04 + 0.06 * Math.sin(5 * t + ph) + 0.035 * Math.sin(11 * t + 2 * ph)); a = Math.min(1, Math.max(0, (edge - r) / (0.25 * R))); a = a * a * (3 - 2 * a); }
    col.set([sh, sh, sh, a], v * 4);
  }
  const idx = new Uint32Array(N * N * 6);
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.set([a, c, b, b, c, d], k); k += 6; }
  return { position: pos, normal: nrm, uv, color: col, colorSize: 4, index: idx, height: 0, tileM };
}

// panel params -> asset (sets the global look)
function buildGrassPatch(src) {
  setLook({ trans: src.translucency ?? 0.6, dew: src.dew ?? 0, sheen: src.sheen ?? 0 });
  const P = structuredClone(grownParams('grass', src)), K = Math.max(1, Math.round(P.variants));
  const V = makeGrassVariants(P, K), inst = scatterGrass(P, K);
  const per = perVariant(inst, V.length);
  let FP = null, FV = [], finst = [], fper = [];
  if (P.mixSpecies && P.mixSpecies !== 'none' && P.mixCount > 0) {
    FP = { ...structuredClone(grownParams('flowers', { ...FLOWER_PRESETS[P.mixSpecies], growth: P.growth })), count: P.mixCount, patchRadius: P.patchRadius * 0.92, seed: P.seed + 77, variants: 3, clump: 0.55 };
    FV = makeVariants(FP, 3); finst = scatter(FP, 3);
    fper = perVariant(finst, FV.length);
  }
  const fMat = FP && !P.anime ? flowerMaterial(FP) : mixMat;
  const paint = (g) => (P.anime ? paintAnime(g, animeOpts(P)) : g);
  const parts = (lod) => [
    ...V.map((v, k) => ({ name: `grass_v${k}`, geom: paint(buildGrass(P, v, lod)), materials: grassMat, role: 'flower', uvMode: 'none', instances: per[k], variant: { kind: 'grass', ...v, height: +v.height.toFixed(3) } })),
    ...FV.map((v, k) => ({ name: `flower_v${k}`, geom: paint(buildFlower(FP, v, lod)), materials: fMat, role: 'flower', uvMode: 'none', instances: fper[k], variant: { kind: 'flower', species: P.mixSpecies, ...v, height: +v.height.toFixed(3), openness: +v.openness.toFixed(3) } })),
  ];
  const lod0 = parts(0);
  const gH = Math.max(...lod0.filter((p) => p.variant.kind === 'grass').map((p) => p.geom.height));
  setWindHeight(grassMat, gH);
  if (FV.length) setWindHeight(fMat, Math.max(...lod0.filter((p) => p.variant.kind === 'flower').map((p) => p.geom.height)));
  const all = [...inst, ...finst.map((it) => ({ ...it, variant: it.variant + K }))];
  const maxH = Math.max(...lod0.map((p) => p.geom.height)) * (P.scaleMax ?? 1.2);
  const R = P.patchRadius, tile = P.tileable ? { size: [2 * R, 2 * R], note: 'instances wrap on this square; place copies on a 2R grid for seamless coverage' } : null;
  const gg = P.ground ? groundGeom(P, all) : null;
  return {
    name: slug(P.species), kind: 'grass', lods: [lod0], flowers: { instances: all, variants: [...V, ...FV] }, tile,
    ground: gg ? { name: 'ground', geom: gg, materials: groundMaterial(P), role: 'ground', uvMode: 'none', tileM: gg.tileM, style: P.groundStyle || 'auto' } : null,
    bounds: { min: [-R - 0.1, 0, -R - 0.1], max: [R + 0.1, maxH, R + 0.1] },
    info: { generator: 'Bezier grass blades + Voronoi clumps + seed heads', species: P.species, meadowMix: FV.length ? P.mixSpecies : null, tileable: !!tile, params: P },
    // LOD3 = crossed tuft cards (2 views baked per variant, like sward's tufts / GPU Gems grass objects)
    makeLod: (i) => (i >= 3 ? tuftCardsLod(parts(2), lod0) : parts(i)),
    minLodTris: 0,
    optLog: `${inst.length} grass clumps (${K} variants)${FV.length ? ` + ${finst.length} ${P.mixSpecies.toLowerCase()} (3 variants)` : ''}${tile ? ' · tileable ' + (2 * R).toFixed(1) + ' m square' : ''} — 1 instanced draw per variant; LOD1/2 keep half/third of the blades, widened (Tsushima rule); LOD3 = tuft cards`,
  };
}
const regenGrass = debounce(() => busy('Growing grass…', () => setAsset(buildGrassPatch(grassP))), 160);

function panelGrass(B) {
  const re = () => regenGrass();
  speciesHeader(B, grassP, GRASS_PRESETS, re, { keep: Object.keys(GROUND_UI) });
  const C1 = B.section('Blades (Bezier)');
  C1.slider('Blades per clump', grassP, 'blades', 1, 120, 1, re);
  C1.slider('Clump radius (m)', grassP, 'clumpRadius', 0.005, 0.4, 0.005, re);
  C1.slider('Height min (m)', grassP, 'heightMin', 0.02, 2.5, 0.01, re);
  C1.slider('Height max (m)', grassP, 'heightMax', 0.02, 2.5, 0.01, re);
  C1.slider('Blade width (m)', grassP, 'width', 0.001, 0.05, 0.0005, re);
  C1.slider('Segments', grassP, 'bladeSegs', 2, 10, 1, re);
  C1.slider('Taper', grassP, 'taper', 0.5, 4, 0.05, re);
  C1.slider('Twist', grassP, 'twist', 0, 3, 0.05, re);
  C1.slider('Spread°', grassP, 'spread', 0, 70, 1, re);
  C1.slider('Bend', grassP, 'bend', 0, 1.6, 0.01, re);
  C1.slider('Gravity sag', grassP, 'sag', 0, 2, 0.05, re);
  C1.slider('Lean (shared per clump)', grassP, 'lean', 0, 1, 0.01, re);
  C1.slider('V-fold / midrib', grassP, 'fold', 0, 1.2, 0.01, re);
  C1.slider('Rounded normals', grassP, 'roundNormals', 0, 1.2, 0.01, re);
  C1.slider('Normals → up', grassP, 'normalUp', 0, 1, 0.01, re);
  C1.note('Each blade is a cubic Bezier: tilt at the root, bend toward the tip, and gravity sag ∝ bend²; arc length is kept, so bending never stretches a blade. <b>V-fold</b> adds a midrib vertex (a creased, two-plane blade that reads well edge-on); <b>rounded normals</b> shade the flat strip like a curved leaf.');
  const H = B.section('Seed heads');
  H.select('Head type', grassP, 'headType', [['none', 'None'], ['seed', 'Seed tufts'], ['wheat', 'Wheat ears'], ['cattail', 'Cattails'], ['plume', 'Plumes (pampas)']], () => { renderPanel(); re(); });
  if (grassP.headType !== 'none') { H.slider('Stalk share', grassP, 'headRatio', 0, 1, 0.01, re); H.slider('Stalk height ×', grassP, 'stalkHeight', 0.6, 3, 0.01, re); H.slider('Head length (m)', grassP, 'headLen', 0.01, 0.8, 0.005, re); H.slider('Head weight (droop)', grassP, 'headWeight', 0, 1.5, 0.01, re); if (grassP.headType === 'wheat') H.check('Awns', grassP, 'awns', re); }
  const Co = B.section('Colour & look');
  Co.slider('Base hue', grassP.baseColor, 'h', 20, 200, 1, re); Co.slider('Base lightness', grassP.baseColor, 'l', 0.05, 0.6, 0.01, re);
  Co.slider('Tip hue', grassP.tipColor, 'h', 20, 200, 1, re); Co.slider('Tip lightness', grassP.tipColor, 'l', 0.1, 0.8, 0.01, re);
  Co.slider('Dry tips', grassP, 'dryTips', 0, 1, 0.01, re);
  Co.slider('Root darkening (AO)', grassP, 'ao', 0, 1, 0.01, re);
  Co.slider('Height brightness', grassP, 'heightBright', 0, 0.8, 0.01, re); Co.slider('Dark blades (luma jitter)', grassP, 'lumaJitter', 0, 0.5, 0.01, re);
  if (grassP.headColor) Co.slider('Head hue', grassP.headColor, 'h', 0, 220, 1, re);
  Co.slider('Translucency (back-light)', grassP, 'translucency', 0, 1.5, 0.01, () => { windU.uTrans.value = grassP.translucency; });
  Co.slider('Dew sparkle', grassP, 'dew', 0, 1.5, 0.01, () => { windU.uDew.value = grassP.dew; });
  Co.slider('Gold sheen', grassP, 'sheen', 0, 1.5, 0.01, () => { windU.uSheen.value = grassP.sheen; });
  Co.note('Translucency and dew are shader effects (exported as <code>foliage_fragment.glsl</code>); AO, dry tips and the midrib are baked into vertex colours.');
  const V = B.section('Patch & Voronoi clumps');
  V.check('Tileable square patch', grassP, 'tileable', re);
  if (!grassP.tileable) { V.slider('Soft edge', grassP, 'edgeFade', 0, 1, 0.01, re); V.slider('Edge noise', grassP, 'edgeNoise', 0, 1.5, 0.01, re); }
  V.slider('Clump variants', grassP, 'variants', 1, 12, 1, re);
  V.slider('Clumps', grassP, 'count', 1, 2000, 1, re);
  V.slider(grassP.tileable ? 'Half-size (m)' : 'Patch radius (m)', grassP, 'patchRadius', 0.1, 6, 0.05, re);
  V.slider('Voronoi cell (m)', grassP, 'clumpCell', 0.1, 3, 0.05, re);
  V.slider('Pull to cell centre', grassP, 'clumpPull', 0, 0.9, 0.01, re);
  V.slider('Shared direction', grassP, 'clumpAlign', 0, 1, 0.01, re);
  V.slider('Height by cell', grassP, 'clumpHeight', 0, 1, 0.01, re);
  V.slider('Colour by cell', grassP, 'clumpTint', 0, 0.5, 0.01, re);
  V.slider('Same variant per cell', grassP, 'clumpVariant', 0, 1, 0.01, re);
  V.slider('Tussocks (fuller, greener clumps)', grassP, 'tussocks', 0, 0.8, 0.01, re);
  V.slider('Scale min', grassP, 'scaleMin', 0.3, 1.5, 0.01, re);
  V.slider('Scale max', grassP, 'scaleMax', 0.3, 2, 0.01, re);
  V.slider('Tint jitter', grassP, 'tintJitter', 0, 0.5, 0.01, re);
  V.slider('Hue jitter°', grassP, 'hueJitter', 0, 30, 1, re);
  V.note('Ghost of Tsushima-style clumping: clumps sit on a jittered grid (even coverage) and each Voronoi cell shares a lean direction, height and colour, pulling its members inward. <b>Tileable</b> wraps the grid and the cells so copies of the patch tile seamlessly.');
  const G = B.section('Ground plane');
  G.check('Textured ground under the patch', grassP, 'ground', () => { renderPanel(); re(); });
  if (grassP.ground) {
    G.select('Ground texture', grassP, 'groundStyle', GROUND_STYLES, re);
    G.slider('Grass coverage', grassP, 'groundCover', 0, 1.2, 0.05, re);
    G.slider('Texture tile (m)', grassP, 'groundTile', 0.25, 4, 0.05, re);
    G.slider('Parallax depth', grassP, 'groundRelief', 0, 2.5, 0.05, setGroundRelief);
    G.slider('Contact shadow', grassP, 'groundAO', 0, 1, 0.05, re);
    G.slider('Thatch (dead grass mat)', grassP, 'groundThatch', 0, 1, 0.05, re);
    G.slider('Fallen leaves', grassP, 'groundLeaves', 0, 1, 0.05, re);
    G.slider('Gravel & stones', grassP, 'groundStones', 0, 1, 0.05, re);
    G.slider('Weeds & creeping flowers', grassP, 'groundWeeds', 0, 1, 0.05, re);
    G.note('A tileable ground texture painted from this species\' colours (auto) or a fixed look (forest floor, cracked crust, sand, snow …), with ground cover after SmartCore: thatch, fallen leaves, bark, gravel, stones, weed rosettes, creepers with white flowers. Parallax relief and contact shadows under the clumps. Round patches fade out at a soft, wavy edge. Exports as <code>name_ground</code> plus albedo/normal/height PNGs for terrain layers.');
  }
  const Lo = B.section('LOD', false);
  Lo.slider('Widen kept blades', grassP, 'lodWiden', 0, 1.2, 0.01, re);
  Lo.note('LOD1/LOD2 keep ~½ / ~⅓ of the <i>same</i> blades (golden-ratio pick, so levels match) and widen them to hold coverage (half the blades at twice the width, as in Ghost of Tsushima); LOD2 blades are single straight triangles. LOD3 = two crossed <b>tuft cards</b> per variant, baked from the full clump, when that saves triangles.');
  const M = B.section('Meadow mix');
  M.select('Flower species', grassP, 'mixSpecies', ['none', ...Object.keys(FLOWER_PRESETS)], () => { renderPanel(); re(); });
  if (grassP.mixSpecies !== 'none') M.slider('Flowers', grassP, 'mixCount', 0, 300, 1, re);
  M.note('Mixes a flower species from the Flowers tab into the patch (3 variants). Everything stays instanced and exports to one <code>instances.json</code>.');
  animeSection(B, grassP, re);
  windSection(B);
  regenIfStale('grass', re);
}

export const grassTab = { keep: { live: () => grassP, name: (p) => p.species, base: (n) => GRASS_PRESETS[n] && { species: n, ...GROUND_UI, ...structuredClone(GRASS_PRESETS[n]) } }, panel: panelGrass, regen: regenGrass, stage: (g) => buildGrassPatch({ ...grassP, growth: g }), presets: () => Object.keys(GRASS_PRESETS), build: (name) => buildGrassPatch({ species: name, ...GROUND_UI, ...structuredClone(GRASS_PRESETS[name]) }) };
