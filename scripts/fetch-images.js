// Downloads brand logos, category photos and product photos from Wikimedia (Wikidata / Wikipedia / Commons).
// Only freely-licensed Commons files are used; attribution goes to public/img/credits.json.
// Lookups are BATCHED (up to 50 titles per API call) and sequential, honouring Retry-After, to stay within Wikimedia's limits.
// Output: public/img/{brands,categories,products}/* + src/seed/images.json (applied by `npm run seed`).
// Usage: node scripts/fetch-images.js [--force]
const fs = require('fs');
const path = require('path');
const D = require('../src/seed/catalog-data');
const { slugify } = require('../src/utils/helpers');

const ROOT = path.join(__dirname, '..');
const IMG = path.join(ROOT, 'public', 'img');
const OUT_JSON = path.join(ROOT, 'src', 'seed', 'images.json');
const FORCE = process.argv.includes('--force');
const UA = 'OWNORA-catalog-image-fetcher/1.0 (product catalogue; images used with attribution)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

let last = 0; const GAP = 1000;
async function get(url, json = true, tries = 8) {
  for (let i = 0; i < tries; i++) {
    try {
      const wait = last + GAP - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
      if (r.status === 429 || r.status >= 500) { const ra = Number(r.headers.get('retry-after')) || 10; log(`  ${r.status}, waiting ${ra + 2}s`); await sleep((ra + 2) * 1000); continue; }
      if (!r.ok) return null;
      return json ? await r.json() : Buffer.from(await r.arrayBuffer());
    } catch { await sleep(2000 * (i + 1)); }
  }
  return null;
}
const qs = (o) => new URLSearchParams({ format: 'json', formatversion: '2', ...o }).toString();
const WP = (o) => get('https://en.wikipedia.org/w/api.php?' + qs(o));
const WD = (o) => get('https://www.wikidata.org/w/api.php?' + qs(o));
const CM = (o) => get('https://commons.wikimedia.org/w/api.php?' + qs(o));
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const norm = (t) => t.replace(/_/g, ' ').replace(/^File:/, '');

// Wikipedia titles -> { requestedTitle: { title, pageimage, qid } } (follows redirects; free images only)
async function wpPages(titles) {
  const out = {};
  for (const part of chunks([...new Set(titles)], 50)) {
    const j = await WP({ action: 'query', titles: part.join('|'), redirects: '1', prop: 'pageimages|pageprops', piprop: 'name', pilicense: 'free', ppprop: 'wikibase_item', pilimit: '50' });
    if (!j?.query) continue;
    const map = {}; for (const x of [...(j.query.normalized || []), ...(j.query.redirects || [])]) map[x.from] = x.to;
    const pages = Object.fromEntries((j.query.pages || []).filter((p) => !p.missing).map((p) => [p.title, p]));
    for (const t of part) { let k = t; for (let i = 0; i < 3 && map[k]; i++) k = map[k]; const p = pages[k]; if (p) out[t] = { title: p.title, pageimage: p.pageimage, qid: p.pageprops?.wikibase_item }; }
  }
  return out;
}
// Commons files -> { file: { url, mime, credit } } (free licences only)
async function commonsInfo(files, width) {
  const out = {};
  for (const part of chunks([...new Set(files.map(norm))], 50)) {
    const j = await CM({ action: 'query', titles: part.map((f) => 'File:' + f).join('|'), prop: 'imageinfo', iiprop: 'url|extmetadata|mime', iiurlwidth: String(width) });
    const map = {}; for (const x of j?.query?.normalized || []) map[norm(x.to)] = norm(x.from);
    for (const p of j?.query?.pages || []) {
      const ii = p.imageinfo?.[0]; if (!ii) continue; const m = ii.extmetadata || {}; const lic = strip(m.LicenseShortName?.value);
      if (m.NonFree?.value === 'true' || /fair use|non-free/i.test(lic)) continue;
      const key = norm(p.title); const info = { url: ii.thumburl || ii.url, mime: ii.thumbmime || ii.mime, credit: { file: p.title, source: ii.descriptionurl, author: strip(m.Artist?.value) || 'Unknown', license: lic || 'See source' } };
      out[key] = info; if (map[key]) out[map[key]] = info;
    }
  }
  return out;
}
async function download(info, dir, name) {
  const ext = /png|svg/.test(info.mime) ? 'png' : /webp/.test(info.mime) ? 'webp' : 'jpg';
  const rel = `/img/${dir}/${name}.${ext}`; const abs = path.join(ROOT, 'public', rel);
  if (!FORCE && fs.existsSync(abs)) return rel;
  const buf = await get(info.url, false); if (!buf || buf.length < 500) return null;
  fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, buf); return rel;
}

