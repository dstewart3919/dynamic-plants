// Flowers tab: fractal stems + procedural heads, K variant meshes scattered as instances.
import { grownParams } from '../../core/growth.js';
import * as THREE from 'three';
import { busy, debounce, slug } from '../dom.js';
import { windify, setWindHeight, setLook, glowify, tipGlow } from '../shading.js';
import { setAsset } from '../view.js';
import { perVariant } from '../geometry.js';
import { tuftCardsLod } from '../bake.js';
import { renderPanel, windSection, speciesHeader, regenIfStale, animeSection, animeOpts } from '../panels.js';
import { flowerMaterial } from '../flowermat.js';
import { paintAnime } from '../../core/anime.js';
import { FLOWER_PRESETS, makeVariants, buildFlower, scatter } from '../../core/flower.js';

const flowerP = { species: 'Daisy', ...structuredClone(FLOWER_PRESETS.Daisy) };
const flowerMat = windify(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.72 }), 0.4, false, true);
flowerMat.name = 'flower';
glowify(flowerMat, { value: 1 }); // v20 glowing blooms (geom.extra.glow, exported as _GLOW)
// panel params -> asset (sets the global look)
function buildFlowers(src) {
  setLook();
  const P = structuredClone(grownParams('flowers', src)), K = Math.max(1, Math.round(P.variants));
  const V = makeVariants(P, K), inst = scatter(P, K);
  const per = perVariant(inst, V.length);
  const paint = (g) => (P.anime ? paintAnime(g, animeOpts(P)) : g);
  const mat = P.anime ? flowerMat : flowerMaterial(P);
  const parts = (lod) => V.map((v, k) => ({ name: `v${k}`, geom: tipGlow(paint(buildFlower(P, v, lod)), P.glow ?? 0, P.glowFrom ?? 0.6), materials: mat, role: 'flower', uvMode: 'none', instances: per[k], variant: { ...v, height: +v.height.toFixed(3), openness: +v.openness.toFixed(3), bulb: +v.bulb.toFixed(4) } }));
  const lod0 = parts(0);
  const maxH = Math.max(...lod0.map((p) => p.geom.height)) * (P.scaleMax ?? 1.15);
  setWindHeight(mat, maxH / (P.scaleMax ?? 1.15));
  return {
    name: slug(P.species), kind: 'flower', lods: [lod0], flowers: { instances: inst, variants: V },
    bounds: { min: [-P.patchRadius - 0.1, 0, -P.patchRadius - 0.1], max: [P.patchRadius + 0.1, maxH, P.patchRadius + 0.1] },
    info: { generator: 'flower: fractal stems + procedural heads', species: P.species, params: P },
    makeLod: (i) => (i >= 3 ? tuftCardsLod(parts(2), lod0) : parts(i)),
    minLodTris: 0,
    optLog: `${inst.length} instances of ${K} variants — 1 material, 1 instanced draw per variant`,
  };
}
const regenFlowers = debounce(() => busy('Growing flowers…', () => setAsset(buildFlowers(flowerP))), 160);

