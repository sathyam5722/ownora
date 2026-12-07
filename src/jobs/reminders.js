// Scheduled jobs: warranty reminders (30/7/1 days, de-duplicated), transfer expiry. Safe to run repeatedly (idempotent).
const { Product, Transfer } = require('../models');
const { User } = require('../models');
const { notify } = require('../utils/services');
const { warrantyState } = require('../utils/domain');

async function runReminders(now = new Date()) {
  let sent = 0;
  const horizon = new Date(now.getTime() + 31 * 864e5);
  const products = await Product.find({ status: { $in: ['active', 'lost'] }, $or: [{ 'warranty.endDate': { $gte: now, $lte: horizon } }, { 'extended.endDate': { $gte: now, $lte: horizon } }] });
  for (const p of products) {
    const w = warrantyState(p, now); if (w.status === 'expired' || w.daysLeft == null) continue;
    const bucket = w.daysLeft <= 1 ? 1 : w.daysLeft <= 7 ? 7 : w.daysLeft <= 30 ? 30 : null; if (!bucket) continue;
    const u = await User.findById(p.owner).lean(); if (!u || u.status !== 'active' || u.prefs?.reminders === false) continue;
    const key = `warranty:${p._id}:${new Date(w.endDate).toISOString().slice(0, 10)}:${bucket}`;
    const n = await notify(p.owner, { type: 'warranty', dedupeKey: key, title: `Warranty ${w.daysLeft <= 1 ? 'ends tomorrow' : `ends in ${w.daysLeft} days`}`, body: `${p.brand} ${p.name} - raise any claim or service before it ends.`, link: `#/dashboard/products/${p._id}` });
    if (n) sent++;
  }
  const exp = await Transfer.updateMany({ status: 'pending', expiresAt: { $lt: now } }, { status: 'expired' });
  return { reminders: sent, expiredTransfers: exp.modifiedCount };
}
function start(everyMs = 6 * 3600e3) {
  const run = () => runReminders().then((r) => r.reminders && console.log('[jobs]', r)).catch((e) => console.error('[jobs] failed', e.message));
  setTimeout(run, 15000); return setInterval(run, everyMs).unref();
}
module.exports = { runReminders, start };
