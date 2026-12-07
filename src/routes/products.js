const router = require('express').Router();
const { z } = require('zod');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const cfg = require('../config');
const { Product, Document, ServiceRecord, Expense, Tag, CatalogProduct, Category, Transfer, Claim, ServiceRequest, ProtectionPlan, Types } = require('../models');
const { auth } = require('../middleware/auth');
const { validate, oid } = require('../middleware/common');
const { loadProduct } = require('../utils/access');
const { E } = require('../utils/errors');
const { publicId, addMonths, escapeRegex, token } = require('../utils/helpers');
const { warrantyState } = require('../utils/domain');
const { audit, notify } = require('../utils/services');

router.use(auth);
const UP = path.join(__dirname, '../../uploads');
fs.mkdirSync(UP, { recursive: true });
const ALLOWED = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'text/plain': '.txt' };
const MAGIC = { 'application/pdf': (b) => b.slice(0, 4).toString() === '%PDF', 'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8, 'image/png': (b) => b.slice(1, 4).toString() === 'PNG', 'image/webp': (b) => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP', 'text/plain': () => true };
const upload = multer({ storage: multer.diskStorage({ destination: UP, filename: (_r, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (ALLOWED[f.mimetype] || '')) }), limits: { fileSize: cfg.maxUploadBytes, files: 1 },
  fileFilter: (_r, f, cb) => (ALLOWED[f.mimetype] ? cb(null, true) : cb(new (require('../utils/errors').HttpError)(400, 'Only PDF, JPG, PNG, WEBP or TXT files are allowed', 'bad_file_type'))) });

const dateStr = z.coerce.date().refine((d) => d <= new Date(Date.now() + 864e5), 'Date cannot be in the future');
const productBody = z.object({
  catalogId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
  brand: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(120), model: z.string().trim().max(80).optional(), category: z.string().trim().max(40).optional(),
  serialNumber: z.string().trim().max(60).optional(), imei: z.string().trim().regex(/^\d{14,16}$/, 'IMEI must be 14-16 digits').optional().or(z.literal('').transform(() => undefined)), nickname: z.string().trim().max(60).optional(),
  purchaseDate: dateStr.optional(), purchasePrice: z.coerce.number().min(0).max(1e8).optional(), retailer: z.string().trim().max(100).optional(), invoiceNo: z.string().trim().max(60).optional(),
  condition: z.enum(['new', 'like-new', 'good', 'fair', 'poor']).optional(), notes: z.string().max(1000).optional(),
  warrantyMonths: z.coerce.number().int().min(0).max(120).optional(), warrantyProvider: z.string().max(100).optional(), warrantyTerms: z.string().max(500).optional(),
});
function applyWarranty(p, b) {
  if (b.warrantyMonths != null && p.purchaseDate) {
    p.warranty = { ...(p.get('warranty') || {}), months: b.warrantyMonths, startDate: p.purchaseDate, endDate: b.warrantyMonths ? addMonths(p.purchaseDate, b.warrantyMonths) : p.purchaseDate, provider: b.warrantyProvider || p.warranty?.provider || p.brand, terms: b.warrantyTerms ?? p.warranty?.terms };
  }
}
const view = (p, extra = {}) => { const o = p.toObject ? p.toObject({ virtuals: true }) : p; o.id = String(o._id); delete o._id; delete o.__v; delete o.reminderKeys; return { ...o, warrantyState: warrantyState(o), ...extra }; };

