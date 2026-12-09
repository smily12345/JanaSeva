const app = require('./app');
const prisma = require('./config/db');
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be configured with at least 32 characters');
const port = Number(process.env.PORT || 4000);
const server = app.listen(port, () => console.log(`Janaseva API listening on ${port}`));
const shutdown = async () => { server.close(); await prisma.$disconnect(); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
