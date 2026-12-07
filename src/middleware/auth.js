const jwt = require('jsonwebtoken');
const cfg = require('../config');
const { User, Session } = require('../models');
const { E } = require('../utils/errors');

async function resolve(req) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!t) return null;
  let p;
  try { p = jwt.verify(t, cfg.jwtSecret); } catch { throw E.unauth('Session expired. Please sign in again.'); }
  const s = await Session.exists({ _id: p.sid, user: p.uid });
  if (!s) throw E.unauth('Session revoked. Please sign in again.');
  const user = await User.findById(p.uid);
  if (!user || user.status !== 'active') throw E.unauth('Account not available');
  req.sessionId = p.sid;
  return user;
}
const auth = async (req, _res, next) => { req.user = await resolve(req); if (!req.user) throw E.unauth(); next(); };
const optionalAuth = async (req, _res, next) => { try { req.user = await resolve(req); } catch { req.user = null; } next(); };
const requireRole = (...roles) => (req, _res, next) => { if (!req.user || !roles.includes(req.user.role)) throw E.forbid(); next(); };
const signAccess = (user, sid) => jwt.sign({ uid: String(user._id), sid: String(sid), role: user.role }, cfg.jwtSecret, { expiresIn: cfg.accessTtl });
module.exports = { auth, optionalAuth, requireRole, signAccess };
