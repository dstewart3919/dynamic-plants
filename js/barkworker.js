// Bark material worker (v17): bakes the full-resolution bark set (512 × 1024) off the main thread.
import { barkArrays } from './core/texgen.js';
self.onmessage = (e) => {
  const { id, style, hue } = e.data;
  try {
    const A = barkArrays(style, hue);
    self.postMessage({ id, A }, [A.albedo.buffer, A.normal.buffer, A.height.buffer, A.ao.buffer, A.roughness.buffer, A.h.buffer]);
  } catch (err) { self.postMessage({ id, error: String(err) }); }
};
