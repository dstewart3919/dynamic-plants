// The grow cycle (v38): the plant is built at a row of ages with its own sliders turned down (core/growth.js), and the
// ages are played back as one smooth film. Every age has the same vertices in the same order, so between two of them the
// points simply travel. Expensive to prepare (a few seconds), then kept until the plant is changed.
import * as THREE from 'three';
import { $, el, toast } from './dom.js';
import { state } from './state.js';
import { TABS, renderPanel } from './panels.js';
import { scene, assetRoot, frameHooks, shadowsNow } from './viewport.js';
import { showHooks } from './view.js';
import { toGeometry } from './geometry.js';
import { windU, limbTone } from './shading.js';
import { phases } from '../core/growth.js';

const N = 22, SECONDS = 10, KEEP = new THREE.Vector2(0, 2), raf = () => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); });
export const grow = { root: null, film: null, t: 1, playing: false, busy: false, seconds: SECONDS };
const CROWN = ['uCrownC', 'uCrownR'], mats = (p) => [].concat(p.materials).filter((m) => m?.userData?.windAmp);

async function film(tab, say) {
  const A = state.asset, ages = Array.from({ length: N + 1 }, (_, i) => i / N), snaps = new Array(N + 1), shape = () => CROWN.map((k) => windU[k].value.clone());
  for (let n = 0; n <= N; n++) { // the grown one first: the others take their places from it
    const i = N - n; say(n / (N + 1)); await raf(); if (!grow.busy || state.asset !== A) return null;
    const a = tab.stage(ages[i]), parts = a.lods[0]; snaps[i] = { parts, crown: shape(), wind: parts.map((p) => mats(p).map((m) => m.userData.windAmp.value)) };
  }
  const names = [...new Set(snaps.flatMap((s) => s.parts.map((p) => p.name)))], root = new THREE.Group(), tracks = [];
  for (const name of names) {
    const at = snaps.map((s) => s.parts.findIndex((p) => p.name === name)), row = snaps.map((s, i) => s.parts[at[i]]), full = row[N], alike = (p) => !!p && p.geom.position.length === full.geom.position.length && p.geom.index.length === full.geom.index.length, ok = full ? row.map(alike) : [], T = { mats: row.map((p) => p?.materials), wind: snaps.map((s, i) => s.wind[at[i]]) };
    if (row.every((p) => !p || (p.instances && !p.instances.count))) continue; // a variant nobody uses
    if (ok.filter(Boolean).length > N * 0.4) {
      const g = toGeometry(own(full.geom), { full: true }); T.keys = [];
      for (const [k, a] of Object.entries(g.attributes)) { const rows = row.map((p, i) => (ok[i] ? read(p.geom, k) : null)); if (!rows[N]) continue; fill(rows, ok, k, ages); if (k.startsWith('piv')) carry(rows); if (!moves(k, rows)) continue; a.setUsage(THREE.DynamicDrawUsage); T.keys.push([a, rows, k === 'position' || k.startsWith('piv')]); }
      T.mesh = add(root, full, g);
    } else T.step = row.map((p) => (p ? add(root, p, toGeometry(p.geom)) : null));
    tracks.push(T);
  }
  if (A.ground) { const m = new THREE.Mesh(toGeometry(A.ground.geom), A.ground.materials); m.position.y = 0.003; m.receiveShadow = true; m.renderOrder = 1; root.add(m); }
  const top = Math.max(0.05, ...tracks.flatMap((T) => T.wind[N] || [])), u = Math.max(0, Math.min(1, (top - 0.1) / 0.14));
  return { steady: 1 + u * u * (3 - 2 * u), ages, crown: snaps.map((s) => s.crown), tracks, root, asset: A, key: keyOf(tab) };
}
// ages where something was left out for being tiny: in between the two nearest whole ones, or the first whole one made smaller
function fill(rows, ok, k, ages) {
  for (let i = 0; i <= N; i++) if (!ok[i]) { let a = i, b = i; while (a >= 0 && !ok[a]) a--; while (!ok[b]) b++; const A = rows[a], B = rows[b], s = k === 'position' ? phases(ages[i]).body / phases(ages[b]).body : 1; rows[i] = a >= 0 ? B.map((x, q) => A[q] + ((x - A[q]) * (i - a)) / (b - a)) : B.map((x) => x * s); }
}
// a limb's swing is timed by where it joins the trunk; while that place moves, the timing it will have when grown rides along in w
function carry(rows) {
  const half = (x) => THREE.DataUtils.fromHalfFloat(THREE.DataUtils.toHalfFloat(x)), F = rows[N], tone = new Float32Array(F.length / 4); for (let v = 0; v < tone.length; v++) tone[v] = 2 * (1 + 1024 * limbTone(half(F[v * 4]), half(F[v * 4 + 1]), half(F[v * 4 + 2]))) + 0.5;
  for (let i = 0; i <= N; i++) { const R = rows[i].slice(); for (let v = 0; v < tone.length; v++) R[v * 4 + 3] = tone[v] + 0.5 * R[v * 4 + 3]; rows[i] = R; }
}
const own = (g) => ({ ...g, position: g.position.slice(), normal: g.normal?.slice(), color: g.color?.slice(), wind: g.wind?.slice(), extra: g.extra && Object.fromEntries(Object.entries(g.extra).map(([k, [a, n]]) => [k, [a.slice(), n]])) });
const read = (g, k) => (k === 'uv' ? g.uv : g[k] || g.extra?.[k]?.[0]);
const moves = (k, rows) => { if (k === 'position' || k === 'normal') return true; const a = rows[N], e = k.startsWith('piv') ? 1e-4 : 0.04; for (const i of [0, N >> 1]) { const b = rows[i]; for (let q = 0; q < a.length; q += 7) if (Math.abs(a[q] - b[q]) > e) return true; } return false; };
function add(root, part, geo) {
  let m; const I = part.instances; if (I) { if (!I.count) return null; m = new THREE.InstancedMesh(geo, part.materials, I.count); m.instanceMatrix.array.set(I.matrices); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(I.colors), 3); } else m = new THREE.Mesh(geo, part.materials);
  m.frustumCulled = false; m.castShadow = !part.noShadow; m.receiveShadow = true; const d = [].concat(part.materials)[0]?.userData?.depthMat; if (d) m.customDepthMaterial = d;
  m.onBeforeRender = (r, s, c, g, mat) => { windU.uLodKeep.value.copy(KEEP); mat.uniformsNeedUpdate = true; }; root.add(m); return m;
}
const keyOf = (tab) => state.tab + JSON.stringify(tab.keep.live());

