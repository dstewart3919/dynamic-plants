// How a trunk changes with age (v35): a young stem is nearly round and smooth; with the years it turns oval, swells under its
// big limbs, carries a rib down from each of them, spreads at the foot and grows burls. All of it is a multiplier on the
// tube's radius, worked out when the tree is meshed.
import { makeRng } from './rng.js';

const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, bump = (d, p) => { const c = Math.cos(d); return c > 0 ? c ** p : 0; };
export const TRUNK_AGE = 0.35; // the age at which thickness and bark are as the preset set them
export const ageGirth = (t) => 1 + 0.63 * (t - TRUNK_AGE);
/** t: 0 sapling … 1 veteran; H: tree height; limbs: [{ y, a, s }] height, angle in the tube's frame, thickness ÷ trunk's. → (y, angle) → multiplier */
export function agedTrunk(t, seed, H, limbs = []) {
  const rng = makeRng(seed * 193 + 31), ph = [0, 1, 2, 3].map(() => rng() * 6.283), tw = rng.signed() * 1.4 * t / Math.max(1, H), big = limbs.slice().sort((a, b) => b.s - a.s).slice(0, 9);
  const nF = 4 + Math.floor(rng() * 3), feet = Array.from({ length: nF }, (_, k) => ({ a: (6.283 * (k + rng.range(-0.3, 0.3))) / nF, h: rng.range(0.6, 1.1) })), footH = 0.05 * H + 0.2 + 0.5 * t;
  const burls = Array.from({ length: Math.round(8 * ss(0.4, 1, t)) }, () => ({ y: H * rng.range(0.03, 0.5), a: rng() * 6.283, w: rng.range(0.42, 0.8), h: rng.range(0.16, 0.5) * ss(0.35, 0.9, t), l: H * rng.range(0.022, 0.045) + 0.07 }));
  return (y, a) => {
    let k = 1 + (0.02 + 0.11 * t) * Math.cos(2 * (a - ph[0] - tw * y * 2)) + (0.03 * t + 0.17 * t * t) * (0.6 * Math.sin(3 * a + ph[1] + (17 * y) / H) + 0.4 * Math.sin(5 * a + ph[2] - (29 * y) / H));
    for (const l of big) { const d = a - l.a, up = y - l.y; k += (0.1 + 0.3 * t) * l.s * Math.exp(-(((up + 0.012 * H) / (0.03 * H * (0.6 + l.s) + 0.06)) ** 2)) * bump(d, 3); if (up < 0) k += (0.03 + 0.65 * t * t + 0.06 * t) * l.s * bump(d - tw * up * 3, 7) * ss(0, 0.05 * H + 0.1, -up) * (0.45 + 0.55 * Math.max(0, y / Math.max(0.1, l.y))); }
    const f = Math.max(0, 1 - y / footH) ** 2; if (f > 0) for (const q of feet) k += (0.04 + 0.62 * t) * q.h * f * bump(a - q.a, 5);
    for (const b of burls) { const u = (y - b.y) / b.l; if (u * u < 6) k += b.h * Math.exp(-u * u) * Math.exp(-((Math.atan2(Math.sin(a - b.a), Math.cos(a - b.a)) / b.w) ** 2)); }
    return Math.max(0.6, Math.min(2.2, k));
  };
}
