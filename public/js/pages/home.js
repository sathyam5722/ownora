import { api } from '../lib/api.js';
import { html, inr, deviceArt, raw } from '../lib/ui.js';
import { catalogCard, refurbCard } from '../lib/cards.js';

export async function home({ state }) {
  const [stats, brands, cats, hot, refurb] = await Promise.all([api('/public/stats'), api('/brands'), api('/categories'), api('/catalog', { query: { sort: 'newest', limit: 8, category: 'smartphones' } }), api('/refurb', { query: { limit: 4 } })]);
  const bc = Object.fromEntries(brands.items.map((b) => [b.slug, b.color]));
  const features = [['🗂', 'Smart ID & Vault', 'Register any product in seconds. Invoices, manuals and photos stay private in your vault.', '#/dashboard/products/new'], ['🛡', 'Warranty & Protection', 'Automatic expiry tracking, 30/7/1-day reminders, extended warranty and one-tap claims.', '#/warranty'], ['🛠', 'Service & Repair', 'Book pickup, walk-in or on-site repair and track every step like a parcel.', '#/service'], ['💸', 'Sell Your Old Device', 'Instant, explainable quote. Free pickup and payment to your UPI after verification.', '#/sell'], ['♻️', 'Buy Refurbished', 'Graded, tested devices with warranty and a ready product record.', '#/store'], ['🌱', 'E-waste Recycling', 'Doorstep pickup with a recycling certificate and Eco Credits.', '#/recycle'], ['▣', 'QR Product Passport', 'A tamper-aware QR for every product. Lost-and-found without exposing your number.', '#/scan'], ['🧮', 'Smart Tools', 'Repair-vs-replace, cost of ownership, warranty calculator and claim letters.', '#/tools']];
  return { title: 'Your intelligent ownership companion', html: html`
  <section class="hero"><div class="container hero-grid"><div>
    <span class="eyebrow">● OWN + ORA · Ownership · Responsibility · Awareness</span>
    <h1 class="mt">Own smarter.<br><em>Spend better.</em><br>Live simpler.</h1>
    <p class="lead">OWNORA is your intelligent ownership companion — one home for your product records, warranties, repairs, resale, recycling and QR passports. Intelligent ownership. Protected value. Smarter decisions.</p>
    <form class="flex wrap" id="hs" style="max-width:560px;gap:8px"><input name="q" placeholder="Search ${stats.models.toLocaleString('en-IN')}+ products — e.g. iPhone 16, Dell XPS, Daikin 1.5 ton" aria-label="Search products" style="flex:1;min-width:220px;padding:.9rem 1rem"><button class="btn lg">Search</button></form>
    <div class="flex wrap mt"><a class="btn sec" href="#/register">Create free account</a><a class="btn ghost" href="#/scan">▣ Scan a QR passport</a></div>
    <div class="flex wrap mt2" style="gap:32px"><div class="stat">${stats.brands}+<small>brands</small></div><div class="stat">${stats.models.toLocaleString('en-IN')}+<small>models listed</small></div><div class="stat">${stats.categories}<small>categories</small></div></div></div>
    <div class="passport" aria-label="Sample product passport"><div class="flex between" style="align-items:start"><div><span class="pill ok">● Warranty active</span><h3 class="mt" style="margin-bottom:2px">Samsung Galaxy S25</h3><span class="muted small">Registered · 12 Jan</span></div><div class="qr"><img alt="Sample QR" src="/api/v1/public/qr?text=${encodeURIComponent(location.origin + '/#/scan')}" style="width:100%;height:100%"></div></div>
    <div class="mt"><div class="row"><span class="muted">Warranty ends</span><b>12 Jan 2027</b></div><div class="row"><span class="muted">Evidence level</span><b>Retailer-attested</b></div><div class="row"><span class="muted">Service events</span><b>2 on record</b></div><div class="row"><span class="muted">Invoice</span><b>🔒 Private</b></div></div></div></div></section>

  <section class="sec tight"><div class="container"><p class="muted small center">Every major electronics brand in one place</p><div class="logos" style="justify-content:center">${brands.items.slice(0, 40).map((b) => html`<a href="#/brands/${b.slug}">${b.logo ? html`<img src="${b.logo}" alt="" loading="lazy">` : html`<i class="dot" style="background:${b.color}"></i>`}${b.name}</a>`)}<a href="#/brands" style="border-color:var(--accent2)">All ${brands.items.length} brands →</a></div></div></section>

  <section class="sec"><div class="container"><div class="center mb"><span class="eyebrow">Everything in one place</span><h2>One product. One identity. An entire lifetime.</h2></div>
    <div class="grid g4">${features.map(([i, t, d, h]) => html`<a class="card hover feature" href="${h}"><div class="ico">${i}</div><h3>${t}</h3><p class="muted small" style="margin:0">${d}</p></a>`)}</div></div></section>

  <section class="sec" style="background:var(--bg2)"><div class="container"><div class="flex between wrap mb"><div><span class="eyebrow">Catalogue</span><h2 style="margin:0">Browse by category</h2></div><a class="btn sec" href="#/products">View all products</a></div>
    <div class="grid g6">${cats.items.filter((c) => c.count).map((c) => html`<a class="card hover center" href="#/products?category=${c.slug}">${c.image ? html`<div class="cimg"><img src="${c.image}" alt="" loading="lazy"></div>` : html`<div style="font-size:2rem">${c.icon}</div>`}<b class="small">${c.name}</b><div class="muted small">${c.count} models</div></a>`)}</div></div></section>

  <section class="sec"><div class="container"><div class="flex between wrap mb"><h2 style="margin:0">Latest smartphones</h2><a class="btn sec" href="#/products?category=smartphones&sort=newest">See all</a></div><div class="grid g4">${hot.items.map((p) => catalogCard(p, bc[p.brandSlug]))}</div></div></section>

  <section class="sec" style="background:var(--bg2)"><div class="container"><div class="flex between wrap mb"><div><span class="eyebrow">Certified refurbished</span><h2 style="margin:0">Premium devices, smarter prices</h2></div><a class="btn sec" href="#/store">Shop refurbished</a></div><div class="grid g4">${refurb.items.map(refurbCard)}</div></div></section>

  <section class="sec"><div class="container"><div class="center mb"><span class="eyebrow">How it works</span><h2>From purchase to resale — one record</h2></div>
    <div class="grid g4 steps">${[['Register', 'Add a product or accept a retailer handover. A QR passport is created automatically.'], ['Protect', 'Store the invoice, track warranty, add extended protection and get reminders.'], ['Care', 'Book repairs, raise claims and keep an attributable service history.'], ['Let go smartly', 'Transfer to a buyer, sell for cash, or recycle responsibly.']].map(([t, d]) => html`<div class="step"><h3>${t}</h3><p class="muted small">${d}</p></div>`)}</div></div></section>

  <section class="sec tight"><div class="container"><div class="cta"><div><h2 style="margin:0 0 6px;color:#0A101B">Run a store, a service centre or an IT team?</h2><p style="margin:0;color:#0A101B">Issue product records at handover, manage assets, and print QR tags in bulk.</p></div><a class="btn lg" href="#/for-business">Explore OWNORA for Business</a></div></div></section>`,
  mount(root) { root.querySelector('#hs').addEventListener('submit', (e) => { e.preventDefault(); const q = new FormData(e.target).get('q'); location.hash = `#/products?q=${encodeURIComponent(q)}`; }); } };
}
