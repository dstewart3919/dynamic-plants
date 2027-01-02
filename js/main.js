// DynamicPlants — procedural trees, bushes, flowers, grass and underwater plants for games. three.js front end.
// Layout: core/ = pure-JS generators (no three) · app/ = viewport, shading, bakers, export, panels · app/tabs/ = one file per tab.
import { $, busy, toast } from './app/dom.js';
import { state } from './app/state.js';
import { scene, camera, controls, startLoop, frame } from './app/viewport.js';
import { showAsset, applyWire, frameAsset, ensureLods } from './app/view.js';
import { TABS, registerTab, renderPanel } from './app/panels.js';
import { treesTab, bushesTab } from './app/tabs/foliage.js';
import { toggleSlice, toggleBlast, resetTree } from './app/destruct.js';
import { openSaved, openPlant } from './app/share.js';

// v31 faster start: only what the first tree needs is loaded with the page. The other tabs, the exporter, the preset
// browser and the tests come when they are asked for, or quietly once the first plant is on screen.
const catalog = (k) => () => import('./app/tabs/catalog.js').then((m) => m[k]);
const LATER = {
  flowers: () => import('./app/tabs/flowers.js').then((m) => m.flowersTab), grass: () => import('./app/tabs/grass.js').then((m) => m.grassTab),
  underwater: () => import('./app/tabs/underwater.js').then((m) => m.underwaterTab), alien: () => import('./app/tabs/alien.js').then((m) => m.alienTab),
  ferns: catalog('fernsTab'), mushrooms: catalog('mushroomsTab'), moss: catalog('mossTab'), crops: catalog('cropsTab'), tropical: catalog('tropicalTab'), climbers: catalog('climbersTab'), leaves: catalog('leavesTab'), produce: () => import('./app/tabs/produce.js').then((m) => m.produceTab),
};
const loading = {};
const loadTab = (id) => (loading[id] ??= LATER[id] ? LATER[id]().then((tab) => { registerTab(id, tab); if (state.tab === id) renderPanel(); }).catch((e) => { delete loading[id]; toast(`This tab could not load (${e.message}). Try again.`, true); }) : Promise.resolve());
registerTab('trees', treesTab); registerTab('bushes', bushesTab);
for (const id of Object.keys(LATER)) registerTab(id, { later: true, panel(B) { B.note('Loading…'); loadTab(id); } });
const loadAll = () => Promise.all([...Object.keys(LATER).map(loadTab), exporter(), browser()]);
const exporter = () => import('./app/export.js'), browser = () => import('./app/browser.js');

for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => {
  state.tab = b.dataset.tab;
  if (location.hash !== '#' + state.tab) history.replaceState(null, '', '#' + state.tab);
  renderPanel();
});
$('#btnWire').addEventListener('click', (e) => { state.wire = !state.wire; e.currentTarget.classList.toggle('on', state.wire); applyWire(); });
$('#btnUV').addEventListener('click', (e) => { state.checker = !state.checker; e.currentTarget.classList.toggle('on', state.checker); showAsset(); });
$('#btnFrame').addEventListener('click', () => frameAsset());
$('#btnExport').addEventListener('click', () => exporter().then((m) => m.openExport()));
$('#btnBrowse').addEventListener('click', async () => { await loadTab(state.tab); (await browser()).openBrowser(); });
$('#btnAutoLod').addEventListener('click', (e) => { const btn = e.currentTarget; busy('Building LODs…', () => { state.autoLod = !state.autoLod; btn.classList.toggle('on', state.autoLod); const a = state.asset; if (a && state.autoLod) ensureLods(a); showAsset(); }); });
$('#btnLods').addEventListener('click', () => busy('Building LODs…', () => { const a = state.asset; if (!a) return; ensureLods(a); state.viewLod = a.lods.length - 1; showAsset(); }));
$('#btnSpeed').addEventListener('click', async (e) => { const b = e.currentTarget; b.classList.toggle('on', (await import('./app/perf.js')).togglePerf()); });

$('#btnSaved').addEventListener('click', async () => { await loadTab(state.tab); openSaved(loadTab); });
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#p=')) openPlant(location.hash, loadTab); });
$('#btnGrow').addEventListener('click', async () => { await loadTab(state.tab); (await import('./app/grow.js')).toggleGrow(); });
for (const b of document.querySelectorAll('#toolbar button:not(#btnGrow), #btnExport')) b.addEventListener('click', () => { if ($('#growBar')) $('#growBar').lastChild.click(); }, true); // any other tool works on the plant itself
$('#btnZoom').addEventListener('click', async () => { try { (await import('./app/superzoom.js')).toggleZoom(); } catch (e) { toast(`Super zoom could not load (${e.message}). Try again.`, true); } }); // v42
for (const b of document.querySelectorAll('#toolbar button:not(#btnZoom), #btnExport, #tabs button')) b.addEventListener('click', () => { if (window.__superzoom) import('./app/superzoom.js').then((m) => m.toggleZoom(false)); }, true);
$('#btnSlice').addEventListener('click', () => toggleSlice());
for (const k of ['small', 'large']) $(`#btnBlast${k}`).addEventListener('click', () => toggleBlast(k));
$('#btnRestore').addEventListener('click', () => resetTree());

startLoop();
const startTab = (location.hash || '').slice(1).replace('foliage', 'trees');  // #trees | #bushes | #flowers | #grass | #underwater
if (TABS[startTab]) state.tab = startTab;
if (!location.hash.startsWith('#p=')) renderPanel(); else openPlant(location.hash, loadTab).then((ok) => { if (!ok) renderPanel(); });
const selfTest = async (o) => { await loadAll(); return (await import('./app/selftest.js')).selfTest(o); };
window.__foundry = { get ocean() { return TABS.underwater.oceanOpt; }, state, scene, camera, controls, tabs: TABS, exportAsset: async () => (await exporter()).exportAsset(), frame, selfTest, loadAll, overdraw: async (o) => { await loadAll(); return (await import('./app/overdrawtest.js')).overdraw(o); } };
{ const wait = () => (state.asset ? setTimeout(() => loadAll().then(() => import('./app/warm.js')).then((m) => m.warm()).catch(() => {}), 700) : setTimeout(wait, 200)); wait(); }
if (new URLSearchParams(location.search).has('selftest')) setTimeout(() => selfTest(), 500);
