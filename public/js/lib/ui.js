export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const raw = (s) => ({ __raw: String(s ?? '') });
const one = (v) => (v === null || v === undefined || v === false ? '' : v && v.__raw !== undefined ? v.__raw : Array.isArray(v) ? v.map(one).join('') : esc(v));
export const html = (strings, ...vals) => { let o = ''; strings.forEach((s, i) => { o += s; if (i < vals.length) o += one(vals[i]); }); return raw(o); };
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const inr = (n) => (n == null || isNaN(n) ? '—' : '₹' + Math.round(n).toLocaleString('en-IN'));
export const dateFmt = (d, o = { day: '2-digit', month: 'short', year: 'numeric' }) => (d ? new Date(d).toLocaleDateString('en-IN', o) : '—');
export const dtFmt = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)}m ago`; if (s < 86400) return `${Math.floor(s / 3600)}h ago`; return `${Math.floor(s / 86400)}d ago`; };
export const title = (s) => String(s ?? '').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const isoDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
export function toast(msg, kind = 'ok') { const t = document.createElement('div'); t.className = `toast ${kind}`; t.textContent = msg; t.setAttribute('role', kind === 'bad' ? 'alert' : 'status'); $('#toasts').append(t); setTimeout(() => t.remove(), kind === 'bad' ? 6000 : 3500); }
export function modal(content, { wide = false, onClose } = {}) {
  const root = $('#modal-root'); const bg = document.createElement('div'); bg.className = 'modal-bg'; bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${content.__raw ?? content}</div>`;
  const prev = document.activeElement; const close = () => { bg.remove(); document.removeEventListener('keydown', key); prev?.focus?.(); onClose?.(); };
  const key = (e) => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', key);
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); }); bg.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  root.append(bg); bg.querySelector('input,select,textarea,button')?.focus(); return { el: bg.firstElementChild, close };
}
export function confirmDialog(message, { okLabel = 'Confirm', danger = false } = {}) {
  return new Promise((res) => { let done = false; const m = modal(html`<h3>Please confirm</h3><p class="muted">${message}</p><div class="flex" style="justify-content:flex-end"><button class="btn sec" data-close>Cancel</button><button class="btn ${danger ? 'danger' : ''}" id="ok">${okLabel}</button></div>`, { onClose: () => { if (!done) res(false); } }); m.el.querySelector('#ok').onclick = () => { done = true; m.close(); res(true); }; });
}
// Reads a <form> into an object; converts numbers/checkboxes; blank -> omitted
export function formData(form, { keepBlank = false } = {}) {
  const o = {}; for (const el of form.elements) {
    if (!el.name || el.disabled) continue; if (el.type === 'radio' && !el.checked) continue;
    let v = el.type === 'checkbox' ? el.checked : el.value; if (typeof v === 'string') v = v.trim();
    if (v === '' && !keepBlank) continue; if (el.dataset.num !== undefined && v !== '') v = Number(v);
    const parts = el.name.split('.'); let t = o; parts.slice(0, -1).forEach((p) => { t = t[p] ??= {}; }); t[parts.at(-1)] = v;
  } return o;
}
export function showErrors(form, err) {
  $$('.err', form).forEach((e) => e.remove()); $$('.field-err', form).forEach((e) => e.classList.remove('field-err'));
  const box = form.querySelector('[data-error]'); const details = err.details || [];
  details.forEach((d) => { const el = form.elements[d.path]; const lab = el?.closest('label'); if (lab) { lab.classList.add('field-err'); lab.insertAdjacentHTML('beforeend', `<span class="err">${esc(d.message)}</span>`); } });
  const unmatched = details.filter((d) => !form.elements[d.path]);
  if (box) box.innerHTML = `<div class="alert bad" role="alert">${esc(err.message)}${unmatched.length ? '<br>' + unmatched.map((d) => esc((d.path ? d.path + ': ' : '') + d.message)).join('<br>') : ''}</div>`; else toast(err.message, 'bad');
}
// Standard submit helper: disables button, shows errors, toasts
export function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => { e.preventDefault(); const btn = form.querySelector('[type=submit]'); const label = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = 'Please wait…'; }
    $$('.err', form).forEach((x) => x.remove()); const box = form.querySelector('[data-error]'); if (box) box.innerHTML = '';
    try { await fn(formData(form), form); } catch (err) { showErrors(form, err); } finally { if (btn) { btn.disabled = false; btn.textContent = label; } } });
}
export const field = (label, input, hint) => html`<label class="f">${label}${raw(input.__raw ?? input)}${hint ? html`<span class="hint">${hint}</span>` : ''}</label>`;
export const options = (list, sel) => raw(list.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, title(o)]; return `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`; }).join(''));
export const statusPill = (s) => { const m = { active: 'ok', expiring: 'warn', expired: 'bad', unknown: '', delivered: 'ok', paid: 'ok', approved: 'ok', resolved: 'ok', accepted: 'ok', processed: 'ok', cancelled: 'bad', rejected: 'bad', declined: 'bad', suspended: 'bad', lost: 'bad', pending: 'warn', requested: 'warn', submitted: 'warn', new: 'warn' }; return html`<span class="pill ${m[s] ?? ''}">${title(s)}</span>`; };
export const pagination = (page, pages, attr = 'data-page') => (pages > 1 ? html`<div class="pager">${[...Array(Math.min(pages, 12)).keys()].map((i) => html`<button class="btn sm ${i + 1 === page ? '' : 'sec'}" ${raw(attr)}="${i + 1}">${i + 1}</button>`)}</div>` : '');
export const loading = () => html`<div class="empty"><div class="logo-mark" style="margin:auto;width:32px;height:32px;border-width:5px"></div></div>`;
export const emptyState = (icon, msg, cta) => html`<div class="empty"><div class="big">${icon}</div><p>${msg}</p>${cta || ''}</div>`;
export function copy(text) { return navigator.clipboard?.writeText(text).then(() => toast('Copied')).catch(() => toast('Copy failed', 'bad')); }
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---------- Device artwork (inline SVG, brand-tinted) ----------
const ART = {
  phone: '<rect x="30" y="4" width="40" height="72" rx="8" fill="none" stroke="currentColor" stroke-width="3"/><rect x="36" y="12" width="28" height="48" rx="3" fill="currentColor" opacity=".18"/><circle cx="50" cy="68" r="2.5" fill="currentColor"/>',
  tablet: '<rect x="14" y="10" width="72" height="60" rx="7" fill="none" stroke="currentColor" stroke-width="3"/><rect x="21" y="17" width="58" height="46" rx="2" fill="currentColor" opacity=".18"/>',
  laptop: '<rect x="20" y="14" width="60" height="38" rx="4" fill="none" stroke="currentColor" stroke-width="3"/><rect x="26" y="20" width="48" height="26" fill="currentColor" opacity=".18"/><path d="M8 60h84l-6 8H14z" fill="currentColor" opacity=".5"/>',
  desktop: '<rect x="12" y="10" width="76" height="44" rx="4" fill="none" stroke="currentColor" stroke-width="3"/><rect x="18" y="16" width="64" height="32" fill="currentColor" opacity=".18"/><path d="M42 54h16l3 12H39zM30 68h40" stroke="currentColor" stroke-width="3" fill="none"/>',
  tv: '<rect x="8" y="12" width="84" height="48" rx="3" fill="none" stroke="currentColor" stroke-width="3"/><rect x="14" y="18" width="72" height="36" fill="currentColor" opacity=".18"/><path d="M36 68h28" stroke="currentColor" stroke-width="3"/>',
  watch: '<rect x="34" y="20" width="32" height="40" rx="9" fill="none" stroke="currentColor" stroke-width="3"/><rect x="40" y="28" width="20" height="24" rx="4" fill="currentColor" opacity=".2"/><path d="M40 20l3-14h14l3 14M40 60l3 14h14l3-14" fill="none" stroke="currentColor" stroke-width="3"/>',
  earbuds: '<rect x="26" y="30" width="48" height="36" rx="12" fill="none" stroke="currentColor" stroke-width="3"/><path d="M36 30V16a5 5 0 0110 0v14M54 30V16a5 5 0 0110 0v14" fill="none" stroke="currentColor" stroke-width="3"/>',
  headphones: '<path d="M22 52V44a28 28 0 0156 0v8" fill="none" stroke="currentColor" stroke-width="4"/><rect x="16" y="48" width="14" height="24" rx="6" fill="currentColor" opacity=".5"/><rect x="70" y="48" width="14" height="24" rx="6" fill="currentColor" opacity=".5"/>',
  speaker: '<rect x="26" y="8" width="48" height="64" rx="12" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="28" r="7" fill="currentColor" opacity=".3"/><circle cx="50" cy="52" r="12" fill="currentColor" opacity=".3"/>',
  soundbar: '<rect x="6" y="28" width="88" height="18" rx="9" fill="none" stroke="currentColor" stroke-width="3"/><g fill="currentColor" opacity=".4"><circle cx="24" cy="37" r="4"/><circle cx="50" cy="37" r="4"/><circle cx="76" cy="37" r="4"/></g>',
  camera: '<rect x="8" y="22" width="84" height="48" rx="8" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="46" r="15" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="46" r="6" fill="currentColor" opacity=".4"/><path d="M34 22l4-8h24l4 8" stroke="currentColor" stroke-width="3" fill="none"/>',
  console: '<rect x="14" y="18" width="72" height="44" rx="10" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="32" cy="40" r="7" fill="currentColor" opacity=".3"/><path d="M62 33v14M55 40h14" stroke="currentColor" stroke-width="3"/>',
  router: '<rect x="10" y="44" width="80" height="22" rx="6" fill="none" stroke="currentColor" stroke-width="3"/><path d="M30 44L22 16M70 44l8-28" stroke="currentColor" stroke-width="3"/><circle cx="24" cy="55" r="2.5" fill="currentColor"/><circle cx="34" cy="55" r="2.5" fill="currentColor"/>',
  battery: '<rect x="28" y="8" width="44" height="64" rx="8" fill="none" stroke="currentColor" stroke-width="3"/><path d="M54 24l-10 18h10l-6 16" stroke="currentColor" stroke-width="3" fill="none"/>',
  ac: '<rect x="8" y="18" width="84" height="30" rx="7" fill="none" stroke="currentColor" stroke-width="3"/><path d="M16 38h68" stroke="currentColor" stroke-width="3"/><path d="M28 58q4 6 0 12M50 58q4 6 0 12M72 58q4 6 0 12" fill="none" stroke="currentColor" stroke-width="3"/>',
  fridge: '<rect x="26" y="6" width="48" height="70" rx="5" fill="none" stroke="currentColor" stroke-width="3"/><path d="M26 30h48M34 16v8M34 38v14" stroke="currentColor" stroke-width="3"/>',
  washer: '<rect x="20" y="6" width="60" height="70" rx="6" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="46" r="18" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="46" r="9" fill="currentColor" opacity=".25"/><circle cx="30" cy="16" r="2.5" fill="currentColor"/>',
  microwave: '<rect x="8" y="18" width="84" height="46" rx="5" fill="none" stroke="currentColor" stroke-width="3"/><rect x="14" y="24" width="48" height="34" rx="2" fill="currentColor" opacity=".2"/><circle cx="76" cy="32" r="5" fill="none" stroke="currentColor" stroke-width="3"/><path d="M70 48h12" stroke="currentColor" stroke-width="3"/>',
  purifier: '<rect x="26" y="8" width="48" height="64" rx="12" fill="none" stroke="currentColor" stroke-width="3"/><path d="M36 26h28M36 38h28M36 50h28" stroke="currentColor" stroke-width="3" opacity=".6"/>',
  vacuum: '<circle cx="50" cy="44" r="28" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="50" cy="44" r="10" fill="currentColor" opacity=".3"/><path d="M50 16v6" stroke="currentColor" stroke-width="3"/>',
  water: '<rect x="28" y="8" width="44" height="64" rx="8" fill="none" stroke="currentColor" stroke-width="3"/><path d="M50 26q-9 12 0 18 9-6 0-18z" fill="currentColor" opacity=".5"/><path d="M40 60h20" stroke="currentColor" stroke-width="3"/>',
  printer: '<rect x="14" y="30" width="72" height="34" rx="6" fill="none" stroke="currentColor" stroke-width="3"/><rect x="28" y="10" width="44" height="22" fill="currentColor" opacity=".2"/><rect x="28" y="52" width="44" height="18" fill="currentColor" opacity=".5"/>',
  monitor: '<rect x="10" y="10" width="80" height="48" rx="4" fill="none" stroke="currentColor" stroke-width="3"/><rect x="16" y="16" width="68" height="36" fill="currentColor" opacity=".18"/><path d="M42 58h16l3 10H39zM32 70h36" stroke="currentColor" stroke-width="3" fill="none"/>',
  other: '<rect x="20" y="16" width="60" height="48" rx="8" fill="none" stroke="currentColor" stroke-width="3"/>',
};
const MAP = { smartphones: 'phone', tablets: 'tablet', laptops: 'laptop', desktops: 'desktop', monitors: 'monitor', printers: 'printer', smartwatches: 'watch', 'fitness-bands': 'watch', earbuds: 'earbuds', headphones: 'headphones', speakers: 'speaker', soundbars: 'soundbar', tvs: 'tv', cameras: 'camera', 'action-cameras': 'camera', 'gaming-consoles': 'console', routers: 'router', 'power-banks': 'battery', 'air-conditioners': 'ac', refrigerators: 'fridge', 'washing-machines': 'washer', 'microwave-ovens': 'microwave', 'air-purifiers': 'purifier', 'vacuum-cleaners': 'vacuum', 'water-purifiers': 'water', 'air-coolers': 'purifier', 'room-heaters': 'purifier', 'water-heaters': 'water', 'electric-kettles': 'water', dishwashers: 'washer', 'air-fryers': 'microwave', 'otg-ovens': 'microwave', 'induction-cooktops': 'microwave', 'kitchen-chimneys': 'ac' };
export const deviceArt = (cat, color = '#32D9AC', img = '', alt = '') => img ? raw(`<div class="pimg photo"><img src="${esc(img)}" alt="${esc(alt)}" loading="lazy" decoding="async"></div>`) : raw(`<div class="pimg" style="--c:${esc(color)};color:${esc(color)}"><svg viewBox="0 0 100 80" fill="none" aria-hidden="true">${ART[MAP[cat] || 'other']}</svg></div>`);
