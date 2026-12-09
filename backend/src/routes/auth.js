const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const prisma = require('../config/db');
const { auth } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/errors');
const normalizeEmail = require('../utils/normalizeEmail');
const normalizedEmail = z.string().trim().email().max(254).transform(normalizeEmail);
const registerSchema = z.object({ email:normalizedEmail, password:z.string().min(10).max(72), fullName:z.string().trim().min(2).max(120), phone:z.string().max(32).optional() });
const safe = u => ({ id:u.id,email:u.email,fullName:u.fullName,phone:u.phone,role:u.role });
router.post('/register', asyncHandler(async (req,res) => {
  const data=registerSchema.parse(req.body); const {password,...profile}=data; const passwordHash=await bcrypt.hash(password,12);
  const user=await prisma.user.create({data:{...profile,passwordHash,role:'CITIZEN',active:true}});
  res.status(201).json({success:true,data:{user:safe(user)}});
}));
router.post('/login', asyncHandler(async(req,res)=>{
  const d=z.object({email:normalizedEmail,password:z.string().min(1)}).parse(req.body);
  const user=await prisma.user.findUnique({where:{email:d.email}});
  if(!user || !user.active || user.deletedAt || !(await bcrypt.compare(d.password,user.passwordHash))) throw new HttpError(401,'Email or password is incorrect');
  const token=jwt.sign({sub:user.id,role:user.role},process.env.JWT_SECRET,{expiresIn:process.env.JWT_EXPIRES_IN||'1d'});
  res.json({success:true,data:{token,user:safe(user)}});
}));
router.post('/logout', auth, (_req,res)=>res.json({success:true,data:{message:'Logged out. Discard the bearer token on the client.'}}));
router.get('/me',auth,asyncHandler(async(req,res)=>res.json({success:true,data:{user:safe(req.user)}})));
router.patch('/me',auth,asyncHandler(async(req,res)=>{
  const d=z.object({fullName:z.string().trim().min(2).max(120).optional(),phone:z.string().max(32).nullable().optional()}).strict().parse(req.body);
  const user=await prisma.user.update({where:{id:req.user.id},data:d});res.json({success:true,data:{user:safe(user)}});
}));
module.exports=router;