router.get('/', async (req, res) => {
  const { q, status, category, org } = req.query; const f = { $or: [{ owner: req.user._id }, { custodian: req.user._id }] };
  if (org) { const { orgRole } = require('../utils/access'); if (!(await orgRole(req.user, org))) throw E.forbid(); delete f.$or; f.org = org; }
  f.status = status && status !== 'all' ? status : { $ne: 'retired' };
  if (category) f.category = category;
  if (q) { const r = new RegExp(escapeRegex(String(q).slice(0, 60)), 'i'); f.$and = [{ $or: [{ name: r }, { brand: r }, { model: r }, { serialNumber: r }, { nickname: r }] }]; }
  const items = await Product.find(f).sort('-createdAt').limit(300);
  res.json({ items: items.map((p) => view(p)), total: items.length });
});
router.post('/', validate(productBody), async (req, res) => {
  const b = req.body; const p = new Product({ ...b, owner: req.user._id, publicId: publicId(), ownership: [{ user: req.user._id, name: req.user.name, from: b.purchaseDate || new Date(), how: 'registered' }] });
  if (b.catalogId) { const c = await CatalogProduct.findById(b.catalogId); if (c) { p.catalog = c._id; p.category = c.category; if (b.warrantyMonths == null) b.warrantyMonths = c.warrantyMonths; } }
  if (b.warrantyMonths == null) { const cat = await Category.findOne({ slug: p.category }).lean(); b.warrantyMonths = cat?.warrantyMonths ?? 12; }
  applyWarranty(p, b); await p.save();
  // Auto-issue the product's QR tag so every product has a scannable passport from day one
  await Tag.create({ publicId: p.publicId, code: token(6).toUpperCase().replace(/[-_]/g, 'X').slice(0, 8), product: p._id, status: 'active', activatedAt: new Date() });
  await audit(req, 'product.create', 'Product', p._id);
  res.status(201).json(view(p));
});
router.get('/:id', oid(), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id);
  const [docs, services, expenses, tag, claims, requests, transfers] = await Promise.all([
    Document.find({ product: p._id }).sort('-createdAt').select('-storageKey').lean(), ServiceRecord.find({ product: p._id }).sort('-date').lean(), Expense.find({ product: p._id }).sort('-date').lean(),
    Tag.findOne({ product: p._id, status: 'active' }).lean(), Claim.find({ product: p._id }).sort('-createdAt').lean(), ServiceRequest.find({ product: p._id }).sort('-createdAt').lean(),
    Transfer.find({ product: p._id }).sort('-createdAt').limit(10).select('-tokenHash').lean()]);
  const serviceTotal = services.reduce((s, x) => s + (x.total || 0), 0), expenseTotal = expenses.reduce((s, x) => s + x.amount, 0);
  const ext = (p.extended || []).reduce((s, x) => s + (x.price || 0), 0);
  const ownershipCost = (p.purchasePrice || 0) + serviceTotal + expenseTotal + ext;
  res.json(view(p, { documents: docs.map((d) => ({ ...d, id: String(d._id) })), serviceRecords: services.map((d) => ({ ...d, id: String(d._id) })), expenses: expenses.map((d) => ({ ...d, id: String(d._id) })),
    tag: tag && { publicId: tag.publicId, version: tag.version, scans: tag.scans, url: `${cfg.publicUrl}/#/p/${tag.publicId}` }, claims: claims.map((d) => ({ ...d, id: String(d._id) })), serviceRequests: requests.map((d) => ({ ...d, id: String(d._id) })), transfers: transfers.map((d) => ({ ...d, id: String(d._id) })),
    totals: { service: serviceTotal, expenses: expenseTotal, protection: ext, ownershipCost }, canWrite: String(p.owner) === String(req.user._id) || !!p.org }));
});
router.patch('/:id', oid(), validate(productBody.partial().extend({ status: z.enum(['active', 'lost', 'sold', 'recycled', 'retired']).optional(), visibility: z.object({ showModel: z.boolean(), showWarranty: z.boolean(), showServiceCount: z.boolean(), lostMessage: z.boolean() }).partial().optional(), warrantyLevel: z.enum(['owner-reported', 'retailer-attested', 'technician-attested', 'issuer-confirmed']).optional() })), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id, { write: true });
  const { visibility, warrantyLevel, catalogId, ...rest } = req.body;
  Object.assign(p, rest); if (visibility) p.set('visibility', { ...(p.get('visibility') || {}), ...visibility });
  if (rest.warrantyMonths != null || rest.purchaseDate) { const months = rest.warrantyMonths ?? p.warranty?.months; if (months != null) applyWarranty(p, { warrantyMonths: months, warrantyProvider: rest.warrantyProvider, warrantyTerms: rest.warrantyTerms }); p.reminderKeys = []; }
  if (warrantyLevel && p.org) p.warranty.level = warrantyLevel; // only business-attested levels may be raised by org members
  await p.save(); await audit(req, 'product.update', 'Product', p._id); res.json(view(p));
});
router.delete('/:id', oid(), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id, { write: true }); if (String(p.owner) !== String(req.user._id)) throw E.forbid('Only the owner can remove a product');
  p.status = 'retired'; await p.save(); await Tag.updateMany({ product: p._id }, { status: 'revoked' }); await audit(req, 'product.retire', 'Product', p._id); res.json({ ok: true });
});

