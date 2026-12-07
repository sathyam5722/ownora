const { Organization, Product } = require('../models');
const { E } = require('./errors');
const ORG_ROLES = { owner: 3, manager: 2, staff: 1 };
async function orgRole(user, orgId) {
  if (!orgId) return null;
  const o = await Organization.findOne({ _id: orgId, 'members.user': user._id }).lean();
  return o ? o.members.find((m) => String(m.user) === String(user._id)).role : null;
}
// Returns product if user owns it, is its custodian, or is a member of the owning organisation. minOrgRole applies to org members.
async function loadProduct(user, id, { write = false, minOrgRole = 'staff' } = {}) {
  const p = await Product.findById(id);
  if (!p) throw E.notFound('Product not found');
  if (String(p.owner) === String(user._id)) return p;
  if (p.custodian && String(p.custodian) === String(user._id)) { if (write) throw E.forbid('Custodians have read-only access'); return p; }
  if (p.org) { const r = await orgRole(user, p.org); if (r && ORG_ROLES[r] >= ORG_ROLES[write ? minOrgRole : 'staff']) return p; }
  if (user.role === 'admin' && !write) return p;
  throw E.notFound('Product not found'); // avoid leaking existence (IDOR)
}
module.exports = { orgRole, loadProduct, ORG_ROLES };
