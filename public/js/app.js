import { api, session } from './lib/api.js';
import { $, $$, html, esc, toast, raw } from './lib/ui.js';
import { cart } from './lib/cart.js';

export const state = { user: null, org: null, unread: 0 };
const L = (p) => () => import(`./pages/${p}.js`);
// [pattern, loader, export name, options]
const routes = [
  ['/', L('home'), 'home', { layout: 'site', nav: '' }],
  ['/products', L('catalog'), 'catalog', { layout: 'site', nav: 'products' }], ['/products/:slug', L('catalog'), 'detail', { layout: 'site', nav: 'products' }], ['/brands', L('catalog'), 'brandList', { layout: 'site', nav: 'brands' }], ['/brands/:slug', L('catalog'), 'brand', { layout: 'site', nav: 'products' }],
  ['/store', L('store'), 'store', { layout: 'site', nav: 'store' }], ['/store/:id', L('store'), 'item', { layout: 'site', nav: 'store' }], ['/cart', L('store'), 'cart', { layout: 'site', nav: 'store' }], ['/checkout', L('store'), 'checkout', { layout: 'site', nav: 'store', auth: true }],
  ['/sell', L('sell'), 'sell', { layout: 'site', nav: 'sell' }],
  ['/service', L('service'), 'service', { layout: 'site', nav: 'service' }], ['/recycle', L('service'), 'recycle', { layout: 'site', nav: 'recycle' }], ['/warranty', L('service'), 'warranty', { layout: 'site', nav: 'service' }],
  ['/tools', L('tools'), 'tools', { layout: 'site', nav: 'tools' }], ['/tools/:tool', L('tools'), 'tool', { layout: 'site', nav: 'tools' }],
  ['/scan', L('scan'), 'scan', { layout: 'site', nav: 'scan' }], ['/p/:id', L('scan'), 'passport', { layout: 'site', nav: 'scan' }],
  ['/for-business', L('info'), 'forBusiness', { layout: 'site', nav: 'business' }], ['/pricing', L('info'), 'pricing', { layout: 'site', nav: 'pricing' }], ['/resources', L('info'), 'resources', { layout: 'site', nav: 'resources' }], ['/resources/:slug', L('info'), 'article', { layout: 'site', nav: 'resources' }],
  ['/company', L('info'), 'company', { layout: 'site', nav: 'company' }], ['/contact', L('info'), 'contact', { layout: 'site', nav: 'company' }], ['/privacy', L('info'), 'privacy', { layout: 'site' }], ['/terms', L('info'), 'terms', { layout: 'site' }],
  ['/login', L('auth'), 'login', { layout: 'site' }], ['/register', L('auth'), 'register', { layout: 'site' }], ['/forgot', L('auth'), 'forgot', { layout: 'site' }], ['/reset', L('auth'), 'reset', { layout: 'site' }], ['/transfer/:token', L('auth'), 'transferInvite', { layout: 'site' }],
  ['/dashboard', L('dashboard'), 'overview', { layout: 'dash', auth: true, nav: 'dashboard' }], ['/dashboard/products', L('dashboard'), 'products', { layout: 'dash', auth: true, nav: 'products' }], ['/dashboard/products/new', L('dashboard'), 'newProduct', { layout: 'dash', auth: true, nav: 'products' }],
  ['/dashboard/products/:id', L('dashboard'), 'productDetail', { layout: 'dash', auth: true, nav: 'products' }], ['/dashboard/care', L('care'), 'care', { layout: 'dash', auth: true, nav: 'care' }], ['/dashboard/orders', L('care'), 'orders', { layout: 'dash', auth: true, nav: 'orders' }],
  ['/dashboard/transfers', L('care'), 'transfers', { layout: 'dash', auth: true, nav: 'transfers' }], ['/dashboard/notifications', L('care'), 'notifications', { layout: 'dash', auth: true, nav: 'notifications' }], ['/dashboard/profile', L('care'), 'profile', { layout: 'dash', auth: true, nav: 'profile' }],
  ['/business', L('business'), 'workspace', { layout: 'dash', auth: true, nav: 'business' }],
  ['/admin', L('admin'), 'admin', { layout: 'admin', auth: true, admin: true, nav: 'overview' }], ['/admin/:section', L('admin'), 'admin', { layout: 'admin', auth: true, admin: true }],
].map(([p, load, fn, o]) => ({ re: new RegExp('^' + p.replace(/:[^/]+/g, '([^/]+)') + '$'), keys: [...p.matchAll(/:([^/]+)/g)].map((m) => m[1]), load, fn, o: o || {} }));

