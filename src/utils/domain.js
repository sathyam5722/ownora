// Deterministic, explainable domain logic (no AI guesses): warranty, buyback quotes, repair-vs-replace, ownership cost.
const { addMonths, daysBetween } = require('./helpers');

function warrantyState(product, now = new Date()) {
  const ends = [];
  if (product.warranty?.endDate) ends.push({ kind: 'manufacturer', end: new Date(product.warranty.endDate), label: product.warranty.provider || 'Manufacturer warranty' });
  for (const e of product.extended || []) if (e.endDate) ends.push({ kind: 'extended', end: new Date(e.endDate), label: e.name || 'Extended protection' });
  if (!ends.length) return { status: 'unknown', daysLeft: null, endDate: null, coverages: [] };
  const best = ends.reduce((a, b) => (b.end > a.end ? b : a));
  const daysLeft = daysBetween(now, best.end);
  const status = daysLeft < 0 ? 'expired' : daysLeft <= 30 ? 'expiring' : 'active';
  return { status, daysLeft, endDate: best.end, activeCoverage: best.kind, coverages: ends.map((e) => ({ ...e, active: e.end >= now })) };
}
function warrantyCalc({ purchaseDate, months, extendedMonths = 0 }) {
  const start = new Date(purchaseDate); if (isNaN(start)) throw new Error('Invalid purchase date');
  const end = addMonths(start, months), ext = extendedMonths ? addMonths(end, extendedMonths) : null;
  const final = ext || end, left = daysBetween(new Date(), final);
  return { startDate: start, manufacturerEnd: end, extendedEnd: ext, daysLeft: left, status: left < 0 ? 'expired' : left <= 30 ? 'expiring' : 'active',
    reminders: [30, 7, 1].map((d) => ({ daysBefore: d, on: new Date(final.getTime() - d * 86400000) })).filter((r) => r.on > new Date()) };
}
const DEFAULT_BUYBACK = {
  // Annual depreciation model by category group: value = mrp * max(floor, start - perYear*age)
  groups: {
    smartphones: { start: 0.62, perYear: 0.14, floor: 0.1 }, tablets: { start: 0.6, perYear: 0.13, floor: 0.1 }, laptops: { start: 0.65, perYear: 0.12, floor: 0.1 },
    smartwatches: { start: 0.5, perYear: 0.14, floor: 0.08 }, cameras: { start: 0.65, perYear: 0.09, floor: 0.12 }, 'gaming-consoles': { start: 0.72, perYear: 0.09, floor: 0.2 },
    monitors: { start: 0.55, perYear: 0.1, floor: 0.08 }, tvs: { start: 0.5, perYear: 0.1, floor: 0.08 }, default: { start: 0.45, perYear: 0.1, floor: 0.06 },
  },
  multipliers: {
    screen: { flawless: 1, 'minor-scratches': 0.92, cracked: 0.62 },
    body: { flawless: 1, 'minor-dents': 0.93, 'major-dents': 0.78 },
    functional: { 'fully-working': 1, 'minor-issues': 0.8, 'not-working': 0.3 },
    accessories: { 'box-and-charger': 1.03, 'charger-only': 1, none: 0.94 },
    warranty: { 'in-warranty': 1.05, 'out-of-warranty': 1 },
  },
  spread: 0.06,
  pickupFee: 0,
};
function buybackQuote({ mrp, launchYear, category, answers = {} }, cfg = DEFAULT_BUYBACK, now = new Date()) {
  const g = cfg.groups[category] || cfg.groups.default;
  const age = Math.max(0, (launchYear ? now.getFullYear() - launchYear : 2) + 0);
  const base = mrp * Math.max(g.floor, g.start - g.perYear * age);
  let value = base; const steps = [{ label: `Base value (age ${age}y)`, value: Math.round(base) }];
  for (const [k, table] of Object.entries(cfg.multipliers)) {
    const v = answers[k]; if (v == null) continue;
    const m = table[v]; if (m == null) { const e = new Error(`Unknown answer "${v}" for "${k}"`); e.status = 400; throw e; }
    value *= m; steps.push({ label: `${k}: ${v}`, factor: m, value: Math.round(value) });
  }
  const r = (n) => Math.max(0, Math.round(n / 10) * 10);
  return { quote: r(value), low: r(value * (1 - cfg.spread)), high: r(value * (1 + cfg.spread)), steps, note: 'Instant estimate. Final price is confirmed after physical verification.' };
}
function repairVsReplace({ repairCost, replacementCost, ageYears, expectedLifeYears = 5, repairLifeYears = 2, resaleValue = 0 }) {
  const remaining = Math.max(0, expectedLifeYears - ageYears);
  const repairPerYear = repairCost / Math.max(0.5, Math.min(repairLifeYears, Math.max(remaining, 0.5)));
  const net = replacementCost - resaleValue;
  const replacePerYear = net / Math.max(1, expectedLifeYears);
  const ratio = repairCost / replacementCost;
  let verdict = 'repair';
  if (ratio > 0.6 || remaining <= 0.5 && ratio > 0.3 || repairPerYear > replacePerYear * 1.25) verdict = 'replace';
  else if (ratio > 0.4) verdict = 'borderline';
  return { verdict, repairCostRatio: +ratio.toFixed(2), repairCostPerYear: Math.round(repairPerYear), replaceCostPerYear: Math.round(replacePerYear), remainingLifeYears: +remaining.toFixed(1),
    assumptions: [`Expected useful life ${expectedLifeYears}y; item is ${ageYears}y old.`, `A repair is assumed to extend life by about ${repairLifeYears}y.`, resaleValue ? `Resale of old unit counted at ₹${resaleValue}.` : 'No resale value counted.', 'Rule of thumb: repairs above ~60% of replacement cost usually are not worthwhile.'] };
}
function ownershipCost({ purchasePrice = 0, service = 0, operating = 0, resale = 0, months = 12 }) {
  const total = purchasePrice + service + operating - resale;
  return { total, perMonth: Math.round(total / Math.max(1, months)), breakdown: { purchasePrice, service, operating, resale: -resale }, formula: 'purchase + service + operating − resale proceeds' };
}
function claimLetter({ name, product, brand, serial, purchaseDate, invoiceNo, issue, address }) {
  const d = purchaseDate ? new Date(purchaseDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }) : '[purchase date]';
  return `To,\nThe Customer Support Manager\n${brand || '[Brand]'}\n\nDate: ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' })}\n\nSubject: Warranty claim for ${product || '[product]'}${serial ? ` (Serial No. ${serial})` : ''}\n\nDear Sir/Madam,\n\nI purchased the above product on ${d}${invoiceNo ? ` under invoice number ${invoiceNo}` : ''} and it is within the warranty period. It has developed the following problem:\n\n${issue || '[describe the issue]'}\n\nI request you to repair or replace the product under the terms of the warranty at the earliest, and to share a service request number. I have attached a copy of the invoice and warranty card. Kindly arrange pickup or tell me the nearest authorised service centre.\n\nYours faithfully,\n${name || '[Your name]'}${address ? `\n${address}` : ''}\n`;
}
const GST_FREE_SHIPPING_ABOVE = 5000;
const shippingFor = (subtotal) => (subtotal >= GST_FREE_SHIPPING_ABOVE || subtotal === 0 ? 0 : 99);
module.exports = { warrantyState, warrantyCalc, DEFAULT_BUYBACK, buybackQuote, repairVsReplace, ownershipCost, claimLetter, shippingFor };
