// Offline sanity check: loads every module, builds the app and lists API routes. No database needed.
process.env.NODE_ENV = 'test';
const { createApp } = require('../src/app');
const app = createApp();
const routes = [];
const walk = (stack, prefix = '') => stack.forEach((l) => {
  if (l.route) Object.keys(l.route.methods).forEach((m) => routes.push(`${m.toUpperCase().padEnd(6)} ${prefix}${l.route.path}`));
  else if (l.name === 'router' && l.handle.stack) walk(l.handle.stack, prefix + (l.matchers?.[0]?.path || l.path || ''));
});
walk(app.router.stack);
console.log(`${routes.length} routes registered`);
if (process.argv.includes('--list')) console.log(routes.join('\n'));
const M = require('../src/models'); console.log(`${Object.keys(M).length - 1} models loaded`);
const D = require('../src/seed/catalog-data');
const n = Object.values(D.products).reduce((a, b) => a + Object.values(b).reduce((x, y) => x + y.length, 0), 0);
console.log(`${D.brands.length} brands, ${D.categories.length} categories, ${n} catalogue products in seed`);
process.exit(0);