export const go = (path) => { if (location.hash === '#' + path) route(); else location.hash = path; };
export const parseHash = () => { const h = location.hash.slice(1) || '/'; const [path, qs] = h.split('?'); return { path: path.replace(/\/+$/, '') || '/', query: Object.fromEntries(new URLSearchParams(qs || '')) }; };
export const nav = [['products', 'Products', '/products'], ['brands', 'Brands', '/brands'], ['store', 'Refurbished', '/store'], ['sell', 'Sell', '/sell'], ['service', 'Service', '/service'], ['recycle', 'Recycle', '/recycle'], ['tools', 'Tools', '/tools'], ['business', 'Business', '/for-business'], ['pricing', 'Pricing', '/pricing']];

async function loadUser() {
  if (!session.token) { state.user = null; state.org = null; return; }
  try { const d = await api('/auth/me'); state.user = d.user; state.org = d.organization; api('/notifications').then((n) => { state.unread = n.unread; updateBell(); }).catch(() => {}); }
  catch { state.user = null; state.org = null; session.clear(); }
}
export async function setSession(d) { session.save(d.token, d.refreshToken); await loadUser(); }
export async function signOut(silent) { try { if (session.token && !silent) await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ } session.clear(); state.user = null; state.org = null; state.unread = 0; go('/'); route(); }
window.addEventListener('ownora:signout', () => { state.user = null; if (parseHash().path.startsWith('/dashboard') || parseHash().path.startsWith('/admin')) go('/login?next=' + encodeURIComponent(parseHash().path)); });

function updateBell() { const b = $('#bell-dot'); if (b) { b.textContent = state.unread > 9 ? '9+' : state.unread; b.hidden = !state.unread; } const c = $('#cart-dot'); if (c) { const n = cart.count(); c.textContent = n; c.hidden = !n; } }
window.addEventListener('ownora:cart', updateBell);

const header = (active) => html`<header class="hdr"><div class="container row">
  <a class="brand" href="#/" aria-label="OWNORA home"><span class="mark"></span>OWNORA</a>
  <nav class="nav" id="nav" aria-label="Main">${nav.map(([k, l, h]) => html`<a href="#${h}" class="${k === active ? 'active' : ''}">${l}</a>`)}<a class="only-m" href="#/scan">Scan QR</a><a class="only-m" href="#/cart">Cart</a>${state.user ? '' : html`<a class="only-m" href="#/login">Sign in</a>`}</nav><span class="sp"></span>
  <div class="acts">
    <a class="btn sec sm hide-m" href="#/scan">▣ Scan QR</a>
    <a class="icon-btn cart-link" href="#/cart" aria-label="Cart">🛒<span class="badge-dot" id="cart-dot" hidden></span></a>
    ${state.user ? html`<a class="icon-btn" href="#/dashboard/notifications" aria-label="Notifications">🔔<span class="badge-dot" id="bell-dot" hidden></span></a>
      <a class="btn sm" href="#/dashboard">${state.user.name.split(' ')[0]}</a>` : html`<a class="btn ghost sm hide-m" href="#/login">Sign in</a><a class="btn sm" href="#/register">Get started</a>`}
    <button class="icon-btn" id="theme" aria-label="Toggle light or dark theme" title="Toggle theme">🌓</button>
    <button class="icon-btn burger" id="burger" aria-label="Menu" aria-expanded="false">☰</button>
  </div></div></header>`;
const footer = () => html`<footer class="ftr"><div class="container"><div class="grid g4">
  <div><div class="brand"><span class="mark"></span>OWNORA</div><p class="muted small mt">Own smarter. Spend better. Live simpler.<br>Your intelligent ownership companion.</p></div>
  <div><h4>Product</h4><a href="#/products">Product catalogue</a><a href="#/store">Refurbished store</a><a href="#/sell">Sell your device</a><a href="#/scan">Scan a QR passport</a><a href="#/tools">Smart tools</a></div>
  <div><h4>Care</h4><a href="#/service">Book a repair</a><a href="#/warranty">Warranty &amp; protection</a><a href="#/recycle">E-waste recycling</a><a href="#/dashboard">My dashboard</a></div>
  <div><h4>Company</h4><a href="#/for-business">For business</a><a href="#/pricing">Pricing</a><a href="#/resources">Resources</a><a href="#/company">About</a><a href="#/contact">Contact</a><a href="#/privacy">Privacy</a><a href="#/terms">Terms</a></div></div>
  <p class="muted small mt2">© ${new Date().getFullYear()} OWNORA. OWN + ORA — Ownership · Responsibility · Awareness. A product record is not proof of legal ownership, authenticity or title. Brand names belong to their respective owners; OWNORA is independent and not affiliated with listed brands.</p></div></footer>`;
