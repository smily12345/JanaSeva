const router=require('express').Router();
const {z}=require('zod');
const crypto=require('crypto');
const fs=require('fs');
const path=require('path');
const multer=require('multer');
const prisma=require('../config/db');
const {auth,allow}=require('../middleware/auth');
const {asyncHandler,HttpError}=require('../utils/errors');
const {routeCategory,slaDueAt}=require('../services/routing');
const {classify,duplicateScore}=require('../services/ai');
const {persistClassification,serializeAnalysis}=require('../services/classificationPersistence');
// SQLite has no Prisma enum type support. Keep the same API value sets and
// validate them at the route boundary while persisting their string values.
const GrievanceStatus={SUBMITTED:'SUBMITTED',UNDER_REVIEW:'UNDER_REVIEW',ASSIGNED:'ASSIGNED',IN_PROGRESS:'IN_PROGRESS',RESOLVED:'RESOLVED',REJECTED:'REJECTED'};
const Priority={LOW:'LOW',MEDIUM:'MEDIUM',HIGH:'HIGH',CRITICAL:'CRITICAL'};
const uploadDir=path.resolve(process.cwd(),process.env.UPLOAD_DIR||'./uploads');
const mimeExt={'image/jpeg':'.jpg','image/png':'.png','application/pdf':'.pdf'};
const upload=multer({storage:multer.diskStorage({destination(_req,_file,cb){fs.mkdir(uploadDir,{recursive:true},err=>cb(err,uploadDir));},filename(_req,file,cb){cb(null,`${crypto.randomUUID()}${mimeExt[file.mimetype]||'.bin'}`);}}),limits:{fileSize:Number(process.env.MAX_UPLOAD_BYTES||5242880),files:8},fileFilter(_req,file,cb){cb(mimeExt[file.mimetype]?null:new HttpError(400,'Only PDF, JPEG, and PNG attachments are allowed'),Boolean(mimeExt[file.mimetype]));}});
const validSignature=async file=>{const f=await fs.promises.open(file.path,'r');try{const b=Buffer.alloc(8);const {bytesRead}=await f.read(b,0,8,0);const h=b.subarray(0,bytesRead);if(file.mimetype==='application/pdf')return h.subarray(0,5).toString()==='%PDF-';if(file.mimetype==='image/png')return h.length>=8&&h.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));if(file.mimetype==='image/jpeg')return h.length>=3&&h[0]===255&&h[1]===216&&h[2]===255;return false;}finally{await f.close();}};
const createSchema=z.object({title:z.string().trim().min(5).max(180),description:z.string().trim().min(20).max(10000),categoryId:z.string().min(1).optional(),location:z.string().trim().min(2).max(250),attachments:z.array(z.object({originalName:z.string().max(255),storageKey:z.string().max(500),mimeType:z.string().max(100),sizeBytes:z.number().int().positive().max(Number(process.env.MAX_UPLOAD_BYTES||5242880))})).max(8).optional()});
const trackingId=()=>`JS-${new Date().getUTCFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
const serialize=g=>g;
router.use(auth);
router.post('/',allow('CITIZEN','ADMINISTRATOR'),asyncHandler(async(req,res)=>{
 const data=createSchema.parse(req.body); const category=await routeCategory(data.categoryId); if(data.categoryId&&!category) throw new HttpError(400,'Unknown or inactive category');
 const priority='MEDIUM', dueAt=await slaDueAt(priority,category?.departmentId||null,data.categoryId||null);
 const g=await prisma.$transaction(async tx=>{
  const row=await tx.grievance.create({data:{trackingId:trackingId(),citizenId:req.user.id,title:data.title,description:data.description,location:data.location,categoryId:data.categoryId,departmentId:category?.departmentId||null,dueAt,statusHistory:{create:{toStatus:'SUBMITTED',changedById:req.user.id,note:'Grievance submitted'}}},include:{attachments:true,category:true,department:true}});
  if(category?.departmentId) {
   const officers=await tx.officer.findMany({where:{departmentId:category.departmentId,active:true,user:{active:true,role:'DEPARTMENT_OFFICER',deletedAt:null}},include:{_count:{select:{assignments:true}}},orderBy:{id:'asc'}});
   officers.sort((a,b)=>a._count.assignments-b._count.assignments);
   await tx.grievanceAssignment.create({data:{grievanceId:row.id,departmentId:category.departmentId,officerId:officers[0]?.id||null,assignedById:req.user.id,action:'ASSIGNED',note:'Category-based routing; officer selected by lowest lifetime assignment count'}});
  }
  await tx.auditLog.create({data:{actorId:req.user.id,grievanceId:row.id,action:'GRIEVANCE_CREATED',entityType:'Grievance',entityId:row.id}});
  return row;
 });
 const candidates=await prisma.grievance.findMany({where:{id:{not:g.id},deletedAt:null},select:{id:true,trackingId:true,title:true,description:true,location:true,categoryId:true,submittedAt:true},take:500,orderBy:{submittedAt:'desc'}});
 const source={title:g.title,description:g.description,location:g.location,categoryId:g.categoryId,submittedAt:g.submittedAt};
 const matches=candidates.map(c=>({...c,...duplicateScore(source,c)})).filter(x=>x.score>=0.18).sort((a,b)=>b.score-a.score).slice(0,10);
 for(const match of matches)await prisma.grievanceDuplicateMatch.upsert({where:{grievanceId_matchedGrievanceId:{grievanceId:g.id,matchedGrievanceId:match.id}},create:{grievanceId:g.id,matchedGrievanceId:match.id,score:match.score,method:match.method},update:{score:match.score,method:match.method}});
  try{const result=await classify(data.description);if(result.configured)await persistClassification(g.id,result);}catch(error){console.warn('AI classification could not be recorded after grievance creation',{errorName:typeof error.name==='string'?error.name:'Error'});}
 res.status(201).json({success:true,data:{grievance:serialize(g),duplicateMatches:matches.map(x=>({trackingId:x.trackingId,score:x.score,method:x.method}))}});
}));
router.post('/:id/attachments',upload.array('files',8),asyncHandler(async(req,res)=>{
 const files=req.files||[];try{await lookup(req,req.params.id);for(const f of files)if(!await validSignature(f))throw new HttpError(400,`File content does not match its declared type: ${path.basename(f.originalname)}`);}catch(err){await Promise.all(files.map(f=>fs.promises.unlink(f.path).catch(()=>{})));throw err;}
 try{const attachments=await prisma.$transaction(async tx=>{const records=[];for(const f of files){records.push(await tx.grievanceAttachment.create({data:{grievanceId:req.params.id,originalName:path.basename(f.originalname).slice(0,255),storageKey:path.basename(f.filename),mimeType:f.mimetype,sizeBytes:f.size}}));}if(files.length)await tx.auditLog.create({data:{actorId:req.user.id,grievanceId:req.params.id,action:'ATTACHMENTS_ADDED',entityType:'Grievance',entityId:req.params.id,metadata:{count:files.length}}});return records;});res.status(201).json({success:true,data:{attachments}});}catch(err){await Promise.all(files.map(f=>fs.promises.unlink(f.path).catch(()=>{})));throw err;}
}));
router.get('/:id/attachments/:attachmentId',asyncHandler(async(req,res,next)=>{try{await lookup(req,req.params.id);}catch(err){throw err;}const attachment=await prisma.grievanceAttachment.findFirst({where:{id:req.params.attachmentId,grievanceId:req.params.id}});if(!attachment)throw new HttpError(404,'Attachment not found');const file=path.join(uploadDir,path.basename(attachment.storageKey));if(!fs.existsSync(file))throw new HttpError(404,'Attachment file not found');res.download(file,attachment.originalName,err=>{if(err&&!res.headersSent)next(err);});}));
router.get('/',asyncHandler(async(req,res)=>{
 const q=z.object({page:z.coerce.number().int().positive().default(1),limit:z.coerce.number().int().positive().max(100).default(20),sortBy:z.enum(['submittedAt','updatedAt','priority','status']).default('submittedAt'),sortOrder:z.enum(['asc','desc']).default('desc'),status:z.enum(Object.values(GrievanceStatus)).optional()}).parse(req.query);const page=q.page,limit=q.limit;
 const where={deletedAt:null}; if(req.user.role==='CITIZEN')where.citizenId=req.user.id; if(req.user.role==='DEPARTMENT_OFFICER')where.departmentId=req.user.officer?.departmentId||'none';
 if(q.status)where.status=q.status;
 if(req.query.categoryId)where.categoryId=String(req.query.categoryId);if(req.query.departmentId&&req.user.role!=='CITIZEN')where.departmentId=String(req.query.departmentId);
 if(req.query.search)where.OR=[{title:{contains:String(req.query.search)}},{trackingId:{contains:String(req.query.search)}}];
 const [items,total]=await prisma.$transaction([prisma.grievance.findMany({where,skip:(page-1)*limit,take:limit,orderBy:{[q.sortBy]:q.sortOrder},include:{category:true,department:true,attachments:true}}),prisma.grievance.count({where})]);
 res.json({success:true,data:{items, pagination:{page,limit,total,pages:Math.ceil(total/limit)}}});
}));
const lookup=async(req,identifier,tracking=false)=>{const where=tracking?{trackingId:identifier,deletedAt:null}:{id:identifier,deletedAt:null};const g=await prisma.grievance.findFirst({where,include:{category:true,department:true,attachments:true,statusHistory:{orderBy:{createdAt:'asc'}},assignments:{orderBy:{createdAt:'desc'},include:{department:true,officer:{include:{user:true}}}},feedback:true}});if(!g)throw new HttpError(404,'Grievance not found');if(req.user.role==='CITIZEN'&&g.citizenId!==req.user.id)throw new HttpError(404,'Grievance not found');if(req.user.role==='DEPARTMENT_OFFICER'&&(!req.user.officer||g.departmentId!==req.user.officer.departmentId||!g.assignments.some(a=>a.officerId===req.user.officer.id)))throw new HttpError(404,'Grievance not found');return g;};
router.get('/track/:trackingId',asyncHandler(async(req,res)=>{if(req.user.role!=='CITIZEN'&&req.user.role!=='ADMINISTRATOR')throw new HttpError(403,'Insufficient permissions');const g=await lookup(req,req.params.trackingId,true);res.json({success:true,data:{grievance:{trackingId:g.trackingId,title:g.title,status:g.status,submittedAt:g.submittedAt,dueAt:g.dueAt,resolvedAt:g.resolvedAt,statusHistory:g.statusHistory}}});}));
router.get('/:id',asyncHandler(async(req,res)=>res.json({success:true,data:{grievance:await lookup(req,req.params.id)}})));
router.patch('/:id',allow('DEPARTMENT_OFFICER','ADMINISTRATOR'),asyncHandler(async(req,res)=>{
 const d=z.object({status:z.enum(Object.values(GrievanceStatus)).optional(),priority:z.enum(Object.values(Priority)).optional(),resolutionNote:z.string().trim().min(3).max(5000).optional()}).strict().refine(x=>Object.keys(x).length>0).parse(req.body);
 const before=await lookup(req,req.params.id); if(req.user.role==='DEPARTMENT_OFFICER'&&(!req.user.officer||!before.assignments.some(a=>a.officerId===req.user.officer.id)||req.user.officer.departmentId!==before.departmentId))throw new HttpError(403,'Grievance is not assigned to your officer account');
 const g=await prisma.$transaction(async tx=>{const updated=await tx.grievance.update({where:{id:before.id},data:{...(d.status?{status:d.status}:{}),...(d.priority?{priority:d.priority}:{}),...(d.status==='RESOLVED'?{resolvedAt:new Date()}:{}),...(d.status&&d.status!=='RESOLVED'?{resolvedAt:null}:{}),...(d.priority?{dueAt:await slaDueAt(d.priority,before.departmentId,before.categoryId)}:{})}});if(d.status||d.resolutionNote)await tx.grievanceStatusHistory.create({data:{grievanceId:before.id,changedById:req.user.id,fromStatus:before.status,toStatus:d.status||before.status,note:d.resolutionNote||null}});await tx.auditLog.create({data:{actorId:req.user.id,grievanceId:before.id,action:'GRIEVANCE_UPDATED',entityType:'Grievance',entityId:before.id}});return updated;});res.json({success:true,data:{grievance:g}});
}));
router.delete('/:id',allow('ADMINISTRATOR'),asyncHandler(async(req,res)=>{const g=await prisma.grievance.update({where:{id:req.params.id},data:{deletedAt:new Date()}});await prisma.auditLog.create({data:{actorId:req.user.id,grievanceId:g.id,action:'GRIEVANCE_ARCHIVED',entityType:'Grievance',entityId:g.id}});res.json({success:true,data:{message:'Grievance archived'}});}));
router.post('/:id/classify',allow('DEPARTMENT_OFFICER','ADMINISTRATOR'),asyncHandler(async(req,res)=>{const g=await lookup(req,req.params.id);const result=await classify(g.description);if(result.configured){const saved=await persistClassification(g.id,result);return res.json({success:true,data:{analysis:saved}});}res.json({success:true,data:result});}));
router.post('/:id/detect-duplicates',allow('DEPARTMENT_OFFICER','ADMINISTRATOR'),asyncHandler(async(req,res)=>{const g=await lookup(req,req.params.id);const candidates=await prisma.grievance.findMany({where:{id:{not:g.id},deletedAt:null},select:{id:true,trackingId:true,title:true,description:true,location:true,categoryId:true,submittedAt:true,status:true},take:500,orderBy:{submittedAt:'desc'}});const source={title:g.title,description:g.description,location:g.location,categoryId:g.categoryId,submittedAt:g.submittedAt};const matches=candidates.map(c=>({...c,...duplicateScore(source,c)})).filter(x=>x.score>=0.18).sort((a,b)=>b.score-a.score).slice(0,10);for(const m of matches)await prisma.grievanceDuplicateMatch.upsert({where:{grievanceId_matchedGrievanceId:{grievanceId:g.id,matchedGrievanceId:m.id}},create:{grievanceId:g.id,matchedGrievanceId:m.id,score:m.score,method:m.method},update:{score:m.score,method:m.method}});res.json({success:true,data:{method:'token-jaccard+location-category-7d',matches:matches.map(({description,location,categoryId,...x})=>x),automaticRejection:false}});}));
router.get('/:id/analysis',allow('DEPARTMENT_OFFICER','ADMINISTRATOR'),asyncHandler(async(req,res)=>{await lookup(req,req.params.id);const items=await prisma.grievanceAIAnalysis.findMany({where:{grievanceId:req.params.id},orderBy:{createdAt:'desc'}});res.json({success:true,data:{items:items.map(serializeAnalysis)}});}));
module.exports=router;
