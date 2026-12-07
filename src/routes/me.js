// Dashboard summary, notifications, smart tools
const router = require('express').Router();
const { z } = require('zod');
const { Product, Notification, ServiceRequest, Claim, SellRequest, Order, RecyclePickup, Transfer, ServiceRecord, Expense, Category } = require('../models');
const { auth } = require('../middleware/auth');
const { validate, oid } = require('../middleware/common');
const { warrantyState, warrantyCalc, repairVsReplace, ownershipCost, claimLetter } = require('../utils/domain');

// ---- Smart tools: public, deterministic, with assumptions shown ----
router.post('/tools/warranty', validate(z.object({ purchaseDate: z.coerce.date(), months: z.coerce.number().int().min(0).max(120), extendedMonths: z.coerce.number().int().min(0).max(120).default(0) })), (req, res) => res.json(warrantyCalc(req.body)));
router.post('/tools/repair-vs-replace', validate(z.object({ repairCost: z.coerce.number().min(0), replacementCost: z.coerce.number().min(1), ageYears: z.coerce.number().min(0).max(40), expectedLifeYears: z.coerce.number().min(1).max(40).default(5), repairLifeYears: z.coerce.number().min(0.5).max(20).default(2), resaleValue: z.coerce.number().min(0).default(0) })), (req, res) => res.json(repairVsReplace(req.body)));
router.post('/tools/ownership-cost', validate(z.object({ purchasePrice: z.coerce.number().min(0), service: z.coerce.number().min(0).default(0), operating: z.coerce.number().min(0).default(0), resale: z.coerce.number().min(0).default(0), months: z.coerce.number().min(1).max(600).default(12) })), (req, res) => res.json(ownershipCost(req.body)));
router.post('/tools/claim-letter', validate(z.object({ name: z.string().max(80).optional(), product: z.string().max(120).optional(), brand: z.string().max(60).optional(), serial: z.string().max(60).optional(), purchaseDate: z.string().optional(), invoiceNo: z.string().max(60).optional(), issue: z.string().max(1000).optional(), address: z.string().max(300).optional() })), (req, res) => res.json({ letter: claimLetter(req.body) }));
router.get('/tools/repair-checklist/:category', async (req, res) => {
  const c = await Category.findOne({ slug: req.params.category }).lean();
  res.json({ category: c?.name || req.params.category, items: c?.checklist?.length ? c.checklist : ['Note the exact symptom and when it started', 'Take clear photos or a short video of the fault', 'Keep the invoice and warranty card handy', 'Back up your data (phones, laptops, tablets)', 'Remove accessories, SIM and memory cards', 'Note the serial number / IMEI', 'Ask for an itemised written estimate before approving work'] });
});

router.use(['/dashboard', '/notifications', '/export'], auth);
router.get('/dashboard', async (req, res) => {
  const uid = req.user._id; const now = new Date(); const soon = new Date(Date.now() + 60 * 864e5);
  const products = await Product.find({ $or: [{ owner: uid }, { custodian: uid }], status: { $ne: 'retired' } }).lean();
  const ids = products.map((p) => p._id);
  const [openService, openClaims, orders, pendingTransfers, unread, svc, exp, sells] = await Promise.all([
    ServiceRequest.countDocuments({ user: uid, status: { $nin: ['delivered', 'cancelled'] } }), Claim.countDocuments({ user: uid, status: { $in: ['submitted', 'under-review'] } }), Order.countDocuments({ user: uid, status: { $in: ['placed', 'confirmed', 'shipped'] } }),
    Transfer.countDocuments({ status: 'pending', expiresAt: { $gt: now }, $or: [{ to: uid }, { toEmail: req.user.email }] }), Notification.countDocuments({ user: uid, read: false }),
    ServiceRecord.aggregate([{ $match: { product: { $in: ids } } }, { $group: { _id: null, t: { $sum: '$total' } } }]), Expense.aggregate([{ $match: { product: { $in: ids } } }, { $group: { _id: null, t: { $sum: '$amount' } } }]), SellRequest.countDocuments({ user: uid, status: { $nin: ['paid', 'rejected', 'cancelled'] } })]);
  const states = products.map((p) => ({ p, w: warrantyState(p) }));
  const expiring = states.filter((s) => s.w.status === 'expiring' || (s.w.status === 'active' && s.w.endDate <= soon)).sort((a, b) => a.w.endDate - b.w.endDate).slice(0, 6).map((s) => ({ id: String(s.p._id), name: `${s.p.brand} ${s.p.name}`, daysLeft: s.w.daysLeft, endDate: s.w.endDate }));
  const byCat = {}; products.forEach((p) => { byCat[p.category] = (byCat[p.category] || 0) + 1; });
  res.json({ counts: { products: products.length, activeWarranty: states.filter((s) => ['active', 'expiring'].includes(s.w.status)).length, expiring: states.filter((s) => s.w.status === 'expiring').length, expired: states.filter((s) => s.w.status === 'expired').length, openService, openClaims, orders, pendingTransfers, unread, openSell: sells },
    money: { purchaseValue: products.reduce((s, p) => s + (p.purchasePrice || 0), 0), service: svc[0]?.t || 0, expenses: exp[0]?.t || 0 }, expiring, byCategory: byCat, ecoCredits: req.user.ecoCredits });
});
router.get('/notifications', async (req, res) => { const items = await Notification.find({ user: req.user._id }).sort('-createdAt').limit(60).lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })), unread: items.filter((i) => !i.read).length }); });
router.post('/notifications/read-all', async (req, res) => { await Notification.updateMany({ user: req.user._id, read: false }, { read: true }); res.json({ ok: true }); });
router.post('/notifications/:id/read', oid(), async (req, res) => { await Notification.updateOne({ _id: req.params.id, user: req.user._id }, { read: true }); res.json({ ok: true }); });
router.delete('/notifications/:id', oid(), async (req, res) => { await Notification.deleteOne({ _id: req.params.id, user: req.user._id }); res.json({ ok: true }); });
router.get('/export', async (req, res) => { // data portability (DPDP): everything we hold about the account, as JSON
  const uid = req.user._id; const products = await Product.find({ owner: uid }).lean(); const ids = products.map((p) => p._id);
  const [service, expenses, claims, requests, orders] = await Promise.all([ServiceRecord.find({ product: { $in: ids } }).lean(), Expense.find({ product: { $in: ids } }).lean(), Claim.find({ user: uid }).lean(), ServiceRequest.find({ user: uid }).lean(), Order.find({ user: uid }).lean()]);
  res.setHeader('Content-Disposition', 'attachment; filename="ownora-export.json"'); res.json({ exportedAt: new Date(), user: { name: req.user.name, email: req.user.email, phone: req.user.phone }, products, service, expenses, claims, requests, orders });
});
module.exports = router;
