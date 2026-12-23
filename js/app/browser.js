// Preset browser (v17): a grid of thumbnails for the current tab's presets. Thumbnails render one at a time in
// the background (build the preset with tab.build, draw its LOD0 into a small render target) and are kept for the
// session; click one to pick that preset. Closing restores the panel's own asset.
import * as THREE from 'three';
import { $, el, toast } from './dom.js';
import { state } from './state.js';
import { TABS, renderPanel } from './panels.js';
import { renderer, scene } from './viewport.js';
import { windU } from './shading.js';
import { toGeometry } from './geometry.js';

const thumbs = new Map(); let run = 0, dirty = false;
const PX = 192;
function thumbOf(a) {
  const tmp = new THREE.Scene(); tmp.environment = scene.environment;
  tmp.add(new THREE.HemisphereLight(0xe6eeff, 0x4a4030, 1.25)); const dl = new THREE.DirectionalLight(0xfff2dd, 1.4); dl.position.set(3, 6, 4); tmp.add(dl);
  const m4 = new THREE.Matrix4(), col = new THREE.Color(), made = [];
  for (const p of a.lods[0]) {
    let mesh;
    if (p.instances) { const n = p.instances.count; if (!n) continue; mesh = new THREE.InstancedMesh(toGeometry(p.geom), p.materials, n); for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, m4.fromArray(p.instances.matrices, i * 16)); mesh.setColorAt(i, col.fromArray(p.instances.colors, i * 3)); } }
    else mesh = new THREE.Mesh(toGeometry(p.geom), p.materials);
    mesh.frustumCulled = false; tmp.add(mesh); made.push(mesh);
  }
  if (a.ground) { const g = new THREE.Mesh(toGeometry(a.ground.geom), a.ground.materials); tmp.add(g); made.push(g); }
  const b = a.bounds ? new THREE.Box3(new THREE.Vector3(...a.bounds.min), new THREE.Vector3(...a.bounds.max)) : new THREE.Box3().setFromObject(tmp);
  const c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() / 2 || 1;
  const cam = new THREE.PerspectiveCamera(35, 1, r / 50, r * 20); cam.position.copy(c).add(new THREE.Vector3(0.75, 0.35, 1).normalize().multiplyScalar(r / Math.sin((35 * Math.PI) / 360) * 1.02)); cam.lookAt(c);
  const rt = new THREE.WebGLRenderTarget(PX, PX); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const buf = new Uint8Array(PX * PX * 4), prevWind = windU.uWind.value, prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  windU.uWind.value = windU.uStrip.value = 0; const prevOcean = windU.uOcean.value; windU.uOcean.value = 0; /* no caustics / haze in baked images */ windU.uLodKeep.value.set(0, 2);
  try { renderer.setRenderTarget(rt); renderer.setClearColor(0x1b1f26, 1); renderer.clear(); renderer.render(tmp, cam); renderer.readRenderTargetPixels(rt, 0, 0, PX, PX, buf); }
  finally { renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevAlpha); windU.uWind.value = prevWind; windU.uOcean.value = prevOcean; rt.dispose(); made.forEach((m) => m.geometry.dispose()); }
  const cv = document.createElement('canvas'); cv.width = cv.height = PX; const g = cv.getContext('2d'), im = g.createImageData(PX, PX);
  for (let y = 0; y < PX; y++) im.data.set(buf.subarray((PX - 1 - y) * PX * 4, (PX - y) * PX * 4), y * PX * 4);
  g.putImageData(im, 0, 0);
  return cv.toDataURL('image/jpeg', 0.85);
}
function pick(name) {
  closeBrowser(false);
  if (TABS[state.tab]?.pick) return TABS[state.tab].pick(name); // v20: tabs whose presets are not a select option
  const sel = [...document.querySelectorAll('#panel select')].find((s) => [...s.options].some((o) => o.value === name));
  if (sel) { sel.value = name; sel.dispatchEvent(new Event('change')); }
}
export function closeBrowser(restore = true) {
  run++; $('#browser')?.remove(); $('#browserScrim')?.remove();
  if (restore && dirty) { dirty = false; state.asset = null; renderPanel(); }
  dirty = false;
}
export async function openBrowser() {
  closeBrowser(); const my = ++run, tab = TABS[state.tab]; if (!tab) return;
  if (tab.ready) { try { await tab.ready(); } catch (e) { return toast(`Could not load: ${e.message}`, true); } }
  const names = tab.presets(), grid = el('div', { class: 'bgrid' });
  const box = el('div', { id: 'browser' }, [el('div', { class: 'bhead' }, [el('b', {}, `${state.tab[0].toUpperCase() + state.tab.slice(1)} — ${names.length} presets`), el('span', { class: 'note', id: 'bprog' }, ''), el('button', { class: 'btn', onclick: () => closeBrowser() }, 'Close')]), grid]);
  document.body.append(el('div', { class: 'scrim', id: 'browserScrim', onclick: () => closeBrowser() }), box);
  const cards = names.map((n) => { const img = el('img', { alt: n }); const k = `${state.tab}|${n}`; if (thumbs.has(k)) img.src = thumbs.get(k); const c = el('button', { class: 'bcard', onclick: () => pick(n) }, [img, el('span', {}, n)]); grid.append(c); return [n, img, k]; });
  let done = cards.filter(([, , k]) => thumbs.has(k)).length;
  for (const [n, img, k] of cards) {
    if (thumbs.has(k)) continue;
    $('#bprog') && ($('#bprog').textContent = `rendering ${done + 1} / ${names.length}…`);
    await new Promise((r) => setTimeout(r, 30)); if (my !== run) return;
    try { dirty = true; const a = tab.build(n); const url = thumbOf(a); thumbs.set(k, url); img.src = url; } catch (e) { console.warn('thumbnail', n, e); }
    done++;
  }
  if ($('#bprog')) $('#bprog').textContent = '';
}
