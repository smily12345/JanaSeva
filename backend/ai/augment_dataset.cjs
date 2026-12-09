const fs = require('node:fs');
const path = require('node:path');
const { parseCsv } = require('./train.cjs');

const OUTPUT_DIR = path.resolve(process.env.JANASEVA_AI_OUTPUT_DIR || path.join(__dirname, 'data'));
const DATASET = path.join(OUTPUT_DIR, 'complaints_dataset_v2.csv');
const EVALUATION = path.join(OUTPUT_DIR, 'evaluation_challenges.csv');
const ORIGINAL = path.join(__dirname, 'archive', '2026-12-08-classifier-improvement', 'complaints_dataset.original.csv');
const DEPARTMENT = {
  'Electricity Outage': 'Electricity',
  'Public Health': 'Health Services',
  'Roads and Streetlights': 'Public Works',
  'Waste Management': 'Municipal Services',
  'Water Supply': 'Water and Sanitation'
};
const ALIASES = {
  'Power Outage':'Electricity Outage','Electrical Infrastructure':'Electricity Outage','Streetlight Failure':'Roads and Streetlights',
  'Water Shortage':'Water Supply','Water Quality':'Water Supply','Pipeline Damage':'Water Supply','Water Leakage':'Water Supply',
  'Potholes':'Roads and Streetlights','Road Damage':'Roads and Streetlights','Road Maintenance':'Roads and Streetlights','Damaged Footpaths':'Roads and Streetlights',
  'Garbage Collection':'Waste Management','Public Cleanliness':'Waste Management','Drainage Overflow':'Waste Management','Sewage Problem':'Waste Management',
  'Mosquito Problem':'Public Health','Public Health Concern':'Public Health','Unhygienic Public Area':'Public Health'
};
const phrases = {
  English: {
    'Electricity Outage':['the power went off across our block','there is no electricity after a transformer fault','our lane has had a power cut since evening','the electric supply keeps dropping every few minutes','a damaged cable has left nearby homes without power','the streetlights are out and the road is dark','a pole wire is sparking beside occupied homes','the electricity outage has stopped our water pump'],
    'Public Health':['mosquitoes are breeding in stagnant water near homes','several children nearby have developed a high fever','a public clinic has unsafe waste around its entrance','people are falling sick after a suspected local outbreak','the community health centre has been closed without notice','a dirty public area is causing illness among residents','open sewage is creating a serious health risk','many residents need help with a spreading fever'],
    'Roads and Streetlights':['deep potholes are damaging vehicles on the main road','a broken footpath is unsafe for older pedestrians','the road surface has collapsed after the heavy rain','streetlights along our lane stay dark after sunset','loose paving stones are blocking the walking path','large road cracks are getting worse near the school','several street lamps have stopped working','a dangerous crater has opened near the bus stop'],
    'Waste Management':['garbage has not been collected from our street for days','overflowing bins are attracting stray animals','rubbish is being dumped beside the public market','a pile of waste is blocking the neighbourhood entrance','household garbage is left scattered after collection','the public bin has been full for over a week','waste is accumulating beside the community hall','uncollected trash is creating a bad smell nearby'],
    'Water Supply':['our taps have been dry for three days','the drinking water has a muddy smell and colour','a water pipeline is leaking across the street','water pressure is too low for households to fill tanks','the supply stopped without warning this morning','a burst water pipe is flooding the nearby lane','families have no clean water for daily use','the water line has been damaged near our homes']
  },
  'Telugu script': {
    'Electricity Outage':['మా ప్రాంతంలో విద్యుత్ సరఫరా నిలిచిపోయింది','రాత్రి నుంచి మా వీధిలో కరెంటు లేదు','ట్రాన్స్‌ఫార్మర్ సమస్యతో ఇళ్లకు విద్యుత్ రావడం లేదు','విద్యుత్ సరఫరా తరచూ ఆగిపోతోంది','తెగిన విద్యుత్ తీగ దగ్గర స్పార్కులు వస్తున్నాయి','మా వీధి దీపాలు రాత్రి వెలగడం లేదు','కరెంటు లేక నీటి మోటారు పనిచేయడం లేదు','మా కాలనీలో విద్యుత్ సమస్యను వెంటనే సరిచేయండి'],
    'Public Health':['నిలిచిన నీటిలో దోమలు పెరిగి ప్రజలు అనారోగ్యానికి గురవుతున్నారు','చాలా మంది పిల్లలకు జ్వరం వస్తోంది','ప్రభుత్వ ఆరోగ్య కేంద్రం వద్ద పరిసరాలు అపరిశుభ్రంగా ఉన్నాయి','మా ప్రాంతంలో జ్వరాలు వేగంగా వ్యాపిస్తున్నాయి','ఆరోగ్య కేంద్రం ఈరోజు తెరవలేదు దయచేసి పరిశీలించండి','చెత్త వల్ల ప్రజలకు ఆరోగ్య సమస్యలు వస్తున్నాయి','మురుగు నీటి వల్ల వ్యాధులు వ్యాపించే ప్రమాదం ఉంది','చాలా మంది నివాసితులకు వైద్య సహాయం అవసరం'],
    'Roads and Streetlights':['మా ప్రధాన రోడ్డులో పెద్ద గుంతలు ఉన్నాయి','కాలిబాట విరిగి నడవడానికి ప్రమాదంగా ఉంది','వర్షం తరువాత రోడ్డు బాగా దెబ్బతింది','మా వీధిలో రాత్రిపూట వీధి దీపాలు వెలగడం లేదు','పాఠశాల దగ్గర రోడ్డుపై లోతైన గుంత ఏర్పడింది','విరిగిన రాళ్లు కాలిబాటను అడ్డుకుంటున్నాయి','చాలా వీధి దీపాలు పనిచేయడం లేదు','బస్ నిలయం దగ్గర రోడ్డుపై పెద్ద గుంత ఉంది'],
    'Waste Management':['మా వీధిలో చాలా రోజులుగా చెత్త సేకరించడం లేదు','చెత్త కుండీలు నిండిపోయి చెత్త బయట పడుతోంది','మార్కెట్ పక్కన చెత్తను ఎవరో వేస్తున్నారు','మా కాలనీ ప్రవేశం దగ్గర చెత్త పేరుకుపోయింది','చెత్త సేకరణ తర్వాత కూడా రోడ్డుపై మిగిలిపోతోంది','ప్రజా చెత్త కుండీ వారం రోజులుగా నిండే ఉంది','సామాజిక భవనం పక్కన వ్యర్థాలు పేరుకున్నాయి','చెత్త వల్ల మా ప్రాంతంలో దుర్వాసన వస్తోంది'],
    'Water Supply':['మా కుళాయిల్లో మూడు రోజులుగా నీరు రావడం లేదు','తాగే నీరు మురికిగా వాసనతో వస్తోంది','వీధిలో నీటి పైపు లీక్ అవుతోంది','నీటి ఒత్తిడి తక్కువగా ఉండటంతో ట్యాంకులు నిండడం లేదు','ఈ ఉదయం నుంచి నీటి సరఫరా ఆగిపోయింది','పగిలిన నీటి పైపు వల్ల వీధిలో నీరు నిలిచింది','కుటుంబాలకు శుభ్రమైన తాగునీరు అందడం లేదు','మా ఇళ్ల దగ్గర నీటి పైపు దెబ్బతింది']
  },
  'Roman Telugu': {
    'Electricity Outage':['maa area lo current poindi','raatiri nunchi maa veedhilo karentu ledu','transformer problem valla illaki power raavatledu','current supply frequent ga aagipothondi','tegina wire daggara sparks vastunnayi','maa street lights raatri velagatledu','current ledu kabatti water motor pani cheyatledu','maa colony lo power cut ni ventane solve cheyandi'],
    'Public Health':['nilichina neellalo domalu perigayi, janalu jwaram tho unnaru','chala mandi pillalaki high fever vachindi','government clinic entrance daggara paristhithi dirty ga undi','maa area lo fever fast ga spread avutondi','health centre ivala open cheyaledu, please check','chetta valla residents ki health problem vastondi','murugu neeru valla diseases spread ayye risk undi','chala mandi ki doctor help avasaram'],
    'Roads and Streetlights':['main road meeda deep potholes unnayi','footpath pagilipoyi nadavadaniki danger ga undi','heavy rain tarvata road damage ayyindi','maa lane lo streetlights night velagatledu','school daggara road lo pedda gunta undi','broken stones valla walking path block ayyindi','chala street lamps work cheyatledu','bus stop daggara road meeda pedda crater undi'],
    'Waste Management':['maa street lo days nunchi garbage collect cheyatledu','bins full ayi chetta bayataki padutondi','market pakkana rubbish dump chestunnaru','colony entrance daggara waste pile ayyindi','collection tarvata kuda garbage road meeda undi','public dustbin oka week nunchi full ga undi','community hall pakkana waste perukupoyindi','uncollected trash valla bad smell vastondi'],
    'Water Supply':['maa taps lo three days nunchi water ravatledu','drinking water muddy ga smell vastondi','street lo water pipeline leak avutondi','water pressure low ga undi tanks fill avatledu','ee morning nunchi supply aagipoyindi','burst pipe valla lane lo water flood ayyindi','families ki clean drinking water ledu','maa houses daggara water line damage ayyindi']
  },
  'Telugu-English mixed': {
    'Electricity Outage':['maa area lo power outage undi, current restore cheyandi','transformer issue valla homes ki electricity raavatledu','raatiri nunchi maa lane lo power cut continue avutondi','electric supply frequent ga trip avutondi, please inspect','damaged cable daggara sparks unnayi, urgent ga repair cheyandi','maa street lights not working after sunset','current ledu kabatti water pump run avatledu','colony lo electricity outage ni fix cheyandi'],
    'Public Health':['stagnant water lo mosquitoes perigayi, health issue vastondi','maa area lo children ki fever undi, please health team pampandi','public clinic entrance chala unhygienic ga undi','fever outbreak valla residents sick avutunnaru','health centre closed undi, please check the service','dirty public area valla people ki illness vastondi','sewage exposure is a health risk, janalu ibbandi padutunnaru','residents ki medical help urgent ga kavali'],
    'Roads and Streetlights':['main road meeda potholes unnayi, repair cheyandi','footpath broken ga undi, pedestrians ki danger','rain tarvata road surface damage ayyindi','maa lane streetlights night lo work avatledu','school near road lo deep pothole undi','loose stones valla walking path block ayyindi','street lamps several days nunchi off unnayi','bus stop daggara road crater ni fix cheyandi'],
    'Waste Management':['maa street garbage days nunchi collect cheyatledu','bins overflowing, please sanitation team pampandi','market pakkana rubbish dump chestunnaru','colony entrance lo waste pile ayyindi, clear cheyandi','collection tarvata kuda trash road meeda migilipoyindi','public bin one week nunchi full ga undi','community hall pakkana waste accumulate avutondi','uncollected garbage valla bad smell vastondi'],
    'Water Supply':['maa area lo water supply three days nunchi ledu','drinking water muddy ga undi, quality check cheyandi','street lo pipeline leak valla water waste avutondi','low pressure valla home tanks fill avatledu','ee morning nunchi water supply stop ayyindi','burst water pipe valla lane flood ayyindi','families ki clean water available ledu','house daggara water line damaged ayyindi']
  }
};

