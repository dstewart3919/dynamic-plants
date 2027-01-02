// Catalogue tabs (v22): Ferns, Mushrooms, Moss & lichen, Crops, Tropical, Climbers, Leaves. One factory: a tab is a
// table of species (core/flora.js, core/climber.js) → K variant meshes, scattered as instances, one material. The panel
// shows a slider for every number the chosen species has, so each generator brings its own controls.
import { grownParams } from '../../core/growth.js';
import * as THREE from 'three';
import { busy, debounce, toast, slug } from '../dom.js';
import { state } from '../state.js';
import { windify, setWindHeight, setLook, glowify, tipGlow } from '../shading.js';
import { setAsset, frameAsset } from '../view.js';
import { perVariant, instanceArrays } from '../geometry.js';
import { tuftCardsLod } from '../bake.js';
import { hangParts } from '../produce.js';
import { renderPanel, windSection, regenIfStale, animeSection, animeOpts, refill } from '../panels.js';
import { paintAnime } from '../../core/anime.js';
import { buildFlora, makeFloraVariants, scatterFlora, FERN_PRESETS, MUSHROOM_PRESETS, MOSS_PRESETS, CROP_PRESETS, TROPICAL_PRESETS, LEAF_PRESETS } from '../../core/flora.js';
import { buildFungus } from '../../core/fungi.js';
import { fungusMaterial } from '../fungi.js';
import { leafMaterial } from '../flowermat.js';
import { buildClimber, buildSupport, CLIMBER_PRESETS } from '../../core/climber.js';
import { LEAF_SHAPES } from '../../core/procleaf.js';
import { leafShapeOf } from '../../core/leafmesh.js';
import { adoptLeaf } from './foliage.js';

const mat = windify(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 }), 1, false, true);
mat.name = 'flora';
glowify(mat, { value: 1 });
// the leaf designed on the Leaves tab, for any plant here that is told to use it
export const customLeaf = { spec: null };

