import { api } from '../lib/api.js';
import { html, raw, inr, title, $, $$, deviceArt, pagination, debounce, esc, emptyState } from '../lib/ui.js';
import { catalogCard } from '../lib/cards.js';
import { parseHash } from '../app.js';

async function listing({ query, fixedBrand }) {
  const [cats, brands] = await Promise.all([api('/categories'), api('/brands')]);
  const bc = Object.fromEntries(brands.items.map((b) => [b.slug, b.color]));
  const q = { ...query }; if (fixedBrand) q.brand = fixedBrand;
  const res = await api('/catalog', { query: { ...q, limit: 24 } });
  const selB = (q.brand || '').split(',').filter(Boolean), selC = (q.category || '').split(',').filter(Boolean);
  const groups = [...new Set(cats.items.map((c) => c.group))];
  const brand = fixedBrand ? brands.items.find((b) => b.slug === fixedBrand) : null;
  const view = html`<section class="sec tight"><div class="container">
    ${brand ? html`<div class="card mb flex between wrap"><div class="flex">${brand.logo ? html`<img class="blogo" src="${brand.logo}" alt="${brand.name} logo">` : ''}<div><span class="eyebrow">Brand</span><h1 style="font-size:2rem;margin:0">${brand.name}</h1><p class="muted" style="margin:4px 0 0">${brand.description}</p></div></div><div class="flex"><a class="btn sec" target="_blank" rel="noopener noreferrer" href="${brand.website}">Official site ↗</a></div></div>` : html`<h1 style="font-size:2.2rem">Product catalogue</h1><p class="muted">Every major electronics brand and model — register any of them to your vault in one tap.</p>`}
    <div class="shop"><aside class="filters card" id="filters" aria-label="Filters"><form id="ff">
      <div class="grp"><h4>Search</h4><input name="q" value="${q.q || ''}" placeholder="Name, model, brand" aria-label="Search"></div>
      <div class="grp"><h4>Category</h4><div class="list">${groups.map((g) => html`<b class="small muted">${g}</b>${cats.items.filter((c) => c.group === g && c.count).map((c) => html`<label><input type="checkbox" name="category" value="${c.slug}" ${selC.includes(c.slug) ? 'checked' : ''}> ${c.name} <span class="muted small">(${c.count})</span></label>`)}`)}</div></div>
      ${fixedBrand ? '' : html`<div class="grp"><h4>Brand</h4><div class="list">${brands.items.map((b) => html`<label><input type="checkbox" name="brand" value="${b.slug}" ${selB.includes(b.slug) ? 'checked' : ''}> ${b.name} <span class="muted small">(${b.count})</span></label>`)}</div></div>`}
      <div class="grp"><h4>MRP range (₹)</h4><div class="flex"><input name="min" type="number" min="0" placeholder="Min" value="${q.min || ''}" aria-label="Minimum price"><input name="max" type="number" min="0" placeholder="Max" value="${q.max || ''}" aria-label="Maximum price"></div></div>
      <button class="btn block">Apply filters</button> <a class="btn ghost block mt" href="#${fixedBrand ? '/brands/' + fixedBrand : '/products'}">Clear all</a></form></aside>
    <div><div class="flex between wrap mb"><span class="muted">${res.total.toLocaleString('en-IN')} product${res.total === 1 ? '' : 's'}</span><div class="flex"><button class="btn sec sm" id="ft" style="display:none" aria-label="Toggle filters">Filters</button><select id="sort" aria-label="Sort" style="width:auto">${[['name', 'A → Z'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low'], ['newest', 'Newest']].map(([v, l]) => html`<option value="${v}" ${q.sort === v ? 'selected' : ''}>${l}</option>`)}</select></div></div>
      ${res.items.length ? html`<div class="grid g3">${res.items.map((p) => catalogCard(p, bc[p.brandSlug]))}</div>${pagination(res.page, res.pages)}` : emptyState('🔎', 'No products match your filters.', html`<a class="btn" href="#/products">Clear filters</a>`)}
      <p class="muted small mt">Prices shown are indicative launch MRPs and may differ from current selling prices. Missing a model? Tell us via <a href="#/contact" style="text-decoration:underline">Contact</a>.</p></div></div></div></section>`;
  return { title: brand ? brand.name : 'Product catalogue', html: view, mount(root) {
    const base = fixedBrand ? `/brands/${fixedBrand}` : '/products';
    const push = (patch) => { const cur = { ...parseHash().query, ...patch }; Object.keys(cur).forEach((k) => (cur[k] === '' || cur[k] == null) && delete cur[k]); const s = new URLSearchParams(cur).toString(); location.hash = base + (s ? '?' + s : ''); };
    root.querySelector('#ff').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; const g = (n) => $$(`[name=${n}]:checked`, f).map((i) => i.value).join(','); push({ q: f.q.value.trim(), category: g('category'), brand: fixedBrand ? '' : g('brand'), min: f.min.value, max: f.max.value, page: '' }); });
    root.querySelector('#sort').addEventListener('change', (e) => push({ sort: e.target.value, page: '' }));
    root.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => push({ page: b.dataset.page })));
    const ft = root.querySelector('#ft'); if (matchMedia('(max-width:900px)').matches) { ft.style.display = ''; ft.onclick = () => root.querySelector('#filters').classList.toggle('open'); }
  } };
}
export const catalog = ({ query }) => listing({ query });
export const brand = ({ params, query }) => listing({ query, fixedBrand: params.slug });

