// Minimal 16-bit greyscale PNG writer (stored deflate blocks, no compression) — for height maps.
import { crc32 } from './zip.js';
export function png16(h, W, H) {
  const row = 1 + W * 2, raw = new Uint8Array(row * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Math.round(Math.min(1, Math.max(0, h[y * W + x])) * 65535), k = y * row + 1 + x * 2; raw[k] = v >> 8; raw[k + 1] = v & 255; }
  const blocks = Math.ceil(raw.length / 65535), z = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  z[0] = 0x78; z[1] = 0x01; let p = 2, a = 1, b = 0;
  for (let i = 0; i < blocks; i++) {
    const len = Math.min(65535, raw.length - i * 65535); z[p++] = i === blocks - 1 ? 1 : 0; z[p++] = len & 255; z[p++] = len >> 8; z[p++] = ~len & 255; z[p++] = (~len >> 8) & 255;
    z.set(raw.subarray(i * 65535, i * 65535 + len), p); p += len;
  }
  for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; b = (b + a) % 65521; }
  z[p++] = b >>> 8; z[p++] = b & 255; z[p++] = a >>> 8; z[p++] = a & 255;
  const chunk = (type, data) => { const c = new Uint8Array(12 + data.length), dv = new DataView(c.buffer); dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i); c.set(data, 8); dv.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length))); return c; };
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer); dv.setUint32(0, W); dv.setUint32(4, H); ihdr[8] = 16; ihdr[9] = 0; // 16-bit greyscale
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z.subarray(0, p)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, q) => s + q.length, 0)); let o = 0; for (const q of parts) { out.set(q, o); o += q.length; }
  return out;
}
// 16-bit RGBA PNG (v19: Pivot Painter position texture). px: Uint16Array W × H × 4
export function png16rgba(px, W, H) { return pngRaw(W, H, 16, 6, (raw) => { const row = 1 + W * 8; for (let y = 0; y < H; y++) for (let x = 0; x < W * 4; x++) { const v = px[y * W * 4 + x], k = y * row + 1 + x * 2; raw[k] = v >> 8; raw[k + 1] = v & 255; } }, 1 + W * 8); }
// 8-bit RGBA PNG (no canvas needed, no colour-space conversion)
export function png8rgba(px, W, H) { return pngRaw(W, H, 8, 6, (raw) => { const row = 1 + W * 4; for (let y = 0; y < H; y++) raw.set(px.subarray(y * W * 4, (y + 1) * W * 4), y * row + 1); }, 1 + W * 4); }
function pngRaw(W, H, depth, type, fill, row) {
  const raw = new Uint8Array(row * H); fill(raw);
  const blocks = Math.max(1, Math.ceil(raw.length / 65535)), z = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  z[0] = 0x78; z[1] = 0x01; let p = 2, a = 1, b = 0;
  for (let i = 0; i < blocks; i++) {
    const len = Math.min(65535, raw.length - i * 65535); z[p++] = i === blocks - 1 ? 1 : 0; z[p++] = len & 255; z[p++] = len >> 8; z[p++] = ~len & 255; z[p++] = (~len >> 8) & 255;
    z.set(raw.subarray(i * 65535, i * 65535 + len), p); p += len;
  }
  for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; b = (b + a) % 65521; }
  z[p++] = b >>> 8; z[p++] = b & 255; z[p++] = a >>> 8; z[p++] = a & 255;
  const chunk = (t, data) => { const c = new Uint8Array(12 + data.length), dv = new DataView(c.buffer); dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) c[4 + i] = t.charCodeAt(i); c.set(data, 8); dv.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length))); return c; };
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer); dv.setUint32(0, W); dv.setUint32(4, H); ihdr[8] = depth; ihdr[9] = type;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z.subarray(0, p)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, q) => s + q.length, 0)); let o = 0; for (const q of parts) { out.set(q, o); o += q.length; }
  return out;
}