// ---- Documents (private vault) ----
router.post('/:id/documents', oid(), upload.single('file'), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id, { write: true });
  if (!req.file) throw E.bad('No file received');
  const fd = fs.openSync(req.file.path, 'r'); const buf = Buffer.alloc(16); fs.readSync(fd, buf, 0, 16, 0); fs.closeSync(fd);
  if (!MAGIC[req.file.mimetype](buf)) { fs.unlinkSync(req.file.path); throw E.bad('File content does not match its type'); }
  const kind = ['invoice', 'warranty-card', 'manual', 'photo', 'service-report', 'other'].includes(req.body.kind) ? req.body.kind : 'other';
  const d = await Document.create({ product: p._id, owner: req.user._id, kind, originalName: path.basename(req.file.originalname).slice(0, 120), mime: req.file.mimetype, size: req.file.size, storageKey: req.file.filename });
  await audit(req, 'document.upload', 'Document', d._id, { product: String(p._id), kind });
  const o = d.toJSON(); delete o.storageKey; res.status(201).json(o);
});
router.get('/documents/:docId/download', oid('docId'), async (req, res) => {
  const d = await Document.findById(req.params.docId); if (!d) throw E.notFound('Document not found');
  await loadProduct(req.user, d.product); // owner/org/custodian only
  const file = path.join(UP, path.basename(d.storageKey)); if (!fs.existsSync(file)) throw E.notFound('File is no longer available');
  res.setHeader('Content-Type', d.mime); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${d.mime.startsWith('image/') || d.mime === 'application/pdf' ? 'inline' : 'attachment'}; filename="${d.originalName.replace(/[^\w.\- ]/g, '_')}"`);
  fs.createReadStream(file).pipe(res);
});
router.delete('/documents/:docId', oid('docId'), async (req, res) => {
  const d = await Document.findById(req.params.docId); if (!d) throw E.notFound('Document not found');
  await loadProduct(req.user, d.product, { write: true }); fs.promises.unlink(path.join(UP, path.basename(d.storageKey))).catch(() => {}); await d.deleteOne();
  await audit(req, 'document.delete', 'Document', d._id); res.json({ ok: true });
});

// ---- Service history & expenses ----
const serviceBody = z.object({ kind: z.enum(['repair', 'maintenance', 'inspection', 'upgrade', 'battery', 'cleaning']).default('repair'), date: z.coerce.date().default(() => new Date()), title: z.string().trim().min(2).max(120), provider: z.string().trim().max(100).optional(), notes: z.string().max(1000).optional(),
  items: z.array(z.object({ description: z.string().trim().min(1).max(120), type: z.enum(['parts', 'labour', 'other']).default('parts'), cost: z.coerce.number().min(0).max(1e7) })).max(30).default([]), amendmentOf: z.string().regex(/^[a-f0-9]{24}$/).optional() });
router.post('/:id/service-events', oid(), validate(serviceBody), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id, { write: true });
  const isOrg = !!p.org || req.user.role === 'technician';
  const total = req.body.items.reduce((s, i) => s + i.cost, 0);
  const r = await ServiceRecord.create({ ...req.body, product: p._id, actor: req.user._id, actorName: req.user.name, actorRole: req.user.role, total, level: req.user.role === 'technician' ? 'technician-attested' : p.org ? 'retailer-attested' : 'owner-reported' });
  await audit(req, 'service.add', 'ServiceRecord', r._id); res.status(201).json(r.toJSON());
});
router.delete('/:id/service-events/:sid', oid(), oid('sid'), async (req, res) => {
  // Attributable history is not erased by org members; only the creator may remove an owner-reported entry.
  const p = await loadProduct(req.user, req.params.id, { write: true }); const r = await ServiceRecord.findOne({ _id: req.params.sid, product: p._id });
  if (!r) throw E.notFound('Record not found'); if (String(r.actor) !== String(req.user._id)) throw E.forbid('Only the author can remove a service entry; add an amendment instead');
  await r.deleteOne(); res.json({ ok: true });
});
router.post('/:id/expenses', oid(), validate(z.object({ type: z.enum(['accessory', 'electricity', 'consumable', 'insurance', 'subscription', 'other']).default('other'), amount: z.coerce.number().min(0).max(1e7), date: z.coerce.date().default(() => new Date()), note: z.string().max(200).optional() })), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id, { write: true }); const e = await Expense.create({ ...req.body, product: p._id, owner: req.user._id }); res.status(201).json(e.toJSON());
});
router.delete('/:id/expenses/:eid', oid(), oid('eid'), async (req, res) => { const p = await loadProduct(req.user, req.params.id, { write: true }); await Expense.deleteOne({ _id: req.params.eid, product: p._id }); res.json({ ok: true }); });

// ---- Protection plans (extended warranty) ----
router.post('/:id/protection', oid(), validate(z.object({ planId: z.string().regex(/^[a-f0-9]{24}$/) })), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id, { write: true }); const plan = await ProtectionPlan.findOne({ _id: req.body.planId, active: true }); if (!plan) throw E.notFound('Plan not found');
  const cat = await Category.findOne({ slug: p.category }).lean(); if (plan.forGroups?.length && !plan.forGroups.includes(cat?.group)) throw E.bad(`This plan is not available for ${cat?.group || 'this'} products`);
  const base = p.extended.length ? p.extended.reduce((a, b) => (b.endDate > a ? b.endDate : a), p.warranty?.endDate || new Date()) : p.warranty?.endDate || new Date();
  const start = base > new Date() ? base : new Date();
  const price = Math.max(plan.minPrice, Math.round(((p.purchasePrice || 0) * plan.pricePct) / 100 / 10) * 10);
  p.extended.push({ plan: plan._id, name: plan.name, startDate: start, endDate: addMonths(start, plan.months), price, reference: 'OP-' + token(5).toUpperCase().replace(/[-_]/g, 'X') }); p.reminderKeys = [];
  await p.save(); await notify(req.user._id, { type: 'plan', title: 'Protection activated', body: `${plan.name} added to ${p.name}`, link: `#/dashboard/products/${p._id}` });
  await audit(req, 'protection.purchase', 'Product', p._id, { plan: plan.name, price }); res.status(201).json(view(p));
});

