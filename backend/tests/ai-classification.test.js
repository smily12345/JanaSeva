const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const dotenv=require('dotenv');
const backendDir=path.resolve(__dirname,'..');
dotenv.config({path:path.join(backendDir,'.env')});
const workspace=path.resolve(backendDir,'..');
const tempDir=fs.mkdtempSync(path.join(workspace,'.ai-classifier-test-'));
const databasePath=path.join(tempDir,'isolated.db');
fs.copyFileSync(path.join(backendDir,'prisma','dev.db'),databasePath);
process.env.DATABASE_URL=`file:${databasePath.replace(/\\/g,'/')}`;
delete process.env.AI_CLASSIFIER_URL;
const {PrismaClient}=require('@prisma/client');
const prisma=new PrismaClient();
const jwt=require('jsonwebtoken');
const {CATEGORY_ALIASES,resolveCategoryPrediction}=require('../src/services/categoryMapping');
const {classifyLocal,detectLanguage}=require('../src/services/localClassifier');
const {resolveClassification}=require('../src/services/ai');
const app=require('../src/app');

const DEPARTMENTS=[['Public Works','PWD'],['Water and Sanitation','WATER'],['Electricity','POWER'],['Health Services','HEALTH'],['Municipal Services','MUNICIPAL']];
const CATEGORIES=[['Electricity Outage','POWER'],['Public Health','HEALTH'],['Roads and Streetlights','PWD'],['Waste Management','MUNICIPAL'],['Water Supply','WATER']];
let server,base,categories,users,officer;
const token=user=>jwt.sign({sub:user.id},process.env.JWT_SECRET,{expiresIn:'5m'});
const auth=user=>({authorization:`Bearer ${token(user)}`});

test.before(async()=>{
  categories=await prisma.grievanceCategory.findMany({where:{active:true},include:{department:true},orderBy:{name:'asc'}});
  const citizen=await prisma.user.create({data:{email:`ai-citizen-${process.pid}@test.invalid`,passwordHash:'test-only-hash',fullName:'AI Test Citizen',role:'CITIZEN'}});
  const admin=await prisma.user.create({data:{email:`ai-admin-${process.pid}@test.invalid`,passwordHash:'test-only-hash',fullName:'AI Test Administrator',role:'ADMINISTRATOR'}});
  const officerUser=await prisma.user.create({data:{email:`ai-officer-${process.pid}@test.invalid`,passwordHash:'test-only-hash',fullName:'AI Test Officer',role:'DEPARTMENT_OFFICER'}});
  const waterDepartment=categories.find(c=>c.name==='Water Supply').department;
  officer=await prisma.officer.create({data:{userId:officerUser.id,departmentId:waterDepartment.id,title:'Test Officer'}});
  users={citizen,admin,officer:officerUser};
  await new Promise((resolve,reject)=>{server=app.listen(0,()=>{base=`http://127.0.0.1:${server.address().port}`;resolve();});server.once('error',reject);});
});
test.after(async()=>{
  if(server)server.closeAllConnections?.();
  if(server)await new Promise(resolve=>server.close(resolve));
  await prisma.$disconnect();
  try{fs.rmSync(tempDir,{recursive:true,force:true});}catch{ /* Restricted runners may retain the disposable copy for cleanup by the host. */ }
});

test('all five live-taxonomy targets exist in the isolated database with active department relations',()=>{
  assert.deepEqual(categories.map(c=>c.name),['Electricity Outage','Public Health','Roads and Streetlights','Waste Management','Water Supply']);
  assert.ok(categories.every(c=>c.active&&c.department?.active));
});

test('each explicit legacy model category alias resolves to an existing active category ID',()=>{
  for(const [alias,target] of Object.entries(CATEGORY_ALIASES)){
    const resolved=resolveCategoryPrediction(alias,categories);
    assert.equal(resolved.mapped,true,alias);assert.equal(resolved.category.name,target,alias);assert.ok(resolved.category.id,alias);
  }
});

test('department suggestion is derived from mapped category relation and conflicts require review',()=>{
  const mapped=resolveClassification({category:'Potholes',department:'Electricity',confidence:0.9,modelVersion:'test',reviewReasons:[]},categories);
  assert.equal(mapped.categorySuggestion,'Roads and Streetlights');
  assert.equal(mapped.departmentSuggestion,'Public Works');
  assert.equal(mapped.departmentConflict,true);
  assert.equal(mapped.reviewRequired,true);
  assert.ok(mapped.reviewReasons.includes('department_category_conflict'));
});

