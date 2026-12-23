// Alien tab (v20): procedural alien plants from AstrobotanyJS (github.com/AdamJSturrock/AstrobotanyJS, MIT, by Adam Sturrock).
// The library is plain JS (seed → genome → typed arrays). It is bundled unmodified (src/index.js + src/three/export.js, MIT
// notices kept) into js/vendor/astrobotany.min.js by esbuild, and loaded only when this tab opens. (Loading it from jsDelivr's
// /gh/ path failed inside the Claude viewer, which allows only /npm/ there, and the library is not on npm.)
// Rebuild: esbuild entry.js --bundle --format=esm --minify --external:three --external:'three/addons/*' (see the architecture doc).
//
// grow() gives per-vertex bytes: ink (rgb + ao), glow (rgb + amount), skin (soft, gloss, pearl), bind (flex, phase, reach,
// arm phase). Here they become: COLOR_0 = ink² × AO (linear, as AstrobotanyJS's own GLB export), a `glow` attribute
// (glow² × amount, linear) added as emissive in the preview shader and exported as _GLOW, our _WIND from bind (so the
// shared Wind panel and the engine snippet move it), and four materials by triangle group like their export: flesh
// (one-sided), tissue (two-sided petals/membranes), glass (clear), light (the glowing triangles, emissive in the GLB).
// Motion: "Alive" replays the library's own CPU motion (breathing, beating, travelling waves, seasons) on the preview
// mesh each frame; "Wind" uses our GPU wind. Export can add <name>_alive.glb: that motion baked into a seamless
// morph-target loop by the library's own exporter.
import * as THREE from 'three';
import { busy, debounce, toast, slug } from '../dom.js';
import { windify, setWindHeight, setLook, glowify } from '../shading.js';
import { setAsset } from '../view.js';
import { state } from '../state.js';
import { renderPanel, windSection, regenIfStale } from '../panels.js';
import { assetRoot, frameHooks } from '../viewport.js';

const COMMIT = '2f7af18d8e933736c6fd6f47732aaa10f54c7687';
let lib = null, loading = null;
export const alienReady = () => (lib ? Promise.resolve(lib) : (loading ??= import('../../vendor/astrobotany.min.js').then((m) => (lib = m)).catch((e) => { loading = null; throw e; })));

export const alienP = { family: 'netwood', seed: 25, world: 'none', habitat: 'all', detail: 0.5, stage: 0.4, glow: 1.6, motion: 'alive', season: 1, aliveExport: true };
const glowU = { value: alienP.glow };
const HABITAT_NAMES = { canopy: 'Canopy (trees)', thicket: 'Thicket (shrubs)', meadow: 'Meadow', bloom: 'Bloom (flowers)', dryland: 'Dryland', reef: 'Reef', mire: 'Mire', sky: 'Sky', rot: 'Rot (fungi)', adrift: 'Adrift', between: 'In between' };

const families = () => [...lib.FAMILIES.values()].filter((f) => alienP.habitat === 'all' || f.habitat === alienP.habitat).sort((a, b) => a.name.localeCompare(b.name));
const genomeOf = (P) => {
  const base = P.world !== 'none' && lib.PLANETS[P.world] ? lib.speciesOf(lib.worldOf(lib.PLANETS[P.world]), P.seed) : { family: P.family, seed: P.seed };
  return { ...base, genes: { ...(base.genes || {}), stage: P.stage } };
};

