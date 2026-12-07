// Sell old device (Cashify style) · Refurbished store · Orders · E-waste recycling (EcoXchange style)
const router = require('express').Router();
const { z } = require('zod');
const { CatalogProduct, Category, SellRequest, RefurbListing, Order, RecyclePickup, Setting, User } = require('../models');
const { auth } = require('../middleware/auth');
const { validate, oid } = require('../middleware/common');
const { E } = require('../utils/errors');
const { ticket, escapeRegex } = require('../utils/helpers');
const { buybackQuote, DEFAULT_BUYBACK, shippingFor } = require('../utils/domain');
const { notify, audit, push } = require('../utils/services');
const id24 = z.string().regex(/^[a-f0-9]{24}$/);
const address = z.object({ name: z.string().trim().min(2).max(80), phone: z.string().trim().regex(/^[+\d][\d\s-]{7,15}$/, 'Enter a valid phone number'), line1: z.string().trim().min(3).max(200), line2: z.string().max(200).optional(), city: z.string().trim().min(2).max(60), state: z.string().max(60).optional(), pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits') });
const futureSlot = z.coerce.date().refine((d) => d > new Date(), 'Pick a future date and time').refine((d) => d < new Date(Date.now() + 60 * 864e5), 'Pick a date within 60 days');
const fmt = (x) => { const o = x.toObject ? x.toObject() : x; o.id = String(o._id); delete o._id; delete o.__v; return o; };
const getBuyback = async () => (await Setting.findOne({ key: 'buyback' }).lean())?.value || DEFAULT_BUYBACK;

// ===== SELL / BUYBACK =====
router.get('/sell/questions', async (_req, res) => {
  const cfg = await getBuyback();
  res.json({ questions: [
    { key: 'screen', label: 'Screen condition', options: Object.keys(cfg.multipliers.screen) }, { key: 'body', label: 'Body / frame condition', options: Object.keys(cfg.multipliers.body) },
    { key: 'functional', label: 'Does everything work?', options: Object.keys(cfg.multipliers.functional) }, { key: 'accessories', label: 'Accessories available', options: Object.keys(cfg.multipliers.accessories) }, { key: 'warranty', label: 'Warranty status', options: Object.keys(cfg.multipliers.warranty) }] });
});
const quoteBody = z.object({ catalogId: id24, answers: z.record(z.string(), z.string()) });
router.post('/sell/quote', validate(quoteBody), async (req, res) => {
  const c = await CatalogProduct.findOne({ _id: req.body.catalogId, active: true, buyback: true }); if (!c) throw E.notFound('This device is not eligible for instant buyback');
  const need = ['screen', 'body', 'functional', 'accessories', 'warranty']; const miss = need.filter((k) => !req.body.answers[k]); if (miss.length) throw E.bad(`Please answer: ${miss.join(', ')}`);
  try { res.json({ device: { brand: c.brandName, name: c.name, category: c.category, mrp: c.mrp, year: c.launchYear }, ...buybackQuote({ mrp: c.mrp, launchYear: c.launchYear, category: c.category, answers: req.body.answers }, await getBuyback()) }); }
  catch (e) { if (e.status === 400) throw E.bad(e.message); throw e; }
});
router.post('/sell/requests', auth, validate(quoteBody.extend({ address, slot: futureSlot, upi: z.string().trim().regex(/^[\w.\-]{2,}@[\w]{2,}$/, 'Enter a valid UPI ID (e.g. name@bank)') })), async (req, res) => {
  const b = req.body; const c = await CatalogProduct.findOne({ _id: b.catalogId, active: true, buyback: true }); if (!c) throw E.notFound('This device is not eligible for instant buyback');
  let q; try { q = buybackQuote({ mrp: c.mrp, launchYear: c.launchYear, category: c.category, answers: b.answers }, await getBuyback()); } catch (e) { if (e.status === 400) throw E.bad(e.message); throw e; }
  const r = await SellRequest.create({ ticketNo: ticket('SELL'), user: req.user._id, catalog: c._id, device: { brand: c.brandName, name: c.name, category: c.category, year: c.launchYear }, answers: b.answers, quote: q.quote, quoteLow: q.low, quoteHigh: q.high, address: b.address, slot: b.slot, payout: { method: 'upi', upi: b.upi }, timeline: [{ status: 'requested', note: `Quote ₹${q.quote} locked for 7 days`, by: 'You' }] });
  await notify(req.user._id, { type: 'sell', title: `Sell request ${r.ticketNo} placed`, body: `${c.brandName} ${c.name} - ₹${q.quote}`, link: '#/dashboard/care' }); await audit(req, 'sell.create', 'SellRequest', r._id);
  res.status(201).json(fmt(r));
});
router.get('/sell/requests', auth, async (req, res) => { const items = await SellRequest.find({ user: req.user._id }).sort('-createdAt').lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })) }); });
router.post('/sell/requests/:id/cancel', auth, oid(), async (req, res) => {
  const r = await SellRequest.findOne({ _id: req.params.id, user: req.user._id }); if (!r) throw E.notFound('Request not found'); if (!['requested', 'pickup-scheduled'].includes(r.status)) throw E.bad('This request can no longer be cancelled');
  r.status = 'cancelled'; push(r, 'cancelled', 'Cancelled by you', 'You'); await r.save(); res.json(fmt(r));
});

