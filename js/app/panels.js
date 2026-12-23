// Side panel: tab registry, renderPanel, and the sections every tab shares (wind, 2D sprite, species header).
import { $, builder } from './dom.js';
import { state } from './state.js';
import { windU, windState, applyWind } from './shading.js';
import { touch, setUnderwaterLook, sunState, placeSun } from './viewport.js';
import { showAsset, frameAsset } from './view.js';
import { spriteOpt } from './bake.js';
import { WIND_ENCODING } from '../core/tree.js';

// tabs register { panel(B), underwater? }; main.js registers them
let wet = null; // the underwater tab, once visited (it brings the ocean with it)
export const TABS = {};
export const registerTab = (id, tab) => { TABS[id] = tab; };
// v38: how grown the plant is. It turns the size sliders down together (core/growth.js); 1 leaves no trace in the settings
function growthRow(B, tab) {
  if (!tab.regen) return; const P = tab.keep.live(), v = { g: P.growth ?? 1 };
  B.slider('🌱 Growth', v, 'g', 0, 1, 0.01, () => { if (v.g < 0.999) P.growth = v.g; else delete P.growth; tab.regen(); });
}
export function renderPanel() {
  const tab = TABS[state.tab];
  const p = $('#panel'); p.innerHTML = '';
  { const B = builder(p); growthRow(B, tab); tab.panel(B); spriteSection(B); }
  // order matters: the ocean holds whatever fog is current while it is on, so it must let go before the underwater
  // look restores the studio fog (else the underwater fog came back on the other tabs: the blue tint bug, v19)
  if (tab.underwater) { setUnderwaterLook(true); tab.setOcean(true); wet = tab; } else { wet?.setOcean(false); setUnderwaterLook(false); }
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === state.tab);
}

// species dropdown + seed / frame buttons for the instanced tabs (flowers, grass, underwater)
// replace an object's contents in place (panel params are shared by reference with the sliders)
export const refill = (o, v) => { for (const k of Object.keys(o)) delete o[k]; return Object.assign(o, v); };
// switching species starts from that preset — no keys left over from the previous one, except the panel-only
// settings listed in `keep` (they carry over unless the preset sets them)
export function speciesHeader(B, P, presets, re, { buttons = [], keep = [] } = {}) {
  B.select('Species', P, 'species', Object.keys(presets), () => {
    refill(P, { species: P.species, ...Object.fromEntries(keep.map((k) => [k, P[k]])), ...structuredClone(presets[P.species]) }); state.autoFrameKind = null; renderPanel(); re();
  });
  B.buttons(['🎲 New seed', () => { P.seed = (Math.random() * 1e6) | 0; re(); }], ...buttons, ['Frame', () => frameAsset()]);
}
// build the asset on first visit to a tab (or when another tab's asset is showing)
export const regenIfStale = (kind, re) => { if (!state.asset || state.asset.kind !== kind) re(); };

// v17: anime colouring for the vertex-coloured tabs (flowers, grass, underwater): COLOR_0 repainted into a cool
// shadow band and a warm light band (core/anime.js), so the look exports to any engine
export const ANIME_KEYS = { anime: false, animeShadowShift: 28, animeLightShift: 12, animeSat: 1.25 };
export const animeOpts = (P) => ({ shadowShift: P.animeShadowShift ?? 28, lightShift: P.animeLightShift ?? 12, sat: P.animeSat ?? 1.25 });
export function animeSection(B, P, re) {
  for (const [k, v] of Object.entries(ANIME_KEYS)) P[k] ??= v;
  const A = B.section('Anime look', !!P.anime);
  A.check('Anime colours (painted light + shadow bands)', P, 'anime', () => { renderPanel(); re(); });
  if (P.anime) { A.slider('Shadow hue shift°', P, 'animeShadowShift', 0, 90, 1, re); A.slider('Light hue shift°', P, 'animeLightShift', -30, 60, 1, re); A.slider('Saturation', P, 'animeSat', 0.5, 2, 0.01, re); A.note('Repaints the baked colours (COLOR_0) from a fixed key light into two crisp bands — cool, deeper shadow and warm light — with pale highlights on top, so any engine shader shows it.'); }
}
export function windSection(B) {
  const L = B.section('Sun', false); // v28, shared like the wind: low and behind the plant shows light through the leaves
  L.slider('Sun height°', sunState, 'height', 5, 85, 1, () => placeSun()); L.slider('Sun direction°', sunState, 'turn', 0, 360, 1, () => placeSun());
  const W = B.section('Wind', false), w = windState;
  W.check('Animate preview', windState, 'animate', applyWind);
  W.slider('Strength', w, 'v', 0, 3, 0.05, applyWind);
  W.slider('Direction°', w, 'dirDeg', 0, 360, 1, applyWind);
  W.slider('Gusts', w, 'gust', 0, 2, 0.05, applyWind);
  W.slider('Gust size (m)', w, 'gustSize', 1, 40, 0.5, applyWind);
  W.slider('Gust speed', w, 'gustSpeed', 0, 8, 0.1, applyWind);
  W.slider('Bend', w, 'bend', 0, 3, 0.05, applyWind);
  W.slider('Leaf flutter', w, 'flutter', 0, 3, 0.05, applyWind);
  W.slider('Flutter speed', w, 'flutterSpeed', 0.2, 3, 0.05, applyWind);
  W.check('Cursor pushes plants', touch, 'on', () => { if (!touch.on) touch.over = false; });
  W.slider('Push strength', w, 'push', 0, 2, 0.05, () => {});
  W.slider('Push radius (m)', w, 'pushR', 0.1, 4, 0.05, () => { windU.uTouchR.value = w.pushR; });
  W.note('Gusts are a world-space noise field rolling downwind, so neighbouring plants and instances sway together. The bend keeps stem length, branch sway and flutter ride on top, shadows sway with the plant, and amplitude scales with plant height. Baked per vertex as <code>_WIND</code>: ' + Object.entries(WIND_ENCODING).map(([k, v]) => `<b>${k.toUpperCase()}</b> ${v}`).join(' · '));
}

function spriteSection(B) {
  const S = B.section('2D sprite (for 2D games)', spriteOpt.view);
  S.check('Show as 2D sprite', spriteOpt, 'view', () => { showAsset({ frame: true }); });
  S.select('Resolution', spriteOpt, 'px', [[256, '256 px'], [512, '512 px'], [1024, '1024 px'], [2048, '2048 px']], () => { spriteOpt.px = +spriteOpt.px; if (spriteOpt.view) showAsset(); });
  S.slider('Camera tilt°', spriteOpt, 'tilt', 0, 60, 1, () => { if (spriteOpt.view) showAsset(); });
  S.note('Rendered once, straight on, with an orthographic camera, then put on a quad (bottom-centre pivot, real size in metres). Patches give one sprite per variant as a sprite sheet. Export adds <code>_sprite.png</code>, <code>_sprite.glb</code> and <code>sprites.json</code>. The quad keeps <code>_WIND</code> so it can still sway.');
}