// grow() output → our part geometry + its four materials
function partOf(d, name) {
  const n = d.count, I = d.index, ink = d.ink, gl = d.glow, sk = d.skin, bd = d.bind, H = Math.max(1e-3, d.height);
  const position = Float32Array.from(d.position), normal = new Float32Array(n * 3), color = new Float32Array(n * 3), glow = new Float32Array(n * 3), wind = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const nx = d.normal[i * 3], ny = d.normal[i * 3 + 1], nz = d.normal[i * 3 + 2], l = Math.hypot(nx, ny, nz) || 1;
    normal[i * 3] = nx / l; normal[i * 3 + 1] = ny / l; normal[i * 3 + 2] = nz / l;
    const ao = 0.45 + 0.55 * ink[i * 4 + 3] / 255, amt = gl[i * 4 + 3] / 255;
    for (let k = 0; k < 3; k++) { color[i * 3 + k] = (ink[i * 4 + k] / 255) ** 2 * ao; glow[i * 3 + k] = (gl[i * 4 + k] / 255) ** 2 * amt; }
    // _WIND: r 0 (no card flutter), g = flex (branch sway), b = phase, a = flex weighted toward the top (bend)
    const flex = bd[i * 4] / 65535, h = Math.max(0, Math.min(1, position[i * 3 + 1] / H));
    wind[i * 4 + 1] = flex; wind[i * 4 + 2] = bd[i * 4 + 1] / 65535; wind[i * 4 + 3] = Math.min(1, flex * (0.35 + 0.65 * h * h));
  }
  // triangle groups: flesh, tissue (two-sided), glass, light (glowing, not glass) — as AstrobotanyJS's GLB export sorts them
  const solid = d.solidCount, thin = d.thinCount ?? (I.length - solid), lists = [[], [], [], []];
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2], reg = t < solid ? 0 : t < solid + thin ? 1 : 2;
    const hot = reg !== 2 && (gl[a * 4 + 3] + gl[b * 4 + 3] + gl[c * 4 + 3]) / 765 > 0.45;
    lists[hot ? 3 : reg].push(a, b, c);
  }
  const index = new Uint32Array(I.length), groups = []; let at = 0;
  lists.forEach((l, k) => { if (!l.length) return; index.set(l, at); groups.push({ start: at, count: l.length, materialIndex: k }); at += l.length; });
  const mean = (list, A, k) => { let s = 0; for (const v of list) s += A[v * 4 + k] / 255; return list.length ? s / list.length : 0; };
  const mats = lists.map((l, k) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 - 0.66 * mean(l, sk, 1), metalness: 0.55 * mean(l, sk, 2), side: k === 0 ? THREE.FrontSide : THREE.DoubleSide });
    m.name = ['flesh', 'tissue', 'glass', 'light'][k];
    if (k === 2) Object.assign(m, { transparent: true, opacity: Math.max(0.15, 0.75 - 0.65 * mean(l, sk, 0)), depthWrite: false });
    if (k === 3 && l.length) { // exported emissive: the group's mean light colour (the preview uses the per-vertex glow)
      const e = [0, 1, 2].map((c) => { let s = 0; for (const v of l) s += glow[v * 3 + c]; return s / l.length; }), top = Math.max(...e, 1e-6);
      const ex = m.clone(); ex.emissive.setRGB(e[0] / top, e[1] / top, e[2] / top, THREE.LinearSRGBColorSpace); ex.emissiveIntensity = Math.min(3, 0.6 + top * 4);
      m.userData.exportAs = ex; // the preview's own emissive stays black: its glow is per-vertex
    }
    glowify(windify(m, 1), glowU); setWindHeight(m, H); m.userData.windH = m.userData.windAmp.value;
    if (alienP.motion === 'alive') m.userData.windAmp.value = 0; // its own motion plays instead (frame hook)
    return m;
  });
  return { name, geom: { position, normal, color, wind, index, groups, extra: { glow: [glow, 3] }, height: H }, materials: mats, role: 'solid', uvMode: 'none' };
}

