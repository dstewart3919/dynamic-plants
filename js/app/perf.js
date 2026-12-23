// Speed panel (v24): frame rate, draw calls and triangles as drawn, a stress test (a forest of the current tree) and
// "Measure", which times real renders with the graphics card forced to finish and says what the time goes on.
import { $, el, busy } from './dom.js';
import { state } from './state.js';
import { renderer, scene, camera, frameHooks, view, shadowPace } from './viewport.js';
import { stressForest } from './tabs/foliage.js';
import { viewInfo } from './view.js';

let box = null, last = 0, acc = 0, n = 0, shownAt = 0, slow = 0;
const nf = (x) => Math.round(x).toLocaleString();
frameHooks.push(() => {
  if (!box) { last = 0; return; }
  const t = performance.now(); if (last) { const d = t - last; acc += d; n++; slow = Math.max(slow, d); } last = t;
  if (t - shownAt < 500 || !n) return;
  const ms = acc / n, I = renderer.info.render, F = viewInfo.forest?.stats;
  box.querySelector('#perfLive').textContent = `${(1000 / ms).toFixed(0)} fps · ${ms.toFixed(1)} ms (worst ${slow.toFixed(0)})\n${nf(I.calls)} draw calls · ${nf(I.triangles)} tris incl. shadows` + (F ? `\nforest: ${F.drawn} of ${F.total} in view · by detail level ${F.perLod.join(' / ')}` : '');
  acc = n = slow = 0; shownAt = t;
});
// median time of one finished render; readPixels makes the card finish before the clock stops
function time(reps = 9) {
  const gl = renderer.getContext(), px = new Uint8Array(4), T = [];
  for (let i = 0; i < reps + 2; i++) { const t = performance.now(); renderer.render(scene, camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i > 1) T.push(performance.now() - t); }
  return T.sort((a, b) => a - b)[T.length >> 1];
}
export function measure() {
  const pr = renderer.getPixelRatio(), r = view.getBoundingClientRect(), size = (k) => { renderer.setPixelRatio(pr * k); renderer.setSize(r.width, r.height, false); };
  const out = {};
  try {
    renderer.shadowMap.autoUpdate = true; out.full = time(); renderer.shadowMap.autoUpdate = false; out.noShadow = time(); renderer.shadowMap.autoUpdate = true;
    size(0.5); out.half = time();
  } finally { renderer.shadowMap.autoUpdate = true; size(1); }
  const k = 1 - 1 / shadowPace.every; const cut = (out.full - out.noShadow) * k; out.full -= cut; out.half -= cut; // shadows are only redrawn every few frames
  out.pixels = Math.max(0, Math.min(1, (out.full - out.half) / 0.75 / out.full)); out.shadow = Math.max(0, (out.full - out.noShadow) / out.full); // half the resolution = a quarter of the pixels
  out.verdict = out.pixels > 0.55 ? 'Limited by pixels: leaf layers and resolution. Trimmed cards and fewer, fuller cards help most.' : out.pixels < 0.3 ? 'Limited by triangles and draw calls: lower Detail, a triangle budget or Auto LOD help most.' : 'Balanced between pixels and triangles.';
  return out;
}
export function togglePerf() {
  if (box) { box.remove(); box = null; return false; }
  const note = el('div', { id: 'perfNote' }), run = (k) => { if (!['trees', 'bushes'].includes(state.tab)) { note.textContent = 'The stress test plants trees: open Trees or Bushes first.'; return; } note.textContent = ''; stressForest(k); };
  box = el('div', { id: 'perf' }, el('div', { id: 'perfLive' }, '…'), el('div', {},
    el('button', { onclick: () => busy('Measuring…', () => { const m = measure(); note.textContent = `One frame ${m.full.toFixed(1)} ms · pixels ${(m.pixels * 100).toFixed(0)}% · shadows ${(m.shadow * 100).toFixed(0)}%\n${m.verdict}`; }) }, 'Measure'),
    el('button', { onclick: () => run(100) }, '100 trees'), el('button', { onclick: () => run(500) }, '500 trees'), el('button', { onclick: () => run(0) }, 'One tree')), note);
  $('#view').append(box); return true;
}
