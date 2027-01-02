// Super zoom (v42): tap a leaf, the bark, a petal, a fruit, a cut or a mushroom and keep going, past its cells to its atoms.
// The 3D camera flies up to the spot; a photo of what it sees is handed to a second, flat view that carries on from exactly
// there, so the plant's own colours and veins are what you dive into. While that view is open the 3D scene is not drawn at
// all, and this file is only fetched when the button is pressed. Engine: Infinite Zoom System (crisp zoom: levels and
// slopes go by the full screen height even when a moving frame is drawn smaller, and the sharp frame melts in).
import * as THREE from 'three';
import { $, el, toast } from './dom.js';
import { state } from './state.js';
import { renderer, camera, controls, assetRoot, canvas, view, frame, startLoop, shadowsNow, sun, scene as scene3 } from './viewport.js';
import { windState, applyWind } from './shading.js';
import { frameAsset } from './view.js';
import { toggleSlice, toggleBlast } from './destruct.js';
import { closeOpt } from './leafclose.js';
import { WORLDS, U } from './superzoomworlds.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ease = (t) => t * t * (3 - 2 * t);
const VS = '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(p,0.,1.);}';
const PS = `#version 300 es
precision highp float;out vec4 O;uniform sampler2D T;uniform vec2 S,R;uniform float V;
void main(){vec2 u=gl_FragCoord.xy/R;vec3 c=texture(T,min(u*S,S-.5/vec2(textureSize(T,0)))).rgb;vec2 v=u-.5;c*=1.-.35*V*dot(v,v);
 O=vec4(c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,1.);}`;

// ---------- picking: which bit of plant is under the finger, and what is it made of
const rc = new THREE.Raycaster(), one = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
function texel(t, uv) { // one texel of a colour map, or null if it cannot be read
  const im = t?.image, W = im?.width, H = im?.height; if (!W || !uv) return null; const fr = (v) => v - Math.floor(v), x = Math.min(W - 1, Math.floor(fr(uv.x) * W)), v = fr(uv.y), y = Math.min(H - 1, Math.floor((t.flipY ? 1 - v : v) * H));
  if (im.data) { const i = (y * W + x) * 4; return im.data.length >= W * H * 4 ? [im.data[i], im.data[i + 1], im.data[i + 2], im.data[i + 3]] : null; }
  try { one.canvas.width = one.canvas.height = 1; one.clearRect(0, 0, 1, 1); one.drawImage(im, x, y, 1, 1, 0, 0, 1, 1); return [...one.getImageData(0, 0, 1, 1).data]; } catch { return null; }
}
const matOf = (h) => (Array.isArray(h.object.material) ? h.object.material[h.face?.materialIndex ?? 0] : h.object.material);
const plant = () => (assetRoot.visible ? assetRoot : scene3.getObjectByName('destruct') || assetRoot); // a cut tree is drawn by destruct.js
function pick(nx, ny) {
  rc.setFromCamera(new THREE.Vector2(nx, ny), camera); rc.near = camera.near;
  for (const h of rc.intersectObject(plant(), true)) {
    if (!h.object.visible || !h.face || h.object.name.startsWith('shadow_') || h.object.name === 'ground') continue; let p = h.object.parent, seen = true; while (p && p.parent) { seen &&= p.visible; p = p.parent; } if (!seen) continue;
    const m = matOf(h); if (!m || m.visible === false || m.colorWrite === false) continue;
    if (m.alphaTest > 0 || m.transparent) { const c = texel(m.map, h.uv); if (c && c[3] < 128) continue; } // the see-through part of a leaf card
    return h;
  }
  return null;
}
const brownish = ([r, g, b]) => r > g && g > b && ((r - b) / r < 0.55 || r < 120);
function worldFor(h, rgb) { // by what the part is, then by its colour; '' = nothing this tool knows the inside of
  const G0 = h.object.geometry.attributes, m = matOf(h), cut = window.__destruct?.on && window.__destruct.src, tab = state.tab, name = `${state.asset?.name || ''}`.toLowerCase(), part = `${h.object.name} ${m.name || ''}`.toLowerCase(), [r, g, b] = rgb, hi = Math.max(r, g, b), lo = Math.min(r, g, b), sat = hi ? (hi - lo) / hi : 0;
  if (G0.mpos) { const k = Math.floor(G0.mpos.getW(h.face.a)); if (k === 3) return 'stem'; if (k === 5) return 'blade'; if (k === 1) return 'leaf'; if (k === 2 || k === 4) return tab === 'mushrooms' ? 'fungus' : 'petal'; } // the close-up level knows what it is made of
  const green = g >= r * 0.98 && g > b * 1.04, brown = brownish(rgb), warm = r > g && g > b * 1.02 && sat > 0.3, G = h.object.geometry.attributes;
  if (cut) { if (m === cut.wood) return cut.a?.produce ? 'fruit' : 'wood'; if (m === cut.bark) return cut.a?.produce ? 'fruit' : 'bark'; }
  if (tab === 'mushrooms') return 'fungus'; if (/lichen|old man/.test(name)) return 'lichen'; if (tab === 'underwater') return /coral|anemone|sponge|sea fan|gorgon/.test(name) ? '' : 'algae';
  if (/support|ground|wall|rock|stone/.test(part)) return /trunk|tree/.test(name) ? 'bark' : ''; if (/body/.test(part) && green) return 'stem';
  if (/fruit(?!_)|skin|nuts/.test(part) || (tab === 'produce' && !green)) return 'fruit'; if (/bark|trunk|wood|stalk/.test(part)) return green && sat > 0.3 ? 'stem' : 'bark';
  const card = /leaf|leaves|canopy|cards|ivy/.test(part); if (G.leafc && G.leafc.getX(h.face.a) < 0) return green ? 'stem' : brown ? 'bark' : 'petal';
  if (!G.leafc && !card && G.normal && tab !== 'grass' && tab !== 'moss') { const n = [h.face.a, h.face.b, h.face.c].map((i) => new THREE.Vector3().fromBufferAttribute(G.normal, i)); if (green && Math.min(n[0].dot(n[1]), n[0].dot(n[2]), n[1].dot(n[2])) < 0.8) return 'stem'; } // round: a stem
  if (green) return tab === 'grass' || tab === 'moss' || /conifer|needle|palm|pine|spruce|fir|cedar|larch|corn|maize|wheat|barley|rice|sorghum|cane|bamboo|reed|cycad/.test(name) ? 'blade' : 'leaf';
  if (card) return brown && sat < 0.62 && hi < 150 ? 'bark' : warm ? 'autumn' : 'petal'; return (G.leafc || tab === 'grass') && warm ? 'autumn' : brown && sat < 0.5 && hi < 150 ? 'bark' : 'petal';
}

