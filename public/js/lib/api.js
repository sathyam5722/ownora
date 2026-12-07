// For Capacitor/React-Native-WebView builds set window.OWNORA_API = 'https://your-domain' before this module loads.
const BASE = (window.OWNORA_API || '') + '/api/v1';
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage unavailable */ } } };
export const session = {
  get token() { return store.get('ownora.token'); }, get refresh() { return store.get('ownora.refresh'); },
  save(t, r) { store.set('ownora.token', t); if (r) store.set('ownora.refresh', r); }, clear() { store.set('ownora.token', null); store.set('ownora.refresh', null); },
};
export class ApiError extends Error { constructor(status, body) { super(body?.error?.message || `Request failed (${status})`); this.status = status; this.code = body?.error?.code; this.details = body?.error?.details; } }
let refreshing = null;
async function doRefresh() {
  if (!session.refresh) return false;
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: session.refresh }) })
    .then(async (r) => { if (!r.ok) return false; const d = await r.json(); session.save(d.token, d.refreshToken); return true; }).catch(() => false).finally(() => { refreshing = null; });
  return refreshing;
}
export async function api(path, { method = 'GET', body, query, form, raw, retry = true } = {}) {
  let url = BASE + path;
  if (query) { const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '')); const s = q.toString(); if (s) url += (url.includes('?') ? '&' : '?') + s; }
  const headers = {}; if (session.token) headers.Authorization = `Bearer ${session.token}`;
  let payload; if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res; try { res = await fetch(url, { method, headers, body: payload }); } catch { throw new ApiError(0, { error: { message: 'Network error. Check your connection and try again.', code: 'network' } }); }
  if (res.status === 401 && retry && session.refresh && !path.startsWith('/auth/')) { if (await doRefresh()) return api(path, { method, body, query, form, raw, retry: false }); session.clear(); window.dispatchEvent(new Event('ownora:signout')); }
  if (raw && res.ok) return res;
  let data = null; const ct = res.headers.get('content-type') || ''; if (ct.includes('json')) { try { data = await res.json(); } catch { /* empty */ } }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
// Authenticated binary fetch (documents, QR images) -> object URL
export async function blobUrl(path) { const r = await api(path, { raw: true }); return URL.createObjectURL(await r.blob()); }
export async function download(path, filename) { const r = await api(path, { raw: true }); const b = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
