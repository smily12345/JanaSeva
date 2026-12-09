const { z } = require('zod');
const prisma = require('../config/db');
const { classifyLocal, detectLanguage } = require('./localClassifier');
const { resolveCategoryPrediction, normalizeLabel } = require('./categoryMapping');
const DEPARTMENT_ALIASES=Object.freeze({
  'electricity':'Electricity','health services':'Health Services','public health':'Health Services',
  'public works':'Public Works','roads and public works':'Public Works',
  'municipal services':'Municipal Services','municipal sanitation':'Municipal Services',
  'water and sanitation':'Water and Sanitation','water supply':'Water and Sanitation'
});
const classifierOutput = z.object({
  category:z.string().min(1).max(120),
  department:z.string().min(1).max(120),
  keywords:z.array(z.string().max(100)).max(30),
  priority:z.enum(['LOW','MEDIUM','HIGH','CRITICAL']),
  rationale:z.string().max(2000).optional(),
  confidence:z.number().min(0).max(1).optional(),
  modelVersion:z.string().max(120).optional(),
  reviewRequired:z.boolean().optional(),
  urgencyScore:z.number().int().min(0).max(100).optional(),
  prioritySource:z.enum(['model','transparent-rules','external-provider']).optional(),
  assessmentType:z.string().max(120).optional()
}).strict();

function resolveClassification(rawResult,categories) {
  const rawCategory=rawResult.rawCategory??rawResult.category??null;
  const rawDepartment=rawResult.rawDepartment??rawResult.department??null;
  const suggestedCategory=rawResult.category??rawCategory;
  const rawPrediction=rawResult.rawPrediction||{category:rawCategory,department:rawDepartment};
  const reviewReasons=new Set(['human_review_mandatory',...(Array.isArray(rawResult.reviewReasons)?rawResult.reviewReasons:[])]);
  const abstentionReason=rawResult.reviewReasons?.find(reason=>reason!=='human_review_mandatory')||'unmapped_category';
  let mapping={mapped:false,category:null,reason:abstentionReason};
  if(suggestedCategory)mapping=resolveCategoryPrediction(suggestedCategory,categories);
  if(!mapping.mapped)reviewReasons.add(mapping.reason);
  let departmentConflict=false;
  if(mapping.mapped&&rawDepartment){
    const rawDepartmentCanonical=DEPARTMENT_ALIASES[normalizeLabel(rawDepartment)];
    if(!rawDepartmentCanonical||rawDepartmentCanonical!==mapping.category.department.name){departmentConflict=true;reviewReasons.add('department_category_conflict');}
  }
  const canSuggest=mapping.mapped&&!rawResult.abstained;
  const category=mapping.category;
  return {
    ...rawResult,
    rawCategory,
    rawDepartment,
    rawPrediction,
    category:canSuggest?category.name:null,
    department:canSuggest?category.department.name:null,
    categorySuggestion:canSuggest?category.name:null,
    categorySuggestionId:canSuggest?category.id:null,
    departmentSuggestion:canSuggest?category.department.name:null,
    mappingStatus:canSuggest?(departmentConflict?'mapped_with_department_conflict':'mapped'):(mapping.mapped?'abstained':'unmapped'),
    mappingReason:mapping.reason||null,
    departmentConflict,
    reviewRequired:true,
    reviewReasons:[...reviewReasons],
    confidenceCalibrated:false,
    abstained:Boolean(rawResult.abstained||!mapping.mapped)
  };
}

const classify = async text => {
  const language=detectLanguage(text);
  if(!language.supported){const local=classifyLocal(text);return {configured:true,provider:local.provider,result:resolveClassification(local.result,[])};}
  const endpoint = process.env.AI_CLASSIFIER_URL;
  let raw,provider;
  if (!endpoint) { const local=classifyLocal(text);raw=local.result;provider=local.provider; }
  else {
    const response = await fetch(endpoint, {
      method:'POST',
      headers:{'content-type':'application/json',...(process.env.AI_CLASSIFIER_API_KEY?{authorization:`Bearer ${process.env.AI_CLASSIFIER_API_KEY}`}:{})},
      body:JSON.stringify({text}),
      signal:AbortSignal.timeout(15000)
    });
    if (!response.ok) throw Object.assign(new Error(`Classifier returned HTTP ${response.status}`),{status:502});
    const output=classifierOutput.safeParse(await response.json());
    if(!output.success)throw Object.assign(new Error('Classifier response does not match the documented JSON contract'),{status:502});
    raw=output.data;provider='http-classifier';
  }
  const categories=await prisma.grievanceCategory.findMany({where:{active:true},include:{department:{select:{id:true,name:true,active:true}}}});
  return {configured:true,provider,result:resolveClassification({...raw,language:language.language},categories)};
};
const tokens = s => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !['the','and','for','with','that','this','from','have','been'].includes(w)));
const similarity = (a,b) => { const x=tokens(a), y=tokens(b); if (!x.size || !y.size) return 0; let n=0; for(const t of x) if(y.has(t)) n++; return n/(x.size+y.size-n); };
const duplicateScore = (source,candidate) => {
  const textScore=similarity(`${source.title||''} ${source.description||''}`,`${candidate.title||''} ${candidate.description||''}`);
  const sameLocation=Boolean(source.location&&candidate.location)&&source.location.trim().toLocaleLowerCase()===candidate.location.trim().toLocaleLowerCase();
  const sameCategory=Boolean(source.categoryId&&candidate.categoryId)&&source.categoryId===candidate.categoryId;
  const withinWindow=source.submittedAt&&candidate.submittedAt&&Math.abs(new Date(source.submittedAt)-new Date(candidate.submittedAt))<=7*24*60*60*1000;
  const structuredMatch=sameLocation&&sameCategory&&withinWindow;
  return {score:Math.max(textScore,structuredMatch?0.95:0),method:structuredMatch?'token-jaccard+location-category-7d':'token-jaccard'};
};
module.exports = { classify, similarity, duplicateScore, resolveClassification };
