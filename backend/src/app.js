const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const authRoutes = require('./routes/auth');
const grievanceRoutes = require('./routes/grievances');
const adminRoutes = require('./routes/admin');
const transcriptionRoutes = require('./routes/transcription');
const { HttpError } = require('./utils/errors');
const app = express();
const origins = (process.env.CORS_ORIGINS || 'http://localhost:3000,http://localhost:5173').split(',').map(v => v.trim());
app.disable('x-powered-by'); app.use(helmet());
app.use(cors({ origin(origin, cb) { if (!origin || origins.includes(origin)) cb(null, true); else cb(new Error('Origin not allowed by CORS')); }, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false }));
app.get('/health', (_req,res) => res.json({ success: true, data: { status: 'ok' } }));
app.use('/api/auth', authRoutes); app.use('/api/grievances', grievanceRoutes); app.use('/api/transcription', transcriptionRoutes); app.use('/api', adminRoutes);
app.use((_req,_res,next) => next(new HttpError(404, 'Route not found')));
app.use((err,_req,res,_next) => {
 const status=err.status||(err.name==='ZodError'||err.name==='MulterError'?400:err.code==='P2002'?409:err.code?.startsWith('P')?400:500);
 // Never serialize raw errors: ORM validation errors can contain submitted values.
 if(status>=500)console.error('Request failed',{status,errorName:typeof err.name==='string'?err.name:'Error',errorCode:typeof err.code==='string'?err.code:undefined});
 res.status(status).json({success:false,error:{message:status===500?'Internal server error':err.message,...(err.errorCode?{code:err.errorCode}:{}),...(err.name==='ZodError'?{details:err.issues.map(i=>({path:i.path.join('.'),message:i.message}))}:{})}});
});
module.exports = app;