// ---------- the flat view
let Z = null; // { box, cv, gl, … } while it exists
function build() {
  const box = el('div', { id: 'sz' }), cv = el('canvas', { 'aria-label': 'Super zoom. Pinch or scroll to zoom, drag to look around.', tabindex: 0 });
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }); if (!gl) return null;
  const b = (t, f, a = {}) => el('button', { type: 'button', onclick: f, ...a }, t);
  const card = el('div', { class: 'szCard' }, el('div', { class: 'szTop' }, el('b', { id: 'szName' }), el('span', { id: 'szLen' }, el('i', { id: 'szBar' }), el('span', { id: 'szBarT' }))), el('div', { id: 'szFact', 'aria-live': 'polite' }),
    el('input', { type: 'range', id: 'szRail', min: 0, max: 1000, step: 1, 'aria-label': 'Depth', oninput: (e) => scrub(e.target.value / 1000) }),
    el('div', { class: 'szBtns' }, b('Dive in', () => setDive(1), { id: 'szIn' }), b('Zoom out', () => setDive(-1), { id: 'szOut' }), b('Back', () => leave())));
  document.head.append(el('style', {}, `
  #view.szFull { position: fixed; inset: 0; height: auto; z-index: 40; background: #15181d; }
  #view.szFull > :not(canvas):not(#sz) { display: none; }
  #sz { position: absolute; inset: 0; } #sz canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; opacity: 0; transition: opacity .18s; outline: none; } #sz.on canvas { opacity: 1; }
  .szCard { position: absolute; left: 50%; bottom: max(10px, env(safe-area-inset-bottom)); transform: translateX(-50%); width: min(460px, calc(100% - 20px)); background: rgba(15,17,20,.82); border: 1px solid var(--line); border-radius: 10px; padding: 9px 12px 10px; font: 13px/1.4 var(--sans); color: var(--text); }
  .szTop { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 22px; } .szTop b { font-weight: 600; font-size: 15px; } #szLen { display: flex; align-items: center; gap: 7px; font: 11px var(--mono); color: var(--dim); white-space: nowrap; } #szBar { height: 5px; border: 1px solid var(--text); border-top: 0; }
  #szFact { min-height: 2.8em; color: #c3cbd4; margin: 2px 0 4px; } #szRail { display: block; margin: 2px 0 8px; accent-color: var(--accent2); }
  .szBtns { display: flex; gap: 8px; } .szBtns button { flex: 1; min-height: 40px; background: var(--panel2); border: 1px solid var(--line); color: var(--text); font: 500 13px var(--sans); border-radius: 7px; cursor: pointer; } .szBtns button.on { background: var(--accent2); color: var(--bg); border-color: var(--accent2); } .szBtns button:focus-visible, #sz canvas:focus-visible { outline: 2px solid var(--accent); }`)); box.append(cv, card);
  const z = { box, cv, gl, hdr: !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'), par: gl.getExtension('KHR_parallel_shader_compile'), W: 0, H: 0, prog: {}, photo: gl.createTexture(), cam: { x: 0, y: 0, l: 0, t: 0, ax: 0, ay: 0 }, q: 0.8, Li: [-0.55, 0.62] };
  gl.bindVertexArray(gl.createVertexArray()); z.present = program(z, PS);
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (Z === z) { stopFlat(); drop(); home(true); toast('The graphics memory was taken back, so super zoom closed.', true); } });
  input(z); return z;
}
function program({ gl }, fs) { const p = gl.createProgram(), mk = (t, s) => { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); return h; }, v = mk(gl.VERTEX_SHADER, VS), f = mk(gl.FRAGMENT_SHADER, fs); gl.linkProgram(p); return { p, v, f, u: null }; }
function ready(gl, b) { if (b.u) return b; if (!gl.getProgramParameter(b.p, gl.LINK_STATUS)) throw new Error(gl.getShaderInfoLog(b.f) || gl.getProgramInfoLog(b.p) || 'shader'); b.u = {}; const n = gl.getProgramParameter(b.p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(b.p, i).name.replace('[0]', ''); b.u[a] = gl.getUniformLocation(b.p, a); } return b; }
const prog = (k) => (Z.prog[k] ??= program(Z, WORLDS[k].src()));
async function compiled(k) { const b = prog(k); while (Z && Z.par && !Z.gl.getProgramParameter(b.p, Z.par.COMPLETION_STATUS_KHR)) await sleep(16); if (Z) ready(Z.gl, b); }
const smooth = (gl) => { for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR); for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE); };
function layout() {
  const { gl, cv } = Z, r = view.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2), W = Math.max(2, Math.round(r.width * d)), H = Math.max(2, Math.round(r.height * d)); if (W === Z.W && H === Z.H) return; Z.W = cv.width = W; Z.H = cv.height = H;
  for (const k of ['a', 'b']) { if (Z[k]) { gl.deleteTexture(Z[k].t); gl.deleteFramebuffer(Z[k].f); } const t = gl.createTexture(), f = gl.createFramebuffer(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, Z.hdr ? gl.RGBA16F : gl.RGBA8, W, H); smooth(gl); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); Z[k] = { t, f }; }
  Z.lastS = 1; Z.soft = 0; Z.still = 0; if (Z.hdr && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { Z.hdr = false; Z.W = 0; layout(); }
}

