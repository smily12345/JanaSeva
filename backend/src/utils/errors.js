class HttpError extends Error { constructor(status, message, errorCode) { super(message); this.status = status; if (errorCode) this.errorCode = errorCode; } }
const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
module.exports = { HttpError, asyncHandler };
