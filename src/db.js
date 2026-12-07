const mongoose = require('mongoose');
const cfg = require('./config');
mongoose.set('strictQuery', true);
async function connect(uri = cfg.mongoUri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  return mongoose.connection;
}
module.exports = { connect, mongoose };