// ---- Tags / QR ----
router.get('/:id/qr.svg', oid(), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id); const t = await Tag.findOne({ product: p._id, status: 'active' }); if (!t) throw E.notFound('No active tag');
  const svg = await QRCode.toString(`${cfg.publicUrl}/#/p/${t.publicId}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0A101B', light: '#ffffff' } });
  res.type('image/svg+xml').set('Cache-Control', 'private, max-age=300').send(svg);
});
router.post('/:id/tag/replace', oid(), async (req, res) => { // revoke compromised tag & issue a fresh opaque ID
  const p = await loadProduct(req.user, req.params.id, { write: true }); const old = await Tag.findOne({ product: p._id, status: 'active' });
  const v = (old?.version || 0) + 1; await Tag.updateMany({ product: p._id, status: 'active' }, { status: 'revoked' });
  p.publicId = publicId(); await p.save();
  await Tag.create({ publicId: p.publicId, code: token(6).toUpperCase().replace(/[-_]/g, 'X').slice(0, 8), product: p._id, status: 'active', version: v, activatedAt: new Date() });
  await audit(req, 'tag.replace', 'Product', p._id); res.json(view(p));
});
router.post('/:id/tag/activate', oid(), validate(z.object({ code: z.string().trim().min(4).max(30) })), async (req, res) => { // link a pre-printed sticker/NFC card
  const p = await loadProduct(req.user, req.params.id, { write: true });
  const t = await Tag.findOne({ $or: [{ code: req.body.code.toUpperCase() }, { publicId: req.body.code.toUpperCase() }], status: 'unassigned' });
  if (!t) throw E.bad('Tag not found or already activated');
  await Tag.updateMany({ product: p._id, status: 'active' }, { status: 'revoked' });
  t.product = p._id; t.status = 'active'; t.activatedAt = new Date(); await t.save(); p.publicId = t.publicId; await p.save();
  await audit(req, 'tag.activate', 'Tag', t._id); res.json(view(p));
});
router.post('/:id/mark-lost', oid(), validate(z.object({ lost: z.boolean() })), async (req, res) => {
  const p = await loadProduct(req.user, req.params.id, { write: true }); p.status = req.body.lost ? 'lost' : 'active'; await p.save(); res.json(view(p));
});
module.exports = router;
