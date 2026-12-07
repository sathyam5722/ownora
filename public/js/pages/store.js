import { api, ApiError } from '../lib/api.js';
import { html, raw, inr, title, $, $$, deviceArt, pagination, toast, onSubmit, field, options, emptyState, esc } from '../lib/ui.js';
import { refurbCard } from '../lib/cards.js';
import { cart } from '../lib/cart.js';
import { parseHash, go, state } from '../app.js';

export async function store({ query }) {
  const res = await api('/refurb', { query: { ...query, limit: 24 } }); const cats = (await api('/categories')).items;
  const refCats = ['smartphones', 'laptops', 'tablets', 'smartwatches', 'cameras', 'gaming-consoles', 'headphones'];
  return { title: 'Buy certified refurbished', html: html`<section class="sec tight"><div class="container">
    <div class="card mb" style="background:var(--hero)"><span class="eyebrow">Certified refurbished</span><h1 style="font-size:2.2rem;margin:6px 0">Like-new devices. Honest grades. Real warranty.</h1><p class="muted" style="margin:0">40-point checked · data-wiped · warranty included · 7-day replacement · product record added to your vault on delivery.</p></div>
    <div class="shop"><aside class="filters card" id="filters"><form id="ff">
      <div class="grp"><h4>Search</h4><input name="q" value="${query.q || ''}" placeholder="Model or brand"></div>
      <div class="grp"><h4>Category</h4><div class="list">${cats.filter((c) => refCats.includes(c.slug)).map((c) => html`<label><input type="checkbox" name="category" value="${c.slug}" ${(query.category || '').split(',').includes(c.slug) ? 'checked' : ''}> ${c.name}</label>`)}</div></div>
      <div class="grp"><h4>Brand</h4><div class="list">${res.brands.map((b) => html`<label><input type="checkbox" name="brand" value="${b}" ${(query.brand || '').split(',').includes(b) ? 'checked' : ''}> ${b}</label>`)}</div></div>
      <div class="grp"><h4>Grade</h4><div class="list">${['superb', 'good', 'fair'].map((g) => html`<label><input type="checkbox" name="grade" value="${g}" ${(query.grade || '').split(',').includes(g) ? 'checked' : ''}> ${title(g)}</label>`)}</div></div>
      <div class="grp"><h4>Price (₹)</h4><div class="flex"><input name="min" type="number" min="0" placeholder="Min" value="${query.min || ''}"><input name="max" type="number" min="0" placeholder="Max" value="${query.max || ''}"></div></div>
      <button class="btn block">Apply</button><a class="btn ghost block mt" href="#/store">Clear</a></form>
      <div class="card flat small mt"><b>Grades</b><br><b>Superb</b> – like new.<br><b>Good</b> – light scratches.<br><b>Fair</b> – visible wear, fully working.</div></aside>
    <div><div class="flex between wrap mb"><span class="muted">${res.total} device${res.total === 1 ? '' : 's'}</span><select id="sort" aria-label="Sort" style="width:auto">${[['new', 'Newest'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low']].map(([v, l]) => html`<option value="${v}" ${query.sort === v ? 'selected' : ''}>${l}</option>`)}</select></div>
      ${res.items.length ? html`<div class="grid g3">${res.items.map(refurbCard)}</div>${pagination(res.page, res.pages)}` : emptyState('📦', 'No refurbished devices match. Try clearing filters.', html`<a class="btn" href="#/store">Clear filters</a>`)}</div></div></div></section>`,
  mount(root) {
    const push = (patch) => { const cur = { ...parseHash().query, ...patch }; Object.keys(cur).forEach((k) => (cur[k] === '' || cur[k] == null) && delete cur[k]); const s = new URLSearchParams(cur).toString(); location.hash = '/store' + (s ? '?' + s : ''); };
    root.querySelector('#ff').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; const g = (n) => $$(`[name=${n}]:checked`, f).map((i) => i.value).join(','); push({ q: f.q.value.trim(), category: g('category'), brand: g('brand'), grade: g('grade'), min: f.min.value, max: f.max.value, page: '' }); });
    root.querySelector('#sort').addEventListener('change', (e) => push({ sort: e.target.value, page: '' }));
    $$('[data-page]', root).forEach((b) => b.addEventListener('click', () => push({ page: b.dataset.page })));
  } };
}
export async function item({ params }) {
  const x = await api(`/refurb/${params.id}`);
  return { title: x.title, html: html`<section class="sec tight"><div class="container"><nav class="muted small mb"><a href="#/store">Refurbished</a> › ${x.brand}</nav>
    <div class="grid g2" style="align-items:start"><div>${deviceArt(x.category)}<div class="card flat mt small"><b>What's included</b><ul class="muted" style="margin:6px 0 0;padding-left:18px">${(x.highlights || []).map((h) => html`<li>${h}</li>`)}<li>Charger / cable where applicable</li></ul></div></div>
    <div><span class="pill ${x.grade === 'superb' ? 'lime' : ''}">${title(x.grade)} grade</span> <span class="pill">SKU ${x.sku}</span><h1 style="font-size:2rem;margin-top:12px">${x.title}</h1>
      <div class="price" style="font-size:1.8rem">${inr(x.price)}<s>${inr(x.mrp)}</s> <span class="off">${x.discount}% off</span></div><p class="muted small">Inclusive of GST. ${x.price >= 5000 ? 'Free delivery.' : '₹99 delivery under ₹5,000.'}</p>
      <dl class="specs mt">${x.storage ? html`<dt>Storage</dt><dd>${x.storage}</dd>` : ''}${x.ram ? html`<dt>RAM</dt><dd>${x.ram}</dd>` : ''}${x.color ? html`<dt>Colour</dt><dd>${x.color}</dd>` : ''}${x.batteryHealth ? html`<dt>Battery health</dt><dd>${x.batteryHealth}%</dd>` : ''}<dt>Warranty</dt><dd>${x.warrantyMonths} months</dd><dt>Returns</dt><dd>7-day replacement</dd></dl>
      <p>${x.description}</p>
      <div class="flex wrap mt">${x.stock > 0 ? html`<button class="btn lg" id="add">Add to cart</button><button class="btn sec lg" id="buy">Buy now</button>` : html`<span class="pill bad">Out of stock</span>`}</div>
      ${x.stock > 0 && x.stock <= 3 ? html`<p class="small mt" style="color:var(--warn)">Only ${x.stock} left in stock</p>` : ''}</div></div></div></section>`,
  mount(root) { $('#add', root)?.addEventListener('click', () => { cart.add(x.id); toast('Added to cart'); }); $('#buy', root)?.addEventListener('click', () => { cart.add(x.id); go('/checkout'); }); } };
}
async function cartLines() {
  const lines = []; for (const c of cart.items()) { try { const x = await api(`/refurb/${c.id}`); lines.push({ ...x, qty: Math.min(c.qty, x.stock || 1), unavailable: x.stock < 1 }); } catch { cart.remove(c.id); } } return lines;
}
const totals = (lines) => { const sub = lines.filter((l) => !l.unavailable).reduce((s, l) => s + l.price * l.qty, 0); const ship = sub === 0 || sub >= 5000 ? 0 : 99; return { sub, ship, total: sub + ship }; };
export async function cartPage({ refresh }) {
  const lines = await cartLines(); const t = totals(lines);
  return { title: 'Your cart', html: html`<section class="sec tight"><div class="container"><h1 style="font-size:2rem">Your cart</h1>
    ${lines.length ? html`<div class="grid" style="grid-template-columns:1fr 340px;align-items:start"><div class="col">${lines.map((l) => html`<div class="card flex between wrap"><div class="flex"><div style="width:80px">${deviceArt(l.category)}</div><div><a href="#/store/${l.id}"><b>${l.title}</b></a><div class="muted small">${l.warrantyMonths}-month warranty ${l.unavailable ? html`· <span style="color:var(--danger)">Out of stock</span>` : ''}</div><div class="price">${inr(l.price)}</div></div></div><div class="flex"><select data-qty="${l.id}" aria-label="Quantity" style="width:80px">${[1, 2, 3, 4, 5].map((n) => html`<option ${n === l.qty ? 'selected' : ''}>${n}</option>`)}</select><button class="btn danger sm" data-rm="${l.id}">Remove</button></div></div>`)}</div>
      <aside class="card sticky-sum"><h3>Order summary</h3><div class="flex between"><span>Subtotal</span><b>${inr(t.sub)}</b></div><div class="flex between"><span>Delivery</span><b>${t.ship ? inr(t.ship) : 'Free'}</b></div><hr style="border:0;border-top:1px solid var(--line);margin:12px 0"><div class="flex between"><b>Total</b><b style="font-size:1.3rem">${inr(t.total)}</b></div><a class="btn block mt ${t.sub ? '' : 'sec'}" href="#/checkout" ${t.sub ? '' : 'aria-disabled="true"'}>Checkout</a><p class="muted small mt">Pay on delivery (cash or UPI). Online payments are enabled once a payment gateway is connected.</p></aside></div>` : emptyState('🛒', 'Your cart is empty.', html`<a class="btn" href="#/store">Browse refurbished devices</a>`)}</div></section>`,
  mount(root) { $$('[data-qty]', root).forEach((s) => s.addEventListener('change', () => { cart.set(s.dataset.qty, +s.value); refresh(); })); $$('[data-rm]', root).forEach((b) => b.addEventListener('click', () => { cart.remove(b.dataset.rm); refresh(); })); } };
}
export { cartPage as cart };
export async function checkout({ state }) {
  const lines = (await cartLines()).filter((l) => !l.unavailable); const t = totals(lines); const a = state.user.addresses?.[0] || {};
  if (!lines.length) return { html: emptyState('🛒', 'Your cart is empty.', html`<a class="btn" href="#/store">Browse devices</a>`) };
  return { title: 'Checkout', html: html`<section class="sec tight"><div class="container"><h1 style="font-size:2rem">Checkout</h1><div class="grid" style="grid-template-columns:1fr 340px;align-items:start">
    <form class="card form" id="co"><h3>Delivery address</h3><div data-error></div>
      <div class="two">${field('Full name', raw(`<input name="address.name" required value="${esc(a.name || state.user.name)}" autocomplete="name">`))}${field('Phone', raw(`<input name="address.phone" required value="${esc(a.phone || state.user.phone || '')}" autocomplete="tel" inputmode="tel">`))}</div>
      ${field('Address line 1', raw(`<input name="address.line1" required value="${esc(a.line1 || '')}" autocomplete="address-line1">`))}${field('Address line 2 (optional)', raw(`<input name="address.line2" value="${esc(a.line2 || '')}">`))}
      <div class="two">${field('City', raw(`<input name="address.city" required value="${esc(a.city || state.user.city || '')}">`))}${field('PIN code', raw(`<input name="address.pincode" required pattern="\\d{6}" maxlength="6" inputmode="numeric" value="${esc(a.pincode || '')}">`))}</div>
      ${field('State', raw(`<input name="address.state" value="${esc(a.state || '')}">`))}
      <h3>Payment</h3><div class="opt"><label><input type="radio" name="paymentMethod" value="cod" checked><span>Cash on delivery</span></label><label><input type="radio" name="paymentMethod" value="upi-on-delivery"><span>UPI on delivery</span></label></div>
      <button class="btn lg" type="submit">Place order · ${inr(t.total)}</button></form>
    <aside class="card"><h3>Summary</h3>${lines.map((l) => html`<div class="flex between small" style="margin:6px 0"><span>${l.title.replace(/ \(Refurbished.*\)/, '')} × ${l.qty}</span><b>${inr(l.price * l.qty)}</b></div>`)}<hr style="border:0;border-top:1px solid var(--line)"><div class="flex between"><span>Delivery</span><b>${t.ship ? inr(t.ship) : 'Free'}</b></div><div class="flex between"><b>Total</b><b>${inr(t.total)}</b></div></aside></div></div></section>`,
  mount(root) { onSubmit($('#co', root), async (d) => { const o = await api('/orders', { method: 'POST', body: { items: lines.map((l) => ({ listingId: l.id, qty: l.qty })), address: d.address, paymentMethod: d.paymentMethod } }); cart.clear(); toast(`Order ${o.orderNo} placed!`); go('/dashboard/orders'); }); } };
}
