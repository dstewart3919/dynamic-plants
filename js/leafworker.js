// Close-up sheet worker (v36): paints the sharp leaf atlas, one leaf's surface and the fine bark tile off the main thread.
import { leafAtlasCanvas } from './textures.js';
import { leafDetail, barkFineCanvas, oneLeafEach } from './core/leafpaint.js';
import { skinArrays, fleshArrays } from './core/producetex.js';
import { fungusArrays } from './core/fungitex.js';
const pixels = (c) => { const W = c.width, H = c.height, d = c.getContext('2d').getImageData(0, 0, W, H).data, o = new Uint8Array(d.length); for (let y = 0; y < H; y++) o.set(d.subarray(y * W * 4, (y + 1) * W * 4), (H - 1 - y) * W * 4); return { W, H, data: o }; };
const fines = new Map();
self.onmessage = async (e) => {
  const { id, job, args } = e.data;
  try {
    if (job === 'skin' || job === 'fungus') { const A = (job === 'skin' ? skinArrays : fungusArrays)(...args); self.postMessage({ id, out: A }, ['albedo', 'normal', 'height', 'ao', 'roughness', 'h'].map((k) => A[k].buffer)); return; } // v37 produce
    if (job === 'fine') { const { fineGeom } = await import('./core/fine.js'), f = fineGeom(args[0]); fines.set(args[1], f); if (fines.size > 6) fines.delete(fines.keys().next().value); self.postMessage({ id, out: f }); return; } // v43 the close-up level of one plant; kept here for its hairs
    if (job === 'hairs') { const { hairsNear } = await import('./core/fine.js'), f = fines.get(args[0]), h = f ? hairsNear(f, ...args.slice(1)) : null; self.postMessage({ id, out: h }); return; }
    if (job === 'flower' || job === 'leaves') { const A = job === 'flower' ? (await import('./core/flowertex.js')).flowerArrays(...args) : (await import('./core/leafskin.js')).leafSkinArrays(...args); self.postMessage({ id, out: A }, ['albedo', 'normal', 'height', 'ao', 'roughness', 'h', 'orm'].map((k) => A[k].buffer)); return; } // v44
    if (job === 'flesh') { const F = fleshArrays(...args); self.postMessage({ id, out: F }, [F.across.data.buffer, F.along.data.buffer]); return; }
    const c = job === 'bark' ? [await barkFineCanvas()] : job === 'detail' ? [await leafDetail(...args)] : await (async () => { const a = leafAtlasCanvas(...args); return [a, await oneLeafEach(a.leafCoords)]; })(), out = c.map(pixels);
    self.postMessage({ id, out }, out.map((q) => q.data.buffer));
  } catch (err) { self.postMessage({ id, error: String(err) }); }
};