const frames = {
  English: [x=>`Please inspect ${x} in our neighbourhood.`,x=>`For several days, ${x}; residents need help.`,x=>`I am reporting ${x} near our homes. Kindly send the right team.`,x=>`Since yesterday, ${x}. Please resolve it soon.`,x=>`Could the responsible department check this? ${x}.`,x=>`Hi, ${x}. It is affecting our whole lane.`,x=>`Residents say ${x}, and the situation is getting worse.`,x=>`Pls fix ${x}. Its been going on for days.`],
  'Telugu script': [x=>`దయచేసి మా ప్రాంతంలో పరిశీలించండి: ${x}.`,x=>`చాలా రోజులుగా ${x}; నివాసితులు ఇబ్బంది పడుతున్నారు.`,x=>`మా ఇళ్ల దగ్గర సమస్య ఉంది: ${x}. సంబంధిత బృందాన్ని పంపండి.`,x=>`నిన్నటి నుంచి ${x}. త్వరగా పరిష్కరించండి.`,x=>`ఈ సమస్యను సంబంధిత శాఖ పరిశీలించగలదా? ${x}.`,x=>`మా వీధిలో ${x}. అందరికీ ఇబ్బందిగా ఉంది.`,x=>`నివాసితులు చెబుతున్నది: ${x}. పరిస్థితి మరింత తీవ్రమవుతోంది.`,x=>`దయచేసి త్వరగా సరిచేయండి. ${x}.`],
  'Roman Telugu': [x=>`dayachesi maa area lo check cheyandi: ${x}.`,x=>`chala rojula nunchi ${x}; residents ibbandi padutunnaru.`,x=>`maa illu daggara problem undi: ${x}. team ni pampandi.`,x=>`ninna nunchi ${x}. tvaraga solve cheyandi.`,x=>`related department please inspect cheyandi. ${x}.`,x=>`maa lane lo ${x}. andariki problem avutondi.`,x=>`residents cheptunnaru: ${x}. situation worse avutondi.`,x=>`pls fast ga fix cheyandi. ${x}.`],
  'Telugu-English mixed': [x=>`Please check maa area lo: ${x}.`,x=>`Several days nunchi ${x}; residents are affected.`,x=>`I am reporting this near our homes: ${x}. team pampandi.`,x=>`Yesterday nunchi ${x}. Please resolve quickly.`,x=>`Responsible department please inspect: ${x}.`,x=>`Hi, ${x}. Maa lane lo everyone ki issue avutondi.`,x=>`Residents report ${x}, situation getting worse.`,x=>`Pls fix cheyandi: ${x}. It is continuing for days.`]
};

