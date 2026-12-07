const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const cfg = require('./config');
const { requestId, notFound, errorHandler } = require('./middleware/common');
const { optionalAuth } = require('./middleware/auth');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(requestId);
  app.use(helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { 'default-src': ["'self'"], 'script-src': ["'self'"], 'style-src': ["'self'", "'unsafe-inline'"], 'img-src': ["'self'", 'data:', 'blob:'], 'connect-src': ["'self'"], 'font-src': ["'self'", 'data:'], 'frame-ancestors': ["'none'"], 'object-src': ["'none'"], 'base-uri': ["'self'"], 'form-action': ["'self'"], 'worker-src': ["'self'"], 'manifest-src': ["'self'"] } },
    crossOriginEmbedderPolicy: false, referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));
  app.use((_req, res, next) => { res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()'); next(); });
  app.use(cors({ origin: cfg.isProd ? [cfg.publicUrl] : true, credentials: false })); // mobile apps use bearer tokens, not cookies
  app.use(compression());
  if (process.env.NODE_ENV !== 'test') app.use(morgan(cfg.isProd ? 'combined' : 'dev', { skip: (req) => !req.path.startsWith('/api') }));
  app.use(express.json({ limit: '3mb' }));
  app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: cfg.isProd ? 300 : 5000, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'rate_limited', message: 'Too many requests' } } }));

  app.get('/healthz', async (_req, res) => { const ready = require('mongoose').connection.readyState === 1; res.status(ready ? 200 : 503).json({ ok: ready, db: ready ? 'up' : 'down', uptime: Math.round(process.uptime()) }); });
  const api = express.Router();
  api.get('/', (_req, res) => res.json({ name: 'OWNORA API', version: 'v1', tagline: 'Own smarter. Spend better. Live simpler.' }));
  api.use('/auth', require('./routes/auth'));
  api.use('/public', require('./routes/public'));
  api.use('/', require('./routes/catalog'));
  api.use('/', require('./routes/commerce'));
  api.use('/products', require('./routes/products'));
  api.use('/transfers', require('./routes/transfers'));
  api.use('/', require('./routes/care'));
  api.use('/business', require('./routes/business'));
  api.use('/admin', require('./routes/admin'));
  api.use('/', require('./routes/me'));
  api.use(notFound);
  app.use('/api/v1', api);
  app.use('/api', (req, _res, next) => next(Object.assign(new Error('Use /api/v1'), { status: 404 })));

  const pub = path.join(__dirname, '../public');
  app.use(express.static(pub, { extensions: ['html'], maxAge: cfg.isProd ? '1h' : 0, setHeaders: (res, p) => { if (/sw\.js$|index\.html$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); } }));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(pub, 'index.html')));
  app.use(errorHandler);
  return app;
}
module.exports = { createApp };
