const jwt = require('jsonwebtoken');
const prisma = require('../config/db');
const { HttpError, asyncHandler } = require('../utils/errors');
const auth = asyncHandler(async (req, _res, next) => {
  const token = req.headers.authorization?.startsWith('Bearer ') && req.headers.authorization.slice(7);
  if (!token) throw new HttpError(401, 'Authentication required');
  let claims;
  try { claims = jwt.verify(token, process.env.JWT_SECRET); } catch { throw new HttpError(401, 'Invalid or expired token'); }
  const user = await prisma.user.findFirst({ where: { id: claims.sub, active: true, deletedAt: null }, include: { officer: true } });
  if (!user) throw new HttpError(401, 'Account unavailable');
  req.user = user; next();
});
const allow = (...roles) => (req, _res, next) => req.user && roles.includes(req.user.role) ? next() : next(new HttpError(403, 'Insufficient permissions'));
module.exports = { auth, allow };