// ---------- lattices: the same hash as the shader's, so the camera can find a cell's centre
function h2(ix, iy, s) { let x = (ix + Math.imul(s, 7919)) >>> 0, y = (iy + Math.imul(s, 104729)) >>> 0; const M = 1664525, A = 1013904223, r = () => { x = (x + Math.imul(y, M)) >>> 0; y = (y + Math.imul(x, M)) >>> 0; x ^= x >>> 16; y ^= y >>> 16; }; x = (Math.imul(x, M) + A) >>> 0; y = (Math.imul(y, M) + A) >>> 0; r(); r(); return [(x >>> 0) * 2.3283064e-10, (y >>> 0) * 2.3283064e-10]; }
const rot = (k) => { const a = ((k.r || 0) * Math.PI) / 180; return [Math.cos(a), Math.sin(a)]; }, OX = 0.2137, OY = 0.1713, toL = (k, x, y) => { const [c, s] = rot(k); x += OX; y += OY; return [(c * x + s * y) / k.s[0], (-s * x + c * y) / k.s[1]]; }, toW = (k, u, v) => { const [c, s] = rot(k), a = u * k.s[0], b = v * k.s[1]; return [c * a - s * b - OX, s * a + c * b - OY]; }; // OX, OY: the tapped spot must not sit on the line where every noise layer has a cell edge
function nearAtom() { const o = Z.w, k = o.lat[o.mk], [u, v] = toL(k, Z.cam.x, Z.cam.y); let b = 1e9, r = null; for (const a of o.atoms) { if (a[3] === 0) continue; let dx = a[0] / o.cell[0] - u, dy = a[1] / o.cell[1] - v; dx -= Math.round(dx); dy -= Math.round(dy); const d = Math.hypot(dx * o.cell[0], dy * o.cell[1]) - a[2] * 0.4; if (d < b) { b = d; r = [u + dx, v + dy]; } } return toW(k, r[0], r[1]); }
function snapTo(k) { const [u, v] = toL(k, Z.cam.x, Z.cam.y); if (k.row) { const y = Math.floor(v), f = h2(y, 3, k.row)[0], x = Math.floor(u + f); return toW(k, x + 0.5 - f, y + 0.5); } let b = 9, r = null; const X = Math.floor(u), Y = Math.floor(v); for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const z = h2(X + i, Y + j, k.snap[0]), a = X + i + 0.5 + (z[0] - 0.5) * k.snap[1], c = Y + j + 0.5 + (z[1] - 0.5) * k.snap[1], d = Math.hypot(a - u, c - v); if (d < b) { b = d; r = [a, c]; } } return toW(k, r[0], r[1]); }

