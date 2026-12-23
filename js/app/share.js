// Save and share plants (v31). A plant is its tab, its preset and whatever was changed from that preset, packed into a
// short code. The code lives in a link (after the #, so it never reaches a server) or in this browser's storage.
import { $, el, toast } from './dom.js';
import { state } from './state.js';
import { TABS, renderPanel, refill } from './panels.js';

const SITE = 'https://dstewart3919.github.io/dynamic-plants/', KEY = 'dynamicplants.saved';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), obj = (x) => x && typeof x === 'object' && !Array.isArray(x), BAD = ['__proto__', 'constructor', 'prototype'];
const round = (x) => (typeof x === 'number' ? +x.toPrecision(7) : Array.isArray(x) ? x.map(round) : obj(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, round(v)])) : x);
export function diff(P, base) { const o = {}; for (const [k, v] of Object.entries(P)) { if (typeof v === 'function' || v === undefined || same(v, base[k])) continue; if (obj(v) && obj(base[k])) { const d = diff(v, base[k]); if (Object.keys(d).length) o[k] = d; } else o[k] = round(v); } for (const k of Object.keys(base)) if (!(k in P)) o[k] = null; return o; }
// a link can come from anyone: plain numbers, switches and short names only
const clean = (v, deep = 0) => { if (v === null || typeof v === 'boolean') return v; if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) < 1e6 ? v : 0; if (typeof v === 'string') return /^[\p{L}\p{N} .,()&'’#+/·:_-]{0,60}$/u.test(v) ? v : ''; if (deep > 5) return null; if (Array.isArray(v)) return v.slice(0, 64).map((x) => clean(x, deep + 1)); if (obj(v)) return Object.fromEntries(Object.entries(v).slice(0, 200).filter(([k]) => !BAD.includes(k) && /^\w{1,40}$/.test(k)).map(([k, x]) => [k, clean(x, deep + 1)])); return null; };
export function merge(base, d) { const o = structuredClone(base); for (const [k, v] of Object.entries(d)) { if (v === null) delete o[k]; else if (obj(v) && obj(o[k])) o[k] = merge(o[k], v); else if (o[k] === undefined || o[k] === null || typeof o[k] === typeof v) o[k] = v; } return o; }

const pipe = async (bytes, S) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(S)).arrayBuffer());
const b64 = (u) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function encode() { const t = state.tab, k = TABS[t].keep, P = k.live(); return b64(await pipe(new TextEncoder().encode(JSON.stringify([1, t, k.name(P), diff(P, k.base(k.name(P)))])), new CompressionStream('deflate-raw'))); }
export async function decode(text) {
  const c = String(text).trim().replace(/^.*#p=/, ''); if (!/^[\w-]{8,20000}$/.test(c)) throw new Error('that is not a plant link'); let q; try { q = JSON.parse(new TextDecoder().decode((await pipe(unb64(c), new DecompressionStream('deflate-raw'))).slice(0, 200000))); } catch { throw new Error('the link is damaged or cut short'); }
  if (!Array.isArray(q) || q[0] !== 1 || !Object.hasOwn(TABS, q[1])) throw new Error('it was made by a newer version'); return { tab: q[1], name: String(q[2]), d: obj(q[3]) ? clean(q[3]) : {} };
}
export async function openPlant(text, loadTab) {
  try {
    const { tab, name, d } = await decode(text); await loadTab(tab); await TABS[tab].ready?.(); const k = TABS[tab].keep, base = k.base(name); if (!base) throw new Error(`there is no preset called "${name}" here`);
    refill(k.live(), merge(base, d)); state.tab = tab; state.autoFrameKind = null; state.asset = null; renderPanel(); return true;
  } catch (e) { toast(`Could not open that plant: ${e.message}.`, true); return false; }
}
const link = async (code) => `${/^(localhost|127\.)|github\.io$/.test(location.hostname) ? location.href.split('#')[0].split('?')[0] : SITE}#p=${code ?? await encode()}`;
let mem = []; const list = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : mem; } catch { return mem; } };
const store = (L) => { mem = L; try { localStorage.setItem(KEY, JSON.stringify(L)); return true; } catch { return false; } };
async function copy(text, box) { try { await navigator.clipboard.writeText(text); toast('Link copied'); } catch { const i = el('input', { type: 'text', value: text, readonly: true }); box.append(i); i.focus(); i.select(); toast('Copy the selected link'); } }
export function openSaved(loadTab) {
  close(); const box = el('div', { class: 'dlg', id: 'savedDlg' }), k = TABS[state.tab].keep, name = el('input', { type: 'text', value: k ? k.name(k.live()) : 'My plant', maxlength: 60, 'aria-label': 'Name' }), paste = el('input', { type: 'text', placeholder: 'Paste a plant link', 'aria-label': 'Plant link' }), rows = el('div', { class: 'saved' }), btn = (t, f, c = 'btn') => el('button', { class: c, onclick: f }, t);
  const draw = () => { const L = list(); rows.replaceChildren(...(L.length ? L.map((s, i) => el('div', { class: 'savedRow' }, el('span', {}, `${s.name} · ${s.tab}`), btn('Open', async () => { if (await openPlant(s.code, loadTab)) close(); }), btn('Link', async () => copy(await link(s.code), box)), btn('Delete', () => { store(list().filter((_, j) => j !== i)); draw(); }))) : [el('p', { class: 'note' }, 'Nothing saved yet.')])); };
  const save = async () => { const L = list(); L.unshift({ name: name.value.trim() || 'My plant', tab: state.tab, code: await encode() }); toast(store(L.slice(0, 200)) ? 'Saved in this browser' : 'Saved until you close the page (this browser blocks storage)'); draw(); };
  box.append(el('h3', {}, 'Save and share'), name, el('div', { class: 'savedRow' }, btn('Save this plant', save, 'btn primary'), btn('Copy link', async () => copy(await link(), box))), paste, el('div', { class: 'savedRow' }, btn('Open pasted link', async () => { if (await openPlant(paste.value, loadTab)) close(); }), btn('Close', close)), rows, el('p', { class: 'note' }, 'Saved plants stay in this browser. A link holds the whole plant, so it opens the same anywhere.'));
  draw(); document.body.append(el('div', { class: 'scrim', id: 'savedScrim', onclick: close }), box);
}
export function close() { $('#savedDlg')?.remove(); $('#savedScrim')?.remove(); }
