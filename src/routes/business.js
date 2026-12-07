// Business workspace: asset register, retailer handover, custody, tag batches (QR Angadi style), CSV import/export
const router = require('express').Router();
const { z } = require('zod');
const { Organization, Product, Tag, User, Transfer } = require('../models');
const { auth } = require('../middleware/auth');
const { validate, oid } = require('../middleware/common');
const { orgRole, ORG_ROLES, loadProduct } = require('../utils/access');
const { E } = require('../utils/errors');
const { publicId, token, sha, toCsv, parseCsv, addMonths } = require('../utils/helpers');
const { audit, notify } = require('../utils/services');
router.use(auth);

async function requireOrg(req, min = 'staff') {
  const r = await orgRole(req.user, req.params.id); if (!r) throw E.notFound('Organisation not found'); if (ORG_ROLES[r] < ORG_ROLES[min]) throw E.forbid('Your role does not allow this'); return r;
}
router.get('/', async (req, res) => { const items = await Organization.find({ 'members.user': req.user._id }).populate('members.user', 'name email').lean(); res.json({ items: items.map((o) => ({ ...o, id: String(o._id), members: o.members.map((m) => ({ role: m.role, id: String(m.user?._id), name: m.user?.name, email: m.user?.email })) })) }); });
router.post('/', validate(z.object({ name: z.string().trim().min(2).max(120), type: z.enum(['retailer', 'refurbisher', 'service', 'sme', 'manufacturer']).default('retailer'), city: z.string().max(60).optional(), gstin: z.string().trim().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Enter a valid 15-character GSTIN').optional().or(z.literal('').transform(() => undefined)) })), async (req, res) => {
  const o = await Organization.create({ ...req.body, owner: req.user._id, members: [{ user: req.user._id, role: 'owner' }] }); if (req.user.role === 'user') { req.user.role = 'business'; await req.user.save(); } res.status(201).json(o.toJSON());
});
router.post('/:id/members', oid(), validate(z.object({ email: z.string().trim().toLowerCase().email(), role: z.enum(['manager', 'staff']).default('staff') })), async (req, res) => {
  await requireOrg(req, 'manager'); const u = await User.findOne({ email: req.body.email, status: 'active' }); if (!u) throw E.notFound('No OWNORA account with that email. Ask them to sign up first.');
  const o = await Organization.findById(req.params.id); if (o.members.some((m) => String(m.user) === String(u._id))) throw E.conflict('Already a member'); o.members.push({ user: u._id, role: req.body.role }); await o.save();
  await notify(u._id, { type: 'org', title: `You were added to ${o.name}`, link: '#/business' }); await audit(req, 'org.member.add', 'Organization', o._id, { email: u.email }); res.status(201).json({ ok: true });
});
router.delete('/:id/members/:uid', oid(), oid('uid'), async (req, res) => { await requireOrg(req, 'manager'); const o = await Organization.findById(req.params.id); if (String(o.owner) === req.params.uid) throw E.bad('The owner cannot be removed'); o.members = o.members.filter((m) => String(m.user) !== req.params.uid); await o.save(); res.json({ ok: true }); });

router.get('/:id/assets', oid(), async (req, res) => {
  await requireOrg(req); const f = { org: req.params.id, status: { $ne: 'retired' } }; if (req.query.custodian) f.custodian = req.query.custodian === 'none' ? null : req.query.custodian;
  const items = await Product.find(f).sort('-createdAt').populate('custodian', 'name email').limit(1000).lean(); res.json({ items: items.map((p) => ({ ...p, id: String(p._id) })) });
});
const assetRow = z.object({ brand: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(120), model: z.string().max(80).optional(), category: z.string().max(40).default('other'), serialNumber: z.string().max(60).optional(), purchaseDate: z.coerce.date().optional(), purchasePrice: z.coerce.number().min(0).optional(), warrantyMonths: z.coerce.number().int().min(0).max(120).optional(), condition: z.enum(['new', 'like-new', 'good', 'fair', 'poor']).optional() });
async function createAsset(req, orgId, b) {
  const p = new Product({ ...b, owner: req.user._id, org: orgId, publicId: publicId(), ownership: [{ user: req.user._id, name: req.user.name, from: b.purchaseDate || new Date(), how: 'business-register' }] });
  if (b.warrantyMonths != null && b.purchaseDate) p.warranty = { months: b.warrantyMonths, startDate: b.purchaseDate, endDate: addMonths(b.purchaseDate, b.warrantyMonths), provider: b.brand, level: 'retailer-attested' };
  await p.save(); await Tag.create({ publicId: p.publicId, code: token(6).toUpperCase().replace(/[-_]/g, 'X').slice(0, 8), product: p._id, org: orgId, status: 'active', activatedAt: new Date() }); return p;
}
router.post('/:id/assets', oid(), validate(assetRow), async (req, res) => { await requireOrg(req); const p = await createAsset(req, req.params.id, req.body); await audit(req, 'asset.create', 'Product', p._id); res.status(201).json(p.toJSON()); });
router.post('/:id/assets/import', oid(), validate(z.object({ csv: z.string().min(5).max(2_000_000) })), async (req, res) => {
  await requireOrg(req, 'manager'); const rows = parseCsv(req.body.csv).slice(0, 1000); const out = { created: 0, errors: [] };
  if (!rows.length) throw E.bad('CSV has no data rows. Expected a header row: brand,name,model,category,serialNumber,purchaseDate,purchasePrice,warrantyMonths');
  for (let i = 0; i < rows.length; i++) {
    const clean = Object.fromEntries(Object.entries(rows[i]).filter(([, v]) => v !== '')); const r = assetRow.safeParse(clean);
    if (!r.success) { out.errors.push({ row: i + 2, message: r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') }); continue; }
    await createAsset(req, req.params.id, r.data); out.created++;
  }
  await audit(req, 'asset.import', 'Organization', req.params.id, { created: out.created, errors: out.errors.length }); res.json(out);
});
router.get('/:id/assets/export', oid(), async (req, res) => {
  await requireOrg(req, 'manager'); const items = await Product.find({ org: req.params.id, status: { $ne: 'retired' } }).populate('custodian', 'name').lean();
  const rows = items.map((p) => ({ publicId: p.publicId, brand: p.brand, name: p.name, model: p.model, category: p.category, serialNumber: p.serialNumber, purchaseDate: p.purchaseDate?.toISOString().slice(0, 10), purchasePrice: p.purchasePrice, warrantyEnd: p.warranty?.endDate?.toISOString().slice(0, 10), condition: p.condition, status: p.status, custodian: p.custodian?.name }));
  await audit(req, 'asset.export', 'Organization', req.params.id, { count: rows.length });
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="ownora-assets.csv"' }).send(toCsv(rows, ['publicId', 'brand', 'name', 'model', 'category', 'serialNumber', 'purchaseDate', 'purchasePrice', 'warrantyEnd', 'condition', 'status', 'custodian']));
});
// Custody: assign to employee / record condition on return
router.post('/:id/assets/:pid/assign', oid(), oid('pid'), validate(z.object({ email: z.string().trim().toLowerCase().email(), note: z.string().max(200).optional() })), async (req, res) => {
  await requireOrg(req, 'manager'); const p = await Product.findOne({ _id: req.params.pid, org: req.params.id }); if (!p) throw E.notFound('Asset not found'); const u = await User.findOne({ email: req.body.email, status: 'active' }); if (!u) throw E.notFound('No OWNORA account with that email');
  const now = new Date(); p.ownership.forEach((x) => { if (!x.to && x.how === 'custody') x.to = now; }); p.ownership.push({ user: u._id, name: u.name, from: now, how: 'custody' }); p.custodian = u._id; p.custodianNote = req.body.note; await p.save();
  await notify(u._id, { type: 'custody', title: 'An asset was assigned to you', body: `${p.brand} ${p.name}`, link: `#/dashboard/products/${p._id}` }); await audit(req, 'asset.assign', 'Product', p._id, { to: u.email }); res.json(p.toJSON());
});
router.post('/:id/assets/:pid/return', oid(), oid('pid'), validate(z.object({ condition: z.enum(['new', 'like-new', 'good', 'fair', 'poor']), note: z.string().max(300).optional() })), async (req, res) => {
  await requireOrg(req, 'manager'); const p = await Product.findOne({ _id: req.params.pid, org: req.params.id }); if (!p) throw E.notFound('Asset not found'); const now = new Date();
  p.ownership.forEach((x) => { if (!x.to && x.how === 'custody') x.to = now; }); p.custodian = undefined; p.condition = req.body.condition; p.custodianNote = req.body.note ? `Returned: ${req.body.note}` : undefined; await p.save();
  await require('../models').ServiceRecord.create({ product: p._id, actor: req.user._id, actorName: req.user.name, actorRole: req.user.role, kind: 'inspection', title: `Returned in ${req.body.condition} condition`, notes: req.body.note, level: 'retailer-attested' });
  await audit(req, 'asset.return', 'Product', p._id); res.json(p.toJSON());
});
// Retailer handover: create record + invite buyer in one step (Journey A)
router.post('/:id/handover', oid(), validate(assetRow.extend({ customerEmail: z.string().trim().toLowerCase().email(), invoiceNo: z.string().max(60).optional(), warrantyMonths: z.coerce.number().int().min(0).max(120).default(12) })), async (req, res) => {
  await requireOrg(req); const { customerEmail, ...b } = req.body; if (!b.purchaseDate) b.purchaseDate = new Date();
  const org = await Organization.findById(req.params.id); const p = await createAsset(req, req.params.id, { ...b, retailer: org.name }); const t = token(24);
  const tr = await Transfer.create({ product: p._id, from: req.user._id, toEmail: customerEmail, kind: 'retail-handover', org: org._id, tokenHash: sha(t), expiresAt: new Date(Date.now() + 14 * 864e5), scope: { invoice: false, serviceHistory: true, warranty: true }, message: `Your purchase from ${org.name}` });
  const u = await User.findOne({ email: customerEmail, status: 'active' }); if (u) { tr.to = u._id; await tr.save(); await notify(u._id, { type: 'transfer', title: `${org.name} shared your purchase record`, body: `${p.brand} ${p.name}`, link: '#/dashboard/transfers' }); }
  await audit(req, 'handover.create', 'Transfer', tr._id); res.status(201).json({ productId: String(p._id), transferId: String(tr._id), inviteLink: `#/transfer/${t}`, publicId: p.publicId });
});
// Tag batches for printing (QR kit)
router.post('/:id/tags/batch', oid(), validate(z.object({ count: z.coerce.number().int().min(1).max(500), type: z.enum(['qr-sticker', 'nfc-card', 'keychain']).default('qr-sticker') })), async (req, res) => {
  await requireOrg(req, 'manager'); const batch = 'B' + Date.now().toString(36).toUpperCase(); const docs = [];
  for (let i = 0; i < req.body.count; i++) docs.push({ publicId: publicId(), code: token(6).toUpperCase().replace(/[-_]/g, 'X').slice(0, 8), org: req.params.id, batch, type: req.body.type });
  await Tag.insertMany(docs); await audit(req, 'tags.batch', 'Organization', req.params.id, { batch, count: docs.length }); res.status(201).json({ batch, count: docs.length });
});
router.get('/:id/tags', oid(), async (req, res) => { await requireOrg(req); const items = await Tag.find({ org: req.params.id }).sort('-createdAt').limit(500).lean(); res.json({ items: items.map((t) => ({ ...t, id: String(t._id) })) }); });
module.exports = router;
