const fs = require('node:fs');
const path = require('node:path');
const { normalize, features, probabilities } = require('../../ai/train.cjs');

const MODEL_PATH = path.resolve(__dirname, '../../ai/model.json');
const model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
const HIGH_RISK = [
  'fire', 'gas leak', 'exposed wire', 'live wire', 'electric shock',
  'open manhole', 'uncovered manhole', 'contaminated water', 'dirty drinking water',
  'collapse', 'injured', 'dengue outbreak'
];
const ELEVATED_RISK = ['sewage overflow', 'overflowing sewage', 'unsafe', 'school', 'hospital', 'children'];
const STOP_WORDS = new Set(['the','and','for','with','that','this','from','have','been','our','your','please','kindly','area','problem']);
const ROMAN_TELUGU_MARKERS = new Set(['maa','ma','lo','undhi','undi','ledu','vundi','kaavali','kavali','cheyandi','chudandi','daggara','nunchi','tarvata','vastondi','avutondi','ayyindi','pampandi','ibbandi','neellu','karentu','domalu','chetta','roaddu','gunta']);
const ENGLISH_MIX_MARKERS = new Set(['water','supply','please','problem','fix','issue','street','power','repair','team','pressure','road','garbage','outage','days','residents','waste','health','electricity','pipeline','low','leak']);
const ISSUE_SIGNALS = {
  electricity: /\b(power|electricity|current|transformer|live wire|sparking wire|power cut|outage)\b|విద్యుత్|కరెంటు|కరెంట్|ట్రాన్స్.?ఫార్మర్/u,
  health: /\b(mosquito|fever|illness|disease|clinic|health|outbreak|sick)\b|దోమ|జ్వరం|అనారోగ్య|ఆరోగ్య|వ్యాధి/u,
  roads: /\b(pothole|road|footpath|streetlight|street lights|street lamp|crater|pavement)\b|గుంత|రోడ్డు|కాలిబాట|వీధి దీప/u,
  waste: /\b(garbage|waste|rubbish|trash|sewage|drainage|dumping|uncollected)\b|చెత్త|మురుగు|వ్యర్థ/u,
  water: /\b(water|tap|pipeline|pipe leak|water supply|drinking water|water pressure)\b|నీరు|నీటి|తాగునీరు|పైపు|కుళాయి/u
};

function best(probabilitiesByLabel) {
  return Object.entries(probabilitiesByLabel).sort((a,b)=>b[1]-a[1])[0];
}

function urgencyFor(text) {
  const clean = normalize(text);
  const hazards = HIGH_RISK.filter(term => clean.includes(term));
  const elevated = ELEVATED_RISK.filter(term => clean.includes(term));
  let score = 15;
  const reasons = [];
  if (hazards.length) { score = 90; reasons.push(`Potential safety or health hazard: ${hazards.join(', ')}`); }
  if (clean.includes('sewage overflow') || clean.includes('overflowing sewage')) {
    score += 20;
    reasons.push('Sewage overflow may create sanitation exposure');
  }
  if (elevated.length) {
    score += 7;
    reasons.push(`Elevated impact indicators: ${elevated.join(', ')}`);
  }
  score = Math.min(score, 100);
  const priority = hazards.length ? 'CRITICAL' : score >= 40 ? 'HIGH' : score >= 25 ? 'MEDIUM' : 'LOW';
  if (!reasons.length) reasons.push('No configured hazard or elevated impact rule matched');
  return {score, priority, reasons, humanReview: priority === 'CRITICAL' || priority === 'HIGH'};
}

function detectLanguage(text) {
  const source=String(text||'');
  const letters=[...source].filter(char=>/\p{L}/u.test(char));
  const hasTelugu=/\p{Script=Telugu}/u.test(source),hasLatin=/\p{Script=Latin}/u.test(source),hasDevanagari=/\p{Script=Devanagari}/u.test(source);
  const unsupportedScript=letters.some(char=>!/[\p{Script=Latin}\p{Script=Telugu}]/u.test(char));
  if(hasDevanagari||unsupportedScript)return {language:'unsupported',supported:false,reason:'unsupported_language'};
  if(hasTelugu&&hasLatin)return {language:'Telugu-English mixed',supported:true};
  if(hasTelugu)return {language:'Telugu script',supported:true};
  const words=new Set(normalize(source).match(/[\p{L}\p{N}]+/gu)||[]);
  const romanTelugu=[...words].filter(word=>ROMAN_TELUGU_MARKERS.has(word)).length;
  const englishWords=[...words].filter(word=>ENGLISH_MIX_MARKERS.has(word)).length;
  if(hasLatin&&romanTelugu>=2&&englishWords>=2)return {language:'Telugu-English mixed',supported:true};
  if(hasLatin&&romanTelugu>=2)return {language:'Roman Telugu',supported:true};
  if(hasLatin)return {language:'English',supported:true};
  return {language:'unsupported',supported:false,reason:'unsupported_or_unrecognized_language'};
}

function ambiguousIssue(text) {
  const clean=normalize(text),matched=Object.entries(ISSUE_SIGNALS).filter(([,pattern])=>pattern.test(clean)).map(([name])=>name);
  const conjunction=/(\band\b|\balso\b|\bwhile\b|\bplus\b|\balong with\b|మరియు|అలాగే|తో పాటు|mariyu|kuda)/u.test(clean);
  return matched.length>1&&conjunction?matched:null;
}