export async function detail({ params, state }) {
  const p = await api(`/catalog/${params.slug}`); const brands = (await api('/brands')).items; const col = brands.find((b) => b.slug === p.brandSlug)?.color;
  const specs = Object.entries(p.specs || {});
  return { title: `${p.brandName} ${p.name}`, html: html`<section class="sec tight"><div class="container"><nav class="muted small mb"><a href="#/products">Products</a> › <a href="#/brands/${p.brandSlug}">${p.brandName}</a> › ${p.name}</nav>
    <div class="grid g2" style="align-items:start"><div>${deviceArt(p.category, col, p.image, `${p.brandName} ${p.name}`)}${p.imageCredit ? html`<p class="muted small" style="margin-top:6px">Photo: ${p.imageCredit.split(' · ').slice(0, 2).join(' · ')} · <a style="text-decoration:underline" target="_blank" rel="noopener noreferrer" href="${p.imageCredit.split(' · ').pop()}">source</a> (illustrative)</p>` : ''}</div>
    <div><span class="pill">${title(p.category)}</span> ${p.launchYear ? html`<span class="pill">Launched ${p.launchYear}</span>` : ''}<h1 style="font-size:2.1rem;margin-top:12px">${p.brandName} ${p.name}</h1>
      <div class="price" style="font-size:1.7rem">${inr(p.mrp)} <span class="muted small" style="font-weight:500">indicative MRP</span></div>
      <dl class="specs mt">${specs.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}<dt>Standard warranty</dt><dd>${p.warrantyMonths} months (check your invoice)</dd></dl>
      <div class="flex wrap mt2"><a class="btn" href="#/dashboard/products/new?catalog=${p.slug}">+ Add to my products</a><a class="btn sec" href="#/sell?device=${p.slug}">Sell this device</a><a class="btn sec" href="#/service?brand=${encodeURIComponent(p.brandName)}&device=${encodeURIComponent(p.name)}">Book service</a></div>
      <div class="card flat mt2 small"><b>Support:</b> <a style="text-decoration:underline" target="_blank" rel="noopener noreferrer" href="${p.brandInfo?.supportUrl || p.brandInfo?.website}">${p.brandName} official support ↗</a><br><span class="muted">OWNORA is independent of ${p.brandName}. Registering here does not replace the brand's own warranty registration.</span></div></div></div>
    ${p.refurbished?.length ? html`<h2 class="mt2">Refurbished ${p.name} available</h2><div class="grid g4">${p.refurbished.map((x) => html`<a class="card hover" href="#/store/${x.id}"><b>${title(x.grade)}</b> · ${x.storage || ''}<div class="price">${inr(x.price)}</div></a>`)}</div>` : ''}
    ${p.categoryInfo?.checklist?.length ? html`<h2 class="mt2">Before you service or sell</h2><div class="card"><ul class="muted" style="margin:0;padding-left:18px">${p.categoryInfo.checklist.map((c) => html`<li>${c}</li>`)}</ul></div>` : ''}
    <h2 class="mt2">Similar products</h2><div class="grid g3">${p.similar.slice(0, 3).map((x) => catalogCard(x, col))}</div></div></section>` };
}

export async function brandList({ query }) {
  const [brands, cats] = await Promise.all([api('/brands'), api('/categories')]);
  const catName = Object.fromEntries(cats.items.map((c) => [c.slug, c]));
  const groups = [...new Set(cats.items.map((c) => c.group))];
  const sel = query.group || '';
  const rows = brands.items.map((b, i) => ({ ...b, cats: (b.categories || []).map((s) => catName[s]).filter(Boolean) })).filter((b) => !sel || b.cats.some((c) => c.group === sel));
  return { title: 'All brands', html: html`<section class="sec tight"><div class="container">
    <h1 style="font-size:2.2rem">All brands</h1><p class="muted">${rows.length} electronics and home-appliance companies${sel ? ` in ${sel}` : ''} · ${cats.items.reduce((a, c) => a + (c.count || 0), 0).toLocaleString('en-IN')} models</p>
    <div class="flex wrap mb"><a class="pill ${sel ? '' : 'lime'}" href="#/brands">All</a>${groups.map((g) => html`<a class="pill ${sel === g ? 'lime' : ''}" href="#/brands?group=${encodeURIComponent(g)}">${g}</a>`)}</div>
    <div class="grid g4">${rows.map((b) => html`<a class="card hover" href="#/brands/${b.slug}"><div class="flex">${b.logo ? html`<img class="blogo" style="width:56px;height:56px" src="${b.logo}" alt="" loading="lazy">` : html`<i class="dot" style="background:${b.color};width:20px;height:20px"></i>`}<div><b>${b.name}</b><div class="muted small">${b.country} · ${b.count} models</div></div></div>
      <p class="muted small" style="margin:8px 0 0">${b.cats.map((c) => c.icon + ' ' + c.name).join(' · ')}</p></a>`)}</div></div></section>` };
}
