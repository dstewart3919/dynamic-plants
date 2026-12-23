// Underwater tab: kelp, seagrass, algae, aquarium plants, lilies, anemones, sea fans (sway with the wind = current)
// and rigid corals/sponges (_WIND = 0). Same instancing path as flowers/grass.
import { grownParams } from '../../core/growth.js';
import * as THREE from 'three';
import { busy, debounce, toast, slug } from '../dom.js';
import { windify, setWindHeight, setLook, windState, applyWind, glowify, tipGlow } from '../shading.js';
import { setAsset } from '../view.js';
import { perVariant } from '../geometry.js';
import { tuftCardsLod } from '../bake.js';
import { renderPanel, windSection, speciesHeader, regenIfStale, animeSection, animeOpts } from '../panels.js';
import { paintAnime } from '../../core/anime.js';
import { oceanOpt, setOcean } from '../ocean.js';
import { AQUATIC_PRESETS, makeAquaticVariants, buildAquatic } from '../../core/aquatic.js';
import { scatter } from '../../core/flower.js';

const aquaP = { species: 'Giant kelp', ...structuredClone(AQUATIC_PRESETS['Giant kelp']) };
const aquaMat = windify(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.6 }), 1, false, true);
aquaMat.name = 'underwater';
glowify(aquaMat, { value: 1 }); // v20 bioluminescence (geom.extra.glow, exported as _GLOW)
// panel params -> asset (sets the global look)
function buildUnderwater(src) {
  setLook({ trans: 0.8 });
  const P = structuredClone(grownParams('underwater', src)), K = Math.max(1, Math.round(P.variants));
  const V = makeAquaticVariants(P, K), inst = scatter(P, K);
  const per = perVariant(inst, V.length);
  const paint = (g) => (P.anime ? paintAnime(g, animeOpts(P)) : g);
  const parts = (lod) => V.map((v, k) => ({ name: `v${k}`, geom: tipGlow(paint(buildAquatic(P, v, lod)), P.glow ?? 0, P.glowFrom ?? 0.5), materials: aquaMat, role: 'flower', uvMode: 'none', instances: per[k], variant: { kind: P.kind, ...v, height: +v.height.toFixed(3) } }));
  const lod0 = parts(0), H = Math.max(...lod0.map((p) => p.geom.height));
  setWindHeight(aquaMat, H);
  return {
    name: slug(P.species), kind: 'underwater', lods: [lod0], flowers: { instances: inst, variants: V },
    bounds: { min: [-P.patchRadius - 0.2, 0, -P.patchRadius - 0.2], max: [P.patchRadius + 0.2, H * (P.scaleMax ?? 1.2), P.patchRadius + 0.2] },
    info: { generator: `underwater (${P.kind})`, species: P.species, params: P },
    makeLod: (i) => (i >= 3 ? tuftCardsLod(parts(2), lod0) : parts(i)), minLodTris: 0,
    optLog: `${inst.length} instances (${K} variants) — 1 instanced draw per variant; ${['staghorn', 'brain', 'tubeSponge'].includes(P.kind) ? 'rigid (no wind)' : 'sways with the wind panel (read it as current)'}`,
  };
}
const regenUnderwater = debounce(() => busy('Growing underwater plants…', () => setAsset(buildUnderwater(aquaP))), 160);
const AQ_SLIDERS = [['heightMin', 'Height min (m)', 0.02, 8, 0.01], ['heightMax', 'Height max (m)', 0.02, 8, 0.01], ['stipes', 'Stipes', 1, 8, 1], ['stems', 'Stems / branches', 1, 12, 1], ['blades', 'Blades / leaves / tentacles', 1, 80, 1],
  ['bladeLen', 'Blade length (m)', 0.05, 3, 0.01], ['bladeWidth', 'Blade width (m)', 0.001, 0.15, 0.0005], ['clumpRadius', 'Clump radius (m)', 0.005, 0.3, 0.005], ['spread', 'Spread°', 0, 80, 1],
  ['ruffle', 'Ruffle', 0, 1.2, 0.01], ['twist', 'Twist', 0, 5, 0.05], ['buoyancy', 'Buoyancy', -0.5, 2, 0.01], ['current', 'Current lean', 0, 1.5, 0.01], ['wave', 'Waviness', 0, 0.15, 0.002],
  ['bulbSize', 'Float bulb (m)', 0.01, 0.2, 0.002], ['whorls', 'Whorls', 3, 30, 1], ['needles', 'Needles per whorl', 3, 14, 1], ['needleLen', 'Needle length (m)', 0.005, 0.08, 0.001],
  ['padSize', 'Pad size (m)', 0.04, 0.5, 0.005], ['spreadRadius', 'Pad spread (m)', 0.05, 1.5, 0.01], ['flowerSize', 'Flower size (m)', 0.02, 0.25, 0.005],
  ['columnRadius', 'Column radius (m)', 0.01, 0.12, 0.001], ['tentacleRadius', 'Tentacle radius (m)', 0.001, 0.015, 0.0005], ['curl', 'Tentacle curl', -1, 1.5, 0.01],
  ['levels', 'Branch levels', 1, 6, 1], ['discSize', 'Disc size (m)', 0.003, 0.03, 0.0005], ['cup', 'Cup / funnel', 0, 1.5, 0.01], ['grape', 'Grape size (m)', 0.001, 0.01, 0.0002], ['floatSize', 'Float size (m)', 0.001, 0.01, 0.0002],
  ['plateRatio', 'Plate radius × height', 0.5, 3, 0.05], ['tiers', 'Tiers', 1, 3, 1], ['radials', 'Radial ridges', 8, 120, 1], ['bubbleSize', 'Bubble size', 0.08, 0.5, 0.01], ['puffSize', 'Polyp puff size', 0.05, 0.5, 0.01], ['polypRadius', 'Polyp radius (m)', 0.002, 0.02, 0.0005], ['flare', 'Flare', 0, 2.5, 0.01], ['ridges', 'Vertical ridges', 0, 0.2, 0.005], ['leafRound', 'Leaf roundness', 0.3, 1.5, 0.01], ['stemRadius', 'Stem / branch radius (m)', 0.001, 0.08, 0.0005], ['ridges', 'Ridge frequency', 4, 30, 0.5], ['grooveDepth', 'Groove depth', 0, 0.15, 0.002]];
