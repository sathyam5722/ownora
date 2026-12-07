const crypto = require('crypto');
const { ZodError } = require('zod');
const { HttpError } = require('../utils/errors');
const cfg = require('../config');

const requestId = (req, res, next) => { req.id = crypto.randomUUID(); res.setHeader('X-Request-Id', req.id); next(); };
// validate(schema, 'body'|'query') -> replaces with parsed data
const validate = (schema, where = 'body') => (req, _res, next) => {
  const r = schema.safeParse(req[where]);
  if (!r.success) throw new HttpError(400, 'Validation failed', 'validation_error', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  if (where === 'body') req.body = r.data; else req.valid = r.data;
  next();
};
const notFound = (req, _res, next) => next(new HttpError(404, `Route not found: ${req.method} ${req.path}`));
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, _next) => {
  let status = err.status || 500, code = err.code || 'server_error', message = err.message, details = err.details;
  if (err instanceof ZodError) { status = 400; code = 'validation_error'; message = 'Validation failed'; details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })); }
  else if (err.name === 'ValidationError') { status = 400; code = 'validation_error'; details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })); message = 'Validation failed'; }
  else if (err.name === 'CastError') { status = 400; code = 'bad_id'; message = 'Invalid identifier'; }
  else if (err.code === 11000) { status = 409; code = 'duplicate'; message = 'A record with the same unique value already exists'; }
  else if (err.name === 'MulterError') { status = 400; code = 'upload_error'; message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 8 MB)' : err.message; }
  else if (err.type === 'entity.parse.failed') { status = 400; code = 'bad_json'; message = 'Malformed JSON body'; }
  if (status >= 500) { console.error(`[${req.id}]`, err); message = cfg.isProd ? 'Something went wrong on our side' : message; }
  res.status(status).json({ error: { code, message, details, requestId: req.id } });
};
// Mongoose ObjectId param guard
const oid = (name = 'id') => (req, _res, next) => { if (!/^[a-f0-9]{24}$/i.test(req.params[name] || '')) throw new HttpError(400, 'Invalid identifier', 'bad_id'); next(); };
module.exports = { requestId, validate, notFound, errorHandler, oid };