// ===== REFURBISHED STORE =====
router.get('/refurb', async (req, res) => {
  const { q, brand, category, grade, min, max, sort = 'new' } = req.query; const page = Math.max(1, +req.query.page || 1), limit = Math.min(48, +req.query.limit || 24);
  const f = { active: true }; if (brand) f.brand = { $in: String(brand).split(',') }; if (category) f.category = { $in: String(category).split(',') }; if (grade) f.grade = { $in: String(grade).split(',') };
  if (min || max) f.price = { ...(min && { $gte: +min }), ...(max && { $lte: +max }) };
  if (q) f.title = new RegExp(escapeRegex(String(q).slice(0, 60)).split(/\s+/).join('.*'), 'i');
  const s = { 'price-asc': { price: 1 }, 'price-desc': { price: -1 }, new: { createdAt: -1 } }[sort] || { createdAt: -1 };
  const [items, total, brands] = await Promise.all([RefurbListing.find(f).sort(s).skip((page - 1) * limit).limit(limit).lean(), RefurbListing.countDocuments(f), RefurbListing.distinct('brand', { active: true })]);
  res.json({ items: items.map((x) => ({ ...x, id: String(x._id), discount: x.mrp ? Math.round((1 - x.price / x.mrp) * 100) : 0 })), total, page, pages: Math.ceil(total / limit), brands: brands.sort() });
});
router.get('/refurb/:id', oid(), async (req, res) => { const x = await RefurbListing.findOne({ _id: req.params.id, active: true }).populate('catalog', 'slug specs launchYear').lean(); if (!x) throw E.notFound('Listing not found'); res.json({ ...x, id: String(x._id), discount: x.mrp ? Math.round((1 - x.price / x.mrp) * 100) : 0 }); });
router.post('/orders', auth, validate(z.object({ items: z.array(z.object({ listingId: id24, qty: z.coerce.number().int().min(1).max(5) })).min(1).max(10), address, paymentMethod: z.enum(['cod', 'upi-on-delivery']).default('cod') })), async (req, res) => {
  const lines = []; let subtotal = 0; const reserved = [];
  try {
    for (const it of req.body.items) {
      // atomic stock decrement: prevents overselling under concurrent orders
      const l = await RefurbListing.findOneAndUpdate({ _id: it.listingId, active: true, stock: { $gte: it.qty } }, { $inc: { stock: -it.qty } }, { new: true });
      if (!l) throw E.conflict('One of the items is out of stock or no longer available. Please refresh your cart.');
      reserved.push({ id: l._id, qty: it.qty }); subtotal += l.price * it.qty; lines.push({ listing: l._id, title: l.title, sku: l.sku, price: l.price, qty: it.qty, warrantyMonths: l.warrantyMonths });
    }
    const shipping = shippingFor(subtotal);
    const o = await Order.create({ orderNo: ticket('ORD'), user: req.user._id, items: lines, subtotal, shipping, total: subtotal + shipping, address: req.body.address, paymentMethod: req.body.paymentMethod, timeline: [{ status: 'placed', note: 'Order placed', by: 'You' }] });
    await notify(req.user._id, { type: 'order', title: `Order ${o.orderNo} placed`, body: `₹${o.total.toLocaleString('en-IN')} - pay on delivery`, link: '#/dashboard/orders' }); await audit(req, 'order.create', 'Order', o._id);
    res.status(201).json(fmt(o));
  } catch (e) { for (const r of reserved) await RefurbListing.updateOne({ _id: r.id }, { $inc: { stock: r.qty } }); throw e; }
});
router.get('/orders', auth, async (req, res) => { const items = await Order.find({ user: req.user._id }).sort('-createdAt').lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })) }); });
router.post('/orders/:id/cancel', auth, oid(), async (req, res) => {
  const o = await Order.findOneAndUpdate({ _id: req.params.id, user: req.user._id, status: { $in: ['placed', 'confirmed'] } }, { status: 'cancelled', $push: { timeline: { status: 'cancelled', note: 'Cancelled by you', by: 'You', at: new Date() } } }, { new: true });
  if (!o) throw E.bad('This order can no longer be cancelled'); for (const i of o.items) await RefurbListing.updateOne({ _id: i.listing }, { $inc: { stock: i.qty } }); res.json(fmt(o));
});