function panelUnderwater(B) {
  const re = () => regenUnderwater();
  speciesHeader(B, aquaP, AQUATIC_PRESETS, re, { buttons: [['🌊 Water current', () => { Object.assign(windState, { v: 0.7, gust: 0.35, gustSize: 10, gustSpeed: 0.6, flutter: 0.15, flutterSpeed: 0.4, bend: 1.6 }); applyWind(); renderPanel(); toast('Wind set to a slow water current'); }]] });
  B.note(`${Object.keys(AQUATIC_PRESETS).length} species — seagrasses & algae, aquarium plants, floating plants, soft corals, stony corals and sponges.`);
  const S = B.section('Shape');
  for (const [k, label, mn, mx, st] of AQ_SLIDERS) if (aquaP[k] !== undefined) S.slider(label, aquaP, k, mn, mx, st, re);
  if (aquaP.bladders !== undefined) S.check('Gas bladders', aquaP, 'bladders', re);
  if (aquaP.flower !== undefined) S.check('Flower', aquaP, 'flower', re);
  const Co = B.section('Colour');
  aquaP.glow ??= 0; aquaP.glowFrom ??= 0.5;
  Co.slider('Bioluminescence', aquaP, 'glow', 0, 3, 0.05, re); if (aquaP.glow > 0) Co.slider('Glow starts at (height share)', aquaP, 'glowFrom', 0, 0.95, 0.01, re);
  Co.slider('Hue', aquaP.color, 'h', 0, 360, 1, re); Co.slider('Lightness', aquaP.color, 'l', 0.05, 0.9, 0.01, re);
  if (aquaP.tipColor) Co.slider('Tip / accent hue', aquaP.tipColor, 'h', 0, 360, 1, re);
  Co.slider('Hue jitter°', aquaP, 'hueJitter', 0, 60, 1, re);
  const V = B.section('Patch & instancing');
  V.slider('Variants (meshes)', aquaP, 'variants', 1, 10, 1, re); V.slider('Count', aquaP, 'count', 1, 400, 1, re);
  V.slider('Patch radius (m)', aquaP, 'patchRadius', 0.2, 6, 0.05, re); V.slider('Clustering', aquaP, 'clump', 0, 1, 0.01, re);
  V.slider('Scale min', aquaP, 'scaleMin', 0.3, 1.5, 0.01, re); V.slider('Scale max', aquaP, 'scaleMax', 0.3, 2, 0.01, re);
  V.note('Plants sway with the Wind panel — read it as water current (low gust speed + high bend looks most underwater). Corals and sponges are rigid. Reef generators follow Coralize\'s split into stony corals, soft corals and sponges.');
  const O = B.section('Ocean (preview water)');
  O.check('Ocean water (FFT waves, caustics, haze)', oceanOpt, 'on', () => { setOcean(false); setOcean(true); renderPanel(); });
  if (oceanOpt.on) {
    O.slider('Sea state (Beaufort)', oceanOpt, 'sea', 0, 9, 0.1);
    O.slider('Water surface height (m, 0 = auto)', oceanOpt, 'depth', 0, 20, 0.1);
    O.slider('Water clarity', oceanOpt, 'clarity', 0.3, 3, 0.01);
    O.slider('Caustics', oceanOpt, 'caustics', 0, 1.5, 0.01);
    O.check('Marine snow', oceanOpt, 'snow');
    O.check('Bubbles (dive burst + streams)', oceanOpt, 'bubbles');
    O.check('Waterline lens (split view, meniscus, drops)', oceanOpt, 'waterline');
    O.note('From <b>sea-state-ocean</b>: FFT waves (3 cascades, JONSWAP + swell, Beaufort sea state), caustics worked out from the waves\' curvature at each plant\'s depth, sunlight absorbed along its path (red goes first), Snell\'s window and total internal reflection on the underside of the surface, the water\'s own scattered light as haze, a rippled sand bed and drifting marine snow. Preview only: nothing here is baked or exported. Drag the camera above the surface to look down through it; crossing the surface splits the view at the waterline with a refracting meniscus, a dive sends up a burst of bubbles and surfacing leaves drops on the lens.');
  }
  animeSection(B, aquaP, re);
  windSection(B);
  regenIfStale('underwater', re);
}

export const underwaterTab = { keep: { live: () => aquaP, name: (p) => p.species, base: (n) => AQUATIC_PRESETS[n] && { species: n, ...structuredClone(AQUATIC_PRESETS[n]) } }, panel: panelUnderwater, regen: regenUnderwater, stage: (g) => buildUnderwater({ ...aquaP, growth: g }), underwater: true, setOcean, oceanOpt, presets: () => Object.keys(AQUATIC_PRESETS), build: (name) => buildUnderwater({ species: name, ...structuredClone(AQUATIC_PRESETS[name]) }) };
