const router = require('express').Router();
const { z } = require('zod');
const QRCode = require('qrcode');
const rateLimit = require('express-rate-limit');
const cfg = require('../config');
const { Tag, Product, LostMessage, Message, Article, ProtectionPlan, ServiceCenter, Setting, CatalogProduct, Brand, User, RefurbListing, Category } = require('../models');
const { validate } = require('../middleware/common');
const { E } = require('../utils/errors');
const { sha, escapeRegex } = require('../utils/helpers');
const { warrantyState } = require('../utils/domain');
const { notify } = require('../utils/services');

const lim = (n, m = 15) => rateLimit({ windowMs: m * 60 * 1000, limit: cfg.isProd ? n : 1000, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'rate_limited', message: 'Too many requests. Please try again later.' } } });
const idRe = /^[A-Z0-9]{6,20}$/;

// Minimal public passport: never exposes owner identity, contact details, invoices or serial numbers.
router.get('/passport/:publicId', lim(120), async (req, res) => {
  const pid = String(req.params.publicId).toUpperCase(); if (!idRe.test(pid)) throw E.notFound('Passport not found');
  const tag = await Tag.findOne({ publicId: pid });
  if (!tag) throw E.notFound('Passport not found');
  res.set('X-Robots-Tag', 'noindex, nofollow').set('Cache-Control', 'no-store');
  if (tag.status === 'unassigned') return res.json({ state: 'unassigned', publicId: pid, message: 'This OWNORA tag has not been activated yet. Sign in and link it to a product.' });
  if (tag.status === 'revoked') return res.json({ state: 'revoked', publicId: pid, message: 'This tag has been revoked or replaced by its owner. Do not rely on it.' });
  const p = await Product.findById(tag.product).lean(); if (!p || p.status === 'retired') return res.json({ state: 'revoked', publicId: pid, message: 'This product record is no longer active.' });
  Tag.updateOne({ _id: tag._id }, { $inc: { scans: 1 } }).catch(() => {});
  const v = p.visibility || {}; const w = warrantyState(p);
  res.json({ state: 'active', publicId: pid, lost: p.status === 'lost', product: { brand: p.brand, name: v.showModel === false ? undefined : p.name, model: v.showModel === false ? undefined : p.model, category: p.category },
    warranty: v.showWarranty === false ? undefined : { status: w.status, endDate: w.endDate }, registeredAt: p.createdAt, canMessage: v.lostMessage !== false,
    evidence: { level: p.warranty?.level || 'owner-reported', note: 'Information is supplied by the owner/seller. A tag does not prove a product is genuine, new or not stolen.' },
    serviceCount: v.showServiceCount ? await require('../models').ServiceRecord.countDocuments({ product: p._id }) : undefined });
});
router.post('/passport/:publicId/message', lim(5, 60), validate(z.object({ message: z.string().trim().min(5).max(500), contact: z.string().trim().max(100).optional(), website: z.string().max(0).optional() })), async (req, res) => {
  const pid = String(req.params.publicId).toUpperCase(); const tag = await Tag.findOne({ publicId: pid, status: 'active' });
  if (!tag || !tag.product) throw E.notFound('Passport not found'); const p = await Product.findById(tag.product); if (!p || p.visibility?.lostMessage === false) throw E.notFound('Passport not found');
  await LostMessage.create({ product: p._id, tag: tag._id, message: req.body.message, finderContact: req.body.contact, ipHash: sha(req.ip + cfg.jwtSecret).slice(0, 16) });
  await notify(p.owner, { type: 'finder', title: 'Someone scanned your tag and left a message', body: req.body.message.slice(0, 120), link: `#/dashboard/products/${p._id}` });
  res.status(201).json({ ok: true, message: 'Message sent to the owner. Your contact details are shared only if you entered them.' });
});
router.get('/passport/:publicId/qr.svg', lim(120), async (req, res) => {
  const pid = String(req.params.publicId).toUpperCase(); if (!idRe.test(pid)) throw E.notFound();
  const svg = await QRCode.toString(`${cfg.publicUrl}/#/p/${pid}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }); res.type('image/svg+xml').send(svg);
});
router.get('/qr', lim(60), async (req, res) => { const text = String(req.query.text || '').slice(0, 300); if (!text) throw E.bad('text required'); res.type('image/svg+xml').send(await QRCode.toString(text, { type: 'svg', margin: 1 })); });
router.get('/plans', async (_req, res) => { const items = await ProtectionPlan.find({ active: true }).sort('months').lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })) }); });
router.get('/service-centers', async (req, res) => {
  const f = { active: true }; if (req.query.city) f.city = new RegExp('^' + escapeRegex(String(req.query.city)) + '$', 'i'); if (req.query.brand) f.brands = new RegExp('^' + escapeRegex(String(req.query.brand)) + '$', 'i');
  const items = await ServiceCenter.find(f).sort('city name').limit(200).lean(); const cities = await ServiceCenter.distinct('city', { active: true });
  res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })), cities: cities.sort() });
});
router.get('/articles', async (req, res) => { const items = await Article.find({ published: true }).sort('-createdAt').select('-body').lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })) }); });
router.get('/articles/:slug', async (req, res) => { const a = await Article.findOne({ slug: req.params.slug, published: true }).lean(); if (!a) throw E.notFound('Article not found'); res.json({ ...a, id: String(a._id) }); });
router.get('/settings', async (_req, res) => { const rows = await Setting.find({ key: { $in: ['site', 'recycle', 'pricing'] } }).lean(); res.json(Object.fromEntries(rows.map((r) => [r.key, r.value]))); });
router.get('/stats', async (_req, res) => {
  const [products, brands, models, users, listings, cats] = await Promise.all([Product.countDocuments({ status: { $ne: 'retired' } }), Brand.countDocuments({ active: true }), CatalogProduct.countDocuments({ active: true }), User.countDocuments({ status: 'active' }), RefurbListing.countDocuments({ active: true }), Category.countDocuments({ active: true })]);
  res.json({ products, brands, models, users, listings, categories: cats });
});
router.post('/contact', lim(5, 60), validate(z.object({ kind: z.enum(['contact', 'demo', 'partner']).default('contact'), name: z.string().trim().min(2).max(80), email: z.string().trim().email(), company: z.string().max(120).optional(), phone: z.string().max(20).optional(), message: z.string().trim().min(5).max(2000), website: z.string().max(0).optional() })), async (req, res) => {
  const { website, ...b } = req.body; await Message.create(b); res.status(201).json({ ok: true, message: "Thanks! We'll get back to you within 1 business day." });
});
module.exports = router;
