class HttpError extends Error {
  constructor(status, message, code, details) { super(message); this.status = status; this.code = code || ({400:'bad_request',401:'unauthorized',403:'forbidden',404:'not_found',409:'conflict',410:'gone',429:'rate_limited'}[status] || 'error'); this.details = details; }
}
const E = {
  bad: (m = 'Bad request', d) => new HttpError(400, m, 'bad_request', d),
  unauth: (m = 'Authentication required') => new HttpError(401, m),
  forbid: (m = 'You do not have permission to do that') => new HttpError(403, m),
  notFound: (m = 'Not found') => new HttpError(404, m),
  conflict: (m = 'Conflict') => new HttpError(409, m),
  gone: (m = 'No longer available') => new HttpError(410, m),
};
module.exports = { HttpError, E };