function panelFlowers(B) {
  const re = () => regenFlowers();
  speciesHeader(B, flowerP, FLOWER_PRESETS, re);
  if (flowerP.stamens || flowerP.pistil) { const St = B.section('Stamens & pistil', false); St.slider('Stamens', flowerP, 'stamens', 0, 60, 1, re); St.slider('Stamen length (m)', flowerP, 'stamenLen', 0.001, 0.1, 0.0005, re); St.slider('Stamen spread°', flowerP, 'stamenSpread', 0, 90, 1, re); St.slider('Anther size (m)', flowerP, 'antherSize', 0.0003, 0.006, 0.0001, re); if (flowerP.pistil) St.slider('Pistil length (m)', flowerP, 'pistilLen', 0.005, 0.12, 0.001, re); }
  const V = B.section('Variation & instancing');
  V.slider('Variants (meshes)', flowerP, 'variants', 1, 12, 1, re);
  V.slider('Open min', flowerP, 'openMin', 0, 1, 0.01, re);
  V.slider('Open max', flowerP, 'openMax', 0, 1, 0.01, re);
  V.slider('Bulb size min', flowerP, 'bulbMin', 0.0005, 0.12, 0.0005, re);
  V.slider('Bulb size max', flowerP, 'bulbMax', 0.0005, 0.12, 0.0005, re);
  V.slider('Petal count ±', flowerP, 'petalJitter', 0, 8, 1, re);
  V.slider('Hue jitter°', flowerP, 'hueJitter', 0, 60, 1, re);
  V.slider('Height min (m)', flowerP, 'heightMin', 0.05, 2.5, 0.01, re);
  V.slider('Height max (m)', flowerP, 'heightMax', 0.05, 2.5, 0.01, re);
  V.slider('Instances', flowerP, 'count', 1, 400, 1, re);
  V.slider('Patch radius (m)', flowerP, 'patchRadius', 0.05, 5, 0.05, re);
  V.slider('Clumping', flowerP, 'clump', 0, 1, 0.01, re);
  V.slider('Scale min', flowerP, 'scaleMin', 0.3, 1.5, 0.01, re);
  V.slider('Scale max', flowerP, 'scaleMax', 0.3, 2, 0.01, re);
  V.slider('Instance tint jitter', flowerP, 'tintJitter', 0, 0.5, 0.01, re);
  V.note('Openness is spread evenly across the variants (bud → full bloom); bulb size, height, petal count and hue are random per variant. Instances only add yaw, scale and a colour tint — no per-instance geometry, so every variant is one instanced draw call.');
  const S = B.section('Stems (fractal)');
  S.slider('Stems from base', flowerP, 'stems', 1, 15, 1, re);
  if (flowerP.stems > 1) S.slider('Stem spread°', flowerP, 'stemSpread', 0, 60, 1, re);
  S.slider('Segments', flowerP, 'stemSegs', 3, 16, 1, re);
  S.slider('Stem radius', flowerP, 'stemRadius', 0.0005, 0.02, 0.0005, re);
  S.slider('Bend', flowerP, 'bend', 0, 2, 0.01, re);
  S.slider('Nod (head droop)', flowerP, 'nod', 0, 1, 0.01, re);
  S.slider('Branch depth', flowerP, 'branchDepth', 0, 2, 1, re);
  if (flowerP.branchDepth > 0) { S.slider('Branches per level', flowerP, 'branches', 1, 4, 1, re); S.slider('Branch angle°', flowerP, 'branchAngle', 5, 80, 1, re); S.slider('Branch length', flowerP, 'branchLen', 0.2, 1, 0.01, re); S.slider('Side-head scale', flowerP, 'branchHeadScale', 0.3, 1, 0.01, re); }
  const L = B.section('Leaves');
  L.select('Arrangement', flowerP, 'leafArr', ['basal', 'alternate', 'opposite', 'whorl'], re);
  L.slider('Count', flowerP, 'leafCount', 0, 16, 1, re);
  L.slider('Length (m)', flowerP, 'leafLen', 0.005, 0.4, 0.001, re);
  L.slider('Half-width (m)', flowerP, 'leafWid', 0.001, 0.15, 0.001, re);
  L.slider('Angle from stem°', flowerP, 'leafAngle', 5, 90, 1, re);
  L.slider('Droop', flowerP, 'leafDroop', 0, 2, 0.01, re);
  L.slider('Midrib fold', flowerP, 'leafFold', 0, 1, 0.01, re);
  L.slider('Leaf hue', flowerP.leafColor, 'h', 40, 160, 1, re);
  const H = B.section('Flower head');
  H.select('Arrangement', flowerP, 'arrangement', [['single', 'Single head'], ['raceme', 'Raceme (nodding bells)'], ['spike', 'Spike (lavender)'], ['umbel', 'Umbel (globe)']], () => { renderPanel(); re(); });
  if (flowerP.arrangement !== 'single') H.slider('Florets', flowerP, 'florets', 2, 120, 1, re);
  H.slider('Petals', flowerP, 'petals', 1, 40, 1, re);
  H.slider('Petal layers', flowerP, 'layers', 1, 6, 1, re);
  H.slider('Petal length (m)', flowerP, 'petalLen', 0.002, 0.15, 0.001, re);
  H.slider('Petal width (m)', flowerP, 'petalWid', 0.001, 0.08, 0.0005, re);
  H.select('Petal shape', flowerP, 'petalProfile', ['round', 'strap', 'pointed'], re);
  H.slider('Cup', flowerP, 'cup', -0.5, 1.5, 0.01, re);
  H.slider('Curl', flowerP, 'curl', -1, 2.5, 0.01, re);
  H.slider('Closed angle°', flowerP, 'closedAngle', 0, 60, 1, re);
  H.slider('Open angle°', flowerP, 'openAngle', 10, 130, 1, re);
  H.select('Bulb shape', flowerP, 'bulbShape', ['disc', 'dome', 'sphere', 'cone', 'ovoid'], re);
  H.slider('Sepals', flowerP, 'sepals', 0, 16, 1, re);
  H.slider('Petal hue', flowerP.petalColor, 'h', 0, 360, 1, re);
  flowerP.glow ??= 0; flowerP.glowFrom ??= 0.6;
  H.slider('Glow (bioluminescent blooms)', flowerP, 'glow', 0, 3, 0.05, re); if (flowerP.glow > 0) H.slider('Glow starts at (height share)', flowerP, 'glowFrom', 0, 0.95, 0.01, re);
  H.slider('Petal saturation', flowerP.petalColor, 's', 0, 1, 0.01, re);
  H.slider('Petal lightness', flowerP.petalColor, 'l', 0.05, 0.98, 0.01, re);
  H.slider('Petal base hue', flowerP.petalBase, 'h', 0, 360, 1, re);
  H.slider('Centre hue', flowerP.centerColor, 'h', 0, 360, 1, re);
  H.slider('Centre lightness', flowerP.centerColor, 'l', 0.05, 0.9, 0.01, re);
  flowerP.skin ??= {}; const K = flowerP.skin, T = B.section('Petal and leaf textures', false), def = { veins: 6, vein: 0.5, crinkle: 0.35, groove: 0, rough: 0.58, edge: 0, blotch: 0, spots: 0, flame: 0, streak: 0, rays: 0, florets: 0 }; for (const [k, v] of Object.entries(def)) K[k] ??= v;
  for (const [k, label, a, b, st] of [['veins', 'Veins', 2, 14, 1], ['vein', 'Vein strength', 0, 1, 0.05], ['crinkle', 'Creases', 0, 1, 0.05], ['groove', 'Grooves', 0, 1, 0.05], ['rough', 'Roughness', 0.15, 0.95, 0.01], ['edge', 'Deeper rim', 0, 1, 0.05], ['blotch', 'Dark foot', 0, 1, 0.05], ['spots', 'Spots', 0, 1, 0.05], ['flame', 'Flame', 0, 1, 0.05], ['streak', 'Stripes', 0, 1, 0.05], ['rays', 'Rays (pansy)', 0, 1, 0.05], ['florets', 'Florets in the middle', 0, 800, 10]]) T.slider(label, K, k, a, b, st, re);
  T.note('One 1024 px set per species: colour, normal, shade, roughness and light-through. They tint and shape the colours set above, and travel in the export.');
  animeSection(B, flowerP, re);
  windSection(B);
  regenIfStale('flower', re);
}

export const flowersTab = { keep: { live: () => flowerP, name: (p) => p.species, base: (n) => FLOWER_PRESETS[n] && { species: n, ...structuredClone(FLOWER_PRESETS[n]) } }, panel: panelFlowers, regen: regenFlowers, stage: (g) => buildFlowers({ ...flowerP, growth: g }), presets: () => Object.keys(FLOWER_PRESETS), build: (name, over = {}) => buildFlowers({ species: name, ...structuredClone(FLOWER_PRESETS[name]), ...over }) };
