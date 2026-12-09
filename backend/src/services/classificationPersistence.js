const prisma=require('../config/db');

function analysisKeyFor(grievanceId,provider,modelVersion){
  return `${grievanceId}:${provider}:${modelVersion||'unversioned'}`;
}

function serializeAnalysis(row){
  if(!row)return row;
  let reviewReasons=[];let rawPrediction=null;
  try{reviewReasons=row.reviewReasons?JSON.parse(row.reviewReasons):[];}catch{reviewReasons=['stored_review_reasons_invalid'];}
  try{rawPrediction=row.rawPrediction?JSON.parse(row.rawPrediction):null;}catch{rawPrediction={category:row.rawCategorySuggestion,department:row.rawDepartmentSuggestion};}
  return {...row,reviewReasons,rawPrediction,confidenceCalibrated:Boolean(row.confidenceCalibrated),reviewRequired:true,abstained:Boolean(row.abstained)};
}

async function persistClassification(grievanceId,classification){
  const result=classification.result||{};
  const analysisKey=analysisKeyFor(grievanceId,classification.provider,result.modelVersion);
  const data={
    analysisKey,
    grievanceId,
    provider:classification.provider,
    modelVersion:result.modelVersion||null,
    categorySuggestion:result.categorySuggestion||null,
    categorySuggestionId:result.categorySuggestionId||null,
    departmentSuggestion:result.departmentSuggestion||null,
    rawCategorySuggestion:result.rawCategory||null,
    rawDepartmentSuggestion:result.rawDepartment||null,
    rawPrediction:JSON.stringify(result.rawPrediction||{category:result.rawCategory||null,department:result.rawDepartment||null}),
    keywords:Array.isArray(result.keywords)?result.keywords:[],
    prioritySuggestion:['LOW','MEDIUM','HIGH','CRITICAL'].includes(result.priority)?result.priority:null,
    rationale:result.rationale||null,
    confidence:typeof result.confidence==='number'?result.confidence:null,
    confidenceCalibrated:false,
    reviewRequired:true,
    reviewReasons:JSON.stringify(Array.isArray(result.reviewReasons)?result.reviewReasons:['human_review_mandatory']),
    language:result.language||null,
    abstained:Boolean(result.abstained)
  };
  const row=await prisma.grievanceAIAnalysis.upsert({where:{analysisKey},create:data,update:data});
  return serializeAnalysis(row);
}

module.exports={analysisKeyFor,serializeAnalysis,persistClassification};
