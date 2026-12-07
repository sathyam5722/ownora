const router = require('express').Router();
const { z } = require('zod');
const { mongoose } = require('../db');
const { Transfer, Product, User, Tag, Document, ServiceRecord } = require('../models');
const { auth } = require('../middleware/auth');
const { validate, oid } = require('../middleware/common');
const { loadProduct } = require('../utils/access');
const { E } = require('../utils/errors');
const { token, sha } = require('../utils/helpers');
const { audit, notify } = require('../utils/services');

router.get('/preview/:token', async (req, res) => { // recipient previews only what the sender chose to share
  await expireStale(); const t = await Transfer.findOne({ tokenHash: sha(req.params.token) }).populate('product').populate('from', 'name');
  if (!t) throw E.notFound('Invitation not found'); if (t.status !== 'pending') throw E.gone(`This invitation is ${t.status}`);
  const p = t.product; res.json({ id: String(t._id), from: t.from.name, toEmail: t.toEmail, kind: t.kind, message: t.message, expiresAt: t.expiresAt, scope: t.scope,
    product: { brand: p.brand, name: p.name, model: p.model, category: p.category, ...(t.scope.warranty && { warranty: p.warranty }) } });
});
router.use(auth);

const view = (t) => { const o = t.toObject ? t.toObject() : t; o.id = String(o._id); delete o._id; delete o.tokenHash; delete o.__v; return o; };
async function expireStale() { await Transfer.updateMany({ status: 'pending', expiresAt: { $lt: new Date() } }, { status: 'expired' }); }

router.post('/', validate(z.object({ productId: z.string().regex(/^[a-f0-9]{24}$/), toEmail: z.string().trim().toLowerCase().email(), kind: z.enum(['sale', 'gift', 'custody']).default('sale'), message: z.string().max(300).optional(),
  expiresInDays: z.coerce.number().int().min(1).max(30).default(7), scope: z.object({ invoice: z.boolean().default(false), serviceHistory: z.boolean().default(true), warranty: z.boolean().default(true) }).default({ invoice: false, serviceHistory: true, warranty: true }) })), async (req, res) => {
  const b = req.body; const p = await loadProduct(req.user, b.productId, { write: true, minOrgRole: 'manager' });
  if (b.toEmail === req.user.email) throw E.bad('You cannot transfer a product to yourself');
  if (p.status !== 'active') throw E.bad('Only active products can be transferred');
  if (await Transfer.exists({ product: p._id, status: 'pending', expiresAt: { $gt: new Date() } })) throw E.conflict('A transfer is already pending for this product. Cancel it first.');
  const t = token(24);
  const tr = await Transfer.create({ product: p._id, from: req.user._id, toEmail: b.toEmail, kind: b.kind, message: b.message, scope: b.scope, org: p.org, tokenHash: sha(t), expiresAt: new Date(Date.now() + b.expiresInDays * 864e5) });
  const recipient = await User.findOne({ email: b.toEmail, status: 'active' });
  if (recipient) { tr.to = recipient._id; await tr.save(); await notify(recipient._id, { type: 'transfer', title: `${req.user.name} wants to hand over a product`, body: `${p.brand} ${p.name}`, link: '#/dashboard/transfers' }); }
  await audit(req, 'transfer.create', 'Transfer', tr._id);
  res.status(201).json({ ...view(tr), inviteToken: t, inviteLink: `#/transfer/${t}` });
});
router.get('/', async (req, res) => {
  await expireStale();
  const [out, inc] = await Promise.all([Transfer.find({ from: req.user._id }).sort('-createdAt').limit(100).populate('product', 'brand name model category publicId').lean(), Transfer.find({ $or: [{ to: req.user._id }, { toEmail: req.user.email }] }).sort('-createdAt').limit(100).populate('product', 'brand name model category').populate('from', 'name').lean()]);
  const m = (x) => ({ ...x, id: String(x._id), tokenHash: undefined });
  res.json({ outgoing: out.map(m), incoming: inc.map(m) });
});
async function accept(req, t) {
  await expireStale(); if (t.status !== 'pending') throw E.gone(`This transfer is ${t.status}`);
  if (t.toEmail !== req.user.email && (!t.to || String(t.to) !== String(req.user._id))) throw E.forbid('This invitation was sent to a different account');
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => { await doAccept(req, t, session); });
  } catch (e) {
    // Standalone MongoDB (no replica set) does not support transactions: fall back to guarded conditional updates (idempotent, single-winner).
    if (/Transaction numbers are only allowed|replica set|not supported/i.test(e.message || '')) await doAccept(req, t, null); else throw e;
  } finally { session.endSession(); }
}
async function doAccept(req, t, session) {
  const o = session ? { session } : {};
  const claimed = await Transfer.findOneAndUpdate({ _id: t._id, status: 'pending' }, { status: 'accepted', to: req.user._id }, { new: true, ...o });
  if (!claimed) throw E.conflict('This transfer was already completed'); // atomic: only one acceptance can win
  const p = await Product.findById(t.product, null, o);
  const prevOwner = p.owner, now = new Date();
  p.ownership.forEach((x) => { if (!x.to) x.to = now; });
  p.ownership.push({ user: req.user._id, name: req.user.name, from: now, how: t.kind });
  if (t.kind === 'custody') p.custodian = req.user._id; else { p.owner = req.user._id; p.custodian = undefined; p.org = undefined; }
  p.nickname = undefined; p.publicId = p.publicId; p.reminderKeys = [];
  // Private data stays private unless the sender explicitly shared it
  if (!t.scope.invoice) await Document.deleteMany({ product: p._id, owner: prevOwner, kind: 'invoice' }, o).catch(() => {});
  if (t.kind !== 'custody') await Document.updateMany({ product: p._id, owner: prevOwner, kind: { $ne: 'invoice' } }, { owner: req.user._id }, o);
  if (!t.scope.serviceHistory) { /* history remains attributable but is hidden from the new owner by flag */ p.notes = undefined; }
  if (!t.scope.warranty) p.warranty = undefined;
  await p.save(o);
  await notify(prevOwner, { type: 'transfer', title: 'Handover accepted', body: `${req.user.name} accepted ${p.brand} ${p.name}`, link: '#/dashboard/transfers' });
}
router.post('/:id/accept', oid(), async (req, res) => { const t = await Transfer.findById(req.params.id); if (!t) throw E.notFound('Transfer not found'); await accept(req, t); await audit(req, 'transfer.accept', 'Transfer', t._id); res.json({ ok: true, productId: String(t.product) }); });
router.post('/accept-token', validate(z.object({ token: z.string().min(10) })), async (req, res) => { const t = await Transfer.findOne({ tokenHash: sha(req.body.token) }); if (!t) throw E.notFound('Invitation not found'); await accept(req, t); await audit(req, 'transfer.accept', 'Transfer', t._id); res.json({ ok: true, productId: String(t.product) }); });
router.post('/:id/decline', oid(), async (req, res) => { const t = await Transfer.findOneAndUpdate({ _id: req.params.id, status: 'pending', $or: [{ to: req.user._id }, { toEmail: req.user.email }] }, { status: 'declined' }); if (!t) throw E.notFound('Pending transfer not found'); res.json({ ok: true }); });
router.post('/:id/cancel', oid(), async (req, res) => { const t = await Transfer.findOneAndUpdate({ _id: req.params.id, status: 'pending', from: req.user._id }, { status: 'cancelled' }); if (!t) throw E.notFound('Pending transfer not found'); res.json({ ok: true }); });
module.exports = router;
