// Packed vertex data (v24): rewrites a GLB so normals, colours, wind weights and leaf UVs take 1–2 bytes a channel
// instead of 4. Positions stay full floats, so nothing moves and the wind shader's metres still hold. Normals as bytes
// need KHR_mesh_quantization (Unity glTFast, Unreal, Godot, Blender and three.js read it); the rest is plain glTF 2.0.
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
export function packGLB(glb) {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), jl = dv.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jl)));
  const b0 = 20 + jl + 8, bin = glb.subarray(b0), role = new Map(); if (!j.accessors || !j.meshes) return glb;
  for (const m of j.meshes) for (const p of m.primitives) { for (const [k, i] of Object.entries(p.attributes)) role.set(i, k); if (p.indices !== undefined) role.set(p.indices, 'index'); }
  const parts = [], views = []; let off = 0, quant = false;
  const addView = (bytes, extra) => { const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(new Uint8Array(pad)); off += pad; } views.push({ buffer: 0, byteOffset: off, byteLength: bytes.length, ...extra }); parts.push(bytes); off += bytes.length; return views.length - 1; };
  j.accessors.forEach((A, i) => {
    const V = j.bufferViews[A.bufferView], n = NC[A.type], k = role.get(i), start = (V.byteOffset || 0) + (A.byteOffset || 0), size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1, 5122: 2, 5120: 1 }[A.componentType], stride = V.byteStride || n * size;
    const F = A.componentType === 5126 ? (() => { const o = new Float32Array(A.count * n), d = new DataView(bin.buffer, bin.byteOffset + start); for (let v = 0; v < A.count; v++) for (let c = 0; c < n; c++) o[v * n + c] = d.getFloat32(v * stride + c * 4, true); return o; })() : null;
    const unit = F && F.every((x) => x >= -1e-4 && x <= 1.0001), target = V.target ? { target: V.target } : {};
    const store = (Arr, st, max, type) => { const out = new Uint8Array(A.count * st), T = new Arr(out.buffer), w = st / T.BYTES_PER_ELEMENT; for (let v = 0; v < A.count; v++) for (let c = 0; c < n; c++) T[v * w + c] = Math.round(F[v * n + c] * max); A.bufferView = addView(out, { ...target, byteStride: st }); A.componentType = type; A.normalized = true; const at = (f) => Array.from({ length: n }, (_, c) => { let m = T[c]; for (let v = 1; v < A.count; v++) m = f(m, T[v * w + c]); return m; }); if (A.min) { A.min = at(Math.min); A.max = at(Math.max); } delete A.byteOffset; };
    if (F && k === 'NORMAL') { store(Int8Array, 4, 127, 5120); quant = true; }
    else if (unit && k?.startsWith('COLOR_')) store(Uint8Array, 4, 255, 5121);
    else if (unit && k === '_WIND') store(Uint16Array, 8, 65535, 5123);
    else if (unit && k?.startsWith('TEXCOORD_')) store(Uint16Array, 4, 65535, 5123);
    else if (k === 'index' && A.componentType === 5125) {
      const I = new Uint32Array(bin.slice(start, start + A.count * 4).buffer); let mx = 0; for (const x of I) if (x > mx) mx = x;
      if (mx < 65535) { A.componentType = 5123; A.bufferView = addView(new Uint8Array(Uint16Array.from(I).buffer), target); } else A.bufferView = addView(new Uint8Array(I.buffer), target);
      delete A.byteOffset;
    } else { A.bufferView = addView(bin.slice(start, start + (A.count - 1) * stride + n * size), { ...target, ...(V.byteStride ? { byteStride: V.byteStride } : {}) }); delete A.byteOffset; }
  });
  for (const im of j.images || []) if (im.bufferView !== undefined) { const V = j.bufferViews[im.bufferView]; im.bufferView = addView(bin.slice(V.byteOffset || 0, (V.byteOffset || 0) + V.byteLength), {}); }
  j.bufferViews = views; const binLen = Math.ceil(off / 4) * 4; j.buffers = [{ byteLength: binLen }];
  if (quant) for (const k of ['extensionsUsed', 'extensionsRequired']) j[k] = [...new Set([...(j[k] || []), 'KHR_mesh_quantization'])];
  let js = new TextEncoder().encode(JSON.stringify(j)); if (js.length % 4) { const t = new Uint8Array(Math.ceil(js.length / 4) * 4).fill(32); t.set(js); js = t; }
  const out = new Uint8Array(28 + js.length + binLen), o = new DataView(out.buffer);
  o.setUint32(0, 0x46546c67, true); o.setUint32(4, 2, true); o.setUint32(8, out.length, true); o.setUint32(12, js.length, true); o.setUint32(16, 0x4e4f534a, true); out.set(js, 20);
  o.setUint32(20 + js.length, binLen, true); o.setUint32(24 + js.length, 0x004e4942, true); let at = 28 + js.length; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