function buildAlien(src) {
  if (!lib) throw new Error('AstrobotanyJS is still loading');
  setLook({ trans: 0.5 });
  const P = structuredClone(src), partial = genomeOf(P);
  // LODs after AstrobotanyJS's own ladder: grown near; regrown at ½ detail (not below 0.3: grow() then strips leaves) or,
  // when that saves too little, the near plant with its points merged; merged harder (a few thousand tris at most); and a
  // coloured hull round the plant (~50 tris). Every level is grow()-style data, so it shades and moves the same way.
  const data = [];
  const merged = (d, target) => { let out = null; for (const c of [96, 72, 56, 44, 34, 26, 20, 14]) { out = lib.simplify(d, c); if (out.index.length / 3 <= target) break; } return out; };
  const grown = (i) => {
    if (data[i]) return data[i];
    const T = (k) => grown(k).index.length / 3;
    if (i === 0) data[0] = lib.grow(partial, { detail: P.detail });
    else if (i === 1) { const g = lib.grow(partial, { detail: Math.max(0.3, P.detail * 0.5) }); data[1] = g.index.length / 3 <= 0.75 * T(0) ? g : merged(grown(0), 0.45 * T(0)); }
    else if (i === 2) data[2] = merged(grown(0), Math.min(0.4 * T(1), 3000));
    else data[3] = lib.hull(grown(1));
    return data[i];
  };
  const d0 = grown(0), g = d0.genome, fam = lib.FAMILIES.get(g.family);
  const lod0 = [partOf(d0, 'plant')], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < d0.position.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], d0.position[i]); hi[k] = Math.max(hi[k], d0.position[i]); }
  return {
    name: slug(g.name?.common || g.family), kind: 'alien', lods: [lod0], alien: { data, partial, water: !!d0.water },
    bounds: { min: [lo[0], Math.min(0, lo[1]), lo[2]], max: hi },
    info: { generator: 'alien (AstrobotanyJS)', family: g.family, familyName: fam?.name, species: g.name, world: P.world, params: P, genome: g, source: `AstrobotanyJS @ ${COMMIT.slice(0, 7)} (MIT, Adam Sturrock)` },
    makeLod: (i) => [partOf(grown(i), 'plant')], minLodTris: 40,
    optLog: `${g.name?.common || g.family} (${g.name?.latin || ''}) — ${fam?.name || g.family}, ${HABITAT_NAMES[fam?.habitat] || fam?.habitat}. ${d0.triangles} tris at detail ${P.detail}; grown from seed ${P.seed}${P.world !== 'none' ? ` on ${P.world}` : ''}.`,
    // v20 export hook: the plant's own motion as a looping morph-target GLB (AstrobotanyJS's exporter)
    extraFiles: async (name) => {
      if (!P.aliveExport) return [];
      const blob = await lib.exportGLB(partial, { detail: Math.min(0.3, P.detail), season: P.season });
      return [{ name: `${name}_alive.glb`, data: new Uint8Array(await blob.arrayBuffer()) }];
    },
  };
}

// "Alive" preview: replay the library's CPU motion on the LOD being viewed
let t0 = performance.now(), skip = 0;
frameHooks.push(() => {
  const a = state.asset;
  if (!lib || !a?.alien || state.tab !== 'alien' || alienP.motion !== 'alive') return;
  const d = a.alien.data[state.viewLod]; if (!d) return;
  if (d.count > 40000 && (skip++ & 1)) return; // big plants: every other frame
  const grp = assetRoot.children.find((c) => c.name === `LOD${state.viewLod}`), mesh = grp?.children.find((m) => m.name === 'plant');
  const pos = mesh?.geometry?.attributes?.position; if (!pos || pos.count !== d.count) return;
  pos.array.set(lib.pose(d, { time: (performance.now() - t0) / 1000, season: alienP.season, env: a.alien.water ? lib.WATER : lib.AIR }));
  pos.needsUpdate = true;
});
const motionAmp = () => { for (const p of state.asset?.lods?.flat() || []) for (const m of [].concat(p.materials)) if (m?.userData?.windAmp) { m.userData.windH ??= m.userData.windAmp.value; m.userData.windAmp.value = alienP.motion === 'alive' ? 0 : m.userData.windH; } };

const regenAlien = debounce(() => busy('Growing an alien plant…', () => setAsset(buildAlien(alienP))), 160);

