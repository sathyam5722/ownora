// Admin API: everything shown on the public site is editable here (MongoDB is the single source of truth).
const router = require('express').Router();
const { z } = require('zod');
const M = require('../models');
const { auth, requireRole } = require('../middleware/auth');
const { validate, oid } = require('../middleware/common');
const { E } = require('../utils/errors');
const { slugify, escapeRegex, toCsv, parseCsv, ticket } = require('../utils/helpers');
const { audit, notify, push } = require('../utils/services');
const { DEFAULT_BUYBACK } = require('../utils/domain');
router.use(auth, requireRole('admin'));

const clean = (o) => { const x = { ...o }; delete x._id; delete x.id; delete x.__v; delete x.createdAt; delete x.updatedAt; return x; };
const out = (d) => { const o = d.toObject ? d.toObject() : d; o.id = String(o._id); delete o._id; delete o.__v; delete o.passwordHash; return o; };

function crud(path, Model, { search = [], sort = '-createdAt', slugFrom, populate, filters = [], beforeSave, label } = {}) {
  router.get(`/${path}`, async (req, res) => {
    const page = Math.max(1, +req.query.page || 1), limit = Math.min(200, +req.query.limit || 25); const f = {};
    for (const k of filters) if (req.query[k]) f[k] = req.query[k];
    if (req.query.q && search.length) { const r = new RegExp(escapeRegex(String(req.query.q).slice(0, 60)), 'i'); f.$or = search.map((s) => ({ [s]: r })); }
    let qy = Model.find(f).sort(sort).skip((page - 1) * limit).limit(limit); if (populate) qy = qy.populate(populate);
    const [items, total] = await Promise.all([qy.lean(), Model.countDocuments(f)]); res.json({ items: items.map((x) => { x.id = String(x._id); delete x.passwordHash; return x; }), total, page, pages: Math.ceil(total / limit) });
  });
  router.get(`/${path}/:id`, oid(), async (req, res) => { const d = await Model.findById(req.params.id); if (!d) throw E.notFound(); res.json(out(d)); });
  router.post(`/${path}`, async (req, res) => {
    const body = clean(req.body || {}); if (beforeSave) await beforeSave(body); if (slugFrom && !body.slug && body[slugFrom]) body.slug = slugify(body[slugFrom]);
    const d = await Model.create(body); await audit(req, `admin.${path}.create`, label || Model.modelName, d._id); res.status(201).json(out(d));
  });
  router.patch(`/${path}/:id`, oid(), async (req, res) => {
    const d = await Model.findById(req.params.id); if (!d) throw E.notFound(); const body = clean(req.body || {}); if (beforeSave) await beforeSave(body, d); d.set(body); await d.save();
    await audit(req, `admin.${path}.update`, label || Model.modelName, d._id); res.json(out(d));
  });
  router.delete(`/${path}/:id`, oid(), async (req, res) => { const d = await Model.findByIdAndDelete(req.params.id); if (!d) throw E.notFound(); await audit(req, `admin.${path}.delete`, label || Model.modelName, d._id); res.json({ ok: true }); });
}
crud('brands', M.Brand, { search: ['name', 'slug'], sort: 'name', slugFrom: 'name' });
crud('categories', M.Category, { search: ['name', 'slug', 'group'], sort: 'sortOrder name', slugFrom: 'name' });
crud('catalog', M.CatalogProduct, { search: ['name', 'brandName', 'model'], sort: 'brandName name', slugFrom: 'name', filters: ['category', 'brandSlug', 'active'], populate: undefined,
  beforeSave: async (b, existing) => {
    const brandId = b.brand || existing?.brand; if (brandId) { const br = await M.Brand.findById(brandId); if (!br) throw E.bad('Brand not found'); b.brand = br._id; b.brandName = br.name; b.brandSlug = br.slug; }
    if (b.category && !(await M.Category.exists({ slug: b.category }))) throw E.bad(`Unknown category "${b.category}"`);
    if (b.name && !b.slug && !existing) b.slug = slugify(`${b.brandName || ''} ${b.name}`);
    if (b.mrp != null && !(+b.mrp >= 0)) throw E.bad('MRP must be a non-negative number');
  } });
crud('refurb', M.RefurbListing, { search: ['title', 'sku', 'brand'], filters: ['grade', 'category', 'active'], slugFrom: 'title',
  beforeSave: async (b, ex) => { if (!ex && !b.sku) b.sku = 'RF-' + Math.random().toString(36).slice(2, 8).toUpperCase(); if (!ex && !b.slug) b.slug = slugify(b.title) + '-' + Math.random().toString(36).slice(2, 5); } });