// ---------- drawing
const lEnd = Math.log(4e-13 / U), HH = () => Math.exp(Z.cam.l), halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r - 0.5; };
function scene(w, h, jx, jy) {
  const { gl, cam, w: o } = Z, { p, u } = ready(gl, prog(Z.key)), hh = HH(); gl.useProgram(p); gl.viewport(0, 0, w, h); gl.uniform2f(u.R, w, h); gl.uniform2f(u.J, jx, jy); gl.uniform2f(u.OFF, 0, 0); gl.uniform1f(u.H, hh); gl.uniform1f(u.RY, Z.H); gl.uniform2f(u.C, cam.x, cam.y);
  const sw = 0.32 * Math.sin((cam.l - Z.l0) * 0.9); gl.uniform2f(u.Li, Z.Li[0] * Math.cos(sw) - Z.Li[1] * Math.sin(sw), Z.Li[0] * Math.sin(sw) + Z.Li[1] * Math.cos(sw));
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, Z.photo); gl.uniform1i(u.PH, 1); gl.uniform1f(u.H0, Z.h0); gl.uniform1f(u.ASP, Z.asp); gl.uniform3fv(u.TINT, Z.tint); gl.uniform3fv(u.TL, Z.tl); if (u.PIG) gl.uniform3fv(u.PIG, Z.pig);
  const F = new Float32Array(16), B = new Int32Array(16), M = new Float32Array(32), S = new Float32Array(8);
  o.lat.forEach((k, i) => { const [c, s] = rot(k), [a, d] = toL(k, cam.x, cam.y), fa = Math.floor(a), fd = Math.floor(d); F[2 * i] = a - fa; F[2 * i + 1] = d - fd; B[2 * i] = fa; B[2 * i + 1] = fd; M.set([(c / k.s[0]) * hh, (-s / k.s[1]) * hh, (s / k.s[0]) * hh, (c / k.s[1]) * hh], 4 * i); S[i] = hh / k.s[0]; });
  gl.uniform2fv(u.F, F); gl.uniform2iv(u.B, B); gl.uniformMatrix2fv(u.M, false, M); gl.uniform1fv(u.Z, S);
  const nf = new Float32Array(14), nb = new Int32Array(14), nz = new Float32Array(14), t = -Math.log2(hh), t0 = Math.floor(t); // the surface grain: seven octaves that slide with the zoom
  for (let i = 0; i < 7; i++) { const e = t0 + i, r = e - t, s = 2 ** -e, a = (cam.x + OX) / s, d = (cam.y + OY) / s, fa = Math.floor(a), fd = Math.floor(d); nf[2 * i] = a - fa; nf[2 * i + 1] = d - fd; nb[2 * i] = fa | 0; nb[2 * i + 1] = fd | 0; nz[2 * i] = 2 ** r; nz[2 * i + 1] = clamp((r + 1) / 1.5, 0, 1) * clamp(6 - r, 0, 1); }
  gl.uniform2fv(u.NF, nf); gl.uniform2iv(u.NB, nb); gl.uniform2fv(u.NZ, nz);
  const at = new Float32Array(128); o.atoms.forEach((a, i) => at.set([a[0] / o.cell[0], a[1] / o.cell[1], a[2], a[3]], i * 4)); gl.uniform1i(u.NA, o.atoms.length); gl.uniform4fv(u.AT, at); gl.uniform2f(u.AC, o.cell[0], o.cell[1]);
  const HA = (hh * U) / 1e-10, n = HA < 9 ? Z.nuc || nearAtom() : [0, 0]; gl.uniform1f(u.HA, HA); gl.uniform2f(u.NU, (n[0] - cam.x) / hh, (n[1] - cam.y) / hh); gl.drawArrays(gl.TRIANGLES, 0, 3);
}
const swap = () => { [Z.a, Z.b] = [Z.b, Z.a]; }, samples = () => (Z.hdr ? 12 : 4);
function draw(moving) {
  const { gl, W, H } = Z; let s = 1;
  if (moving) { Z.still = 0; Z.soft = 0; s = Z.lastS = Z.q; gl.bindFramebuffer(gl.FRAMEBUFFER, Z.a.f); gl.disable(gl.BLEND); scene(Math.round(W * s), Math.round(H * s), 0, 0); } else {
    if (Z.lastS < 1) { const w = Math.round(W * Z.lastS), h = Math.round(H * Z.lastS); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, Z.a.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, Z.b.f); gl.blitFramebuffer(0, 0, w, h, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR); swap(); Z.lastS = 1; Z.soft = 8; Z.still = 0; } // stopping: the small frame is stretched and the sharp one melts in
    gl.bindFramebuffer(gl.FRAMEBUFFER, Z.a.f); let a, j; if (Z.soft) { a = 0.36; j = Z.soft; if (!--Z.soft) Z.still = 2; } else { Z.still++; a = 1 / Z.still; j = Z.still === 1 ? 0 : Z.still; }
    gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, a); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); scene(W, H, j ? halton(j, 2) : 0, j ? halton(j, 3) : 0); gl.disable(gl.BLEND); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); const { p, u } = ready(gl, Z.present); gl.useProgram(p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, Z.a.t); gl.uniform1i(u.T, 0); gl.uniform2f(u.S, Math.round(W * s) / W, Math.round(H * s) / H); gl.uniform2f(u.R, W, H); gl.uniform1f(u.V, clamp((Z.l0 - Z.cam.l) / 2, 0, 1)); gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// ---------- camera and loop
