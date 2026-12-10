// DOM + UI helpers: query/create, busy overlay, toast, debounce, the panel builder, slug.
export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c))); return e; };

// ============ busy / toast ============
const busyEl = $('#busy');
export async function busy(label, fn) {
  busyEl.textContent = label; busyEl.hidden = false;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try { return await fn(); } catch (e) { console.error(e); toast(e.message || String(e), true); } finally { busyEl.hidden = true; }
}
let toastT;
export function toast(msg, err = false) { const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), err ? 6000 : 3000); }
export const debounce = (fn, ms = 150) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ============ UI builder ============
export function builder(root) {
  const B = {
    root,
    section(title, open = true) { const d = el('details', { class: 'sec', open }, el('summary', {}, title)); root.append(d); return builder(d); },
    row(...kids) { const r = el('div', { class: 'row' }, ...kids); root.append(r); return r; },
    note(html) { const n = el('p', { class: 'note' }); n.innerHTML = html; root.append(n); return n; },
    slider(label, obj, key, min, max, step, on) {
      const out = el('output', {}, fmt(obj[key], step));
      const inp = el('input', { type: 'range', min, max, step, value: obj[key], oninput: () => { obj[key] = +inp.value; out.textContent = fmt(+inp.value, step); on?.(); } });
      return B.row(el('label', {}, label), inp, out);
    },
    select(label, obj, key, options, on) {
      const s = el('select', { onchange: () => { obj[key] = s.value; on?.(); } }, options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return el('option', { value: v, selected: v === obj[key] }, t); }));
      return B.row(el('label', {}, label), s);
    },
    check(label, obj, key, on) { const c = el('input', { type: 'checkbox', checked: !!obj[key], onchange: () => { obj[key] = c.checked; on?.(); } }); return B.row(el('label', { class: 'chk' }, c, ' ' + label)); },
    text(label, obj, key, on) { const i = el('input', { type: 'text', value: obj[key], onchange: () => { obj[key] = i.value; on?.(); } }); return B.row(el('label', {}, label), i); },
    area(obj, key, rows, on) { const a = el('textarea', { rows, spellcheck: 'false', oninput: () => { obj[key] = a.value; on?.(); } }); a.value = obj[key]; root.append(a); return a; },
    button(label, fn, cls = '') { const b = el('button', { class: 'btn ' + cls, onclick: fn }, label); root.append(b); return b; },
    buttons(...defs) { const r = el('div', { class: 'btns' }, defs.map(([l, f, c = '']) => el('button', { class: 'btn ' + c, onclick: f }, l))); root.append(r); return r; },
    file(label, accept, fn) { const i = el('input', { type: 'file', accept, onchange: () => { if (i.files[0]) fn(i.files[0]); i.value = ''; } }); const l = el('label', { class: 'file btn' }, label, i); root.append(l); return l; },
  };
  return B;
}
export const fmt = (v, step) => (step >= 1 ? String(Math.round(v)) : (+v).toFixed(Math.min(3, Math.max(0, -Math.floor(Math.log10(step))))));
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
