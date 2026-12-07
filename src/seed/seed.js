// Idempotent seed: safe to re-run (upserts by slug). `--reset` wipes catalogue-type collections first (never users' data).
require('dotenv').config();
const { connect, mongoose } = require('../db');
const M = require('../models');
const D = require('./catalog-data');
const { slugify } = require('../utils/helpers');
const { DEFAULT_BUYBACK } = require('../utils/domain');
const { ensureAdmin } = require('./bootstrap');
const { RECYCLE } = require('../routes/commerce');

const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const parseSpecs = (s) => Object.fromEntries((s || '').split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }));

async function run({ keepOpen = false } = {}) {
  if (mongoose.connection.readyState !== 1) await connect();
  if (process.argv.includes('--reset')) { for (const m of ['Brand', 'Category', 'CatalogProduct', 'ProtectionPlan', 'ServiceCenter', 'RefurbListing', 'Article']) await M[m].deleteMany({}); console.log('Catalogue collections cleared'); }
  const IM = D.images || {}; const credit = (v) => v?.credit ? `${v.credit.author} · ${v.credit.license} · ${v.credit.source}` : undefined;
  const cats = {}; for (const c of D.categories) { const d = await M.Category.findOneAndUpdate({ slug: c.slug }, { ...c, image: IM.categories?.[c.slug]?.image }, { upsert: true, new: true, setDefaultsOnInsert: true }); cats[c.slug] = d; }
  const brands = {}; for (const b of D.brands) { const d = await M.Brand.findOneAndUpdate({ slug: b.slug }, { ...b, logo: IM.brands?.[b.slug]?.image }, { upsert: true, new: true, setDefaultsOnInsert: true }); brands[b.slug] = d; }
  let count = 0; const catalogDocs = [];
  for (const [bslug, byCat] of Object.entries(D.products)) {
    const b = brands[bslug]; if (!b) throw new Error('Unknown brand ' + bslug);
    for (const [cslug, lines] of Object.entries(byCat)) {
      const c = cats[cslug]; if (!c) throw new Error('Unknown category ' + cslug);
      for (const line of lines) {
        const [name, mrp, year, specs] = line.split('|'); const slug = slugify(`${b.name} ${name}`);
        const pi = IM.products?.[slug]; const doc = { image: pi?.image || IM.categories?.[cslug]?.image, imageCredit: credit(pi || IM.categories?.[cslug]), brand: b._id, brandName: b.name, brandSlug: b.slug, category: cslug, name, slug, model: name, mrp: +mrp, launchYear: +year, specs: parseSpecs(specs), warrantyMonths: c.warrantyMonths, tags: [b.name, c.name, c.group].map((x) => x.toLowerCase()), buyback: ['smartphones', 'tablets', 'laptops', 'smartwatches', 'cameras', 'gaming-consoles', 'monitors', 'tvs', 'earbuds', 'headphones', 'action-cameras', 'desktops'].includes(cslug), description: `${b.name} ${name} - ${c.name.toLowerCase()} by ${b.name}. Indicative MRP at launch; actual selling price may vary.` };
        const d = await M.CatalogProduct.findOneAndUpdate({ slug }, doc, { upsert: true, new: true, setDefaultsOnInsert: true }); catalogDocs.push(d); count++;
      }
    }
  }
  for (const p of D.plans) await M.ProtectionPlan.findOneAndUpdate({ slug: p.slug }, p, { upsert: true });
  for (const [city, state, pin, lat, lng, area] of D.centerCities) {
    const name = `OWNORA Partner Service Hub - ${city}`;
    await M.ServiceCenter.findOneAndUpdate({ name }, { name, city, state, pincode: pin, lat, lng, address: `${area}, ${city}`, phone: '', hours: 'Mon-Sat, 10:00-19:00', pickup: true, onsite: ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'].includes(city),
      brands: D.brands.map((b) => b.name), categories: D.categories.map((c) => c.slug) }, { upsert: true });
  }
  for (const [title, category, summary, body] of D.articles) await M.Article.findOneAndUpdate({ slug: slugify(title) }, { title, slug: slugify(title), category, summary, body }, { upsert: true });
  // Refurbished store: derived from catalogue (older phones, laptops, tablets, watches, cameras, consoles)
  const refurbCats = ['smartphones', 'laptops', 'tablets', 'smartwatches', 'cameras', 'gaming-consoles', 'headphones'];
  const grades = { superb: { f: 0.62, w: 6, label: 'Like new, minimal signs of use' }, good: { f: 0.52, w: 6, label: 'Light scratches, fully working' }, fair: { f: 0.42, w: 3, label: 'Visible wear, fully working' } };
  let rl = 0;
  for (const c of catalogDocs.filter((x) => refurbCats.includes(x.category) && x.launchYear <= 2025 && x.mrp >= 3000 && x.mrp <= 200000)) {
    const h = hash(c.slug); const age = Math.max(0, 2026 - c.launchYear); const options = Object.keys(grades).filter((_, i) => (h >> i) % 2 === 0 || i === 1).slice(0, 2);
    for (const g of options) {
      const gr = grades[g]; const price = Math.max(499, Math.round((c.mrp * Math.max(0.2, gr.f - 0.06 * age)) / 100) * 100 - 1); const sku = 'RF-' + h.toString(36).toUpperCase() + g[0].toUpperCase();
      const storage = c.specs?.get?.('Storage') || undefined, ram = c.specs?.get?.('RAM') || undefined; const colors = ['Black', 'Silver', 'Blue', 'Graphite', 'White'];
      await M.RefurbListing.findOneAndUpdate({ sku }, { sku, catalog: c._id, title: `${c.brandName} ${c.name} (Refurbished, ${g[0].toUpperCase() + g.slice(1)})`, slug: slugify(`${c.slug}-${g}`), brand: c.brandName, category: c.category, grade: g, price, mrp: c.mrp, storage, ram, color: colors[h % colors.length], batteryHealth: ['smartphones', 'laptops', 'tablets', 'smartwatches'].includes(c.category) ? (g === 'superb' ? 92 : g === 'good' ? 87 : 82) : undefined,
        warrantyMonths: gr.w, stock: ((h >> 3) % 7) + 1, description: `${gr.label}. Inspected on a 40-point checklist, data-wiped, cleaned and tested. Ships with invoice and a ready OWNORA product record.`, highlights: ['40-point quality check', `${gr.w}-month warranty`, '7-day replacement', 'GST invoice included'], active: true }, { upsert: true, setDefaultsOnInsert: true }); rl++;
    }
  }
  const sets = { buyback: DEFAULT_BUYBACK, recycle: RECYCLE, site: { tagline: 'Own smarter. Spend better. Live simpler.', supportEmail: 'support@ownora.in', supportPhone: '' }, pricing: {} };
  for (const [key, value] of Object.entries(sets)) await M.Setting.updateOne({ key }, { $setOnInsert: { key, value } }, { upsert: true });
  await ensureAdmin();
  console.log(`Seeded: ${D.categories.length} categories, ${D.brands.length} brands, ${count} catalogue products, ${rl} refurbished listings, ${D.plans.length} plans, ${D.centerCities.length} service hubs, ${D.articles.length} articles`);
  if (!keepOpen) await mongoose.disconnect();
}
module.exports = run;
if (require.main === module) run().catch((e) => { console.error(e); process.exit(1); });
