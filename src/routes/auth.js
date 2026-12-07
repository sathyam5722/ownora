const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const cfg = require('../config');
const { User, Session, Product, Document, Notification, Organization } = require('../models');
const { auth, signAccess } = require('../middleware/auth');
const { validate } = require('../middleware/common');
const { E } = require('../utils/errors');
const { sha, token } = require('../utils/helpers');
const { audit, notify } = require('../utils/services');
const fs = require('fs');
const path = require('path');

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: cfg.isProd ? 30 : 500, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'rate_limited', message: 'Too many attempts. Try again later.' } } });
const pwd = z.string().min(8, 'Use at least 8 characters').max(100).refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Use letters and numbers');
const phone = z.string().trim().regex(/^[+\d][\d\s-]{7,15}$/, 'Enter a valid phone number').optional().or(z.literal('').transform(() => undefined));

async function startSession(req, user) {
  const refresh = token(48);
  const s = await Session.create({ user: user._id, tokenHash: sha(refresh), userAgent: (req.headers['user-agent'] || '').slice(0, 200), expiresAt: new Date(Date.now() + cfg.refreshDays * 864e5) });
  return { token: signAccess(user, s._id), refreshToken: refresh, user: publicUser(user) };
}
const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email, phone: u.phone, role: u.role, plan: u.plan, city: u.city, ecoCredits: u.ecoCredits, addresses: u.addresses, prefs: u.prefs, createdAt: u.createdAt });

