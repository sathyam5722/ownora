const cfg = require('./config');
const { connect } = require('./db');
const { createApp } = require('./app');
const jobs = require('./jobs/reminders');
(async () => {
  await connect();
  const { ensureAdmin } = require('./seed/bootstrap');
  await ensureAdmin();
  const app = createApp();
  const server = app.listen(cfg.port, () => console.log(`OWNORA running on ${cfg.publicUrl.replace(/:\d+$/, '')}:${cfg.port}`));
  jobs.start();
  const stop = () => server.close(() => require('mongoose').disconnect().then(() => process.exit(0)));
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
})().catch((e) => { console.error('Failed to start:', e.message); process.exit(1); });