// ===== E-WASTE RECYCLING =====
const RECYCLE = { creditsPerKg: 10, kgByCategory: { smartphones: 0.2, tablets: 0.5, laptops: 2.2, desktops: 7, monitors: 4, tvs: 9, 'air-conditioners': 35, refrigerators: 45, 'washing-machines': 40, 'microwave-ovens': 12, printers: 6, routers: 0.4, 'power-banks': 0.3, earbuds: 0.05, headphones: 0.3, smartwatches: 0.1, speakers: 1.5, cameras: 0.8, default: 1.5 } };
router.get('/recycle/info', async (_req, res) => { const s = (await Setting.findOne({ key: 'recycle' }).lean())?.value || RECYCLE; res.json({ ...s, categories: Object.keys(s.kgByCategory).filter((k) => k !== 'default') }); });
router.post('/recycle', auth, validate(z.object({ items: z.array(z.object({ category: z.string().trim().min(2).max(40), brand: z.string().max(60).optional(), description: z.string().max(200).optional(), qty: z.coerce.number().int().min(1).max(50), condition: z.enum(['working', 'faulty', 'dead']).default('faulty') })).min(1).max(15), address, slot: futureSlot })), async (req, res) => {
  const cfg = (await Setting.findOne({ key: 'recycle' }).lean())?.value || RECYCLE;
  const kg = req.body.items.reduce((s, i) => s + (cfg.kgByCategory[i.category] ?? cfg.kgByCategory.default) * i.qty, 0);
  const r = await RecyclePickup.create({ ticketNo: ticket('ECO'), user: req.user._id, items: req.body.items, address: req.body.address, slot: req.body.slot, estimatedKg: +kg.toFixed(1), timeline: [{ status: 'requested', note: 'Pickup requested', by: 'You' }] });
  await notify(req.user._id, { type: 'recycle', title: `Recycling pickup ${r.ticketNo} requested`, body: `About ${r.estimatedKg} kg of e-waste`, link: '#/dashboard/care' }); res.status(201).json(fmt(r));
});
router.get('/recycle', auth, async (req, res) => { const items = await RecyclePickup.find({ user: req.user._id }).sort('-createdAt').lean(); res.json({ items: items.map((x) => ({ ...x, id: String(x._id) })), ecoCredits: req.user.ecoCredits }); });
router.post('/recycle/:id/cancel', auth, oid(), async (req, res) => {
  const r = await RecyclePickup.findOne({ _id: req.params.id, user: req.user._id }); if (!r) throw E.notFound('Pickup not found'); if (!['requested', 'scheduled'].includes(r.status)) throw E.bad('This pickup can no longer be cancelled');
  r.status = 'cancelled'; push(r, 'cancelled', 'Cancelled by you', 'You'); await r.save(); res.json(fmt(r));
});
module.exports = router;
module.exports.RECYCLE = RECYCLE;