// [key, label, min, max, step] — shown when the species has that number
const SLIDERS = [['heightMin', 'Height min (m)', 0.003, 8, 0.001], ['heightMax', 'Height max (m)', 0.003, 8, 0.001],
  ['fronds', 'Fronds', 2, 24, 1], ['pairs', 'Leaflet pairs', 3, 34, 1], ['pinnaLen', 'Leaflet length', 0.04, 0.6, 0.01], ['pinnaAngle', 'Leaflet angle°', 30, 88, 1], ['taper', 'Triangular', 0, 1, 0.01], ['stipe', 'Bare stalk', 0, 0.6, 0.01], ['arch', 'Arch out°', 5, 85, 1], ['frondLen', 'Frond length ×', 0.5, 2, 0.01], ['croziers', 'Fiddleheads', 0, 12, 1], ['trunk', 'Trunk share', 0, 0.85, 0.01], ['trunkRadius', 'Trunk radius (m)', 0.02, 0.3, 0.005],
  ['age', 'Age (button → old)', 0, 1, 0.01], ['ageSpread', 'Age differs by', 0, 0.5, 0.01], ['cluster', 'In a cluster', 1, 40, 1], ['clusterRadius', 'Cluster radius (m)', 0.01, 0.5, 0.005], ['capRatio', 'Cap width', 0.05, 1.3, 0.01], ['capHeight', 'Cap height', 0.04, 3, 0.01], ['stemRatio', 'Stem thickness', 0.01, 0.35, 0.005], ['bulb', 'Bulb at the base', -0.5, 1.5, 0.01], ['lean', 'Lean', 0, 0.8, 0.01], ['wavy', 'Wavy edge', 0, 0.4, 0.01], ['spots', 'Spots', 0, 240, 1], ['spotSize', 'Spot size', 0.03, 0.3, 0.005], ['gills', 'Gills', 12, 120, 1], ['gillDepth', 'Gill depth', 0.02, 0.5, 0.01], ['decurrent', 'Gills run down the stem', 0, 1, 0.01], ['teeth', 'Teeth', 80, 700, 10], ['flakes', 'Scales', 0, 120, 1], ['flakeSize', 'Scale size', 0.03, 0.4, 0.005], ['flakeLift', 'Scales lift', 0, 0.8, 0.01], ['split', 'Edge splits when old', 0, 1, 0.01], ['volva', 'Cup at the base', 0, 0.4, 0.01], ['net', 'Net skirt', 1, 5, 0.1], ['pits', 'Pits', 6, 22, 1], ['open', 'Cup opens', 0.3, 1, 0.01], ['rays', 'Rays', 4, 12, 1], ['strands', 'Spines', 60, 800, 10], ['strandLen', 'Spine length', 0.2, 1.6, 0.01], ['hostLen', 'Log length (m)', 0.1, 2, 0.01], ['mossy', 'Moss on the wood', 0, 1, 0.01], ['litter', 'Fallen leaves', 0, 60, 1], ['coat', 'Wet shine', 0, 1.5, 0.05], ['glowThrough', 'Light through the cap', 0, 1, 0.01],
  ['shelves', 'Shelves', 1, 24, 1], ['shelfSize', 'Shelf size (m)', 0.02, 0.4, 0.005], ['thick', 'Thickness', 0.04, 0.5, 0.01], ['bands', 'Colour bands', 0, 10, 1], ['hostRadius', 'Log radius (m)', 0.03, 0.4, 0.005],
  ['size', 'Patch size (m)', 0.02, 1, 0.005], ['ragged', 'Ragged edge', 0, 0.8, 0.01], ['lobes', 'Edge lobes', 2, 14, 1], ['bumps', 'Bumpiness', 0, 0.6, 0.01], ['zones', 'Colour rings', 0, 8, 1], ['tufts', 'Tufts', 0, 300, 1], ['tuftLen', 'Tuft length (m)', 0.003, 0.05, 0.001],
  ['levels', 'Branch levels', 1, 6, 1], ['stems', 'Stems', 1, 40, 1], ['spread', 'Spread', 0, 80, 0.01], ['whorls', 'Whorls', 2, 30, 1], ['needles', 'Per whorl', 3, 16, 1], ['needleLen', 'Needle length (m)', 0.004, 0.25, 0.001], ['clumpRadius', 'Clump radius (m)', 0.005, 0.3, 0.005],
  ['strands', 'Strands', 4, 80, 1], ['width', 'Curtain width (m)', 0.05, 2, 0.01], ['strandWidth', 'Strand width (m)', 0.003, 0.05, 0.001], ['wave', 'Waviness', 0, 0.2, 0.002],
  ['blades', 'Leaves', 0, 40, 1], ['bladeLen', 'Leaf length (m)', 0.03, 2.5, 0.01], ['petiole', 'Leaf stalk', 0, 1.5, 0.01], ['elMin', 'Outer leaves lift°', -20, 90, 1], ['elMax', 'Inner leaves lift°', 0, 90, 1], ['bladeTilt', 'Blade nod', -0.5, 1.8, 0.01], ['droop', 'Droop', -1, 3, 0.01], ['fold', 'Fold', -0.3, 1, 0.01], ['ruffle', 'Ruffle', 0, 1.2, 0.01], ['holes', 'Holes', 0, 0.7, 0.01], ['tears', 'Tears', 0, 0.8, 0.01], ['tilt', 'Held at°', 0, 90, 1],
  ['ears', 'Ears', 0, 4, 1], ['earLen', 'Ear length (m)', 0.03, 0.4, 0.005], ['head', 'Seed head (m)', 0, 0.5, 0.01], ['awns', 'Awns', 0, 24, 1], ['awnLen', 'Awn length (m)', 0.01, 0.25, 0.005], ['nod', 'Nodding', 0, 3, 0.01], ['ripe', 'Ripeness', 0, 1, 0.01],
  ['openEars', 'Ears with the husk open', 0, 1, 0.05], ['truss', 'Per bunch', 1, 12, 1], ['hands', 'Hands of bananas', 1, 10, 1], ['tubers', 'Tubers', 0, 16, 1], ['tuberSize', 'Tuber size (m)', 0.015, 0.12, 0.001], ['tuberSpread', 'Cluster spread (m)', 0.04, 0.4, 0.005], ['rootRadius', 'Root radius (m)', 0.005, 0.12, 0.001], ['rootLen', 'Root length (m)', 0.03, 0.5, 0.005], ['shoulder', 'Root above ground (m)', 0, 0.1, 0.001],
  ['headSize', 'Head size', 0.2, 1.2, 0.01], ['leafLen', 'Wrapper leaves', 0.6, 1.8, 0.01], ['cup', 'Cupping', 0, 1.5, 0.01], ['vines', 'Vines', 1, 10, 1], ['vineLen', 'Vine length (m)', 0.3, 4, 0.05], ['wander', 'Wander', 0, 1.5, 0.01],
  ['fruits', 'Fruit', 0, 30, 1], ['fruitSize', 'Fruit size (m)', 0.01, 0.5, 0.005], ['fruitLen', 'Fruit length ×', 0.5, 4, 0.05], ['ribs', 'Ribs', 0, 16, 1], ['stripes', 'Stripes', 0, 16, 1], ['branches', 'Side branches', 1, 5, 1],
  ['flowers', 'Flowers', 0, 6, 1], ['flowerSize', 'Flower size (m)', 0.04, 0.5, 0.005], ['bracts', 'Bracts', 0, 14, 1],
  ['supW', 'Support width (m)', 0.5, 8, 0.05], ['supH', 'Support height (m)', 0.5, 8, 0.05], ['supR', 'Support radius (m)', 0.03, 2, 0.01], ['spiral', 'Spiral', 0, 2, 0.01], ['length', 'Total vine (m)', 3, 80, 0.5], ['climb', 'Climb / spread', 0, 1.5, 0.01], ['branching', 'Branching', 0, 0.3, 0.005], ['leafDensity', 'Leaf density', 0, 1, 0.01], ['hang', 'Leaves hang', 0, 1.5, 0.01],
  ['clusters', 'Flower / fruit clusters', 0, 0.6, 0.005], ['clusterLen', 'Cluster length (m)', 0, 0.8, 0.01], ['clusterSize', 'Floret / berry size (m)', 0.004, 0.08, 0.001], ['clusterBlobs', 'Per cluster', 1, 30, 1], ['stemRadius', 'Stem radius (m)', 0.001, 0.2, 0.0005]];
