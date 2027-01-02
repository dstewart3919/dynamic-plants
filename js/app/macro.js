// The close-up level (v43): what a flower, fern, crop or grass becomes when the camera is within about a hand's width.
// Fetched the first time the camera gets that near. Each plant beside the camera is taken out of its instanced draw and
// drawn by itself: rebuilt smooth (core/fine.js, in the worker), with veins, folds and cells worked out per pixel, real
// hairs and pollen round the spot you look at, and a near plane that follows. It grows out of the plain plant, so nothing
// jumps; when the camera leaves, all of it is dropped. The ordinary materials and meshes are not touched, so a plant
// that is not being looked at costs exactly what it did before.
import * as THREE from 'three';
import { state } from './state.js';
import { renderer, camera, controls, canvas, assetRoot, scene, view } from './viewport.js';
import { windify, glowify } from './shading.js';
import { closeMesh, sheets, closeOpt } from './leafclose.js';
import { THROUGH } from './flowermat.js';
import { MICRO } from './microglsl.js';
import { toGeometry } from './geometry.js';
import { el } from './dom.js';

export const REACH = 0.34; // metres from a plant at which it starts to be rebuilt
const VERT = 'attribute vec4 surf;\nattribute vec4 mpos;\nattribute vec3 cnor;\nuniform float uFine, uCalm;\nvarying vec4 vSurf;\nvarying float vKind;\n';
const FRAG = `varying vec4 vSurf; varying float vKind; uniform float uFine, uSheet;
${MICRO}`;
// painted petals (flowertex.js): past the sheet's own sharpness its veins are taken out and drawn again from the same formula
const VEINS = `uniform vec2 uVeins;
float petalVeins(float s, float t, float pt) { float z = mn(vec2(s * 5.0, t * 1.6 + 3.0), 3.0).x, e = 0.0; for (int k = 0; k < 3; k++) { float n = uVeins.x * exp2(float(k)), a = (t + 1.0) * 0.5 * n + z * 0.55, d = (fract(a) - 0.5) * 2.0 / n, w = 0.024 / (1.0 + 0.7 * float(k)) + pt; e = max(e, smoothstep(0.02 + 0.2 * float(k), 0.16 + 0.26 * float(k), s) * (1.0 - 0.6 * smoothstep(0.9, 1.0, s)) * smoothstep(w, w * 0.2, abs(d)) * (1.0 - 0.18 * float(k))); } return e; }
`, SHARP = `
  { vec2 tx = fwidth(vMapUv) * vec2(textureSize(map, 0)); float near = smoothstep(0.75, 0.3, max(tx.x, tx.y)) * uFine; if (kind > 1.5 && kind < 2.5 && near > 0.0 && vSurf.z >= 0.0) { float L0 = petalVeins(vSurf.z, vSurf.w, 2.0 / 484.0), L1 = petalVeins(vSurf.z, vSurf.w, fwidth(vSurf.w)); diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.0), vec3(0.72, 0.5, 0.6), L1 * uVeins.y * 0.8) / mix(vec3(1.0), vec3(0.72, 0.5, 0.6), L0 * uVeins.y * 0.8), near); } }`;
const MAIN = `
#ifndef MAC_THIN
  float leafThin = MAC_LIGHT;
#endif
  vec2 mG = vec2(0.0); float mR = MAC_ROUGH, kind = floor(vKind + 0.001), halfW = fract(vKind);
  { vec2 qx = dFdx(vSurf.xy), qy = dFdy(vSurf.xy); float px = max(length(dFdx(vViewPosition)), length(dFdy(vViewPosition))), al = 1.0; vec3 add = vec3(0.0);
    if (kind < 5.5 && px < 0.0012) { micro(vSurf.xy, MIC_TEX > 0.5 || (uSheet > 0.5 && kind < 1.5) ? -1.0 : vSurf.z, MIC_TEX > 0.5 ? 0.0 : vSurf.w, kind, halfW, px, mG, al, mR, leafThin, add); diffuseColor.rgb = diffuseColor.rgb * mix(1.0, al, uFine) + add * uFine; mG *= uFine; } }`;