function deterministicCategoryRule(text) {
  const clean=normalize(text);
  const vectorSignal=/\b(mosquito\w*|dengue|malaria|vector)\b|దోమ|డెంగ్యూ/u.test(clean);
  const illnessSignal=/\b(fever|sick|ill|illness|disease|outbreak)\b|జ్వరం|అనారోగ్య|వ్యాధి/u.test(clean);
  if(vectorSignal&&illnessSignal)return {category:'Public Health',department:'Health Services',reason:'mosquito_or_vector_related_illness'};
  return null;
}

function abstentionResult(language, reason, extra={}) {
  const reviewReasons=['human_review_mandatory',reason];
  return {configured:true,provider:'janaseva-local-naive-bayes',result:{category:null,department:null,rawCategory:null,rawDepartment:null,rawPrediction:{category:null,department:null},keywords:[],priority:'MEDIUM',rationale:`No classification suggestion was produced. Human review is required (${reason}).`,confidence:null,confidenceCalibrated:false,modelVersion:model.modelVersion,reviewRequired:true,reviewReasons,abstained:true,language,...extra,assessmentType:'synthetic-dataset-text-classifier'}};
}

function classifyLocal(text) {
  if (typeof text !== 'string' || !text.trim()) throw new TypeError('Complaint text is required');
  const language=detectLanguage(text);
  if(!language.supported)return abstentionResult(language.language,language.reason,{languageSupported:false});
  const ambiguous=ambiguousIssue(text);
  if(ambiguous)return abstentionResult(language.language,'ambiguous_multi_service_complaint',{languageSupported:true,ambiguousServices:ambiguous});
  const words=normalize(text).match(/[\p{L}\p{N}]+/gu)||[];
  if(words.length<3)return abstentionResult(language.language,'insufficient_complaint_detail',{languageSupported:true});
  if(/\b(something is wrong|some issue|not working properly|please help with this)\b/u.test(normalize(text)))return abstentionResult(language.language,'insufficient_complaint_detail',{languageSupported:true});
  const clean = normalize(text);
  const departmentProbabilities = probabilities(model.departmentModel, clean);
  const [department, departmentConfidence] = best(departmentProbabilities);
  const categoryModel = model.categoryModels?.[department] || model.subcategoryModels?.[department];
  if(!categoryModel)return abstentionResult(language.language,'department_has_no_category_model',{languageSupported:true,rawDepartment:department,rawPrediction:{category:null,department}});
  const subcategoryProbabilities = probabilities(categoryModel, clean);
  const [category, categoryConfidence] = best(subcategoryProbabilities);
  const confidence = Math.min(departmentConfidence, categoryConfidence);
  const activeFeatures=features(clean),vocabulary=new Set(model.departmentModel.vocabulary);
  const featureCoverage=activeFeatures.size?[...activeFeatures.keys()].filter(feature=>vocabulary.has(feature)).length/activeFeatures.size:0;
  const lowConfidence=confidence<(model.minConfidenceForSuggestion||0.45);
  const outOfVocabulary=featureCoverage<0.04;
  const reviewReasons=['human_review_mandatory'];
  if(lowConfidence)reviewReasons.push('low_uncalibrated_confidence');
  if(outOfVocabulary)reviewReasons.push('insufficient_known_feature_coverage');
  const rule=deterministicCategoryRule(clean);
  if(rule)reviewReasons.push('classification_rule_applied_review_required');
  const urgency = urgencyFor(clean);
  const indicators = [...features(clean).keys()]
    .filter(feature => feature.startsWith('w:'))
    .map(feature => feature.slice(2))
    .filter(word => word.length > 2 && !STOP_WORDS.has(word));
  const keywords = [...new Set(indicators)].slice(0, 8);
  const abstained=lowConfidence||outOfVocabulary;
  const rawPrediction={category,department,confidence:Number(confidence.toFixed(4))};
  const rationale = `${rule?`A high-specificity ${rule.reason.replaceAll('_',' ')} rule suggests ${rule.category}; `:abstained?'The classifier abstained;':'The classifier generated an uncalibrated suggestion requiring human review. '}${urgency.reasons.join('; ')}`;
  return {
    configured: true,
    provider: 'janaseva-local-naive-bayes',
    result: {
      category:rule?.category||category,
      department:rule?.department||department,
      rawCategory:category,
      rawDepartment:department,
      rawPrediction,
      classificationRule:rule?.reason||null,
      keywords,
      priority: urgency.priority,
      rationale,
      confidence: Number(confidence.toFixed(4)),
      confidenceCalibrated:false,
      modelVersion: model.modelVersion,
      reviewRequired:true,
      reviewReasons,
      abstained,
      language:language.language,
      languageSupported:true,
      featureCoverage:Number(featureCoverage.toFixed(4)),
      urgencyScore: urgency.score,
      prioritySource: 'transparent-rules',
      assessmentType: 'synthetic-dataset-text-classifier'
    }
  };
}

module.exports = { classifyLocal, urgencyFor, detectLanguage, ambiguousIssue, abstentionResult };
