const test=require('node:test');
const assert=require('node:assert/strict');
const {similarity,classify,duplicateScore}=require('../src/services/ai');

test('duplicate similarity is bounded and finds overlapping terms',()=>{
 assert.equal(similarity('',''),0);
 assert.ok(similarity('broken street light near park','street light is broken near park')>0.4);
 assert.equal(similarity('electricity outage','water supply issue'),0);
});

test('local complaint model returns an evaluated category and department suggestion',async()=>{
 const previous=process.env.AI_CLASSIFIER_URL; delete process.env.AI_CLASSIFIER_URL;
 const result=await classify('No water supply has reached our street for three days.');
 assert.equal(result.configured,true);
 assert.equal(result.provider,'janaseva-local-naive-bayes');
 assert.equal(result.result.categorySuggestion,'Water Supply');
 assert.equal(result.result.departmentSuggestion,'Water and Sanitation');
 assert.equal(result.result.reviewRequired,true);
 assert.ok(result.result.confidence>=0&&result.result.confidence<=1);
 assert.equal(result.result.modelVersion,'janaseva-complaints-nb-2');
 if(previous!==undefined)process.env.AI_CLASSIFIER_URL=previous;
});

test('transparent urgency rules flag a public safety hazard for human review',async()=>{
 const previous=process.env.AI_CLASSIFIER_URL; delete process.env.AI_CLASSIFIER_URL;
 const result=await classify('An exposed live wire is hanging near the school gate.');
 assert.equal(result.result.priority,'CRITICAL');
 assert.equal(result.result.prioritySource,'transparent-rules');
 assert.equal(result.result.reviewRequired,true);
 if(previous!==undefined)process.env.AI_CLASSIFIER_URL=previous;
});

test('duplicate matcher uses exact area, category, and seven-day signals',()=>{
 const source={title:'Water issue',description:'Supply stopped',location:'Ward 2',categoryId:'water',submittedAt:new Date('2026-12-01T00:00:00Z')};
 const candidate={title:'Supply concern',description:'Different wording',location:'ward 2',categoryId:'water',submittedAt:new Date('2026-12-05T00:00:00Z')};
 const result=duplicateScore(source,candidate);
 assert.equal(result.score,0.95);assert.equal(result.method,'token-jaccard+location-category-7d');
 assert.equal(duplicateScore(source,{...candidate,location:'Ward 3'}).score,similarity(`${source.title} ${source.description}`,`${candidate.title} ${candidate.description}`));
});
