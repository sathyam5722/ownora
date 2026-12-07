const { Notification, AuditLog } = require('../models');
async function notify(userId, { type, title, body, link, dedupeKey }) {
  if (dedupeKey && (await Notification.exists({ user: userId, dedupeKey }))) return null;
  return Notification.create({ user: userId, type, title, body, link, dedupeKey });
}
async function audit(req, action, entityType, entityId, meta) {
  try {
    await AuditLog.create({ actor: req?.user?._id, actorEmail: req?.user?.email, action, entityType, entityId: entityId ? String(entityId) : undefined, meta, ip: req?.ip, requestId: req?.id });
  } catch (e) { console.error('audit failed', e.message); }
}
const push = (doc, status, note, by) => { doc.timeline.push({ status, note, by, at: new Date() }); };
module.exports = { notify, audit, push };
