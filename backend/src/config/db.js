const { PrismaClient } = require('@prisma/client');
// Keep Prisma engine errors out of stdout/stderr; application errors are
// reported by the sanitized Express error handler without request values.
const prisma = new PrismaClient();
module.exports = prisma;