test('unknown, inactive, and department-less category mappings remain unmapped',()=>{
  assert.equal(resolveCategoryPrediction('Never Seen Category',categories).mapped,false);
  const inactive=categories.map(c=>c.name==='Water Supply'?{...c,active:false}:c);
  assert.equal(resolveCategoryPrediction('Water Shortage',inactive).reason,'category_not_active');
  const noDepartment=categories.map(c=>c.name==='Water Supply'?{...c,department:null}:c);
  assert.equal(resolveCategoryPrediction('Water Supply',noDepartment).reason,'active_department_not_found');
});

test('language detector recognizes English, Telugu script, Roman Telugu, and mixed text',()=>{
  assert.equal(detectLanguage('Water is not reaching our street').language,'English');
  assert.equal(detectLanguage('మా వీధిలో విద్యుత్ లేదు').language,'Telugu script');
  assert.equal(detectLanguage('maa veedhilo current ledu, ibbandi undhi').language,'Roman Telugu');
  assert.equal(detectLanguage('maa area lo water supply ledu for three days, please fix cheyandi').language,'Telugu-English mixed');
});

test('trained English, Telugu script, Roman Telugu and mixed examples return mapped suggestions requiring review',()=>{
  const examples=[
    ['Our taps have been dry for three days and water is not reaching our locality.','Water Supply'],
    ['మా ప్రాంతంలో మూడు రోజులుగా నీటి సరఫరా లేదు. దయచేసి సమస్యను పరిష్కరించండి.','Water Supply'],
    ['maa area lo three days nunchi water supply ledu, please fix cheyandi','Water Supply'],
    ['maa area lo water supply ledu for three days, please resolve cheyandi','Water Supply']
  ];
  for(const [text,category] of examples){const result=classifyLocal(text).result;assert.equal(result.abstained,false,text);assert.equal(result.category,category,text);assert.equal(result.reviewRequired,true,text);assert.equal(result.confidenceCalibrated,false,text);}
});

test('English complaint examples resolve all five active database category and department relationships',async()=>{
  const examples=[
    ['Power has been out across our neighborhood since last night.','Electricity Outage','Electricity'],
    ['Mosquitoes near stagnant water have caused fever among several residents.','Public Health','Health Services'],
    ['Deep potholes are damaging vehicles on the main road.','Roads and Streetlights','Public Works'],
    ['Uncollected garbage is piling up beside the market for days.','Waste Management','Municipal Services'],
    ['Our taps have been dry for three days and water is not reaching our locality.','Water Supply','Water and Sanitation']
  ];
  for(const [text,category,department] of examples){
    const {result}=await require('../src/services/ai').classify(text);
    assert.equal(result.categorySuggestion,category,text);
    assert.equal(result.departmentSuggestion,department,text);
    assert.ok(result.categorySuggestionId,text);
    assert.equal(result.confidenceCalibrated,false,text);
    assert.equal(result.reviewRequired,true,text);
  }
});

test('Hindi/Devanagari abstains without returning the prior Water Supply class',()=>{
  const result=classifyLocal('हमारी गली में रात से बिजली नहीं है। कृपया इसे ठीक करें।').result;
  assert.equal(result.abstained,true);assert.equal(result.category,null);assert.equal(result.department,null);assert.equal(result.confidence,null);assert.ok(result.reviewReasons.includes('unsupported_language'));
});

test('historically incorrect confident English examples now map to the expected category',()=>{
  const cases=[
    ['Power has been out on our street since last night. Please restore electricity.','Electricity Outage'],
    ['Several residents have fallen ill after mosquitoes increased near standing water.','Public Health']
  ];
  for(const [text,expected] of cases){const result=classifyLocal(text).result;assert.equal(result.category,expected,text);assert.equal(result.abstained,false,text);assert.equal(result.reviewRequired,true,text);}
  const health=classifyLocal(cases[1][0]).result;assert.equal(health.rawCategory,'Water Supply');assert.equal(health.classificationRule,'mosquito_or_vector_related_illness');assert.ok(health.reviewReasons.includes('classification_rule_applied_review_required'));
});

test('ambiguous multi-service and low-information text abstain and require review',()=>{
  const ambiguous=classifyLocal('A burst water pipe flooded the road while a live electrical wire is sparking beside homes.').result;
  assert.equal(ambiguous.abstained,true);assert.ok(ambiguous.reviewReasons.includes('ambiguous_multi_service_complaint'));
  const vague=classifyLocal('The report says something is wrong near the market but gives no identifiable service.').result;
  assert.equal(vague.abstained,true);assert.ok(vague.reviewReasons.includes('insufficient_complaint_detail'));
});

