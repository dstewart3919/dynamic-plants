// DynamicPlants — procedural trees, bushes, flowers, grass and underwater plants for games. three.js front end.
// Layout: core/ = pure-JS generators (no three) · app/ = viewport, shading, bakers, export, panels · app/tabs/ = one file per tab.
import { $, busy } from './app/dom.js';
import { state } from './app/state.js';
import { scene, camera, controls, startLoop, frame } from './app/viewport.js';
import { showAsset, applyWire, frameAsset, ensureLods } from './app/view.js';
import { openBrowser } from './app/browser.js';
import { oceanOpt } from './app/ocean.js';
import { exportAsset, openExport } from './app/export.js';
import { TABS, registerTab, renderPanel } from './app/panels.js';
import { treesTab, bushesTab } from './app/tabs/foliage.js';
import { flowersTab } from './app/tabs/flowers.js';
import { grassTab } from './app/tabs/grass.js';
import { underwaterTab } from './app/tabs/underwater.js';
import { alienTab } from './app/tabs/alien.js';
import { fernsTab, mushroomsTab, mossTab, cropsTab, tropicalTab, climbersTab, leavesTab } from './app/tabs/catalog.js';
import { togglePerf } from './app/perf.js';
import { selfTest } from './app/selftest.js';

registerTab('trees', treesTab);
registerTab('bushes', bushesTab);
registerTab('flowers', flowersTab);
registerTab('grass', grassTab);
registerTab('underwater', underwaterTab);
registerTab('alien', alienTab);
for (const [id, tab] of Object.entries({ ferns: fernsTab, mushrooms: mushroomsTab, moss: mossTab, crops: cropsTab, tropical: tropicalTab, climbers: climbersTab, leaves: leavesTab })) registerTab(id, tab); // v22 catalogue tabs

for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => {
  state.tab = b.dataset.tab;
  if (location.hash !== '#' + state.tab) history.replaceState(null, '', '#' + state.tab);
  renderPanel();
});
$('#btnWire').addEventListener('click', (e) => { state.wire = !state.wire; e.currentTarget.classList.toggle('on', state.wire); applyWire(); });
$('#btnUV').addEventListener('click', (e) => { state.checker = !state.checker; e.currentTarget.classList.toggle('on', state.checker); showAsset(); });
$('#btnFrame').addEventListener('click', () => frameAsset());
$('#btnExport').addEventListener('click', () => openExport());
$('#btnBrowse').addEventListener('click', () => openBrowser());
$('#btnAutoLod').addEventListener('click', (e) => { const btn = e.currentTarget; busy('Building LODs…', () => { state.autoLod = !state.autoLod; btn.classList.toggle('on', state.autoLod); const a = state.asset; if (a && state.autoLod) ensureLods(a); showAsset(); }); });
$('#btnLods').addEventListener('click', () => busy('Building LODs…', () => { const a = state.asset; if (!a) return; ensureLods(a); state.viewLod = a.lods.length - 1; showAsset(); }));
$('#btnSpeed').addEventListener('click', (e) => e.currentTarget.classList.toggle('on', togglePerf()));

startLoop();
const startTab = (location.hash || '').slice(1).replace('foliage', 'trees');  // #trees | #bushes | #flowers | #grass | #underwater
if (TABS[startTab]) state.tab = startTab;
renderPanel();
window.__foundry = { ocean: oceanOpt, state, scene, camera, controls, tabs: TABS, exportAsset, frame, selfTest };
if (new URLSearchParams(location.search).has('selftest')) setTimeout(() => selfTest(), 500);