const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
const writeCsv = (file, headers, rows) => fs.writeFileSync(file, [headers.join(','), ...rows.map(row=>headers.map(key=>csvCell(row[key])).join(','))].join('\n')+'\n', 'utf8');

function main() {
  fs.mkdirSync(OUTPUT_DIR,{recursive:true});
  const old = parseCsv(fs.readFileSync(ORIGINAL, 'utf8'));
  const rows = [], challenges = [];
  const occurrence = new Map();
  for (const row of old) {
    const raw = row.subcategory || row.category || '';
    const category = ALIASES[raw];
    if (!category) {
      challenges.push({case_id:row.complaint_id,complaint_text:row.complaint_text,language:row.language,expected:'ABSTAIN',reason:'legacy unclassified synthetic example',source:'synthetic_legacy'});
      continue;
    }
    const familyKey=`${raw}|${row.language}`;
    const index=occurrence.get(familyKey)||0;occurrence.set(familyKey,index+1);
    rows.push({example_id:row.complaint_id,complaint_text:row.complaint_text,language:row.language,category,department:DEPARTMENT[category],source:'synthetic_legacy',group_id:`legacy-${raw}-${index}`});
  }
  let id=1;
  for (const language of Object.keys(phrases)) for (let family=0;family<8;family++) for (const category of Object.keys(DEPARTMENT)) {
    const phrase=phrases[language][category][family];
    const issue=language==='English'&&family===7?phrase.replace('Pls','plz'):phrase;
    rows.push({example_id:`SYNNEW${String(id++).padStart(4,'0')}`,complaint_text:frames[language][family](issue),language,category,department:DEPARTMENT[category],source:'synthetic_generated',group_id:`generated-template-${family}`});
  }
  const ambiguous = [
    ['AMB001','A burst water pipe flooded the road while a live electrical wire is sparking beside homes.','English'],
    ['AMB002','maa lane lo water pipeline burst ayyindi and live current wire sparks vastunnayi','Roman Telugu'],
    ['AMB003','నీటి పైపు పగిలి రోడ్డుపై నీరు చేరింది, పక్కనే విద్యుత్ తీగ స్పార్కులు వస్తున్నాయి','Telugu script'],
    ['AMB004','water leak undi మరియు road lo pothole kuda undi, rendu issues inspect cheyandi','Telugu-English mixed'],
    ['AMB005','The report says “something is wrong near the market” but gives no identifiable service or issue.','English']
  ];
  for(const [case_id,complaint_text,language] of ambiguous)challenges.push({case_id,complaint_text,language,expected:'ABSTAIN',reason:'ambiguous or insufficiently specific synthetic challenge',source:'synthetic_generated'});
  const hindi = [
    ['HIN001','हमारे इलाके में तीन दिनों से पानी की आपूर्ति नहीं हो रही है।','Hindi / Devanagari'],
    ['HIN002','हमारी गली में रात से बिजली नहीं है। कृपया इसे ठीक करें।','Hindi / Devanagari'],
    ['HIN003','सड़क पर बड़े गड्ढे हो गए हैं।','Hindi / Devanagari']
  ];
  for(const [case_id,complaint_text,language] of hindi)challenges.push({case_id,complaint_text,language,expected:'ABSTAIN',reason:'unsupported language must be rejected',source:'synthetic_generated'});
  writeCsv(DATASET,['example_id','complaint_text','language','category','department','source','group_id'],rows);
  writeCsv(EVALUATION,['case_id','complaint_text','language','expected','reason','source'],challenges);
  console.log(JSON.stringify({trainingExamples:rows.length,legacyAmbiguousMovedToEvaluation:challenges.filter(x=>x.source==='synthetic_legacy').length,generatedExamples:rows.length-old.length+challenges.filter(x=>x.source==='synthetic_legacy').length,evaluationChallenges:challenges.length,allSynthetic:true}));
}
if(require.main===module)main();
module.exports={main,DEPARTMENT,ALIASES};