const COLOURS = [['color', 'Colour'], ['tipColor', 'Tip'], ['stemColor', 'Stem'], ['spotColor', 'Spots / scales'], ['veinColor', 'Vein'], ['gillColor', 'Underside'], ['fruitColor', 'Fruit'], ['headColor', 'Head'], ['earColor', 'Ear'], ['rootColor', 'Root'], ['tuberColor', 'Tubers'], ['flowerColor', 'Flower'], ['clusterColor', 'Clusters'], ['heartColor', 'Heart']];

function leafSection(B, P, re) {
  if (!P.leaf || typeof P.leaf !== 'object') return;
  const L = B.section('Leaf design', state.tab === 'leaves'), sp = P.leaf, pick = { shape: '' }, rr = () => { renderPanel(); re(); };
  L.select('Start from', pick, 'shape', [['', '—'], ...Object.keys(LEAF_SHAPES), ...(customLeaf.spec && state.tab !== 'leaves' ? [['@', 'My leaf (Leaves tab)']] : [])], () => { const src = pick.shape === '@' ? customLeaf.spec : LEAF_SHAPES[pick.shape]; if (!src) return; const keep = pick.shape === '@' ? {} : Object.fromEntries(Object.entries(sp).filter(([k]) => !(k in leafShapeOf(sp)))); refill(sp, { ...structuredClone(src), ...keep }); rr(); });
  L.slider('Width', sp, 'aspect', 0.04, 1.3, 0.01, re); L.slider('Pointed tip', sp, 'tip', 0, 1, 0.01, re); L.slider('Heart base', sp, 'base', 0, 1, 0.01, re);
  L.slider('Outline folds', sp, 'm', 1, 8, 1, re); L.slider('Roundness', sp, 'n1', 0.8, 4, 0.05, re);
  sp.form ??= ''; L.select('Cut leaf', sp, 'form', [['', 'No'], ['maple', 'Maple lobes'], ['oak', 'Oak lobes'], ['ivy', 'Ivy points'], ['monstera', 'Monstera slits']], rr);
  if (sp.form) { sp.lobeDepth ??= 0.6; L.slider('Cut depth', sp, 'lobeDepth', 0, 0.9, 0.01, re); if (sp.form === 'monstera') { sp.cuts ??= 5; L.slider('Slits per side', sp, 'cuts', 2, 12, 1, re); } }
  else L.select('Edge', sp, 'margin', ['entire', 'serrate', 'dentate', 'crenate', 'doubly', 'spiny', 'lobed'], rr);
  if (sp.form) { /* the drawn outline has its own edge */ } else if (sp.margin === 'lobed') { sp.lobes ??= 7; sp.lobeDepth ??= 0.4; L.slider('Lobes', sp, 'lobes', 2, 21, 1, re); L.slider('Lobe depth', sp, 'lobeDepth', 0, 0.8, 0.01, re); }
  else if (sp.margin !== 'entire') { sp.teeth ??= 16; sp.toothDepth ??= 0.04; L.slider('Teeth', sp, 'teeth', 3, 50, 1, re); L.slider('Tooth depth', sp, 'toothDepth', 0, 0.15, 0.002, re); }
  sp.compound ??= 'none';
  L.select('Compound', sp, 'compound', [['none', 'Simple leaf'], ['pinnate', 'Pinnate (leaflets in pairs)'], ['bipinnate', 'Twice pinnate'], ['tripinnate', 'Three times pinnate (fractal)'], ['palmate', 'Palmate (fan of leaflets)'], ['trifoliate', 'Three leaflets']], rr);
  if (sp.compound !== 'none') {
    sp.leaflets ??= 5; sp.leafletLen ??= 0.3; sp.leafletAngle ??= 55; sp.petiole ??= 0.18; sp.taper ??= 0.3; sp.spread ??= 95;
    if (sp.compound !== 'trifoliate') L.slider(sp.compound === 'palmate' ? 'Leaflets' : 'Leaflet pairs', sp, 'leaflets', 1, 14, 1, re);
    if (sp.compound === 'palmate' || sp.compound === 'trifoliate') L.slider('Fan spread°', sp, 'spread', 20, 170, 1, re);
    else { L.slider('Leaflet length', sp, 'leafletLen', 0.08, 0.6, 0.01, re); L.slider('Leaflet angle°', sp, 'leafletAngle', 20, 90, 1, re); L.slider('Widest at the base', sp, 'taper', 0, 1, 0.01, re); }
    L.slider('Stalk before the leaflets', sp, 'petiole', 0, 0.6, 0.01, re);
  }
  if (state.tab === 'leaves') {
    L.buttons(['🌳 Use on Trees & Bushes', () => { customLeaf.spec = structuredClone(sp); adoptLeaf(sp, 'my leaf'); toast('Trees and Bushes now use this leaf (Leaf style: proc → Leaf shape: my leaf)'); }], ['🌴 Keep as "My leaf"', () => { customLeaf.spec = structuredClone(sp); toast('Saved — pick "My leaf (Leaves tab)" under Leaf design on Tropical, Crops, Ferns or Climbers'); }]);
    L.note('Design the leaf here once. <b>Use on Trees & Bushes</b> puts it on their leaf cards (compound leaves too); <b>Keep as "My leaf"</b> makes it selectable under <i>Leaf design → Start from</i> on the other plant tabs, where it is built as real geometry.');
  }
}