const move = (dx, dy) => { Z.cam.x += dx; Z.cam.y += dy; };
function step(dt) {
  const { cam, w: o } = Z, l0 = cam.l; if (Z.dive) cam.t -= (Z.dive < 0 ? 2.4 : 1.12) * dt * Z.dive; cam.t = Math.min(cam.t, Z.l0 + 0.3); cam.l += (cam.t - cam.l) * (1 - Math.exp(-dt * (Z.homing ? 5 : 11))); if (Math.abs(cam.t - cam.l) < 4e-4) cam.l = cam.t;
  const a = Math.exp(l0), h = HH(), dl = cam.l - l0, z = Math.abs(dl); if (dl) move(cam.ax * (a - h), cam.ay * (a - h));
  const pull = (x, y, k) => { const f = 1 - Math.exp(-z * k); move((x - cam.x) * f, (y - cam.y) * f); }; if (dl > 0) { const f = 1 - Math.exp(-z * 2 * clamp(h / Z.h0, 0, 1)); move(-cam.x * f, -cam.y * f); } // coming out: back over the tapped spot, so the photo lines up
  if (dl < 0 && !Z.homing) { if (Z.dive > 0) for (const k of o.lat) if (k.snap || k.row) { const c = h / k.s[0]; if (c < 7 && c > 0.35) { const s = snapTo(k); pull(s[0], s[1], 1.7); } } if ((h * U) / 1e-10 < 5) { Z.nuc ||= nearAtom(); pull(Z.nuc[0], Z.nuc[1], 3.2); } }
  if ((h * U) / 1e-10 > 9) Z.nuc = null; const r = Z.h0 * 0.9; cam.x = clamp(cam.x, -r * Z.asp, r * Z.asp); cam.y = clamp(cam.y, -r, r);
}
function tick(now) {
  if (!Z?.run) return; const dt = clamp((now - Z.last) / 1000 || 0.016, 0.001, 0.05); /* a frame's time stamp can be older than the clock */ Z.slow = (Z.slow || 16) * 0.85 + (now - Z.last) * 0.15; Z.last = now; layout();
  const { cam } = Z, a = [cam.x, cam.y, cam.l]; step(dt); const moving = Z.dirty || a[0] !== cam.x || a[1] !== cam.y || a[2] !== cam.l; Z.dirty = false; if (moving) Z.q = Z.slow > 25 ? Math.max(0.32, Z.q * 0.965) : Z.slow < 18 ? Math.min(1, Z.q * 1.012) : Z.q;
  if (cam.l >= Z.l0 - 1e-3 && cam.t >= Z.l0) { cam.x = cam.y = 0; cam.l = Z.l0; draw(true); leaveNow(); return; } if (cam.l < lEnd) { around(); return; }
  try { draw(moving); } catch (e) { console.error(e); leaveNow(); toast('Super zoom would not start on this device.', true); return; } hud(); Z.raf = moving || Z.dive || Z.still < samples() ? requestAnimationFrame(tick) : 0; // standing still and sharp: nothing is drawn
}
function wake() { Z.dirty = true; if (Z.run && !Z.raf) { Z.last = performance.now(); Z.raf = requestAnimationFrame(tick); } }
function setDive(d) { Z.dive = Z.dive === d ? 0 : d; Z.homing = false; Z.cam.ax = Z.cam.ay = 0; if (!Z.dive) Z.cam.t = Z.cam.l; $('#szIn').textContent = Z.dive > 0 ? 'Stop' : 'Dive in'; $('#szIn').classList.toggle('on', Z.dive > 0); $('#szOut').classList.toggle('on', Z.dive < 0); wake(); }
function scrub(t) { if (Z.dive) setDive(0); Z.cam.ax = Z.cam.ay = 0; Z.cam.t = clamp(Z.l0 - t * (Z.l0 - lEnd), lEnd + 0.05, Z.l0 - 0.02); wake(); }
const len = (m) => { for (const [k, n] of [[1, 'm'], [1e-2, 'cm'], [1e-3, 'mm'], [1e-6, 'µm'], [1e-9, 'nm'], [1e-12, 'pm'], [1e-15, 'fm']]) if (m >= k * 0.999) return `${+(m / k).toPrecision(2)} ${n}`; return ''; };
function hud() {
  const h = HH(), m = h * U, lv = Z.w.lv; let i = 0; lv.forEach((v, j) => { if (m <= v.h) i = j; }); if (Z.shown !== i) { Z.shown = i; $('#szName').textContent = lv[i].n; $('#szFact').textContent = lv[i].t; }
  const px = (m * 2) / view.clientHeight, raw = px * 84, e = 10 ** Math.floor(Math.log10(raw)), n = raw / e, k = (n >= 5 ? 5 : n >= 2 ? 2 : 1) * e; $('#szBar').style.width = `${k / px}px`; $('#szBarT').textContent = len(k); const R = $('#szRail'); if (document.activeElement !== R || Z.dive) R.value = Math.round(((Z.l0 - Z.cam.l) / (Z.l0 - lEnd)) * 1000); R.setAttribute('aria-valuetext', lv[i].n);
}
function input(z) {
  const { cv } = z, pts = new Map(); let pd = 0, tap = 0, at = [0, 0], moved = 0; const uv = (x, y) => { const r = cv.getBoundingClientRect(); return [(2 * (x - r.left) - r.width) / r.height, (r.height - 2 * (y - r.top)) / r.height]; };
  const zoom = (u, d) => { z.homing = false; if (z.dive) setDive(0); z.cam.ax = u[0]; z.cam.ay = u[1]; z.cam.t += d; wake(); };
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (pts.size === 2) { const [a, b] = [...pts.values()]; pd = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
  cv.addEventListener('pointermove', (e) => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); pts.set(e.pointerId, [e.clientX, e.clientY]); const k = (2 * HH()) / cv.clientHeight / pts.size; if (HH() < z.h0 * 0.98) { move(-dx * k, dy * k); z.nuc = null; }
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd > 0 && d > 0) zoom(uv((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), Math.log(pd / d) * 1.25); pd = d; } wake(); });
  const up = (e) => { if (!pts.delete(e.pointerId)) return; pd = 0; if (e.type === 'pointerup' && moved < 12 && !pts.size) { const n = performance.now(); if (n - tap < 330 && Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 40) { zoom(uv(e.clientX, e.clientY), -Math.log(6)); tap = 0; } else { tap = n; at = [e.clientX, e.clientY]; } } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); z.box.addEventListener('wheel', (e) => { e.preventDefault(); zoom(uv(e.clientX, e.clientY), clamp(e.deltaY * (e.deltaMode ? 16 : 1), -240, 240) * (e.ctrlKey ? 0.012 : 0.0032)); }, { passive: false });
}

