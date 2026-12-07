require('dotenv').config();
const isProd = process.env.NODE_ENV === 'production';
const cfg = {
  isProd,
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/ownora',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  publicUrl: (process.env.PUBLIC_URL || 'http://localhost:4000').replace(/\/$/, ''),
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@ownora.in').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'ChangeMe@12345',
  accessTtl: '30m',
  refreshDays: 30,
  maxUploadBytes: 8 * 1024 * 1024,
};
if (isProd && cfg.jwtSecret === 'dev-only-secret-change-me') {
  throw new Error('JWT_SECRET must be set in production');
}
module.exports = cfg;
