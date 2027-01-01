// Smaller vertices (v40): 16-bit positions and UVs with a scale and an offset, 8-bit normals, colours and wind weights, 16-bit
// indices when they fit. Well under half the memory of plain floats. No three.js, no DOM.

const ranged = (A, size) => { const lo = Array(size).fill(1e9), hi = Array(size).fill(-1e9); for (let i = 0; i < A.length; i++) { const k = i % size; if (A[i] < lo[k]) lo[k] = A[i]; if (A[i] > hi[k]) hi[k] = A[i]; } return { offset: lo.map((x) => (x < 1e9 ? x : 0)), scale: hi.map((x, k) => Math.max(1e-6, x - lo[k])) }; };
function short(A, size, n, w = size, last = null) { // 0..65535 over the range of each channel
  const { offset, scale } = ranged(A, size), o = new Uint16Array(n * w); for (let v = 0; v < n; v++) { for (let k = 0; k < size; k++) o[v * w + k] = Math.round(((A[v * size + k] - offset[k]) / scale[k]) * 65535); if (last) o[v * w + size] = last[v]; } return { array: o, size: w, normalized: true, scale, offset };
}
const byte = (A, size, n) => { const o = new Uint8Array(n * 4).fill(255); for (let v = 0; v < n; v++) for (let k = 0; k < size; k++) o[v * 4 + k] = Math.round(Math.max(0, Math.min(1, A[v * size + k])) * 255); return { array: o, size: 4, normalized: true }; };

/** { position, normal, uv, wind, color, index, elem?, extra? } (as meshTree and trimCards return them) → { count, index, attributes, bytes,
 *  before }. Every attribute is { array, size, normalized, scale?, offset? }; where there is a scale, value = normalised value × scale
 *  + offset. position's fourth channel is the branch number (elem), to be read as a whole number: × 65535. */
export function packMesh(g) {
  const n = g.position.length / 3, a = { position: short(g.position, 3, n, 4, g.elem) }; let before = g.index.length * 4 + n * 12;
  if (g.normal) { const o = new Int8Array(n * 4); for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) o[v * 4 + k] = Math.round(Math.max(-1, Math.min(1, g.normal[v * 3 + k])) * 127); a.normal = { array: o, size: 4, normalized: true }; before += n * 12; }
  if (g.uv) { a.uv = short(g.uv, 2, n); before += n * 8; } if (g.wind) { a.wind = byte(g.wind, 4, n); before += n * 16; } if (g.color) { a.color = byte(g.color, g.color.length / n, n); before += g.color.byteLength; } if (g.elem) before += n * 4;
  for (const [k, [A, z]] of Object.entries(g.extra || {})) { a[k] = short(A, z, n, z === 3 ? 4 : z === 1 ? 2 : z); before += n * z * 4; } // pivots, bark age
  const index = n < 65536 ? Uint16Array.from(g.index) : Uint32Array.from(g.index); return { count: n, index, attributes: a, bytes: index.byteLength + Object.values(a).reduce((s, x) => s + x.array.byteLength, 0), before };
}
/** One attribute back as floats, to check or to use where quantised data is not wanted. */
export function unpackAttribute(a, size = a.size) { const n = a.array.length / a.size, m = a.array instanceof Int8Array ? 127 : a.array instanceof Uint8Array ? 255 : 65535, o = new Float32Array(n * size); for (let v = 0; v < n; v++) for (let k = 0; k < size; k++) o[v * size + k] = (a.array[v * a.size + k] / m) * (a.scale?.[k] ?? 1) + (a.offset?.[k] ?? 0); return o; }