crud('plans', M.ProtectionPlan, { search: ['name'], sort: 'months', slugFrom: 'name' });
crud('service-centers', M.ServiceCenter, { search: ['name', 'city'], sort: 'city name', filters: ['city', 'active'] });
crud('articles', M.Article, { search: ['title'], slugFrom: 'title' });

// ---- Stats ----
router.get('/stats', async (_req, res) => {
  const day = new Date(Date.now() - 30 * 864e5);
  const [users, newUsers, products, catalog, brands, refurb, svcOpen, claimsOpen, sellOpen, orders, orderRev, recycleOpen, msgs, lost, svcByStatus, signups] = await Promise.all([
    M.User.countDocuments({ status: 'active' }), M.User.countDocuments({ createdAt: { $gte: day } }), M.Product.countDocuments({ status: { $ne: 'retired' } }), M.CatalogProduct.countDocuments(), M.Brand.countDocuments(), M.RefurbListing.countDocuments({ active: true }),
    M.ServiceRequest.countDocuments({ status: { $nin: ['delivered', 'cancelled'] } }), M.Claim.countDocuments({ status: { $in: ['submitted', 'under-review'] } }), M.SellRequest.countDocuments({ status: { $nin: ['paid', 'rejected', 'cancelled'] } }),
    M.Order.countDocuments(), M.Order.aggregate([{ $match: { status: { $ne: 'cancelled' } } }, { $group: { _id: null, t: { $sum: '$total' } } }]), M.RecyclePickup.countDocuments({ status: { $in: ['requested', 'scheduled'] } }), M.Message.countDocuments({ status: 'new' }), M.LostMessage.countDocuments({ status: 'new' }),
    M.ServiceRequest.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    M.User.aggregate([{ $match: { createdAt: { $gte: day } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }])]);
  res.json({ users, newUsers, products, catalog, brands, refurb, svcOpen, claimsOpen, sellOpen, orders, revenue: orderRev[0]?.t || 0, recycleOpen, messages: msgs, lostMessages: lost, serviceByStatus: Object.fromEntries(svcByStatus.map((x) => [x._id, x.n])), signups: signups.map((x) => ({ date: x._id, n: x.n })) });
});

// ---- Users ----
router.get('/users', async (req, res) => {
  const page = Math.max(1, +req.query.page || 1), limit = Math.min(100, +req.query.limit || 25); const f = {}; if (req.query.role) f.role = req.query.role; if (req.query.status) f.status = req.query.status;
  if (req.query.q) { const r = new RegExp(escapeRegex(String(req.query.q).slice(0, 60)), 'i'); f.$or = [{ name: r }, { email: r }, { phone: r }]; }
  const [items, total] = await Promise.all([M.User.find(f).sort('-createdAt').skip((page - 1) * limit).limit(limit).lean(), M.User.countDocuments(f)]);
  const counts = await M.Product.aggregate([{ $match: { owner: { $in: items.map((u) => u._id) } } }, { $group: { _id: '$owner', n: { $sum: 1 } } }]); const cm = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
  res.json({ items: items.map((u) => ({ id: String(u._id), name: u.name, email: u.email, phone: u.phone, role: u.role, status: u.status, plan: u.plan, city: u.city, ecoCredits: u.ecoCredits, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt, products: cm[String(u._id)] || 0 })), total, page, pages: Math.ceil(total / limit) });
});
router.patch('/users/:id', oid(), validate(z.object({ role: z.enum(['user', 'business', 'technician', 'admin']).optional(), status: z.enum(['active', 'suspended']).optional(), plan: z.enum(['free', 'plus', 'family']).optional(), ecoCredits: z.coerce.number().min(0).optional() })), async (req, res) => {
  const u = await M.User.findById(req.params.id); if (!u) throw E.notFound();
  if (String(u._id) === String(req.user._id) && (req.body.role && req.body.role !== 'admin' || req.body.status === 'suspended')) throw E.bad('You cannot demote or suspend your own admin account');
  Object.assign(u, req.body); await u.save(); if (req.body.status === 'suspended') await M.Session.deleteMany({ user: u._id });
  await audit(req, 'admin.user.update', 'User', u._id, req.body); res.json(out(u));
});

// ---- Workflow queues ----
function queue(path, Model, statuses, { populate, search = [], onStatus } = {}) {
  router.get(`/${path}`, async (req, res) => {
    const page = Math.max(1, +req.query.page || 1), limit = Math.min(100, +req.query.limit || 25); const f = {}; if (req.query.status) f.status = req.query.status;
    if (req.query.q && search.length) { const r = new RegExp(escapeRegex(String(req.query.q).slice(0, 60)), 'i'); f.$or = search.map((s) => ({ [s]: r })); }
    let q = Model.find(f).sort('-createdAt').skip((page - 1) * limit).limit(limit); if (populate) q = q.populate(populate);
    const [items, total] = await Promise.all([q.lean(), Model.countDocuments(f)]); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })), total, page, pages: Math.ceil(total / limit) });
  });
  router.patch(`/${path}/:id`, oid(), validate(z.object({ status: z.enum(statuses).optional(), note: z.string().max(300).optional(), estimate: z.coerce.number().min(0).optional(), finalCost: z.coerce.number().min(0).optional(), finalAmount: z.coerce.number().min(0).optional(), resolution: z.string().max(500).optional(), slot: z.coerce.date().optional(), center: z.string().regex(/^[a-f0-9]{24}$/).optional(), actualKg: z.coerce.number().min(0).max(5000).optional(), paymentStatus: z.enum(['pending', 'paid', 'refunded']).optional() })), async (req, res) => {
    const d = await Model.findById(req.params.id); if (!d) throw E.notFound(); const { status, note, ...rest } = req.body;
    Object.assign(d, rest);
    if (status && status !== d.status) { if (onStatus) await onStatus(d, status, req); d.status = status; push(d, status, note || `Status updated to ${status}`, 'OWNORA'); if (d.user) await notify(d.user, { type: 'status', title: `${d.ticketNo || d.orderNo || 'Update'}: ${status.replace(/-/g, ' ')}`, body: note || '', link: '#/dashboard/care' }); }
    else if (note) push(d, d.status, note, 'OWNORA');
    await d.save(); await audit(req, `admin.${path}.update`, Model.modelName, d._id, req.body); res.json(out(d));
  });
}
queue('service-requests', M.ServiceRequest, ['requested', 'scheduled', 'picked-up', 'diagnosing', 'awaiting-approval', 'in-repair', 'ready', 'delivered', 'cancelled'], { populate: [{ path: 'user', select: 'name email phone' }, { path: 'center', select: 'name city' }], search: ['ticketNo', 'description'],
  onStatus: async (d, s) => { if (s === 'awaiting-approval' && d.estimate == null) throw E.bad('Enter an estimate before requesting approval'); } });
