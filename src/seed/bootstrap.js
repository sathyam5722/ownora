const bcrypt = require('bcryptjs');
const cfg = require('../config');
const { User } = require('../models');
// Ensures there is always one admin account (created from ADMIN_EMAIL / ADMIN_PASSWORD).
async function ensureAdmin() {
  const ex = await User.findOne({ email: cfg.adminEmail });
  if (ex) { if (ex.role !== 'admin') { ex.role = 'admin'; await ex.save(); } return ex; }
  const u = await User.create({ name: 'OWNORA Admin', email: cfg.adminEmail, role: 'admin', passwordHash: await bcrypt.hash(cfg.adminPassword, 11) });
  console.log(`Created admin account ${cfg.adminEmail}`); return u;
}
module.exports = { ensureAdmin };
