// The 3D viewport: renderer, scene, camera, lights, ground, the asset root, the underwater preview look,
// cursor push and the render loop.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { $ } from './dom.js';
import { windU, windState } from './shading.js';

export const view = $('#view');
export const canvas = $('#c');
export const renderer = (() => {
  try { return new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false }); }
  catch (e) {
    view.innerHTML = '<div style="padding:24px;font:14px/1.5 var(--sans);color:var(--dim)"><b style="color:var(--accent)">WebGL is unavailable</b><br>DynamicPlants needs WebGL to draw plants. Enable hardware acceleration in your browser settings, or try another browser.</div>';
    throw e;
  }
})();
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15181d);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
export const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 500);
camera.position.set(6, 4, 8);
export const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
export const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
sun.position.set(6, 12, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
scene.add(sun, new THREE.HemisphereLight(0xbfd6ff, 0x3a2e22, 0.45));
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.ShadowMaterial({ opacity: 0.32 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(40, 40, 0x3a4250, 0x262b33); grid.position.y = 0.001; scene.add(grid);
export const assetRoot = new THREE.Group(); scene.add(assetRoot);

function resize() { const r = view.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(view); resize();

// underwater preview look (viewport only — never baked or exported)
let _bgSaved = null;
export function setUnderwaterLook(on) {
  if (on && !_bgSaved) { _bgSaved = { bg: scene.background, fog: scene.fog }; scene.background = new THREE.Color(0x0b3a4a); scene.fog = new THREE.FogExp2(0x0e4a5c, 0.12); }
  else if (!on && _bgSaved) { scene.background = _bgSaved.bg; scene.fog = _bgSaved.fog; _bgSaved = null; }
}

// v18: the ocean hides the studio ground, grid and fog (it brings its own sand, haze and water)
let _fogHeld;
export function setSceneExtras(show) {
  ground.visible = grid.visible = show;
  if (!show) { _fogHeld = scene.fog; scene.fog = null; } else if (_fogHeld !== undefined) { scene.fog = _fogHeld; _fogHeld = undefined; }
}

// ============ cursor push ============
export const touch = { on: false, over: false };
{ const rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  canvas.addEventListener('pointermove', (e) => {
    if (!touch.on) return;
    const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    rc.setFromCamera(ndc, camera); touch.over = !!rc.ray.intersectPlane(plane, hit); if (touch.over) windU.uTouch.value.copy(hit);
  });
  canvas.addEventListener('pointerleave', () => { touch.over = false; });
}
// ============ loop ============
const clock = new THREE.Clock();
let elapsed = 0;
export const frameHooks = []; // v17: per-frame callbacks (auto LOD)
export function frame() {
  const dt = Math.min(0.1, clock.getDelta()); elapsed += dt;
  for (const f of frameHooks) f(dt);
  windU.uTime.value = elapsed;
  controls.update(); camera.updateMatrixWorld();
  windU.uSunV.value.copy(sun.position).sub(sun.target.position).normalize().transformDirection(camera.matrixWorldInverse);
  windU.uSunC.value.copy(sun.color).multiplyScalar(sun.intensity * 0.32);
  const tgt = touch.on && touch.over ? windState.push : 0;
  windU.uTouchStr.value += (tgt - windU.uTouchStr.value) * Math.min(1, dt * (tgt > windU.uTouchStr.value ? 10 : 3)); // quick push, springy recovery
  if (renderOverride.fn) renderOverride.fn(); else renderer.render(scene, camera);
}
export const renderOverride = { fn: null }; // v19: the ocean renders through its waterline post pass
export const startLoop = () => renderer.setAnimationLoop(frame);
