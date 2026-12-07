// Programmatic seed entry (used by tests): keeps the connection open.
const run = require('./seed');
module.exports = () => run({ keepOpen: true });