const dashNav = () => { const u = state.user; return html`<aside class="side" aria-label="Account">
  <a href="#/dashboard" data-k="dashboard">▦ Overview</a><a href="#/dashboard/products" data-k="products">📦 My products</a><a href="#/dashboard/care" data-k="care">🛠 Care &amp; requests</a><a href="#/dashboard/orders" data-k="orders">🛍 Orders</a><a href="#/dashboard/transfers" data-k="transfers">⇄ Transfers</a><a href="#/dashboard/notifications" data-k="notifications">🔔 Notifications</a><a href="#/dashboard/profile" data-k="profile">⚙ Profile &amp; privacy</a>
  ${u && (u.role === 'business' || state.org) ? html`<div class="sep"></div><a href="#/business" data-k="business">🏢 Business workspace</a>` : html`<div class="sep"></div><a href="#/business" data-k="business">🏢 Start a business workspace</a>`}
  ${u?.role === 'admin' ? html`<div class="sep"></div><a href="#/admin">🛡 Admin panel</a>` : ''}</aside>`; };

let renderToken = 0;
export async function route() {
  const my = ++renderToken; const { path, query } = parseHash(); const app = $('#app');
  let hit, params = {}; for (const r of routes) { const m = r.re.exec(path); if (m) { hit = r; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); break; } }
  if (!hit) { app.innerHTML = html`${header('')}<main id="main" class="container sec"><div class="empty"><div class="big">🧭</div><h2>Page not found</h2><p>That page doesn't exist.</p><a class="btn" href="#/">Go home</a></div></main>${footer()}`.__raw; bind(); return; }
  if (hit.o.auth && !state.user) { go(`/login?next=${encodeURIComponent(path + (location.hash.includes('?') ? '?' + location.hash.split('?')[1] : ''))}`); return; }
  if (hit.o.admin && state.user?.role !== 'admin') { app.innerHTML = html`${header('')}<main id="main" class="container sec"><div class="empty"><div class="big">🔒</div><h2>Admins only</h2><a class="btn" href="#/dashboard">Back to dashboard</a></div></main>${footer()}`.__raw; bind(); return; }
  const shell = (inner, active) => {
    if (hit.o.layout === 'dash') return html`${header(active)}<main id="main" class="container"><div class="dash">${dashNav()}<div id="view">${inner}</div></div></main>${footer()}`;
    if (hit.o.layout === 'admin') return html`${header('')}<main id="main" class="container"><div class="dash"><div id="admin-side"></div><div id="view">${inner}</div></div></main>`;
    return html`${header(active)}<main id="main"><div id="view">${inner}</div></main>${footer()}`;
  };
  app.innerHTML = shell(html`<div class="container sec"><div class="empty"><div class="logo-mark" style="margin:auto;width:32px;height:32px;border-width:5px"></div></div></div>`, hit.o.nav).__raw; bind(); window.scrollTo(0, 0);
  try {
    const mod = await hit.load(); const out = await mod[hit.fn]({ params, query, state, go, refresh: route });
    if (my !== renderToken) return;
    document.title = (out.title ? out.title + ' · ' : '') + 'OWNORA — Own smarter. Spend better. Live simpler.';
    $('#view').innerHTML = (out.html.__raw ?? out.html); if (out.side) $('#admin-side').innerHTML = out.side.__raw ?? out.side;
    $$('.side a').forEach((a) => a.classList.toggle('active', a.dataset.k === hit.o.nav || (a.getAttribute('href') === '#' + path)));
    out.mount?.($('#view'), { params, query });
    if (query.focus) $('#' + query.focus)?.scrollIntoView();
  } catch (e) {
    if (my !== renderToken) return;
    if (e.status === 401) { go(`/login?next=${encodeURIComponent(path)}`); return; }
    $('#view').innerHTML = html`<div class="container sec"><div class="empty"><div class="big">⚠️</div><h2>${e.status === 404 ? 'Not found' : 'Something went wrong'}</h2><p>${e.message}</p><div class="flex" style="justify-content:center"><button class="btn" id="retry">Try again</button><a class="btn sec" href="#/">Home</a></div></div></div>`.__raw;
    $('#retry')?.addEventListener('click', route); if (e.status >= 500 || e.status === 0) console.error(e);
  }
  updateBell();
}
function bind() {
  $('#theme')?.addEventListener('click', () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('ownora.theme', t); } catch { /* ignore */ } });
  const b = $('#burger'); b?.addEventListener('click', () => { const open = $('#nav').classList.toggle('open'); b.setAttribute('aria-expanded', open); });
  $('#nav')?.addEventListener('click', () => $('#nav').classList.remove('open')); updateBell();
}
window.addEventListener('hashchange', route);
(async () => {
  await loadUser(); await route();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