let turn = 0;
/** Show the film at t: 0 (sprout) … 1 (grown). */
export function growAt(t) {
  const F = grow.film; if (!F || !grow.root) return; grow.t = t = Math.max(0, Math.min(1, t)); const x = t * N, i = Math.min(N - 1, Math.floor(x)), f = x - i, near = f < 0.5 ? i : i + 1;
  // a curve through four ages, not a straight line between two: straight lines change speed with a small jerk at every age
  const h = Math.max(0, i - 1), l = Math.min(N, i + 2), w0 = f * (-0.5 + f * (1 - 0.5 * f)), w1 = 1 + f * f * (1.5 * f - 2.5), w2 = f * (0.5 + f * (2 - 1.5 * f)), w3 = f * f * (0.5 * f - 0.5), slow = !grow.playing || turn++ % 3 === 0;
  for (const T of F.tracks) {
    if (T.mesh) {
      for (const [a, rows, moving] of T.keys) { const A = rows[i], B = rows[i + 1], o = a.array; if (moving) { const Z = rows[h], C = rows[l]; for (let q = 0; q < o.length; q++) o[q] = w0 * Z[q] + w1 * A[q] + w2 * B[q] + w3 * C[q]; } else if (slow) for (let q = 0; q < o.length; q++) o[q] = A[q] + (B[q] - A[q]) * f; else continue; a.needsUpdate = true; } // shading may lag a frame or two behind
      T.mesh.material = T.mats[near];
    } else T.step.forEach((m, k) => { if (!m) return; m.visible = k === near; if (m.visible) m.scale.setScalar(phases(t).body / phases(F.ages[k]).body); }); // built differently at each age: the nearest one, at this age's size
    if (T.mats[near]) mats({ materials: T.mats[near] }).forEach((m, k) => { const at = (j) => T.wind[j]?.[k] ?? T.wind[near][k]; m.userData.windAmp.value = Math.max(0.005, w0 * at(h) + w1 * at(i) + w2 * at(i + 1) + w3 * at(l)); });
  }
  CROWN.forEach((k, q) => windU[k].value.lerpVectors(F.crown[i][q], F.crown[i + 1][q], f)); windU.uSteady.value = F.steady; if (!grow.playing) shadowsNow(); const s = $('#growT'); if (s) s.value = t;
}
function rest() { const F = grow.film; windU.uSteady.value = 0; for (const T of F.tracks) if (T.mats[N]) mats({ materials: T.mats[N] }).forEach((m, k) => { m.userData.windAmp.value = T.wind[N][k]; }); CROWN.forEach((k, q) => windU[k].value.copy(F.crown[N][q])); }
const btn = (text, on) => { const b = $('#btnGrow'); if (b) { b.textContent = text; b.classList.toggle('on', on); } };
/** Back to the plant itself. */
export function stopGrow() { if (grow.busy) { grow.busy = false; btn('🌱 Grow', false); } if (!grow.root) return; rest(); scene.remove(grow.root); grow.root = null; grow.playing = false; assetRoot.visible = true; $('#growBar')?.remove(); btn('🌱 Grow', false); shadowsNow(); }
function forget() { stopGrow(); if (grow.film) { grow.film.root.traverse((o) => o.geometry?.dispose()); grow.film = null; } }
showHooks.push(() => { if (grow.film && grow.film.asset !== state.asset) forget(); else stopGrow(); });
frameHooks.push((dt) => { if (grow.root && grow.playing) { growAt(grow.t + Math.min(0.1, dt) / grow.seconds); if (grow.t >= 1) { grow.playing = false; label(); } } });