// ---------- between the two views
let armed = false, busy = false, kept = null; // kept: the camera and wind as they were
const lin = (v) => (v / 255) ** 2.2;
function fly(toP, toT, ms) { // the 3D camera, straight there
  const a = camera.position.clone(), b = controls.target.clone(), t0 = performance.now(), d0 = a.distanceTo(toT), d1 = toP.distanceTo(toT);
  return new Promise((res) => { const f = () => { const t = ease(Math.min(1, (performance.now() - t0) / ms)), d = Math.exp(Math.log(d0) + (Math.log(d1) - Math.log(d0)) * t), dir = a.clone().sub(toT).normalize().lerp(toP.clone().sub(toT).normalize(), t).normalize(); camera.position.copy(toT).addScaledVector(dir, d); controls.target.lerpVectors(b, toT, t); if (t < 1) setTimeout(f, 8); else res(); }; f(); });
}
function what(nx, ny) { // the hit and its world; the colour is the one on screen, or a leaf card's own
  const h = pick(nx, ny); if (!h) return null; const gl3 = renderer.getContext(), c = new Uint8Array(4); gl3.bindFramebuffer(gl3.FRAMEBUFFER, null); gl3.readPixels(Math.floor(((nx + 1) / 2) * gl3.drawingBufferWidth), Math.floor(((ny + 1) / 2) * gl3.drawingBufferHeight), 1, 1, gl3.RGBA, gl3.UNSIGNED_BYTE, c);
  const t = texel(matOf(h).map, h.uv); return { h, key: worldFor(h, t && (/card|leaf|leaves|canopy/.test(`${h.object.name} ${matOf(h).name || ''}`) || !h.object.geometry.attributes.color) ? t : c) };
}
async function enter(nx, ny, stay = 0) { // stay: the camera is already this near; go on from there
  frame(); const { h, key } = what(nx, ny) || {}; if (!key) { toast(h ? 'Super zoom knows plants and mushrooms, not what this is made of.' : 'Nothing there. Tap a leaf, the bark, a flower or a fruit.'); return; } busy = true;
  try {
    const gl3 = renderer.getContext();
    Z ||= build(); if (!Z) { toast('Super zoom needs WebGL 2, which this browser does not offer.', true); return; } Z.key = key; Z.w = WORLDS[key]; prog(key);
    const n = h.face.normal.clone(), M = h.object.matrixWorld.clone(); if (h.instanceId !== undefined) { const I = new THREE.Matrix4(); h.object.getMatrixAt(h.instanceId, I); M.multiply(I); } n.transformDirection(M); if (n.dot(rc.ray.direction) > 0) n.negate();
    const at = h.point.clone(), ext = new THREE.Box3().setFromObject(plant()).getSize(new THREE.Vector3()).length(), d = stay || clamp(ext * 0.06, 0.012, /leaf|blade|autumn|stem|algae/.test(key) ? 0.04 : 0.06);
    kept = { p: camera.position.clone(), t: controls.target.clone(), near: camera.near, min: controls.minDistance, scroll: window.scrollY, ms: 0 }; controls.enabled = false; controls.minDistance = 0; view.classList.add('szFull'); await sleep(30);
    camera.near = Math.min(camera.near, d * 0.4); camera.updateProjectionMatrix(); const go = compiled(key); await fly(at.clone().addScaledVector(n, d), at, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : stay ? 380 : 1100); await go; const near = matOf(h).userData?.closeUp; for (let i = 0; i < 40 && near && near.state !== 'near' && near.state !== 'failed' && closeOpt.on; i++) await sleep(50); await sleep(stay ? 60 : 350); if (!Z) return; // up to two seconds for the near leaf sheets, and their fade
    Z.box.classList.remove('on'); view.append(Z.box); layout(); frame(); // the photo
    const W = gl3.drawingBufferWidth, H = gl3.drawingBufferHeight, grab = () => { const a = new Uint8Array(W * H * 4); gl3.bindFramebuffer(gl3.FRAMEBUFFER, null); gl3.readPixels(0, 0, W, H, gl3.RGBA, gl3.UNSIGNED_BYTE, a); return a; }, buf = grab();
    const bg = scene3.background, far = camera.far; scene3.background = new THREE.Color(1, 0, 1); camera.far = d * 1.45; camera.updateProjectionMatrix(); const only = (frame(), grab()); scene3.background = bg; camera.far = far; camera.updateProjectionMatrix(); frame(); // the same picture without what is behind: the rest is the surface
    for (let i = 0; i < buf.length; i += 4) buf[i + 3] = only[i] > 250 && only[i + 1] < 5 && only[i + 2] > 250 ? 0 : 255;
    const { gl } = Z; gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, Z.photo); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, buf); smooth(gl);
    const k = Math.max(2, Math.round(H * 0.025)), s = [0, 0, 0]; let cnt = 0; for (let y = (H >> 1) - k; y < (H >> 1) + k; y++) for (let x = (W >> 1) - k; x < (W >> 1) + k; x++) { const i = (y * W + x) * 4; if (i < 0 || !buf[i + 3]) continue; cnt++; for (let j = 0; j < 3; j++) s[j] += lin(buf[i + j]); } const avg = s.map((v) => Math.max(0.004, cnt ? v / cnt : 0.1));
    // the colour that, lit and tone mapped by the flat view, comes out as the photo's
    const flat = (v) => { let a = 0, b = 4; for (let i = 0; i < 24; i++) { const c = (a + b) / 2; if ((c * (1 + c * 0.12)) / (1 + c * 0.55) < v) a = c; else b = c; } return a; }; Z.tl = avg; Z.tint = avg.map((v) => clamp(flat(v) / 1.9, 0.004, 0.9)); const top = Math.max(...Z.tint); if (top < 0.16) Z.tint = Z.tint.map((v) => (v * 0.16) / top); // from shade or deep water into light as it goes down
    const mx = Math.max(...Z.tint), v = Z.tint.map((x) => x / mx); Z.pig = key === 'autumn' || (key === 'algae' && v[0] > v[1]) ? v.map((x, i) => x ** 1.5 * [0.75, 0.55, 0.2][i]) : /kelp|sargass|wrack|padina/i.test(state.asset?.name || '') ? [0.32, 0.22, 0.04] : [0.06, 0.4, 0.035];
    const S = sun.position.clone().sub(sun.target.position).transformDirection(camera.matrixWorldInverse), z = Math.max(0.35, S.z); Z.Li = [clamp((S.x / z) * 1.05, -1.1, 1.1), clamp((S.y / z) * 1.05, -1.1, 1.1)]; if (Math.hypot(...Z.Li) < 0.45) Z.Li = [-0.45, 0.5];
    Z.h0 = (d * Math.tan((camera.fov * Math.PI) / 360)) / U; Z.asp = W / H; Z.l0 = Math.log(Z.h0); Object.assign(Z.cam, { x: 0, y: 0, l: Z.l0, t: Z.l0 - 0.1, ax: 0, ay: 0 }); Z.nuc = null; Z.dive = 0; Z.shown = -1; Z.homing = false; Z.still = 0; Z.pose = { p: camera.position.clone(), t: at };
    draw(true); Z.cam.l -= 0.003; renderer.setAnimationLoop(null); Z.box.classList.add('on'); Z.run = true; Z.raf = 0; hud(); setDive(1); Z.cv.focus({ preventScroll: true });
  } catch (e) { console.error(e); stopFlat(); home(true); toast('Super zoom would not start on this device.', true); } finally { busy = false; }
}
function stopFlat() { if (!Z) return; Z.run = false; cancelAnimationFrame(Z.raf); Z.raf = 0; Z.box.classList.remove('on'); startLoop(); }
function drop() { Z?.box.remove(); }
function home(quick) { // put the 3D view back as it was
  if (!kept) return; const k = kept; kept = null; const end = () => { camera.near = k.near; camera.updateProjectionMatrix(); controls.minDistance = k.min; controls.enabled = true; view.classList.remove('szFull'); window.scrollTo(0, k.scroll); shadowsNow(); }; if (quick) { camera.position.copy(k.p); controls.target.copy(k.t); end(); } else return fly(k.p, k.t, 900).then(end);
}
const leave = () => { if (!Z?.run) return; if (Z.dive) setDive(0); Z.homing = true; Z.cam.ax = Z.cam.ay = 0; Z.cam.t = Z.l0 + 0.02; wake(); }; // back out through every level, quickly
async function leaveNow() { if (!Z || busy) return; busy = true; stopFlat(); await sleep(190); drop(); await home(); busy = false; done(); }
async function around() { // through the nucleus: the speck of light is the plant, seen from far away
  busy = true; const k = kept; kept = null; view.classList.add('szFull'); const dir = k.p.clone().sub(k.t); camera.near = k.near; camera.updateProjectionMatrix(); camera.position.copy(k.t).addScaledVector(dir, 40); controls.target.copy(k.t); camera.lookAt(k.t); stopFlat(); await sleep(190); drop(); kept = k; await fly(k.p, k.t, 2200); await home(true); busy = false; done(); toast('All the way round: that was inside an atom of this plant.');
}