test('low-score and model outputs are always marked uncalibrated and review-required',()=>{
  const low=resolveClassification({category:'Water Supply',department:'Water and Sanitation',confidence:0.3,abstained:true,reviewReasons:['low_uncalibrated_confidence']},categories);
  assert.equal(low.categorySuggestion,null);assert.equal(low.confidenceCalibrated,false);assert.equal(low.reviewRequired,true);assert.ok(low.reviewReasons.includes('low_uncalibrated_confidence'));
});

test('authorized classifier endpoint maps output; citizens cannot call it',async()=>{
  const denied=await fetch(`${base}/api/ai/classify`,{method:'POST',headers:{...auth(users.citizen),'content-type':'application/json'},body:JSON.stringify({text:'Our taps have been dry for three days and water is not reaching our locality.'})});
  assert.equal(denied.status,403);
  const allowed=await fetch(`${base}/api/ai/classify`,{method:'POST',headers:{...auth(users.admin),'content-type':'application/json'},body:JSON.stringify({text:'Our taps have been dry for three days and water is not reaching our locality.'})});
  assert.equal(allowed.status,200);const body=await allowed.json();assert.equal(body.data.result.categorySuggestion,'Water Supply');assert.equal(body.data.result.departmentSuggestion,'Water and Sanitation');assert.equal(body.data.result.reviewRequired,true);
});

test('citizen submission classifies after creation, persists one analysis, and keeps citizen category/assignment unchanged',async()=>{
  const water=categories.find(c=>c.name==='Water Supply'),roads=categories.find(c=>c.name==='Roads and Streetlights');
  const response=await fetch(`${base}/api/grievances`,{method:'POST',headers:{...auth(users.citizen),'content-type':'application/json'},body:JSON.stringify({title:'Potholes need attention',description:'Large potholes have formed on our road and are damaging vehicles.',categoryId:water.id,location:'Test locality, Test district'})});
  assert.equal(response.status,201);const body=await response.json();const grievanceId=body.data.grievance.id;
  const grievance=await prisma.grievance.findUnique({where:{id:grievanceId},include:{assignments:true}});
  assert.equal(grievance.categoryId,water.id);assert.equal(grievance.departmentId,water.departmentId);
  assert.ok(grievance.assignments.every(a=>a.departmentId===water.departmentId));
  const rows=await prisma.grievanceAIAnalysis.findMany({where:{grievanceId}});assert.equal(rows.length,1);
  assert.equal(rows[0].categorySuggestionId,roads.id);assert.equal(rows[0].departmentSuggestion,'Public Works');assert.equal(rows[0].reviewRequired,true);assert.equal(rows[0].confidenceCalibrated,false);
  const again=await fetch(`${base}/api/grievances/${grievanceId}/classify`,{method:'POST',headers:auth(users.admin)});assert.equal(again.status,200);
  assert.equal(await prisma.grievanceAIAnalysis.count({where:{grievanceId}}),1);
  return {grievanceId};
});

test('authorized officer can read persisted suggestions; citizen cannot',async()=>{
  const grievance=await prisma.grievance.findFirst({where:{citizenId:users.citizen.id},orderBy:{createdAt:'desc'}});
  const denied=await fetch(`${base}/api/ai/analysis/${grievance.id}`,{headers:auth(users.citizen)});assert.equal(denied.status,403);
  const allowed=await fetch(`${base}/api/ai/analysis/${grievance.id}`,{headers:auth(users.officer)});assert.equal(allowed.status,200);const body=await allowed.json();
  assert.equal(body.data.items[0].categorySuggestion,'Roads and Streetlights');assert.equal(body.data.items[0].reviewRequired,true);assert.ok(body.data.items[0].rawPrediction);
});

test('classifier provider failure does not fail citizen grievance submission',async()=>{
  process.env.AI_CLASSIFIER_URL='http://127.0.0.1:1/unavailable';
  try{
    const water=categories.find(c=>c.name==='Water Supply');
    const response=await fetch(`${base}/api/grievances`,{method:'POST',headers:{...auth(users.citizen),'content-type':'application/json'},body:JSON.stringify({title:'Water delivery issue',description:'Water has not reached our homes since yesterday morning.',categoryId:water.id,location:'Test locality, Test district'})});
    assert.equal(response.status,201);const body=await response.json();assert.ok(body.data.grievance.id);
    assert.equal(await prisma.grievanceAIAnalysis.count({where:{grievanceId:body.data.grievance.id}}),0);
  }finally{delete process.env.AI_CLASSIFIER_URL;}
});
