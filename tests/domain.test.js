const test = require('node:test');
const assert = require('node:assert/strict');
const d = require('../src/utils/domain');
const h = require('../src/utils/helpers');

test('warranty state: active / expiring / expired / unknown', () => {
  const now = new Date('2026-01-01');
  assert.equal(d.warrantyState({ warranty: { endDate: new Date('2026-06-01') } }, now).status, 'active');
  assert.equal(d.warrantyState({ warranty: { endDate: new Date('2026-01-20') } }, now).status, 'expiring');
  assert.equal(d.warrantyState({ warranty: { endDate: new Date('2025-12-01') } }, now).status, 'expired');
  assert.equal(d.warrantyState({}, now).status, 'unknown');
});
test('extended warranty extends cover', () => {
  const now = new Date('2026-01-01');
  const w = d.warrantyState({ warranty: { endDate: new Date('2025-12-01') }, extended: [{ name: 'EW', endDate: new Date('2026-12-01') }] }, now);
  assert.equal(w.status, 'active'); assert.equal(w.activeCoverage, 'extended');
});
test('addMonths clamps to month end', () => { assert.equal(h.addMonths(new Date('2025-01-31T00:00:00'), 1).getMonth(), 1); });
test('buyback quote is monotonic in condition', () => {
  const base = { mrp: 80000, launchYear: new Date().getFullYear() - 2, category: 'smartphones' };
  const good = d.buybackQuote({ ...base, answers: { screen: 'flawless', functional: 'fully-working' } }).quote;
  const cracked = d.buybackQuote({ ...base, answers: { screen: 'cracked', functional: 'fully-working' } }).quote;
  const dead = d.buybackQuote({ ...base, answers: { screen: 'flawless', functional: 'not-working' } }).quote;
  assert.ok(good > cracked && cracked > 0 && good > dead);
});
test('buyback rejects unknown answers', () => { assert.throws(() => d.buybackQuote({ mrp: 1000, launchYear: 2024, category: 'x', answers: { screen: 'shiny' } }), /Unknown answer/); });
test('repair vs replace verdicts', () => {
  assert.equal(d.repairVsReplace({ repairCost: 2000, replacementCost: 30000, ageYears: 1 }).verdict, 'repair');
  assert.equal(d.repairVsReplace({ repairCost: 20000, replacementCost: 25000, ageYears: 4 }).verdict, 'replace');
});
test('ownership cost', () => { assert.equal(d.ownershipCost({ purchasePrice: 50000, service: 3000, operating: 2000, resale: 15000, months: 20 }).total, 40000); });
test('csv round trip with quotes and commas', () => {
  const rows = [{ a: 'x,y', b: 'he said "hi"', c: 'line' }];
  const parsed = h.parseCsv(h.toCsv(rows, ['a', 'b', 'c']));
  assert.deepEqual(parsed, rows);
});
test('publicId is opaque and well-formed', () => { const ids = new Set(Array.from({ length: 500 }, () => h.publicId())); assert.equal(ids.size, 500); for (const i of ids) assert.match(i, /^OW[A-Z2-9]{10}$/); });
test('shipping rule', () => { assert.equal(d.shippingFor(4999), 99); assert.equal(d.shippingFor(5000), 0); });