// ---------- the button
let down = null;
const where = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2]; };
canvas.addEventListener('pointerdown', (e) => { down = armed && e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
canvas.addEventListener('pointerup', (e) => { const s = down; down = null; if (!s || !armed || busy || Z?.run || !e.isPrimary || Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8 || performance.now() - s.t > 600) return; e.stopImmediatePropagation(); enter(...where(e)); }, true);
window.addEventListener('keydown', (e) => { if (!Z?.run || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'INPUT') return; if (e.key === 'Escape') leave(); else if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') { Z.cam.t -= 0.5; wake(); } else if (e.key === '-' || e.key === 'ArrowDown') { Z.cam.t += 0.5; wake(); } else return; e.preventDefault(); });
let lent = false; const done = () => { if (lent) { lent = false; toggleZoom(false); } };
/** Zooming in past the closest the 3D view can show (macro.js): dive here, and come back to the same place. */
export async function diveFrom(nx, ny) { if (busy || Z?.run) return; const was = armed; if (!was) { lent = true; toggleZoom(true, true); } const h = pick(nx, ny); if (!h) { done(); return; } await enter(nx, ny, clamp(h.distance, 0.002, 0.03)); if (!Z?.run) done(); }
/** The toolbar button: armed, a tap dives. The wind holds its breath meanwhile, so what you tap is what you see. */
export function toggleZoom(on = !armed, quiet = false) {
  if (on === armed) return on; if (on) { toggleSlice(false); for (const k of ['small', 'large']) if (window.__destruct?.blast === k) toggleBlast(k); Z ||= build(); } armed = on; window.__superzoom = on; canvas.style.cursor = on ? 'zoom-in' : ''; $('#btnZoom')?.classList.toggle('on', on);
  if (on) { windState.held = windState.animate; windState.animate = false; } else { windState.animate = windState.held ?? true; } applyWind(); if (on && !quiet) toast('Tap a leaf, the bark, a flower or a fruit to dive into it.'); return on;
}
/** For tests: dive at a screen point, or read and set the depth. */
export const probe = { enter, what, get z() { return Z; }, at(m) { if (Z.dive) setDive(0); Z.cam.t = Z.cam.l = Math.log(m / U); wake(); }, frameAsset, leave };
