const fs = require('node:fs');
const path = require('node:path');
const { parseCsv, normalize, features, probabilities } = require('./train.cjs');
const { DEPARTMENT } = require('./augment_dataset.cjs');

const ROOT=__dirname;
const OUTPUT_DIR=path.resolve(process.env.JANASEVA_AI_OUTPUT_DIR||ROOT);
const DATASET=path.join(ROOT,'data','complaints_dataset_v2.csv');
const CHALLENGES=path.join(ROOT,'data','evaluation_challenges.csv');
const MODEL_FILE=path.join(OUTPUT_DIR,'model.json');
const REPORT_FILE=path.join(OUTPUT_DIR,'evaluation_report.json');
const SEED=42;
const LANGUAGES=['English','Roman Telugu','Telugu script','Telugu-English mixed'];
const CATEGORIES=Object.keys(DEPARTMENT).sort();
const MODEL_VERSION='janaseva-complaints-nb-2';

function rng(seed=SEED){let n=seed>>>0;return()=>{n=(n*1664525+1013904223)>>>0;return n/0x100000000;};}
function shuffle(items,seed=SEED){const random=rng(seed),out=[...items];for(let i=out.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;}
function buildModel(rows){
  const departmentModel=rowsToModel(rows,r=>r.department);
  const categoryModels={};
  for(const department of [...new Set(rows.map(r=>r.department))].sort())categoryModels[department]=rowsToModel(rows.filter(r=>r.department===department),r=>r.category);
  return {format:2,modelVersion:MODEL_VERSION,dataset:'synthetic Janaseva category-aligned corpus; not citizen data',trainedRows:rows.length,confidenceCalibrated:false,minConfidenceForSuggestion:0.45,departmentModel,categoryModels,categoryDepartmentMap:DEPARTMENT};
}
function rowsToModel(rows,labelOf){
  const classes=new Map(),vocabulary=new Set();
  for(const row of rows){const label=labelOf(row);if(!classes.has(label))classes.set(label,{documents:0,total:0,counts:Object.create(null)});const stats=classes.get(label);stats.documents++;for(const [feature,count] of features(row.complaint_text)){vocabulary.add(feature);stats.counts[feature]=(stats.counts[feature]||0)+count;stats.total+=count;}}
  return {vocabularySize:vocabulary.size,vocabulary:[...vocabulary],totalDocuments:rows.length,classes:Object.fromEntries(classes)};
}
function top(probabilitiesByLabel){return Object.entries(probabilitiesByLabel).sort((a,b)=>b[1]-a[1])[0]||[null,0];}
function predict(model,text){const [department,departmentScore]=top(probabilities(model.departmentModel,text));const categoryModel=model.categoryModels[department];const [category,categoryScore]=categoryModel?top(probabilities(categoryModel,text)):[null,0];return {department,category,confidence:Math.min(departmentScore,categoryScore)};}
function groupRows(rows){
  const parent=rows.map((_,i)=>i),root=i=>parent[i]===i?i:(parent[i]=root(parent[i]));
  const join=(a,b)=>{const x=root(a),y=root(b);if(x!==y)parent[y]=x;};
  const byGroup=new Map();rows.forEach((r,i)=>{if(!r.group_id)return;if(byGroup.has(r.group_id))join(i,byGroup.get(r.group_id));else byGroup.set(r.group_id,i);});
  const sets=rows.map(r=>new Set(normalize(r.complaint_text).match(/[\p{L}\p{N}]{3,}/gu)||[]));
  for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
    if(rows[i].language!==rows[j].language)continue;
    const a=sets[i],b=sets[j];if(!a.size||!b.size)continue;let common=0;for(const token of a)if(b.has(token))common++;
    const score=common/(a.size+b.size-common);
    if(score>=0.78)join(i,j);
  }
  const components=new Map();rows.forEach((row,i)=>{const key=root(i);if(!components.has(key))components.set(key,[]);components.get(key).push(row);});
  return [...components.values()];
}
function splitGrouped(rows){
  const groups=shuffle(groupRows(rows).map((items,index)=>({id:index,items})),SEED);
  const strata=new Map();for(const row of rows){const key=`${row.category}|${row.language}`;strata.set(key,(strata.get(key)||0)+1);}
  const targets=new Map([...strata].map(([key,count])=>[key,count*0.2]));
  const counts=new Map([...strata.keys()].map(key=>[key,0]));
  const totalTarget=Math.round(rows.length*0.2),test=[];const remaining=[...groups];
  while(test.length<totalTarget&&remaining.length){
    let bestIndex=-1,bestDelta=Infinity;
    for(let i=0;i<remaining.length;i++){
      const groupCounts=new Map();for(const row of remaining[i].items){const key=`${row.category}|${row.language}`;groupCounts.set(key,(groupCounts.get(key)||0)+1);}
      let delta=0;for(const [key,target] of targets){const before=counts.get(key)-target,after=before+(groupCounts.get(key)||0);delta+=(after*after-before*before)/Math.max(target,1);}
      if(delta<bestDelta){bestDelta=delta;bestIndex=i;}
    }
    const chosen=remaining.splice(bestIndex,1)[0];test.push(...chosen.items);for(const row of chosen.items){const key=`${row.category}|${row.language}`;counts.set(key,counts.get(key)+1);}
  }
  const testSet=new Set(test);return {train:rows.filter(row=>!testSet.has(row)),test,groupCount:groups.length,testGroupIds:groupRows(test).length};
}
function metricReport(expected,predicted,labels){
  const confusion={};for(const truth of labels)confusion[truth]=Object.fromEntries([...labels,'ABSTAIN'].map(label=>[label,0]));
  expected.forEach((truth,i)=>{const guess=labels.includes(predicted[i])?predicted[i]:'ABSTAIN';if(!confusion[truth])confusion[truth]=Object.fromEntries([...labels,'ABSTAIN'].map(label=>[label,0]));confusion[truth][guess]++;});
  const perClass=labels.map(label=>{const tp=confusion[label][label],fp=labels.reduce((n,truth)=>n+(truth===label?0:confusion[truth][label]),0),fn=Object.values(confusion[label]).reduce((a,b)=>a+b,0)-tp;const precision=tp/(tp+fp||1),recall=tp/(tp+fn||1);return {label,precision:Number(precision.toFixed(4)),recall:Number(recall.toFixed(4)),f1:Number((precision+recall?2*precision*recall/(precision+recall):0).toFixed(4))};});
  return {accuracy:Number((expected.filter((truth,i)=>truth===predicted[i]).length/(expected.length||1)).toFixed(4)),macroPrecision:Number((perClass.reduce((a,x)=>a+x.precision,0)/(perClass.length||1)).toFixed(4)),macroRecall:Number((perClass.reduce((a,x)=>a+x.recall,0)/(perClass.length||1)).toFixed(4)),macroF1:Number((perClass.reduce((a,x)=>a+x.f1,0)/(perClass.length||1)).toFixed(4)),perClass,confusionMatrix:confusion};
}
function evaluation(rows,model,field,labels){const expected=rows.map(r=>r[field]),predictions=rows.map(r=>predict(model,r.complaint_text)[field]);return {rows:rows.length,...metricReport(expected,predictions,labels)};}
function main(){
  fs.mkdirSync(OUTPUT_DIR,{recursive:true});
  const rows=parseCsv(fs.readFileSync(DATASET,'utf8')).filter(r=>r.complaint_text&&DEPARTMENT[r.category]===r.department&&r.source?.startsWith('synthetic_'));
  if(!rows.length)throw new Error('No correctly labeled synthetic training examples found.');
  const split=splitGrouped(rows);if(!split.train.length||!split.test.length)throw new Error('Grouped split produced an empty train or test partition.');
  const model=buildModel(split.train);const labels=CATEGORIES;
  const department=evaluation(split.test,model,'department',[...new Set(Object.values(DEPARTMENT))].sort());
  const category=evaluation(split.test,model,'category',labels);
  const languageMetrics={};for(const language of LANGUAGES){const sample=split.test.filter(r=>r.language===language);languageMetrics[language]={rows:sample.length,department:evaluation(sample,model,'department',[...new Set(Object.values(DEPARTMENT))].sort()),category:evaluation(sample,model,'category',labels)};}
  const trainedGroups=new Set(groupRows(split.train).flat().map(r=>r.group_id).filter(Boolean));const heldGroups=new Set(groupRows(split.test).flat().map(r=>r.group_id).filter(Boolean));const overlap=[...trainedGroups].filter(key=>heldGroups.has(key));if(overlap.length)throw new Error(`Template leakage between train and test groups: ${overlap.length}`);
  const challenges=parseCsv(fs.readFileSync(CHALLENGES,'utf8'));
  const report={dataset:'Synthetic teammate examples; not real citizen data',datasetRows:rows.length,trainRows:split.train.length,testRows:split.test.length,groupCount:split.groupCount,split:{method:'deterministic grouped stratification by category and language; explicit template families plus same-language token Jaccard >= 0.78',seed:SEED,targetTestFraction:0.2,actualTestFraction:Number((split.test.length/rows.length).toFixed(4)),templateGroupOverlap:overlap.length},priorReportedBaseline:{dataset:'Synthetic 400-row starter corpus; 80 held-out rows',departmentAccuracy:0.825,categoryOrSubcategoryAccuracy:0.4375,comparability:'Previous subcategory metric used 20 legacy labels; new category metric uses the five database-aligned categories.'},newResults:{department,category,byLanguage:languageMetrics},evaluationChallenges:{file:path.basename(CHALLENGES),rows:challenges.length,trainingRowsIncluded:0,unsupportedLanguageCases:challenges.filter(r=>r.language==='Hindi / Devanagari').length,ambiguousOrAbstentionCases:challenges.length-challenges.filter(r=>r.language==='Hindi / Devanagari').length},limitations:'All rows and evaluation cases are synthetic. These metrics do not estimate real-world performance. Confidence is uncalibrated.'};
  model.trainedRows=split.train.length;model.trainingGroups=groupRows(split.train).length;
  fs.writeFileSync(MODEL_FILE,JSON.stringify(model));fs.writeFileSync(REPORT_FILE,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({datasetRows:rows.length,trainRows:split.train.length,testRows:split.test.length,templateGroupOverlap:overlap.length,departmentAccuracy:department.accuracy,categoryAccuracy:category.accuracy,languageMetrics:Object.fromEntries(Object.entries(languageMetrics).map(([k,v])=>[k,{rows:v.rows,departmentAccuracy:v.department.accuracy,categoryAccuracy:v.category.accuracy}]))},null,2));
}
if(require.main===module)main();
module.exports={main,buildModel,predict,splitGrouped,metricReport};