queue('claims', M.Claim, ['submitted', 'under-review', 'approved', 'rejected', 'resolved', 'cancelled'], { populate: [{ path: 'user', select: 'name email' }, { path: 'product', select: 'brand name serialNumber' }], search: ['ticketNo', 'issue'] });
queue('sell-requests', M.SellRequest, ['requested', 'pickup-scheduled', 'picked-up', 'verified', 'paid', 'rejected', 'cancelled'], { populate: [{ path: 'user', select: 'name email phone' }], search: ['ticketNo'],
  onStatus: async (d, s) => { if (s === 'verified' && d.finalAmount == null) d.finalAmount = d.quote; if (s === 'paid' && d.finalAmount == null) throw E.bad('Verify the device and set the final amount before marking paid'); } });
queue('recycle', M.RecyclePickup, ['requested', 'scheduled', 'collected', 'processed', 'cancelled'], { populate: [{ path: 'user', select: 'name email phone' }], search: ['ticketNo'],
  onStatus: async (d, s) => {
    if (s === 'processed') { const kg = d.actualKg ?? d.estimatedKg ?? 0; const rate = (await M.Setting.findOne({ key: 'recycle' }).lean())?.value?.creditsPerKg ?? 10; d.creditsAwarded = Math.round(kg * rate); d.certificateNo = 'EWC-' + ticket('').slice(1);
      await M.User.updateOne({ _id: d.user }, { $inc: { ecoCredits: d.creditsAwarded } }); }
  } });
queue('orders', M.Order, ['placed', 'confirmed', 'shipped', 'delivered', 'cancelled'], { populate: [{ path: 'user', select: 'name email phone' }], search: ['orderNo'],
  onStatus: async (d, s) => { if (s === 'cancelled' && d.status !== 'cancelled') for (const i of d.items) await M.RefurbListing.updateOne({ _id: i.listing }, { $inc: { stock: i.qty } }); if (s === 'delivered') d.paymentStatus = 'paid'; } });