const BUMP = `
  if (mG != vec2(0.0)) { vec3 P = -vViewPosition, sx = dFdx(P), sy = dFdy(P), r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1); if (abs(dt) > 1e-20) { vec2 qx = dFdx(vSurf.xy), qy = dFdy(vSurf.xy); vec3 gx = (r1 * qx.x + r2 * qy.x) / dt, gy = (r1 * qx.y + r2 * qy.y) / dt; float calm = smoothstep(0.05, 0.35, abs(dot(normal, normalize(P)))); normal = normalize(normal + (gx * mG.x + gy * mG.y) * calm / max(1.0, max(length(gx), length(gy)) * 0.7)); } }`;
function nearMaterial(base, hair) { // the same plant material, built again with the close-up in it
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: hair ? THREE.FrontSide : THREE.DoubleSide, roughness: hair ? 0.55 : base.roughness }); for (const k of ['windAmp', 'windBody', 'windPivot']) m.userData[k] = base.userData[k];
  const skin = !hair && base.userData.sheet; if (skin) { Object.assign(m, { map: base.map, normalMap: base.normalMap, roughnessMap: base.roughnessMap, aoMap: base.aoMap, aoMapIntensity: base.aoMapIntensity, roughness: base.roughness, metalness: 0 }); m.userData.follows = base; }
  const U = { uVeins: { value: new THREE.Vector2(skin?.spec.veins ?? 6, skin?.spec.vein ?? 0.5) }, uFine: { value: 0 }, uSheet: { value: 0 }, uCalm: { value: 1 } }; m.userData.macro = U; m.name = `${base.name}_near`; windify(m, 1, false, true); const sheet = !hair && base.userData.closeMesh; if (sheet) { closeMesh(m); U.uSheet.value = 1; m.userData.closeMesh.uLeafDet.value = sheet.uLeafDet.value; } if (!hair) m.defines = { ...m.defines, LEAF_CLOSE: '' }; if (/-glow/.test(base.customProgramCacheKey()) && !hair) glowify(m, { value: 1 });
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r); Object.assign(sh.uniforms, U); let v = sh.vertexShader.replace('attribute vec2 leafc;\n', '').replace('attribute vec2 lodF;', '#define lodF vec2(0.0)').replace('attribute vec4 pivA;', '#define pivA vec4(0.0)').replace('attribute vec4 pivB;', '#define pivB vec4(0.0)') /* limbs and forest fades these plants do not have: a card takes 16 inputs at most */.replace('vLeafC = leafc;', 'vLeafC = surf.z < -0.5 ? vec2(-1.0) : vec2(surf.z, surf.w * 0.5 + 0.5);');
    sh.vertexShader = VERT + v.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = normalize(mix(cnor, objectNormal, uFine));').replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += mpos.xyz * (1.0 - uFine); vSurf = surf; vKind = mpos.w; vec3 atRest = transformed;').replace('#include <project_vertex>', '  transformed = mix(atRest, transformed, uCalm); // the air stills as the eye comes near\n#include <project_vertex>'); if (hair) return;
    sh.fragmentShader = (skin ? '#define MIC_TEX 1.0\n' : '') + FRAG + (skin ? VEINS : '') + (sheet ? '#define MAC_THIN\n' : '') + `#define MAC_LIGHT ${skin ? THROUGH : '1.0'}\n#define MAC_ROUGH ${skin ? 'texture2D(roughnessMap, vRoughnessMapUv).g' : 'roughness'}\n` + sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, mR, uFine);').replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${BUMP}`).replace('#include <alphatest_fragment>', `${MAIN}${skin ? SHARP : ''}\n#include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => key + (hair ? '-hair43' : skin ? '-near44t' : '-near43'); return m;
}