const BRAND_TITLES = {
  apple: 'Apple Inc.', samsung: 'Samsung Electronics', xiaomi: 'Xiaomi', oneplus: 'OnePlus', realme: 'Realme', vivo: 'Vivo (technology company)', oppo: 'Oppo', iqoo: 'IQOO', google: 'Google', nothing: 'Nothing (company)', motorola: 'Motorola Mobility', infinix: 'Infinix Mobile', lava: 'Lava International', lenovo: 'Lenovo', dell: 'Dell', hp: 'HP Inc.', asus: 'Asus', acer: 'Acer Inc.', msi: 'MSI (company)', microsoft: 'Microsoft', sony: 'Sony', lg: 'LG Electronics', panasonic: 'Panasonic', philips: 'Philips', tcl: 'TCL Technology', hisense: 'Hisense', bose: 'Bose Corporation', jbl: 'JBL', boat: 'BoAt (company)', noise: 'Noise (company)', sennheiser: 'Sennheiser', canon: 'Canon Inc.', nikon: 'Nikon', gopro: 'GoPro', epson: 'Seiko Epson', brother: 'Brother Industries', tplink: 'TP-Link', dlink: 'D-Link', amazfit: 'Zepp Health', fireboltt: 'Fire-Boltt', garmin: 'Garmin', nintendo: 'Nintendo', whirlpool: 'Whirlpool Corporation', voltas: 'Voltas', daikin: 'Daikin', bluestar: 'Blue Star Limited', haier: 'Haier', godrej: 'Godrej & Boyce', carrier: 'Carrier Global', hitachi: 'Hitachi', ifb: 'IFB Industries', bosch: 'Robert Bosch GmbH', dyson: 'Dyson (company)', eureka: 'Eureka Forbes', kent: 'Kent RO Systems', havells: 'Havells', ecovacs: 'Ecovacs', roborock: 'Roborock', bajaj: 'Bajaj Electricals', crompton: 'Crompton Greaves Consumer Electricals', orient: 'Orient Electric', usha: 'Usha International', atomberg: 'Atomberg Technologies', symphony: 'Symphony Limited', vguard: 'V-Guard Industries', aosmith: 'A. O. Smith', racold: 'Racold', prestige: 'TTK Prestige', pigeon: 'Stovekraft', butterfly: 'Butterfly Gandhimathi Appliances', preethi: 'Preethi (company)', morphyrichards: 'Morphy Richards', faber: 'Faber (company)', elica: 'Elica (company)', hindware: 'Hindware', braun: 'Braun (company)', lloyd: 'Havells Lloyd', vu: 'Vu Televisions', thomson: 'Thomson SA', kenstar: 'Kenstar', glen: 'Glen Appliances', vega: 'Vega (Indian company)', agaro: 'AGARO', ambrane: 'Ambrane',
};

const CAT_TITLES = {
  smartphones: 'Smartphone', tablets: 'Tablet computer', laptops: 'Laptop', desktops: 'Desktop computer', monitors: 'Computer monitor', printers: 'Printer (computing)', smartwatches: 'Smartwatch', 'fitness-bands': 'Activity tracker', earbuds: 'Wireless earbuds', headphones: 'Headphones', speakers: 'Wireless speaker', soundbars: 'Soundbar', tvs: 'Television set', cameras: 'Mirrorless camera', 'action-cameras': 'Action camera', 'gaming-consoles': 'Video game console', routers: 'Wireless router', 'power-banks': 'Power bank', 'air-conditioners': 'Air conditioning', refrigerators: 'Refrigerator', 'washing-machines': 'Washing machine', 'microwave-ovens': 'Microwave oven', 'air-purifiers': 'Air purifier', 'vacuum-cleaners': 'Vacuum cleaner', 'water-purifiers': 'Reverse osmosis', 'air-coolers': 'Evaporative cooler', 'ceiling-fans': 'Ceiling fan', 'water-heaters': 'Storage water heater', 'room-heaters': 'Space heater', irons: 'Clothes iron', dishwashers: 'Dishwasher', 'mixer-grinders': 'Blender', 'air-fryers': 'Air fryer', 'electric-kettles': 'Electric kettle', 'induction-cooktops': 'Induction cooking', 'kitchen-chimneys': 'Kitchen hood', 'otg-ovens': 'Toaster oven', 'hair-dryers': 'Hair dryer', 'hair-straighteners': 'Hair iron', trimmers: 'Electric razor',
};

