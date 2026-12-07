// Warranty claims + service/repair requests (Servify / OneDios style)
const router = require('express').Router();
const { z } = require('zod');
const { Claim, ServiceRequest, ServiceCenter, Category } = require('../models');
const { auth } = require('../middleware/auth');
const { validate, oid } = require('../middleware/common');
const { loadProduct } = require('../utils/access');
const { E } = require('../utils/errors');
const { ticket } = require('../utils/helpers');
const { warrantyState } = require('../utils/domain');
const { notify, audit, push } = require('../utils/services');
router.use(['/claims', '/service-requests'], auth);
const id24 = z.string().regex(/^[a-f0-9]{24}$/);
const address = z.object({ name: z.string().trim().min(2).max(80), phone: z.string().trim().regex(/^[+\d][\d\s-]{7,15}$/, 'Enter a valid phone number'), line1: z.string().trim().min(3).max(200), line2: z.string().max(200).optional(), city: z.string().trim().min(2).max(60), state: z.string().max(60).optional(), pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits') });
const futureSlot = z.coerce.date().refine((d) => d > new Date(), 'Pick a future date and time').refine((d) => d < new Date(Date.now() + 60 * 864e5), 'Pick a date within 60 days');
const fmt = (x) => { const o = x.toObject ? x.toObject() : x; o.id = String(o._id); delete o._id; delete o.__v; return o; };

// ---- Warranty claims ----
router.post('/claims', validate(z.object({ productId: id24, issue: z.string().trim().min(5).max(300), details: z.string().max(1500).optional(), coverage: z.enum(['manufacturer', 'extended']).default('manufacturer') })), async (req, res) => {
  const p = await loadProduct(req.user, req.body.productId, { write: true }); const w = warrantyState(p);
  if (w.status === 'unknown') throw E.bad('Add warranty details to this product before filing a claim');
  if (w.status === 'expired') throw E.bad('This product is out of warranty. You can still book a paid repair.');
  const open = await Claim.exists({ product: p._id, status: { $in: ['submitted', 'under-review'] } }); if (open) throw E.conflict('There is already an open claim for this product');
  const c = await Claim.create({ ...req.body, user: req.user._id, product: p._id, ticketNo: ticket('CLM'), timeline: [{ status: 'submitted', note: 'Claim received', by: 'You' }] });
  await notify(req.user._id, { type: 'claim', title: `Claim ${c.ticketNo} submitted`, body: `${p.brand} ${p.name}`, link: '#/dashboard/care' }); await audit(req, 'claim.create', 'Claim', c._id);
  res.status(201).json(fmt(c));
});
router.get('/claims', async (req, res) => { const items = await Claim.find({ user: req.user._id }).sort('-createdAt').populate('product', 'brand name model').lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })) }); });
router.post('/claims/:id/cancel', oid(), async (req, res) => {
  const c = await Claim.findOne({ _id: req.params.id, user: req.user._id }); if (!c) throw E.notFound('Claim not found'); if (!['submitted', 'under-review'].includes(c.status)) throw E.bad('This claim can no longer be cancelled');
  c.status = 'cancelled'; push(c, 'cancelled', 'Cancelled by you', 'You'); await c.save(); res.json(fmt(c));
});

// ---- Service / repair requests ----
router.get('/service/issue-types', (_req, res) => res.json({ items: ['Screen / display', 'Battery', 'Charging / power', 'Water damage', 'Not turning on', 'Software / OS', 'Speaker / mic / audio', 'Camera', 'Overheating / noise', 'Cooling / gas (AC, fridge)', 'Motor / drum (washing machine)', 'Other'] }));
router.post('/service-requests', validate(z.object({ productId: id24.optional(), device: z.object({ brand: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(120), category: z.string().max(40).optional(), serialNumber: z.string().max(60).optional() }).optional(),
  issueType: z.string().trim().min(2).max(60), description: z.string().trim().min(10, 'Please describe the problem (at least 10 characters)').max(1500), mode: z.enum(['pickup', 'walk-in', 'onsite']).default('pickup'), centerId: id24.optional(), address: address.optional(), slot: futureSlot })), async (req, res) => {
  const b = req.body; let device = b.device, p, inWarranty;
  if (b.productId) { p = await loadProduct(req.user, b.productId, { write: true }); device = { brand: p.brand, name: p.name, category: p.category, serialNumber: p.serialNumber }; inWarranty = ['active', 'expiring'].includes(warrantyState(p).status); }
  if (!device) throw E.bad('Choose a registered product or enter the device details');
  if (b.mode !== 'walk-in' && !b.address) throw E.bad('An address is required for pickup and on-site service');
  if (b.mode === 'walk-in' && !b.centerId) throw E.bad('Choose a service centre for walk-in service');
  let center; if (b.centerId) { center = await ServiceCenter.findOne({ _id: b.centerId, active: true }); if (!center) throw E.notFound('Service centre not found'); }
  const r = await ServiceRequest.create({ ticketNo: ticket('SRV'), user: req.user._id, product: p?._id, device, issueType: b.issueType, description: b.description, mode: b.mode, center: center?._id, address: b.address, slot: b.slot, inWarranty,
    timeline: [{ status: 'requested', note: inWarranty ? 'Under warranty - repair may be free of charge for covered faults' : 'Request received', by: 'You' }] });
  await notify(req.user._id, { type: 'service', title: `Service request ${r.ticketNo} received`, body: `${device.brand} ${device.name}`, link: '#/dashboard/care' }); await audit(req, 'service-request.create', 'ServiceRequest', r._id);
  res.status(201).json(fmt(r));
});
router.get('/service-requests', async (req, res) => { const items = await ServiceRequest.find({ user: req.user._id }).sort('-createdAt').populate('center', 'name city').lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })) }); });
router.get('/service-requests/:id', oid(), async (req, res) => { const r = await ServiceRequest.findOne({ _id: req.params.id, user: req.user._id }).populate('center').lean(); if (!r) throw E.notFound('Request not found'); res.json({ ...r, id: String(r._id) }); });
router.post('/service-requests/:id/cancel', oid(), async (req, res) => {
  const r = await ServiceRequest.findOne({ _id: req.params.id, user: req.user._id }); if (!r) throw E.notFound('Request not found'); if (!['requested', 'scheduled'].includes(r.status)) throw E.bad('Work has already started, so this request cannot be cancelled online');
  r.status = 'cancelled'; push(r, 'cancelled', 'Cancelled by you', 'You'); await r.save(); res.json(fmt(r));
});
router.post('/service-requests/:id/approve-estimate', oid(), validate(z.object({ approve: z.boolean() })), async (req, res) => {
  const r = await ServiceRequest.findOne({ _id: req.params.id, user: req.user._id }); if (!r) throw E.notFound('Request not found'); if (r.status !== 'awaiting-approval') throw E.bad('No estimate is waiting for your approval');
  r.status = req.body.approve ? 'in-repair' : 'cancelled'; push(r, r.status, req.body.approve ? `You approved the estimate of ₹${r.estimate}` : 'You declined the estimate', 'You'); await r.save(); res.json(fmt(r));
});
module.exports = router;