// ---------- which plants are near, and what is made for them
const slots = new Map(), fineOf = new Map(), m4 = new THREE.Matrix4(), v3 = new THREE.Vector3(), inv = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0); let asset = null, group = null, busy = false, clock = 0, serial = 0, kept = null, ruler = null, tried = 0;
const fine = (g) => { let f = fineOf.get(g); if (!f) { const key = `f${++serial}`; fineOf.set(g, f = { key, out: null }); const plain = { position: g.position, normal: g.normal, color: g.color, colorSize: g.colorSize, wind: g.wind, index: g.index, grids: g.grids, height: g.height, uv: g.uv, extra: g.extra && Object.fromEntries(Object.entries(g.extra).filter(([k]) => k === 'glow' || k === 'leafc')) }; f.p = sheets('fine', [plain, key]).then((o) => { f.out = o; return o; }).catch(() => { fineOf.delete(g); }); } return f; };
function makeSlot(mesh, i, id) { // one plant beside the camera
  const s = { id, mesh, i, geom: mesh.userData.plain, grow: 0, gone: false, node: null, m: new THREE.Matrix4(), hair: null, spot: null }; mesh.getMatrixAt(i, s.m); slots.set(id, s);
  fine(s.geom).p.then(async (f) => {
    if (!f || s.gone) return; const near = s.mat = nearMaterial(mesh.material); s.fine = f; const geo = toGeometry(f, { full: true }), node = s.node = new THREE.InstancedMesh(geo, near, 1); node.setMatrixAt(0, s.m); const c = new THREE.Color(1, 1, 1); if (mesh.instanceColor) mesh.getColorAt(i, c); node.setColorAt(0, c); s.tint = c; node.frustumCulled = false; node.castShadow = true; node.receiveShadow = true; node.customDepthMaterial = mesh.customDepthMaterial; node.name = `${mesh.name}_near`; node.userData.near = s; node.onBeforeRender = mesh.onBeforeRender;
    await ready(node); if (s.gone || !mesh.parent) { geo.dispose(); return; } group.add(node); mesh.setMatrixAt(i, m4.copy(ZERO)); mesh.instanceMatrix.needsUpdate = true; s.on = true; // from here on it is drawn by itself
  }).catch((e) => console.warn('close-up', e));
}
async function ready(node) { const g = new THREE.Group(); g.add(node); try { await renderer.compileAsync(g, camera, scene); } catch { /* it is compiled on first use instead */ } g.remove(node); } // no frame waits for the new shader
function endSlot(s) { s.gone = true; slots.delete(s.id); if (s.on && s.mesh.parent) { s.mesh.setMatrixAt(s.i, s.m); s.mesh.instanceMatrix.needsUpdate = true; } for (const o of [s.node, s.hair]) if (o) { o.parent?.remove(o); o.geometry.dispose(); o.material.dispose(); } }
function hairs(s, at) { // round the spot being looked at, again when it has moved on
  if (s.making || (s.spot && s.spot.distanceTo(at) < 0.007)) return; s.making = true; s.spot = at.clone(); const P = state.asset?.info?.params || {};
  sheets('hairs', [fineOf.get(s.geom).key, at.toArray(), 0.028, { hairy: P.hairy ?? 1 }]).then((h) => {
    s.making = false; if (!h || s.gone || !h.index.length) return; const geo = toGeometry(h, { full: true }); if (s.hair) { s.hair.geometry.dispose(); s.hair.geometry = geo; return; }
    const o = s.hair = new THREE.InstancedMesh(geo, nearMaterial(s.mesh.material, true), 1); o.setMatrixAt(0, s.m); o.setColorAt(0, s.tint); o.frustumCulled = false; o.receiveShadow = true; o.onBeforeRender = s.mesh.onBeforeRender; o.name = 'hairs'; ready(o).then(() => { if (s.gone) { geo.dispose(); return; } group.add(o); });
  }).catch(() => { s.making = false; });
}
// a ray against the fine plants: only the runs of triangles whose sphere it passes through
const ray = new THREE.Raycaster(), mid = new THREE.Vector2(), R = new THREE.Ray(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), H = new THREE.Vector3();
function hit(x, y) {
  mid.set(x, y); ray.setFromCamera(mid, camera); let best = null;
  for (const s of slots.values()) { if (!s.on) continue; const f = s.fine, P = f.position, I = f.index, Q = f.pieces; R.copy(ray.ray).applyMatrix4(inv.copy(s.m).invert());
    for (let q = 0; q < Q.length; q += 6) { A.set(Q[q + 2], Q[q + 3], Q[q + 4]); if (R.distanceSqToPoint(A) > Q[q + 5] * Q[q + 5]) continue;
      for (let t = Q[q]; t < Q[q + 1]; t += 3) { if (!R.intersectTriangle(A.fromArray(P, I[t] * 3), B.fromArray(P, I[t + 1] * 3), C.fromArray(P, I[t + 2] * 3), false, H)) continue; const p = H.clone().applyMatrix4(s.m), d = p.distanceTo(camera.position); if (d < 1.2 && (!best || d < best.distance)) best = { distance: d, point: p, s, local: H.clone() }; } } }
  return best;
}
// the nearest runs of triangles first: what lies behind a petal is then skipped before its surface is worked out
function order(s) {
  const Q = s.fine.pieces, I = s.fine.index, n = Q.length / 6, e = A.copy(camera.position).applyMatrix4(inv.copy(s.m).invert()); if (s.eye && s.eye.distanceTo(e) < 0.02 + 0.1 * (s.far ?? 1)) return; s.eye = e.clone(); const k = Array.from({ length: n }, (_, i) => i), d = k.map((i) => Math.hypot(Q[i * 6 + 2] - e.x, Q[i * 6 + 3] - e.y, Q[i * 6 + 4] - e.z) - Q[i * 6 + 5] * 0.5); k.sort((a, b) => d[a] - d[b]);
  const X = s.node.geometry.index, T = s.sorted ??= new Uint32Array(I.length); let o = 0; for (const i of k) { T.set(I.subarray(Q[i * 6], Q[i * 6 + 1]), o); o += Q[i * 6 + 1] - Q[i * 6]; } if (X.array === I) { s.node.geometry.setIndex(new THREE.BufferAttribute(T, 1)); } else X.needsUpdate = true;
}
/** Every frame while it is loaded; `near` = the plants within reach, nearest first: [{ mesh, i, d }]. → true while there is something to do */
export function macroFrame(dt, near) {
  if (state.asset !== asset || (group && !group.parent)) { for (const s of [...slots.values()]) endSlot(s); fineOf.clear(); asset = state.asset; group = new THREE.Group(); group.name = 'near'; assetRoot.add(group); }
  const want = new Map(closeOpt.on ? near.slice(0, 3).filter((n, i) => !i || n.d < 0.2).map((n) => [`${n.mesh.uuid}:${n.i}`, n]) : []); for (const [id, n] of want) if (!slots.has(id)) makeSlot(n.mesh, n.i, id);
  for (const s of [...slots.values()]) { const stay = want.has(s.id); s.grow = Math.max(0, Math.min(1, s.grow + (stay && s.on ? dt / 0.45 : -dt / 0.35))); if (!stay && s.grow === 0) { endSlot(s); continue; } const calm = Math.max(0, Math.min(1, ((s.far ?? 1) - 0.03) / 0.2)); s.calm = (s.calm ?? 1) + (calm - (s.calm ?? 1)) * Math.min(1, dt * 5); if (s.mat?.userData.follows && s.mat.map !== s.mat.userData.follows.map) for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) s.mat[k] = s.mat.userData.follows[k]; /* the full-size sheet has come in */ for (const o of [s.mat, s.hair?.material]) if (o) o.userData.macro.uCalm.value = s.calm; if (s.mat) s.mat.userData.macro.uFine.value = s.grow * s.grow * (3 - 2 * s.grow); if (s.hair) s.hair.material.userData.macro.uFine.value = s.grow * Math.max(0, Math.min(1, (0.16 - (s.far ?? 1)) / 0.08)); }
  clock += dt; if (clock > 0.12) { clock = 0; look(); } follow(); return slots.size > 0;
}
let spot = null, seen = -1; const eye = new THREE.Matrix4(); // what the middle of the picture shows, and how far off it is
function look() { const now = [...slots.values()].reduce((n, s) => n + (s.on ? 10 : 1), 0); if (now === seen && eye.equals(camera.matrixWorld)) return; seen = now; eye.copy(camera.matrixWorld); const h = slots.size ? hit(0, 0) : null; spot = h ? { d: h.distance, s: h.s, p: h.local } : null; for (const s of slots.values()) if (s.on) order(s); for (const s of slots.values()) s.far = spot?.s === s ? spot.d : Math.max(s.far ?? 1, 0.1); if (spot && spot.d < 0.15 && spot.s.grow > 0.5) hairs(spot.s, spot.p); }
/** How far off the surface in the middle of the picture is, for the near plane. */
export const depth = () => spot?.d ?? 9;
function follow() { // how close you may come, and a scale bar that says how close that is
  const on = slots.size > 0; if (on && kept === null) kept = controls.minDistance; if (!on) { if (kept !== null) { controls.minDistance = kept; kept = null; } if (ruler) { ruler.remove(); ruler = null; } return; }
  controls.minDistance = 0.0016; const dd = spot?.d ?? Math.min(0.3, camera.position.distanceTo(controls.target)), pxm = (2 * dd * Math.tan((camera.fov * Math.PI) / 360)) / view.clientHeight; if (dd > 0.12) { if (ruler) ruler.hidden = true; return; } ruler ??= view.appendChild(el('div', { id: 'nearBar', style: 'position:absolute;right:12px;bottom:12px;font:11px var(--mono);color:#fff;text-align:center;pointer-events:none;text-shadow:0 1px 3px #000' }, el('div', { style: 'border:1px solid #fff;border-top:0;height:5px;margin-bottom:3px' }), el('span'))); ruler.hidden = false;
  const raw = pxm * 90, e = 10 ** Math.floor(Math.log10(raw)), q = raw / e, k = (q >= 5 ? 5 : q >= 2 ? 2 : 1) * e; ruler.firstChild.style.width = `${k / pxm}px`; ruler.lastChild.textContent = k >= 0.01 ? `${+(k * 100).toPrecision(1)} cm` : k >= 0.001 ? `${+(k * 1000).toPrecision(1)} mm` : `${Math.round(k * 1e6)} µm`;
}
// zooming goes to the surface under the finger and never through it; past the closest the 3D view can show, super zoom takes over
const where = (x, y) => { const r = canvas.getBoundingClientRect(); return [((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2]; };
function aim(x, y, inward) { if (!slots.size || !controls.enabled || performance.now() - tried < 120) return; tried = performance.now(); const [nx, ny] = where(x, y), h = hit(nx, ny); if (!h) return; const dir = camera.getWorldDirection(v3), deep = h.point.clone().sub(camera.position).dot(dir); if (deep > 0.0005 && deep < camera.position.distanceTo(controls.target) * 1.05) controls.target.copy(camera.position).addScaledVector(dir, deep);
  if (inward && h.distance < 0.0032 && !busy) { busy = true; import('./superzoom.js').then((m) => m.diveFrom(nx, ny)).finally(() => { busy = false; }); } }
canvas.addEventListener('wheel', (e) => aim(e.clientX, e.clientY, e.deltaY < 0), { passive: true, capture: true });
const pts = new Map(); let gap = 0; canvas.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; }, true); for (const k of ['pointerup', 'pointercancel']) canvas.addEventListener(k, (e) => { pts.delete(e.pointerId); gap = 0; }, true);
canvas.addEventListener('pointermove', (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size !== 2) return; const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap && Math.abs(d / gap - 1) < 0.02) return; aim((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, gap && d > gap); gap = d; }, true);
export const probe = { slots, hit, get spot() { return spot; } };