const GENERIC = new Set('ton star inverter split window kg l litre inch smart tv hd 4k uhd qled led oled google android fully automatic semi top front load door double single side by french frost free direct cool convection solo grill mixer grinder w watt jars desert personal tower cooler fan bldc mm storage instant hair dryer straightener trimmer beard shaver iron steam dry kettle induction cooktop chimney hood oven otg air fryer digital place dishwasher series pro plus max mini ultra neo new with and the of for gen nd rd th edition wi fi wifi 5g usb c anc'.split(' '));
const tokens = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);
function matches(title, brand, name) {
  const t = new Set(tokens(title)); const bt = tokens(brand).filter((x) => x.length > 1);
  const brandHit = bt.some((x) => t.has(x)) || tokens(name).slice(0, 1).some((x) => t.has(x) && !GENERIC.has(x));
  const clean = name.replace(/\(.*?\)/g, ' ').replace(/\b\d+(\.\d+)?\s?(ton|kg|l|litre|inch|w|mm|cm|gb|tb)\b/gi, ' ').replace(/\d+(\.\d+)?"/g, ' ');
  const key = [...new Set(tokens(clean).filter((x) => !GENERIC.has(x) && !bt.includes(x)))];
  if (!brandHit || !key.length) return false;
  if (key.filter((x) => /\d/.test(x)).some((x) => !t.has(x))) return false; // model numbers must match exactly
  const hit = key.filter((x) => t.has(x)).length;
  return hit >= 1 && hit / key.length >= 0.5;
}

// Candidate article titles for a product, most specific first (resolved in batches; redirects followed)
function candidates(brand, name) {
  const base = name.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
  const words = base.split(' '); const out = [];
  for (let n = words.length; n >= 2; n--) { const w = words.slice(0, n).join(' '); out.push(w); if (!w.toLowerCase().startsWith(brand.toLowerCase().split(' ')[0])) out.push(brand.split(' ')[0] + ' ' + w); }
  return [...new Set(out)].slice(0, 6);
}
// Only device types that realistically have their own encyclopedia article per model
const PHOTO_CATS = new Set(['smartphones', 'tablets', 'laptops', 'desktops', 'smartwatches', 'fitness-bands', 'earbuds', 'headphones', 'speakers', 'cameras', 'action-cameras', 'gaming-consoles', 'vacuum-cleaners', 'hair-dryers', 'monitors']);

(async () => {
  const prev = !FORCE && fs.existsSync(OUT_JSON) ? JSON.parse(fs.readFileSync(OUT_JSON, 'utf8')) : {};
  const out = { brands: {}, categories: {}, products: {}, ...prev };
  fs.mkdirSync(IMG, { recursive: true });
  const save = () => fs.writeFileSync(OUT_JSON, JSON.stringify(out, null, 1));

  // 1) brand logos: Wikipedia title -> Wikidata P154 -> Commons
  const todoB = D.brands.filter((b) => !out.brands[b.slug]);
  log(`Brand logos: ${todoB.length} to resolve`);
  const bp = await wpPages(todoB.map((b) => BRAND_TITLES[b.slug] || b.name));
  const qids = [...new Set(Object.values(bp).map((p) => p.qid).filter(Boolean))]; const logoOf = {};
  for (const part of chunks(qids, 50)) { const j = await WD({ action: 'wbgetentities', ids: part.join('|'), props: 'claims' }); for (const [q, e] of Object.entries(j?.entities || {})) { const c = (e.claims?.P154 || []).sort((a, b) => (b.rank === 'preferred') - (a.rank === 'preferred'))[0]; const f = c?.mainsnak?.datavalue?.value; if (f) logoOf[q] = f; } }
  const binfo = await commonsInfo(Object.values(logoOf), 330);
  for (const b of todoB) {
    const q = bp[BRAND_TITLES[b.slug] || b.name]?.qid; const info = binfo[norm(logoOf[q] || '')];
    let r = null; if (info) { const rel = await download(info, 'brands', b.slug); if (rel) r = { image: rel, credit: info.credit }; }
    if (!r) { try { const host = new URL(b.website).hostname; const buf = await get(`https://www.google.com/s2/favicons?domain=${host}&sz=256`, false); if (buf && buf.length > 900) { const rel = `/img/brands/${b.slug}.png`; fs.mkdirSync(path.join(IMG, 'brands'), { recursive: true }); fs.writeFileSync(path.join(ROOT, 'public', rel), buf); r = { image: rel, credit: { source: b.website, author: b.name, license: 'Trademark of ' + b.name + ' (site icon, used descriptively)' } }; } } catch { /* skip */ } }
    if (r) out.brands[b.slug] = r;
  }
  save(); log(`  logos: ${Object.keys(out.brands).length}/${D.brands.length}`);

  // 2) category photos
  const todoC = D.categories.filter((c) => !out.categories[c.slug]);
  log(`Category photos: ${todoC.length} to resolve`);
  const cp = await wpPages(todoC.map((c) => CAT_TITLES[c.slug] || c.name));
  const cinfo = await commonsInfo(Object.values(cp).map((p) => p.pageimage).filter(Boolean), 500);
  for (const c of todoC) { const pi = cp[CAT_TITLES[c.slug] || c.name]?.pageimage; const info = pi && cinfo[norm(pi)]; if (!info) continue; const rel = await download(info, 'categories', c.slug); if (rel) out.categories[c.slug] = { image: rel, credit: info.credit }; }
  save(); log(`  category photos: ${Object.keys(out.categories).length}/${D.categories.length}`);

  // 3) product photos: batched exact-title lookups, strict match
  const bmap = Object.fromEntries(D.brands.map((b) => [b.slug, b])); const prods = [];
  for (const [bs, byCat] of Object.entries(D.products)) for (const [cs, lines] of Object.entries(byCat)) for (const l of lines) { const name = l.split('|')[0]; const slug = slugify(`${bmap[bs].name} ${name}`); if (out.products[slug] === undefined) prods.push({ brandName: bmap[bs].name, name, category: cs, slug }); }
  const eligible = prods.filter((p) => PHOTO_CATS.has(p.category));
  for (const p of prods) if (!PHOTO_CATS.has(p.category)) out.products[p.slug] = null;
  log(`Product photos: ${eligible.length} products in photo-able categories`);
  const pp = await wpPages(eligible.flatMap((p) => candidates(p.brandName, p.name)));
  const pick = {};
  for (const p of eligible) { for (const t of candidates(p.brandName, p.name)) { const pg = pp[t]; if (!pg?.pageimage || /logo|wordmark|icon|flag|map/i.test(pg.pageimage)) continue; if (!matches(pg.title, p.brandName, p.name)) continue; pick[p.slug] = { file: pg.pageimage, matched: pg.title }; break; } }
  const pinfo = await commonsInfo(Object.values(pick).map((x) => x.file), 500);
  let n = 0;
  for (const p of eligible) { const k = pick[p.slug]; const info = k && pinfo[norm(k.file)]; let r = null; if (info) { const rel = await download(info, 'products', p.slug); if (rel) r = { image: rel, credit: { ...info.credit, matched: k.matched } }; } out.products[p.slug] = r; if (++n % 50 === 0) { save(); log(`  ${n}/${eligible.length}`); } }
  save();

  const credits = []; for (const [k, grp] of Object.entries({ brand: out.brands, category: out.categories, product: out.products })) for (const [slug, v] of Object.entries(grp)) if (v) credits.push({ type: k, slug, image: v.image, ...v.credit });
  fs.writeFileSync(path.join(IMG, 'credits.json'), JSON.stringify(credits, null, 1));
  const cnt = (o) => Object.values(o).filter(Boolean).length; const total = Object.keys(out.products).length;
  log(`Done: ${cnt(out.brands)}/${D.brands.length} logos, ${cnt(out.categories)}/${D.categories.length} category photos, ${cnt(out.products)}/${total} exact product photos (the rest show their category photo).`);
})();