router.post('/register', limiter, validate(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().toLowerCase().email(), password: pwd, phone, city: z.string().trim().max(60).optional(), accountType: z.enum(['user', 'business']).default('user'), orgName: z.string().trim().max(120).optional() })), async (req, res) => {
  const { name, email, password, phone: ph, city, accountType, orgName } = req.body;
  if (await User.exists({ email })) throw E.conflict('An account with this email already exists');
  const user = await User.create({ name, email, phone: ph, city, passwordHash: await bcrypt.hash(password, 11), role: accountType === 'business' ? 'business' : 'user' });
  if (accountType === 'business') {
    await Organization.create({ name: orgName || `${name}'s business`, owner: user._id, city, members: [{ user: user._id, role: 'owner' }] });
  }
  await notify(user._id, { type: 'welcome', title: 'Welcome to OWNORA', body: 'Register your first product to start tracking warranty and service history.', link: '#/dashboard/products/new' });
  res.status(201).json(await startSession(req, user));
});
router.post('/login', limiter, validate(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) })), async (req, res) => {
  const user = await User.findOne({ email: req.body.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) throw E.unauth('Incorrect email or password');
  if (user.status !== 'active') throw E.forbid('This account is not active');
  user.lastLoginAt = new Date(); await user.save();
  req.user = user; await audit(req, 'auth.login', 'User', user._id);
  res.json(await startSession(req, user));
});
router.post('/refresh', validate(z.object({ refreshToken: z.string().min(10) })), async (req, res) => {
  const s = await Session.findOne({ tokenHash: sha(req.body.refreshToken) });
  if (!s || s.expiresAt < new Date()) throw E.unauth('Session expired. Please sign in again.');
  const user = await User.findById(s.user);
  if (!user || user.status !== 'active') throw E.unauth('Account not available');
  const refresh = token(48); s.tokenHash = sha(refresh); s.expiresAt = new Date(Date.now() + cfg.refreshDays * 864e5); await s.save(); // rotation
  res.json({ token: signAccess(user, s._id), refreshToken: refresh, user: publicUser(user) });
});
router.post('/logout', auth, async (req, res) => { await Session.deleteOne({ _id: req.sessionId }); res.json({ ok: true }); });
router.get('/me', auth, async (req, res) => {
  const org = await Organization.findOne({ 'members.user': req.user._id }).lean();
  res.json({ user: publicUser(req.user), organization: org ? { id: String(org._id), name: org.name, type: org.type, plan: org.plan, role: org.members.find((m) => String(m.user) === String(req.user._id))?.role } : null });
});
router.patch('/me', auth, validate(z.object({ name: z.string().trim().min(2).max(80).optional(), phone, city: z.string().trim().max(60).optional(), prefs: z.object({ reminders: z.boolean().optional(), marketing: z.boolean().optional() }).optional(),
  addresses: z.array(z.object({ name: z.string().max(80), phone: z.string().max(20), line1: z.string().max(200), line2: z.string().max(200).optional(), city: z.string().max(60), state: z.string().max(60).optional(), pincode: z.string().regex(/^\d{6}$/, 'Pincode must be 6 digits') })).max(5).optional() })), async (req, res) => {
  Object.assign(req.user, req.body); if (req.body.prefs) req.user.set('prefs', { ...(req.user.get('prefs') || {}), ...req.body.prefs });
  await req.user.save(); res.json({ user: publicUser(req.user) });
});
router.post('/change-password', auth, limiter, validate(z.object({ currentPassword: z.string(), newPassword: pwd })), async (req, res) => {
  const u = await User.findById(req.user._id).select('+passwordHash');
  if (!(await bcrypt.compare(req.body.currentPassword, u.passwordHash))) throw E.bad('Current password is incorrect');
  u.passwordHash = await bcrypt.hash(req.body.newPassword, 11); await u.save();
  await Session.deleteMany({ user: u._id, _id: { $ne: req.sessionId } });
  res.json({ ok: true, message: 'Password changed. Other devices were signed out.' });
});
router.post('/forgot-password', limiter, validate(z.object({ email: z.string().trim().toLowerCase().email() })), async (req, res) => {
  const u = await User.findOne({ email: req.body.email });
  const out = { ok: true, message: 'If that email is registered, a reset link has been sent.' };
  if (u) {
    const t = token(32); u.resetTokenHash = sha(t); u.resetExpires = new Date(Date.now() + 3600e3); await u.save();
    // No SMTP configured by default: log link server-side. In non-production the token is also returned so the flow can be tested.
    console.log(`[password-reset] ${u.email}: ${cfg.publicUrl}/#/reset?token=${t}`);
    if (!cfg.isProd) out.devToken = t;
  }
  res.json(out);
});
router.post('/reset-password', limiter, validate(z.object({ token: z.string().min(10), password: pwd })), async (req, res) => {
  const u = await User.findOne({ resetTokenHash: sha(req.body.token), resetExpires: { $gt: new Date() } }).select('+resetTokenHash +resetExpires +passwordHash');
  if (!u) throw E.bad('This reset link is invalid or has expired');
  u.passwordHash = await bcrypt.hash(req.body.password, 11); u.resetTokenHash = undefined; u.resetExpires = undefined; await u.save();
  await Session.deleteMany({ user: u._id });
  res.json({ ok: true });
});
// Account deletion (required by Play Store / DPDP): removes personal data, files and sessions.
router.delete('/me', auth, limiter, validate(z.object({ password: z.string() })), async (req, res) => {
  const u = await User.findById(req.user._id).select('+passwordHash');
  if (!(await bcrypt.compare(req.body.password, u.passwordHash))) throw E.bad('Password is incorrect');
  if (u.role === 'admin') throw E.forbid('Admin accounts cannot be self-deleted');
  const docs = await Document.find({ owner: u._id }).lean();
  for (const d of docs) fs.promises.unlink(path.join(__dirname, '../../uploads', d.storageKey)).catch(() => {});
  await Document.deleteMany({ owner: u._id });
  await Product.updateMany({ owner: u._id }, { $set: { status: 'retired', serialNumber: null, imei: null, notes: null, nickname: null } });
  await Notification.deleteMany({ user: u._id }); await Session.deleteMany({ user: u._id });
  await audit(req, 'auth.delete-account', 'User', u._id);
  u.status = 'deleted'; u.name = 'Deleted user'; u.email = `deleted-${u._id}@deleted.invalid`; u.phone = undefined; u.addresses = []; await u.save();
  res.json({ ok: true });
});
router.get('/sessions', auth, async (req, res) => { const s = await Session.find({ user: req.user._id }).sort('-createdAt').lean(); res.json({ items: s.map((x) => ({ id: String(x._id), userAgent: x.userAgent, createdAt: x.createdAt, current: String(x._id) === String(req.sessionId) })) }); });
router.delete('/sessions/:id', auth, async (req, res) => { await Session.deleteOne({ _id: req.params.id, user: req.user._id }); res.json({ ok: true }); });
module.exports = router;
