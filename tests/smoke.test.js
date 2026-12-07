// Offline HTTP smoke tests (no database): static assets, public tools, validation, auth guards, security headers.
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.NODE_ENV = 'test';
const { createApp } = require('../src/app');
let server, base;
test.before(async () => { await new Promise((r) => { server = createApp().listen(0, r); }); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => server.close());
const j = (p, o) => fetch(base + p, { headers: { 'content-type': 'application/json' }, ...o });

test('serves SPA shell with CSP and security headers', async () => {
  const r = await fetch(base + '/'); assert.equal(r.status, 200); const t = await r.text(); assert.match(t, /OWNORA/);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/); assert.equal(r.headers.get('x-powered-by'), null);
});
test('static assets exist', async () => { for (const p of ['/js/app.js', '/css/styles.css', '/manifest.webmanifest', '/sw.js', '/icons/icon.svg', '/icons/icon-192.png']) assert.equal((await fetch(base + p)).status, 200, p); });
test('unknown API route -> JSON 404', async () => { const r = await j('/api/v1/nope'); assert.equal(r.status, 404); assert.equal((await r.json()).error.code, 'not_found'); });
test('protected routes require auth', async () => { for (const p of ['/api/v1/products', '/api/v1/dashboard', '/api/v1/admin/stats', '/api/v1/orders', '/api/v1/business']) assert.equal((await j(p)).status, 401, p); });
test('bad token rejected', async () => { assert.equal((await j('/api/v1/products', { headers: { authorization: 'Bearer abc' } })).status, 401); });
test('registration validation', async () => {
  const r = await j('/api/v1/auth/register', { method: 'POST', body: JSON.stringify({ name: 'A', email: 'nope', password: '123' }) }); assert.equal(r.status, 400);
  const b = await r.json(); assert.equal(b.error.code, 'validation_error'); assert.ok(b.error.details.length >= 3);
});
test('malformed JSON -> 400', async () => { assert.equal((await j('/api/v1/auth/login', { method: 'POST', body: '{bad' })).status, 400); });
test('warranty tool', async () => {
  const r = await j('/api/v1/tools/warranty', { method: 'POST', body: JSON.stringify({ purchaseDate: '2025-01-10', months: 12 }) }); assert.equal(r.status, 200); const b = await r.json(); assert.ok(['active', 'expiring', 'expired'].includes(b.status));
});
test('repair-vs-replace tool + validation', async () => {
  const ok = await j('/api/v1/tools/repair-vs-replace', { method: 'POST', body: JSON.stringify({ repairCost: 5000, replacementCost: 20000, ageYears: 2 }) }); assert.equal(ok.status, 200); assert.equal((await ok.json()).verdict, 'repair');
  assert.equal((await j('/api/v1/tools/repair-vs-replace', { method: 'POST', body: JSON.stringify({ repairCost: -1 }) })).status, 400);
});
test('claim letter tool', async () => { const r = await j('/api/v1/tools/claim-letter', { method: 'POST', body: JSON.stringify({ name: 'Asha', brand: 'Samsung', product: 'Galaxy S25', issue: 'Screen flicker' }) }); assert.match((await r.json()).letter, /Galaxy S25/); });
test('public QR svg', async () => { const r = await fetch(base + '/api/v1/public/qr?text=hello'); assert.match(r.headers.get('content-type'), /svg/); });
test('passport id validation rejects junk before DB', async () => { assert.equal((await j('/api/v1/public/passport/%3Cscript%3E')).status, 404); });