export function catalogTab({ id, presets, first, what, growing, note, look = { trans: 0.6 }, pickLabel = 'Species' }) {
  const P = { species: first, ...structuredClone(presets[first]) }, climber = () => P.kind === 'climber';
  const build = (src) => {
    setLook(look);
    const Q = structuredClone(grownParams('flora', src)), vine = Q.kind === 'climber', n = vine ? 1 : Math.max(1, Math.round(Q.variants));
    const V = makeFloraVariants(Q, n), inst = vine ? [{ variant: 0, x: 0, z: 0, yaw: 0, scale: 1, tint: [1, 1, 1] }] : scatterFlora(Q, n), per = perVariant(inst, n);
    const paint = (g) => (Q.anime ? paintAnime(g, animeOpts(Q)) : g), sup = vine && Q.showSupport ? buildSupport(Q) : null, fungus = Q.kind === 'fungus', skin = !fungus && !Q.anime, mt = fungus && !Q.anime ? fungusMaterial(Q) : skin ? leafMaterial(Q.leaf ? { ...LEAF_SHAPES.ovate, ...Q.leaf } : null, Q) : mat; if (skin) Q.skinned = true;
    const parts = (lod) => { const hung = [], base = [...V.map((v, k) => ({ name: `v${k}`, geom: ((g) => { if (g.hang) hung.push([k, Q.grow ? g.hang.map((it) => (it.ripe === true ? { ...it, ripe: Q.ripeness } : it)) : g.hang, g.height]); return tipGlow(paint(g), Q.glow ?? 0, Q.glowFrom ?? 0.5); })(vine ? buildClimber(Q, v, lod) : fungus ? buildFungus(Q, v, lod, { flat: !!Q.anime }) : buildFlora(Q, v, lod)), materials: mt, role: 'flower', uvMode: 'none', instances: per[k], variant: { kind: Q.kind, ...v, height: +v.height.toFixed(3) } })),
      ...(sup ? [{ name: 'support', geom: sup, materials: mat, role: 'support', uvMode: 'none', instances: instanceArrays(inst) }] : [])]; for (const [k, items, h] of hung) for (const p of hangParts(items, lod ? 3 : 2, h, { prefix: `v${k}_`, rigid: Q.rigid })) base.push({ ...p, of: `v${k}`, instances: per[k] }); return base; }; // v37 real fruit, with its own skin
    const lod0 = parts(0), H = Math.max(...lod0.map((p) => p.geom.height || 0)), R = vine ? Math.max(Q.supW, Q.supR * 2) / 2 + 0.3 : inst.length === 1 ? H * 0.6 : Q.patchRadius + Math.min(0.2, H);
    setWindHeight(mt, H); for (const p of lod0) if (p.of) setWindHeight(p.materials, H);
    return { name: slug(Q.species), kind: id, lods: [lod0], flowers: { instances: inst, variants: V }, bounds: { min: [-R, 0, -R], max: [R, H * (Q.scaleMax ?? 1.2), R] },
      info: { generator: `${id} (${Q.kind})`, species: Q.species, params: Q }, makeLod: (i) => (i >= 3 ? (vine ? parts(2) : tuftCardsLod(parts(2), lod0)) : parts(i)), minLodTris: 0,
      optLog: vine ? `one vine mesh${sup ? ' + its support (a separate part: untick "Show the support" to export the vine alone)' : ''}` : `${inst.length} instances (${n} variants) — 1 material, 1 instanced draw per variant${Q.rigid ? '; rigid (no wind)' : ''}` };
  };
  const regen = debounce(() => busy(growing, () => setAsset(build(P))), 160);
  const panel = (B) => {
    const re = () => regen();
    B.select(pickLabel, P, 'species', Object.keys(presets), () => { refill(P, { species: P.species, ...structuredClone(presets[P.species]) }); state.autoFrameKind = null; renderPanel(); re(); });
    B.buttons(['🎲 New seed', () => { P.seed = (Math.random() * 1e6) | 0; re(); }], ['Frame', () => frameAsset()]);
    B.note(`${Object.keys(presets).length} ${what}. ${note || ''}`);
    if (climber()) { const S = B.section('Support'); S.select('Grows over', P, 'support', [['wall', 'Wall'], ['fence', 'Fence'], ['pillar', 'Pillar / trunk'], ['arch', 'Arch'], ['boulder', 'Boulder'], ['ground', 'Flat ground']], () => { state.autoFrameKind = null; renderPanel(); re(); }); S.check('Show the support (and export it as its own part)', P, 'showSupport', re); }
    const S = B.section('Shape');
    for (const [k, label, mn, mx, st] of SLIDERS) if (typeof P[k] === 'number' && !(climber() && ['heightMin', 'heightMax'].includes(k)) && !(climber() && ((k === 'supH' && ['arch', 'boulder', 'ground'].includes(P.support)) || (k === 'supW' && ['pillar', 'boulder'].includes(P.support)) || (k === 'supR' && ['wall', 'fence', 'ground'].includes(P.support)) || (k === 'spiral' && P.support !== 'pillar')))) S.slider(label, P, k, mn, mx, st, re);
    if (P.kind === 'fungus') { if (P.body === 'cap') { S.select('Cap shape', P, 'capShape', ['convex', 'flat', 'dome', 'cushion', 'umbo', 'dent', 'bell', 'egg', 'cone', 'funnel'], re); S.select('Under the cap', P, 'under', [['gills', 'Gills'], ['ridges', 'Ridges'], ['pores', 'Pores'], ['teeth', 'Teeth'], ['smooth', 'Smooth']], re); } S.select('Grows on', P, 'place', [['ground', 'The ground'], ['log', 'A log'], ['stump', 'A stump'], ['trunk', 'A trunk']], () => { if (P.place !== 'ground') { P.hostRadius ??= 0.07; P.hostLen ??= 0.4; P.mossy ??= 0.5; P.side ??= 1; } P.rigid = P.place === 'trunk'; renderPanel(); re(); }); if (P.place !== 'ground') { P.hostStyle ??= 'oak'; S.select('Bark', P, 'hostStyle', [['oak', 'Rough'], ['birch', 'Birch']], re); } }
    else if (P.capShape) S.select('Cap shape', P, 'capShape', ['convex', 'flat', 'umbo', 'bell', 'cone', 'funnel', 'ball', 'morel'], re);
    for (const [k, label] of [['ring', 'Ring on the stem'], ['host', 'Piece of log'], ['simple', 'Undivided fronds'], ['tassel', 'Tassel'], ['bunch', 'Fruit bunch'], ['stake', 'Stake'], ['pulled', 'Pulled up (whole root shows)'], ['curd', 'Cauliflower curd'], ['lying', 'Lying on the ground (litter)'], ['rigid', 'Rigid (no wind)']]) if (typeof P[k] === 'boolean') S.check(label, P, k, re);
    if (P.tuberMode) S.select('Tubers', P, 'tuberMode', [['buried', 'In the ground under the plant'], ['lifted', 'Dug up, with the plant'], ['only', 'The cluster alone']], () => { if (P.tuberMode === 'only') P.blades = 0; else if (!P.blades) P.blades = 8; renderPanel(); re(); });
    if (P.ranks !== undefined || P.kind === 'banana') { P.ranks ??= 0; S.select('Leaves arranged', P, 'ranks', [[0, 'In a spiral'], [2, 'In a fan (two ranks)']], () => { P.ranks = +P.ranks; re(); }); }
    leafSection(B, P, re);
    const Co = B.section('Colour');
    for (const [k, label] of COLOURS) if (P[k]) { Co.slider(`${label} hue`, P[k], 'h', 0, 360, 1, re); Co.slider(`${label} lightness`, P[k], 'l', 0.04, 0.95, 0.01, re); }
    Co.slider('Hue jitter°', P, 'hueJitter', 0, 60, 1, re);
    P.glow ??= 0; P.glowFrom ??= 0.5; Co.slider('Glow', P, 'glow', 0, 3, 0.05, () => { renderPanel(); re(); }); if (P.glow > 0) Co.slider('Glow starts at (height share)', P, 'glowFrom', 0, 0.95, 0.01, re);
    if (!climber()) {
      const V = B.section('Patch & instancing');
      V.slider('Variants (meshes)', P, 'variants', 1, 10, 1, re); V.slider('Count', P, 'count', 1, 400, 1, re); V.slider('Patch radius (m)', P, 'patchRadius', 0.2, 8, 0.05, re);
      P.layout ??= 'scatter'; V.select('Layout', P, 'layout', [['scatter', 'Scattered'], ['rows', 'Rows (field)'], ['ring', 'Ring (fairy ring)']], () => { renderPanel(); re(); });
      if (P.layout === 'scatter') V.slider('Clustering', P, 'clump', 0, 1, 0.01, re);
      V.slider('Scale min', P, 'scaleMin', 0.3, 1.5, 0.01, re); V.slider('Scale max', P, 'scaleMax', 0.3, 2, 0.01, re);
    }
    animeSection(B, P, re);
    windSection(B);
    regenIfStale(id, re);
  };
  return { keep: { live: () => P, name: (p) => p.species, base: (n) => presets[n] && { species: n, ...structuredClone(presets[n]) } }, panel, regen, stage: (g) => build({ ...P, growth: g }), presets: () => Object.keys(presets), build: (name) => build({ species: name, ...structuredClone(presets[name]) }) };
}