function panelAlien(B) {
  const re = () => regenAlien();
  if (!lib) {
    B.note('Loading <b>AstrobotanyJS</b> (procedural alien plants, MIT)…');
    alienReady().then(() => renderPanel()).catch((e) => { toast(`Could not load AstrobotanyJS: ${e.message}`, true); });
    return;
  }
  const fams = families();
  if (!fams.some((f) => f.id === alienP.family)) alienP.family = fams[0]?.id;
  const H = B.section('Species');
  H.select('Family', alienP, 'family', fams.map((f) => [f.id, f.name]), re);
  H.slider('Seed', alienP, 'seed', 1, 9999, 1, re);
  H.buttons(['🎲 New species', () => { alienP.seed = 1 + Math.floor(Math.random() * 9999); renderPanel(); re(); }], ['🔀 Random family', () => { const l = families(); alienP.family = l[Math.floor(Math.random() * l.length)].id; renderPanel(); re(); }]);
  const f = lib.FAMILIES.get(alienP.family);
  if (f && alienP.world === 'none') B.note(`<b>${f.name}</b> — ${f.about || ''} <i>(${HABITAT_NAMES[f.habitat] || f.habitat}${f.water ? ', grows under water' : ''})</i>`);
  if (state.asset?.info?.species) B.note(`This one: <b>${state.asset.info.species.common}</b> <i>${state.asset.info.species.latin}</i>`);
  const W = B.section('Where it grows');
  W.select('Habitat', alienP, 'habitat', [['all', `All (${lib.FAMILIES.size} families)`], ...Object.entries(HABITAT_NAMES)], () => { renderPanel(); re(); });
  W.select('World', alienP, 'world', [['none', 'None (the family as it is)'], ...Object.keys(lib.PLANETS).map((k) => [k, k])], () => { renderPanel(); re(); });
  W.note('A <b>world</b> picks the species for you (seed → one of its families) and colours it for its star and ground: dark plums under a red dwarf, silvers under a blue star, copper greens, frost on ice moons, embers on lava worlds.');
  const S = B.section('Growth');
  S.slider('Detail (LOD0)', alienP, 'detail', 0.1, 1, 0.05, re);
  S.slider('Life stage (sprout → relic)', alienP, 'stage', 0, 1, 0.01, re);
  S.note('Life stage: 0 sprout · 0.2 young · 0.4 lush · 0.58 fruiting · 0.72 old · 0.88 dead · 1 relic (mossy husk). LODs follow AstrobotanyJS\'s ladder: LOD1 regrown at half detail (or merged), LOD2 merged to at most a few thousand triangles, LOD3 a coloured hull of about 50.');
  const L = B.section('Look & motion');
  L.slider('Glow', alienP, 'glow', 0, 4, 0.05, () => { glowU.value = alienP.glow; });
  L.select('Motion', alienP, 'motion', [['alive', 'Alive (its own breathing, beating, waves)'], ['wind', 'Our wind (the Wind panel, exported as _WIND)']], () => { motionAmp(); renderPanel(); });
  if (alienP.motion === 'alive') L.slider('Season (alive preview)', alienP, 'season', 0, 3.99, 0.01);
  L.check('Export adds <name>_alive.glb (its motion as a looping animation)', alienP, 'aliveExport');
  L.note('<b>Alive</b> replays the plant\'s own motion on the CPU in the preview. Export always carries <b>_WIND</b> for our wind shader; the <b>_alive.glb</b> bakes the real motion into blend-shape frames that Unity, Unreal, Godot and Blender play as-is.');
  windSection(B);
  B.note('Plants by <a href="https://github.com/AdamJSturrock/AstrobotanyJS" target="_blank">AstrobotanyJS</a> (MIT, Adam Sturrock), bundled unmodified.');
  regenIfStale('alien', re);
}

// presets for the self-test and the browser: two families of every habitat
const presetList = () => {
  if (!lib) return [];
  const out = [];
  for (const h of Object.keys(HABITAT_NAMES)) for (const f of [...lib.FAMILIES.values()].filter((x) => x.habitat === h).sort((a, b) => a.id.localeCompare(b.id)).slice(0, 2)) out.push(`${f.name} · ${f.id}`);
  return out;
};
const FIRST = { ...alienP };
export const alienTab = {
  keep: { live: () => alienP, name: (p) => p.family, base: (n) => lib?.FAMILIES.get(n) && { ...FIRST, family: n } },
  panel: panelAlien, stage: (g) => buildAlien({ ...alienP, stage: alienP.stage * g }), ownAge: (g) => { alienP.stage *= g; regenAlien(); }, ready: alienReady, presets: presetList,
  pick: (name) => { Object.assign(alienP, { family: name.split(' · ').pop(), seed: 7, world: 'none', habitat: 'all' }); renderPanel(); regenAlien(); },
  build: (name) => buildAlien({ ...alienP, family: name.split(' · ').pop(), seed: 7, world: 'none', detail: 0.4 }),
};
