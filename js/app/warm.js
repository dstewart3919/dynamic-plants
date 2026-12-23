// Graphics programs built ahead of time (v35), a few at a time once the first plant is on screen, so the first cut, blast,
// rain, forest or change of detail level does not stop to compile them. Where the browser can compile in the background
// (KHR_parallel_shader_compile) this costs the page nothing.
import * as THREE from 'three';
import { state } from './state.js';
import { scene, camera, renderer } from './viewport.js';
import { farMaterial } from './shading.js';
import { comboMaterial } from './combine.js';
import { woodMaterial } from './destruct.js';
import { warmFx } from './blastfx.js';
import { dripMaterial } from './weather.js';

let done = false; const keep = [];
export async function warm() {
  const a = state.asset; if (done || !a || a.grove || !['tree', 'bush'].includes(a.kind)) return; const mat = (n) => a.lods[0].find((p) => p.name === n)?.materials, bark = mat('bark'), leaf = mat('leaves'); if (!bark?.isMaterial || !leaf?.isMaterial) return; done = true;
  const g = new THREE.BufferGeometry(); for (const [k, z] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3], ['wind', 4], ['core', 4], ['bage', 1]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(3 * z), z));
  const mesh = (m, forest) => { const o = forest ? new THREE.InstancedMesh(g, m, 1) : new THREE.Mesh(g, m); o.receiveShadow = true; o.frustumCulled = false; return o; }, combo = bark.userData.pom && leaf.name === 'leaf' && !a.info?.params?.leafHang ? comboMaterial(bark, leaf) : null;
  const jobs = [() => mesh(woodMaterial(a.info?.params?.barkStyle)), () => mesh(woodMaterial(a.info?.params?.barkStyle).userData.depthMat), () => mesh(farMaterial(bark)), () => mesh(farMaterial(leaf)), ...warmFx().map((m) => () => { keep.push(m); return mesh(m); }), () => { const m = dripMaterial(); keep.push(m); return mesh(m); }, () => mesh(bark, true), () => mesh(leaf, true), () => combo && mesh(combo, true)];
  for (const j of jobs) { try { const o = j(); if (o) await renderer.compileAsync(o, camera, scene); } catch { /* it will be built when first needed */ } await new Promise((r) => setTimeout(r, 40)); }
}
