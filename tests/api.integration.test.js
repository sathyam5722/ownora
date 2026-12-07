// End-to-end API tests against a REAL MongoDB. Skipped unless MONGO_URI_TEST is set, e.g.:
//   docker compose up -d mongo && MONGO_URI_TEST=mongodb://127.0.0.1:27017/ownora_test npm run test:integration
// The target database is DROPPED at the start, so never point this at real data.
const test = require('node:test');
const assert = require('node:assert/strict');
const URI = process.env.MONGO_URI_TEST;
if (!URI) { test('integration tests skipped (set MONGO_URI_TEST)', { skip: true }, () => {}); return; }
process.env.NODE_ENV = 'test'; process.env.MONGO_URI = URI; process.env.ADMIN_EMAIL = 'admin@test.in'; process.env.ADMIN_PASSWORD = 'AdminPass123';
const { connect, mongoose } = require('../src/db');
const { createApp } = require('../src/app');
let server, base; const rnd = Math.random().toString(36).slice(2, 7);
const call = async (path, { method = 'GET', body, token, form } = {}) => {
  const headers = {}; if (token) headers.authorization = `Bearer ${token}`; if (body) headers['content-type'] = 'application/json';
  const r = await fetch(base + '/api/v1' + path, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
};
const addr = { name: 'Asha Rao', phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', pincode: '560001' };
const future = () => new Date(Date.now() + 2 * 864e5).toISOString();
const ctx = {};

test.before(async () => {
  await connect(); await mongoose.connection.dropDatabase();
  const { ensureAdmin } = require('../src/seed/bootstrap'); await ensureAdmin();
  await require('../src/seed/seed-run')();
  await new Promise((r) => { server = createApp().listen(0, r); }); base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server?.close(); await mongoose.disconnect(); });

test('catalogue is seeded and searchable', async () => {
  const b = await call('/brands'); assert.ok(b.body.items.length >= 50);
  const c = await call('/catalog?q=iphone 16&limit=5'); assert.ok(c.body.total >= 4); ctx.iphone = c.body.items[0];
  const d = await call(`/catalog/${ctx.iphone.slug}`); assert.equal(d.status, 200); assert.ok(d.body.categoryInfo);
});
test('register, login, refresh rotation, logout', async () => {
  const email = `a${rnd}@t.in`; let r = await call('/auth/register', { method: 'POST', body: { name: 'Asha Rao', email, password: 'Passw0rd1' } }); assert.equal(r.status, 201); ctx.a = r.body;
  assert.equal((await call('/auth/register', { method: 'POST', body: { name: 'Asha Rao', email, password: 'Passw0rd1' } })).status, 409);
  assert.equal((await call('/auth/login', { method: 'POST', body: { email, password: 'wrong-pass1' } })).status, 401);
  r = await call('/auth/refresh', { method: 'POST', body: { refreshToken: ctx.a.refreshToken } }); assert.equal(r.status, 200);
  assert.equal((await call('/auth/refresh', { method: 'POST', body: { refreshToken: ctx.a.refreshToken } })).status, 401, 'old refresh token must be dead after rotation');
  ctx.a.token = r.body.token; ctx.a.refreshToken = r.body.refreshToken; assert.equal((await call('/auth/me', { token: ctx.a.token })).status, 200);
  const b = await call('/auth/register', { method: 'POST', body: { name: 'Bala K', email: `b${rnd}@t.in`, password: 'Passw0rd1' } }); ctx.b = b.body;
});
test('register a product (catalog-linked), warranty computed, QR issued', async () => {
  const r = await call('/products', { method: 'POST', token: ctx.a.token, body: { catalogId: ctx.iphone.id, brand: ctx.iphone.brandName, name: ctx.iphone.name, purchaseDate: new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), purchasePrice: 79900, serialNumber: 'SN123' } });
  assert.equal(r.status, 201); assert.equal(r.body.warrantyState.status, 'active'); ctx.p = r.body;
  const q = await fetch(`${base}/api/v1/products/${ctx.p.id}/qr.svg`, { headers: { authorization: `Bearer ${ctx.a.token}` } }); assert.match(q.headers.get('content-type'), /svg/);
  const bad = await call('/products', { method: 'POST', token: ctx.a.token, body: { brand: 'X', name: 'Y', purchaseDate: '2999-01-01' } }); assert.equal(bad.status, 400);
});
test('PATCH keeps category (no zod default leakage)', async () => { const r = await call(`/products/${ctx.p.id}`, { method: 'PATCH', token: ctx.a.token, body: { nickname: 'Daily' } }); assert.equal(r.body.category, 'smartphones'); assert.equal(r.body.nickname, 'Daily'); });
test('IDOR: another user cannot read, edit or download', async () => {
  assert.equal((await call(`/products/${ctx.p.id}`, { token: ctx.b.token })).status, 404);
  assert.equal((await call(`/products/${ctx.p.id}`, { method: 'PATCH', token: ctx.b.token, body: { name: 'Hacked' } })).status, 404);
  assert.equal((await call(`/products/${ctx.p.id}`)).status, 401);
});
test('vault: upload validation, owner download, cross-user denial', async () => {
  const pdf = new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }); const fd = new FormData(); fd.append('kind', 'invoice'); fd.append('file', pdf, 'inv.pdf');
  const up = await call(`/products/${ctx.p.id}/documents`, { method: 'POST', token: ctx.a.token, form: fd }); assert.equal(up.status, 201); assert.equal(up.body.storageKey, undefined); ctx.doc = up.body;
  const fake = new FormData(); fake.append('file', new Blob(['not a pdf'], { type: 'application/pdf' }), 'x.pdf'); assert.equal((await call(`/products/${ctx.p.id}/documents`, { method: 'POST', token: ctx.a.token, form: fake })).status, 400);
  const exe = new FormData(); exe.append('file', new Blob(['MZ'], { type: 'application/x-msdownload' }), 'x.exe'); assert.equal((await call(`/products/${ctx.p.id}/documents`, { method: 'POST', token: ctx.a.token, form: exe })).status, 400);
  assert.equal((await call(`/products/documents/${ctx.doc.id}/download`, { token: ctx.a.token })).status, 200);
  assert.equal((await call(`/products/documents/${ctx.doc.id}/download`, { token: ctx.b.token })).status, 404);
});
test('service history, expenses and totals', async () => {
  const s = await call(`/products/${ctx.p.id}/service-events`, { method: 'POST', token: ctx.a.token, body: { title: 'Battery replaced', kind: 'battery', items: [{ description: 'Battery', type: 'parts', cost: 3000 }, { description: 'Labour', type: 'labour', cost: 500 }] } }); assert.equal(s.status, 201); assert.equal(s.body.total, 3500);
  await call(`/products/${ctx.p.id}/expenses`, { method: 'POST', token: ctx.a.token, body: { type: 'accessory', amount: 1200 } });
  const d = await call(`/products/${ctx.p.id}`, { token: ctx.a.token }); assert.equal(d.body.totals.ownershipCost, 79900 + 3500 + 1200);
});
test('public passport is minimal and never leaks private data', async () => {
  const r = await call(`/public/passport/${ctx.p.publicId}`); assert.equal(r.status, 200); const t = JSON.stringify(r.body);
  for (const secret of ['SN123', 'Asha', 'inv.pdf', ctx.a.user.email]) assert.ok(!t.includes(secret), `leaked ${secret}`);
  assert.equal(r.body.state, 'active'); assert.equal((await call('/public/passport/OWZZZZZZZZZZ')).status, 404);
  const m = await call(`/public/passport/${ctx.p.publicId}/message`, { method: 'POST', body: { message: 'Found it at the cafe' } }); assert.equal(m.status, 201);
  assert.ok((await call('/notifications', { token: ctx.a.token })).body.items.some((n) => n.type === 'finder'));
});
test('tag replace revokes the old passport', async () => {
  const old = ctx.p.publicId; const r = await call(`/products/${ctx.p.id}/tag/replace`, { method: 'POST', token: ctx.a.token }); assert.notEqual(r.body.publicId, old); ctx.p.publicId = r.body.publicId;
  assert.equal((await call(`/public/passport/${old}`)).body.state, 'revoked');
});
test('claims and protection plans', async () => {
  const c = await call('/claims', { method: 'POST', token: ctx.a.token, body: { productId: ctx.p.id, issue: 'Screen flickers' } }); assert.equal(c.status, 201);
  assert.equal((await call('/claims', { method: 'POST', token: ctx.a.token, body: { productId: ctx.p.id, issue: 'Second claim' } })).status, 409);
  const plans = await call('/public/plans'); const pr = await call(`/products/${ctx.p.id}/protection`, { method: 'POST', token: ctx.a.token, body: { planId: plans.body.items[0].id } }); assert.equal(pr.status, 201); assert.equal(pr.body.extended.length, 1);
});
test('transfer: accept is atomic, single-winner, and private invoice stays private', async () => {
  const t = await call('/transfers', { method: 'POST', token: ctx.a.token, body: { productId: ctx.p.id, toEmail: ctx.b.user.email } }); assert.equal(t.status, 201);
  assert.equal((await call('/transfers', { method: 'POST', token: ctx.a.token, body: { productId: ctx.p.id, toEmail: ctx.b.user.email } })).status, 409);
  const pv = await call(`/transfers/preview/${t.body.inviteToken}`); assert.equal(pv.status, 200);
  const [x, y] = await Promise.all([call('/transfers/accept-token', { method: 'POST', token: ctx.b.token, body: { token: t.body.inviteToken } }), call('/transfers/accept-token', { method: 'POST', token: ctx.b.token, body: { token: t.body.inviteToken } })]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  assert.equal((await call(`/products/${ctx.p.id}`, { token: ctx.a.token })).status, 404, 'old owner loses access');
  const nb = await call(`/products/${ctx.p.id}`, { token: ctx.b.token }); assert.equal(nb.status, 200); assert.equal(nb.body.documents.filter((d) => d.kind === 'invoice').length, 0, 'invoice not shared');
});
test('wrong recipient cannot accept', async () => {
  const r = await call('/products', { method: 'POST', token: ctx.b.token, body: { brand: 'Sony', name: 'WH-1000XM5', category: 'headphones' } });
  const t = await call('/transfers', { method: 'POST', token: ctx.b.token, body: { productId: r.body.id, toEmail: 'someone.else@t.in' } });
  assert.equal((await call('/transfers/accept-token', { method: 'POST', token: ctx.a.token, body: { token: t.body.inviteToken } })).status, 403);
});
test('sell: quote is deterministic, request stored', async () => {
  const body = { catalogId: ctx.iphone.id, answers: { screen: 'flawless', body: 'flawless', functional: 'fully-working', accessories: 'box-and-charger', warranty: 'out-of-warranty' } };
  const q1 = await call('/sell/quote', { method: 'POST', body }), q2 = await call('/sell/quote', { method: 'POST', body }); assert.equal(q1.status, 200); assert.equal(q1.body.quote, q2.body.quote);
  assert.equal((await call('/sell/quote', { method: 'POST', body: { ...body, answers: { ...body.answers, screen: 'shiny' } } })).status, 400);
  const s = await call('/sell/requests', { method: 'POST', token: ctx.b.token, body: { ...body, address: addr, slot: future(), upi: 'asha@okbank' } }); assert.equal(s.status, 201); ctx.sell = s.body;
});
test('refurb order: stock decrements atomically and cannot oversell', async () => {
  const l = (await call('/refurb?limit=1')).body.items[0]; const stock = l.stock;
  const orders = await Promise.all(Array.from({ length: stock + 2 }, () => call('/orders', { method: 'POST', token: ctx.b.token, body: { items: [{ listingId: l.id, qty: 1 }], address: addr } })));
  assert.equal(orders.filter((o) => o.status === 201).length, stock); assert.equal((await call(`/refurb/${l.id}`)).body.stock, 0);
  const done = orders.find((o) => o.status === 201); const c = await call(`/orders/${done.body.id}/cancel`, { method: 'POST', token: ctx.b.token }); assert.equal(c.status, 200); assert.equal((await call(`/refurb/${l.id}`)).body.stock, 1);
});
test('service request + recycle pickup', async () => {
  const s = await call('/service-requests', { method: 'POST', token: ctx.b.token, body: { device: { brand: 'Dell', name: 'XPS 13' }, issueType: 'Battery', description: 'Battery drains very fast', mode: 'pickup', address: addr, slot: future() } }); assert.equal(s.status, 201); ctx.svc = s.body;
  assert.equal((await call('/service-requests', { method: 'POST', token: ctx.b.token, body: { device: { brand: 'Dell', name: 'XPS' }, issueType: 'x', description: 'short', mode: 'pickup', slot: future() } })).status, 400);
  const r = await call('/recycle', { method: 'POST', token: ctx.b.token, body: { items: [{ category: 'laptops', qty: 2 }], address: addr, slot: future() } }); assert.equal(r.status, 201); assert.equal(r.body.estimatedKg, 4.4); ctx.rec = r.body;
});
test('admin: role gate, queue updates notify users, recycling awards credits', async () => {
  assert.equal((await call('/admin/stats', { token: ctx.b.token })).status, 403);
  const adm = await call('/auth/login', { method: 'POST', body: { email: 'admin@test.in', password: 'AdminPass123' } }); ctx.adm = adm.body.token; assert.equal((await call('/admin/stats', { token: ctx.adm })).status, 200);
  assert.equal((await call(`/admin/service-requests/${ctx.svc.id}`, { method: 'PATCH', token: ctx.adm, body: { status: 'awaiting-approval' } })).status, 400, 'needs estimate');
  assert.equal((await call(`/admin/service-requests/${ctx.svc.id}`, { method: 'PATCH', token: ctx.adm, body: { status: 'awaiting-approval', estimate: 4500, note: 'Battery swap' } })).status, 200);
  assert.equal((await call(`/service-requests/${ctx.svc.id}/approve-estimate`, { method: 'POST', token: ctx.b.token, body: { approve: true } })).body.status, 'in-repair');
  await call(`/admin/recycle/${ctx.rec.id}`, { method: 'PATCH', token: ctx.adm, body: { status: 'processed', actualKg: 4 } }); assert.equal((await call('/auth/me', { token: ctx.b.token })).body.user.ecoCredits, 40);
  const sp = await call(`/admin/sell-requests/${ctx.sell.id}`, { method: 'PATCH', token: ctx.adm, body: { status: 'paid' } }); assert.equal(sp.status, 400, 'must verify before paying');
});
test('admin catalogue CRUD, CSV import, and buyback rule edits take effect', async () => {
  const brand = (await call('/admin/brands?q=Sony', { token: ctx.adm })).body.items[0];
  const n = await call('/admin/catalog', { method: 'POST', token: ctx.adm, body: { brand: brand.id, category: 'headphones', name: 'Test Phones X', mrp: 9999, launchYear: 2025, specs: { ANC: 'Yes' } } }); assert.equal(n.status, 201); assert.equal(n.body.slug, 'sony-test-phones-x');
  assert.equal((await call(`/catalog/${n.body.slug}`)).status, 200);
  assert.equal((await call(`/admin/catalog/${n.body.id}`, { method: 'PATCH', token: ctx.adm, body: { active: false } })).status, 200); assert.equal((await call(`/catalog/${n.body.slug}`)).status, 404);
  const csv = 'brand,category,name,mrp,launchYear\nZebraTech,routers,ZR-1,2999,2025\nSony,nope,Bad,1,2020'; const im = await call('/admin/catalog-import', { method: 'POST', token: ctx.adm, body: { csv } }); assert.equal(im.body.created, 1); assert.equal(im.body.errors.length, 1);
  const before = (await call('/sell/quote', { method: 'POST', body: { catalogId: ctx.iphone.id, answers: { screen: 'flawless', body: 'flawless', functional: 'fully-working', accessories: 'none', warranty: 'out-of-warranty' } } })).body.quote;
  const cur = (await call('/admin/settings/buyback', { token: ctx.adm })).body.value; cur.multipliers.screen.flawless = 0.5; await call('/admin/settings/buyback', { method: 'PUT', token: ctx.adm, body: { value: cur } });
  const after = (await call('/sell/quote', { method: 'POST', body: { catalogId: ctx.iphone.id, answers: { screen: 'flawless', body: 'flawless', functional: 'fully-working', accessories: 'none', warranty: 'out-of-warranty' } } })).body.quote; assert.ok(after < before);
});
test('business: tenant isolation, CSV import, handover, custody', async () => {
  const biz = await call('/auth/register', { method: 'POST', body: { name: 'Retail Owner', email: `r${rnd}@t.in`, password: 'Passw0rd1', accountType: 'business', orgName: 'Test Mobiles' } }); const tk = biz.body.token; const org = (await call('/business', { token: tk })).body.items[0];
  const imp = await call(`/business/${org.id}/assets/import`, { method: 'POST', token: tk, body: { csv: 'brand,name,serialNumber,warrantyMonths,purchaseDate\nDell,Latitude 5450,S1,36,2025-01-01\n,missing brand,S2,12,2025-01-01' } }); assert.equal(imp.body.created, 1); assert.equal(imp.body.errors.length, 1);
  assert.equal((await call(`/business/${org.id}/assets`, { token: ctx.a.token })).status, 404, 'other tenants cannot see assets');
  const h = await call(`/business/${org.id}/handover`, { method: 'POST', token: tk, body: { brand: 'Samsung', name: 'Galaxy S25', customerEmail: ctx.b.user.email, warrantyMonths: 12 } }); assert.equal(h.status, 201);
  const as = (await call(`/business/${org.id}/assets`, { token: tk })).body.items[0]; const asg = await call(`/business/${org.id}/assets/${as.id}/assign`, { method: 'POST', token: tk, body: { email: ctx.b.user.email } }); assert.equal(asg.status, 200);
  assert.equal((await call(`/business/${org.id}/assets/export`, { token: ctx.a.token })).status, 404);
});
test('account deletion removes access and personal data', async () => {
  const u = await call('/auth/register', { method: 'POST', body: { name: 'Temp User', email: `d${rnd}@t.in`, password: 'Passw0rd1' } });
  assert.equal((await call('/auth/me', { method: 'DELETE', token: u.body.token, body: { password: 'wrongpass1' } })).status, 400);
  assert.equal((await call('/auth/me', { method: 'DELETE', token: u.body.token, body: { password: 'Passw0rd1' } })).status, 200);
  assert.equal((await call('/auth/me', { token: u.body.token })).status, 401);
});
test('warranty reminder job is idempotent', async () => {
  const { runReminders } = require('../src/jobs/reminders'); const { Product } = require('../src/models');
  await Product.updateOne({ _id: ctx.p.id }, { 'warranty.endDate': new Date(Date.now() + 5 * 864e5), extended: [] });
  const a = await runReminders(), b = await runReminders(); assert.ok(a.reminders >= 1); assert.equal(b.reminders, 0);
});