const label = () => { const b = $('#growPlay'); if (b) b.textContent = grow.playing ? '⏸' : grow.t >= 1 ? '↻' : '▶'; };
function bar(tab) {
  $('#growBar')?.remove(); const own = !!(tab.regen || tab.ownAge);
  $('#view').append(el('div', { id: 'growBar' },
    el('button', { id: 'growPlay', title: 'Play or pause', onclick: () => { if (!grow.playing && grow.t >= 1) grow.t = 0; grow.playing = !grow.playing; label(); } }, '⏸'),
    el('input', { id: 'growT', type: 'range', min: 0, max: 1, step: 0.001, value: 0, 'aria-label': 'Age', oninput: (e) => { grow.playing = false; label(); growAt(+e.target.value); } }),
    own ? el('button', { title: 'Make the plant this old', onclick: () => { const g = Math.max(0.02, grow.t); stopGrow(); if (tab.ownAge) { tab.ownAge(g); return; } const P = tab.keep.live(); if (g * (P.growth ?? 1) < 0.995) P.growth = +(g).toFixed(2); else delete P.growth; renderPanel(); tab.regen(); } }, 'Keep this age') : '',
    el('button', { title: 'Back to the plant', onclick: () => stopGrow() }, '✕')));
}
/** The button: get the film ready if it is not, then play it. */
export async function toggleGrow() {
  if (grow.root || grow.busy) return stopGrow(); const tab = TABS[state.tab], P = tab?.keep?.live(); if (!tab?.stage || !state.asset) return toast('Nothing here to grow.', true);
  if (grow.film && (grow.film.asset !== state.asset || grow.film.key !== keyOf(tab))) forget(); if (P.growth !== undefined) toast('Growing it to full size: the Growth slider is part-way.');
  if (!grow.film) { grow.busy = true; btn('🌱 0 %', true); try { const F = await film(tab, (q) => btn(`🌱 ${Math.round(q * 100)} %`, true)); if (!F) { btn('🌱 Grow', false); grow.busy = false; return; } grow.film = F; } catch (e) { grow.busy = false; btn('🌱 Grow', false); toast(`It could not grow: ${e.message}.`, true); return; } grow.busy = false; }
  grow.root = grow.film.root; scene.add(grow.root); assetRoot.visible = false; btn('🌱 Stop', true); bar(tab); grow.playing = true; growAt(0);
}