router.get('/messages', async (req, res) => { const f = req.query.status ? { status: req.query.status } : {}; const items = await M.Message.find(f).sort('-createdAt').limit(200).lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })), total: items.length }); });
router.patch('/messages/:id', oid(), validate(z.object({ status: z.enum(['new', 'read', 'closed']) })), async (req, res) => { const m = await M.Message.findByIdAndUpdate(req.params.id, { status: req.body.status }, { new: true }); if (!m) throw E.notFound(); res.json(out(m)); });
router.get('/audit', async (req, res) => { const f = {}; if (req.query.action) f.action = new RegExp('^' + escapeRegex(String(req.query.action))); const items = await M.AuditLog.find(f).sort('-createdAt').limit(200).lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })) }); });
router.get('/products', async (req, res) => { const f = {}; if (req.query.q) { const r = new RegExp(escapeRegex(String(req.query.q).slice(0, 60)), 'i'); f.$or = [{ name: r }, { brand: r }, { serialNumber: r }, { publicId: r }]; } const items = await M.Product.find(f).sort('-createdAt').limit(100).populate('owner', 'name email').lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })) }); });
router.post('/broadcast', validate(z.object({ title: z.string().min(2).max(100), body: z.string().max(300).optional() })), async (req, res) => { // announcement to all active users
  const users = await M.User.find({ status: 'active' }).select('_id').lean(); await M.Notification.insertMany(users.map((u) => ({ user: u._id, type: 'announcement', title: req.body.title, body: req.body.body }))); await audit(req, 'admin.broadcast', 'Notification', null, { n: users.length }); res.json({ sent: users.length });
});

// ---- Settings (buyback rules, recycling, site) ----
router.get('/settings/:key', async (req, res) => { const s = await M.Setting.findOne({ key: req.params.key }).lean(); res.json({ key: req.params.key, value: s?.value ?? (req.params.key === 'buyback' ? DEFAULT_BUYBACK : null) }); });
router.put('/settings/:key', validate(z.object({ value: z.any() })), async (req, res) => {
  if (!['buyback', 'recycle', 'site', 'pricing'].includes(req.params.key)) throw E.bad('Unknown setting');
  if (req.params.key === 'buyback') { const v = req.body.value; if (!v?.groups?.default || !v?.multipliers) throw E.bad('Buyback settings need "groups.default" and "multipliers"'); for (const t of Object.values(v.multipliers)) for (const n of Object.values(t)) if (typeof n !== 'number' || n < 0 || n > 2) throw E.bad('Multipliers must be numbers between 0 and 2'); }
  const s = await M.Setting.findOneAndUpdate({ key: req.params.key }, { value: req.body.value }, { upsert: true, new: true }); await audit(req, 'admin.settings.update', 'Setting', req.params.key); res.json(out(s));
});

// ---- Bulk catalog import / export (CSV) ----
const COLS = ['brand', 'category', 'name', 'model', 'mrp', 'launchYear', 'warrantyMonths', 'tags', 'description'];
router.get('/catalog-export', async (_req, res) => { const items = await M.CatalogProduct.find().sort('brandName name').lean(); res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="ownora-catalog.csv"' }).send(toCsv(items.map((p) => ({ ...p, brand: p.brandName, tags: (p.tags || []).join('|') })), COLS)); });
router.post('/catalog-import', validate(z.object({ csv: z.string().min(10).max(5_000_000) })), async (req, res) => {
  const rows = parseCsv(req.body.csv); const brands = Object.fromEntries((await M.Brand.find().lean()).map((b) => [b.name.toLowerCase(), b])); const cats = new Set((await M.Category.find().lean()).map((c) => c.slug)); const r = { created: 0, updated: 0, errors: [] };
  for (let i = 0; i < rows.length; i++) {
    const x = rows[i]; try {
      let b = brands[(x.brand || '').toLowerCase()]; if (!b) { if (!x.brand) throw new Error('brand is required'); b = await M.Brand.create({ name: x.brand, slug: slugify(x.brand) }); brands[x.brand.toLowerCase()] = b; }
      if (!cats.has(x.category)) throw new Error(`unknown category "${x.category}"`); if (!x.name) throw new Error('name is required'); if (!(+x.mrp >= 0) || x.mrp === '') throw new Error('mrp must be a number');
      const slug = slugify(`${b.name} ${x.name}`); const data = { brand: b._id, brandName: b.name, brandSlug: b.slug, category: x.category, name: x.name, model: x.model, mrp: +x.mrp, launchYear: x.launchYear ? +x.launchYear : undefined, warrantyMonths: x.warrantyMonths ? +x.warrantyMonths : 12, tags: x.tags ? x.tags.split('|') : [], description: x.description, slug };
      const ex = await M.CatalogProduct.findOne({ slug }); if (ex) { ex.set(data); await ex.save(); r.updated++; } else { await M.CatalogProduct.create(data); r.created++; }
    } catch (e) { r.errors.push({ row: i + 2, message: e.message }); }
  }
  await audit(req, 'admin.catalog.import', 'CatalogProduct', null, { created: r.created, updated: r.updated, errors: r.errors.length }); res.json(r);
});
module.exports = router;