export const fernsTab = catalogTab({ id: 'ferns', presets: FERN_PRESETS, first: 'Lady fern', what: 'ferns and fern allies', growing: 'Growing ferns…', note: 'Fronds are a stalk with leaflet pairs; tree ferns and cycads put the crown on a trunk.' });
export const mushroomsTab = catalogTab({ id: 'mushrooms', presets: MUSHROOM_PRESETS, first: 'Fly agaric', what: 'mushrooms and fungi', growing: 'Growing mushrooms…', look: { trans: 0.5 }, pickLabel: 'Mushroom', note: 'Real gills, pores, teeth or ridges under every cap: orbit below to see them. <b>Age</b> runs from closed button to old cap; each one in a group has its own. They grow on the ground, a log, a stump or a trunk.' });
export const mossTab = catalogTab({ id: 'moss', presets: MOSS_PRESETS, first: 'Cushion moss', what: 'mosses and lichens', growing: 'Growing moss…', look: { trans: 0.3 }, note: 'Ground cover: cushions, carpets, crusts for rocks and bark, and hanging moss (it hangs from its top — put the top on the branch).' });
export const cropsTab = catalogTab({ id: 'crops', presets: CROP_PRESETS, first: 'Corn (maize)', what: 'crops', growing: 'Growing crops…', pickLabel: 'Crop', note: 'Fields are laid out in rows (Patch & instancing → Layout). Potatoes come as a plant, a dug-up plant, or the tuber cluster alone.' });
export const tropicalTab = catalogTab({ id: 'tropical', presets: TROPICAL_PRESETS, first: 'Banana plant', what: 'big-leaf tropical plants', growing: 'Growing tropical plants…', pickLabel: 'Plant', note: 'The leaves are real geometry from a leaf design — change it under Leaf design, or use your own from the Leaves tab.' });
export const climbersTab = catalogTab({ id: 'climbers', presets: CLIMBER_PRESETS, first: 'Ivy on a wall', what: 'climbers', growing: 'Growing vines…', pickLabel: 'Climber', note: 'A vine grows over the support you choose; any climber works on any support.' });
export const leavesTab = catalogTab({ id: 'leaves', presets: LEAF_PRESETS, first: 'Oak', what: 'leaf designs', growing: 'Growing leaves…', pickLabel: 'Leaf', note: 'One leaf, held up to look at — or scattered flat as leaf litter.' });
