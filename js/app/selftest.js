// Self-test: builds every preset of every tab (plus its LOD chain) and checks the invariants that export and game
// engines rely on — finite attributes of the right length, in-range indices, unit normals, _WIND.a and COLOR_0 in
// 0..1, sane instance data, unique part names and a shrinking LOD chain.
// Console: await __foundry.selfTest()   ·   options: { tabs: ['grass'], presets: ['Lawn'], lods: false }
// Or open the tool with ?selftest in the URL.
import { $, busy, toast } from './dom.js';
import { state } from './state.js';
import { TABS, renderPanel } from './panels.js';
import { ensureLods } from './view.js';
import { trisOf } from './geometry.js';

const finite = (a) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return i; return -1; };

export function checkPart(p) {
  const out = [], g = p.geom, bad = (m) => out.push(`${p.name}: ${m}`);
  if (!g?.position?.length) return [`${p.name}: no vertices`];
  const n = g.position.length / 3;
  for (const [k, size] of [['position', 3], ['normal', 3], ['uv', 2], ['wind', 4], ['color', g.colorSize || 3]]) {
    const a = g[k]; if (!a) continue;
    if (a.length !== n * size) bad(`${k} has ${a.length} values for ${n} vertices`);
    const i = finite(a); if (i >= 0) bad(`${k}[${i}] is not finite`);
  }
  if (g.index) {
    if (g.index.length % 3) bad('index length is not a multiple of 3');
    let mx = 0; for (const t of g.index) if (t > mx) mx = t;
    if (mx >= n) bad(`index ${mx} ≥ vertex count ${n}`);
  }
  if (g.normal) { let off = 0; for (let i = 0; i < n; i++) if (Math.abs(Math.hypot(g.normal[i * 3], g.normal[i * 3 + 1], g.normal[i * 3 + 2]) - 1) > 0.02) off++; if (off) bad(`${off} non-unit normals`); }
  if (g.wind) for (let i = 3; i < g.wind.length; i += 4) if (g.wind[i] < -1e-4 || g.wind[i] > 1 + 1e-4) { bad(`_WIND.a out of 0..1 (${g.wind[i]})`); break; }
  if (g.color) for (let i = 0; i < g.color.length; i++) if (g.color[i] < -1e-4 || g.color[i] > 1 + 1e-3) { bad(`COLOR_0 out of 0..1 (${g.color[i]})`); break; }
  if (p.instances) {
    const I = p.instances;
    if (I.matrices.length !== I.count * 16 || I.colors.length !== I.count * 3) bad('instance arrays do not match count');
    if (finite(I.matrices) >= 0 || finite(I.colors) >= 0) bad('instance data is not finite');
  }
  return out;
}

export function checkAsset(a, { lods = true } = {}) {
  const issues = [];
  if (lods) ensureLods(a);
  const levels = lods ? a.lods : [a.lods[0]];
  let prev = Infinity;
  if (a.ground) for (const m of checkPart(a.ground)) issues.push(`ground ${m}`);
  levels.forEach((L, i) => {
    for (const p of L) for (const m of checkPart(p)) issues.push(`LOD${i} ${m}`);
    const names = L.map((p) => p.name); if (new Set(names).size !== names.length) issues.push(`LOD${i}: duplicate part names`);
    const t = trisOf(L), imp = L.some((p) => p.role === 'impostor');
    if (!imp && t >= prev) issues.push(`LOD${i}: ${t} tris is not fewer than the previous level (${prev})`);
    prev = imp ? prev : t;
  });
  return { issues, tris: levels.map(trisOf) };
}

export async function selfTest({ tabs = Object.keys(TABS), presets = null, lods = true } = {}) {
  const rows = [];
  await busy('Self-test…', async () => {
    for (const id of tabs) {
      const tab = TABS[id]; if (!tab?.build) continue;
      if (tab.ready) { try { await tab.ready(); } catch (e) { rows.push({ tab: id, preset: '(load)', tris: '', ms: 0, issues: `could not load: ${e.message}` }); continue; } } // v20: tabs that load a library
      const names = tab.presets().filter((n) => !presets || presets.includes(n));
      for (const [k, name] of names.entries()) {
        $('#busy').textContent = `Self-test · ${id} ${k + 1}/${names.length} · ${name}`;
        await new Promise((r) => setTimeout(r));
        const t0 = performance.now();
        let res;
        try { res = checkAsset(tab.build(name), { lods }); } catch (e) { res = { issues: [`threw: ${e.message}`], tris: [] }; }
        rows.push({ tab: id, preset: name, tris: res.tris.join(' / '), ms: Math.round(performance.now() - t0), issues: res.issues.join(' | ') });
      }
    }
  });
  // builds share materials and the global look: rebuild the panel's own asset to put everything back
  state.asset = null; renderPanel();
  const failed = rows.filter((r) => r.issues);
  console.table(rows);
  toast(failed.length ? `Self-test: ${failed.length} of ${rows.length} presets have issues (see console)` : `Self-test passed: ${rows.length} presets`, failed.length > 0);
  return { ok: !failed.length, total: rows.length, failed, rows };
}
