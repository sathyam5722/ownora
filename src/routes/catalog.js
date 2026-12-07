const router = require('express').Router();
const { z } = require('zod');
const { Brand, Category, CatalogProduct, RefurbListing } = require('../models');
const { validate } = require('../middleware/common');
const { E } = require('../utils/errors');
const { escapeRegex } = require('../utils/helpers');

router.get('/categories', async (_req, res) => {
  const [cats, counts] = await Promise.all([Category.find({ active: true }).sort('sortOrder name').lean(), CatalogProduct.aggregate([{ $match: { active: true } }, { $group: { _id: '$category', n: { $sum: 1 } } }])]);
  const m = Object.fromEntries(counts.map((c) => [c._id, c.n]));
  res.json({ items: cats.map((c) => ({ ...c, id: String(c._id), count: m[c.slug] || 0 })) });
});
router.get('/brands', async (req, res) => {
  const [brands, counts] = await Promise.all([Brand.find({ active: true }).sort('name').lean(), CatalogProduct.aggregate([{ $match: { active: true } }, { $group: { _id: '$brandSlug', n: { $sum: 1 }, cats: { $addToSet: '$category' } } }])]);
  const m = Object.fromEntries(counts.map((c) => [c._id, c]));
  res.json({ items: brands.map((b) => ({ ...b, id: String(b._id), count: m[b.slug]?.n || 0, categories: m[b.slug]?.cats || [] })).filter((b) => req.query.all || b.count > 0) });
});
router.get('/brands/:slug', async (req, res) => {
  const b = await Brand.findOne({ slug: req.params.slug, active: true }).lean(); if (!b) throw E.notFound('Brand not found');
  const cats = await CatalogProduct.aggregate([{ $match: { brandSlug: b.slug, active: true } }, { $group: { _id: '$category', n: { $sum: 1 } } }]);
  res.json({ ...b, id: String(b._id), categories: cats.map((c) => ({ slug: c._id, count: c.n })) });
});
const q = z.object({ q: z.string().trim().max(80).optional(), brand: z.string().optional(), category: z.string().optional(), min: z.coerce.number().min(0).optional(), max: z.coerce.number().min(0).optional(),
  sort: z.enum(['relevance', 'price-asc', 'price-desc', 'newest', 'name']).default('name'), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(60).default(24) });
router.get('/catalog', validate(q, 'query'), async (req, res) => {
  const v = req.valid; const f = { active: true };
  if (v.brand) f.brandSlug = { $in: v.brand.split(',') };
  if (v.category) f.category = { $in: v.category.split(',') };
  if (v.min != null || v.max != null) f.mrp = { ...(v.min != null && { $gte: v.min }), ...(v.max != null && { $lte: v.max }) };
  if (v.q) { const r = new RegExp(escapeRegex(v.q).split(/\s+/).join('.*'), 'i'); f.$or = [{ name: r }, { brandName: r }, { model: r }, { tags: r }]; }
  const sort = { 'price-asc': { mrp: 1 }, 'price-desc': { mrp: -1 }, newest: { launchYear: -1, name: 1 }, name: { brandName: 1, name: 1 }, relevance: { brandName: 1, name: 1 } }[v.sort];
  const [items, total] = await Promise.all([CatalogProduct.find(f).sort(sort).skip((v.page - 1) * v.limit).limit(v.limit).lean(), CatalogProduct.countDocuments(f)]);
  res.json({ items: items.map((p) => ({ ...p, id: String(p._id), specs: p.specs })), page: v.page, limit: v.limit, total, pages: Math.ceil(total / v.limit) });
});
router.get('/catalog/suggest', async (req, res) => {
  const s = String(req.query.q || '').trim().slice(0, 60); if (s.length < 2) return res.json({ items: [] });
  const r = new RegExp(escapeRegex(s).split(/\s+/).join('.*'), 'i');
  const items = await CatalogProduct.find({ active: true, $or: [{ name: r }, { brandName: r }, { model: r }] }).sort('brandName name').limit(10).select('name brandName category mrp slug launchYear warrantyMonths model').lean();
  res.json({ items: items.map((p) => ({ ...p, id: String(p._id) })) });
});
router.get('/catalog/:slug', async (req, res) => {
  const p = await CatalogProduct.findOne({ slug: req.params.slug, active: true }).lean(); if (!p) throw E.notFound('Product not found');
  const [similar, refurb, brand, cat] = await Promise.all([
    CatalogProduct.find({ category: p.category, active: true, _id: { $ne: p._id }, mrp: { $gte: p.mrp * 0.6, $lte: p.mrp * 1.5 } }).limit(6).lean(),
    RefurbListing.find({ catalog: p._id, active: true, stock: { $gt: 0 } }).limit(4).lean(),
    Brand.findById(p.brand).lean(), Category.findOne({ slug: p.category }).lean()]);
  res.json({ ...p, id: String(p._id), brandInfo: brand && { name: brand.name, slug: brand.slug, website: brand.website, supportUrl: brand.supportUrl }, categoryInfo: cat && { name: cat.name, slug: cat.slug, checklist: cat.checklist },
    similar: similar.map((x) => ({ ...x, id: String(x._id) })), refurbished: refurb.map((x) => ({ ...x, id: String(x._id) })) });
});
module.exports = router;
