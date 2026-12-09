const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const DATASET = path.join(ROOT, 'data', 'complaints_dataset.csv');
const MODEL_FILE = path.join(ROOT, 'model.json');
const REPORT_FILE = path.join(ROOT, 'evaluation_report.json');
const ALPHA = 0.5;
const CHAR_WEIGHT = 0.35;

function parseCsv(source) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field.length || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
  const [header, ...records] = rows;
  return records.filter(r => r.length >= header.length).map(r => Object.fromEntries(header.map((name, i) => [name, r[i]])));
}

function normalize(text) {
  return String(text || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function features(text) {
  const clean = normalize(text);
  const words = clean.match(/[\p{L}\p{N}]+/gu) || [];
  const result = new Map();
  const add = (feature, weight = 1) => result.set(feature, (result.get(feature) || 0) + weight);
  words.forEach((word, i) => {
    add(`w:${word}`);
    if (i) add(`b:${words[i - 1]}_${word}`);
  });
  const chars = Array.from(clean.replace(/ /g, '_'));
  for (const n of [2, 3, 4]) {
    for (let i = 0; i <= chars.length - n; i++) add(`c${n}:${chars.slice(i, i + n).join('')}`, CHAR_WEIGHT);
  }
  return result;
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => { value = (value * 1664525 + 1013904223) >>> 0; return value / 0x100000000; };
}

function splitRows(rows, labelOf, seed = 42) {
  const groups = new Map();
  for (const row of rows) {
    const label = labelOf(row);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(row);
  }
  const random = seededRandom(seed);
  const train = [], test = [];
  for (const group of groups.values()) {
    const shuffled = [...group].sort(() => random() - 0.5);
    const testSize = Math.max(1, Math.round(shuffled.length * 0.2));
    test.push(...shuffled.slice(0, testSize));
    train.push(...shuffled.slice(testSize));
  }
  return { train, test };
}

function trainModel(rows, labelOf) {
  const classes = new Map();
  const vocabulary = new Set();
  for (const row of rows) {
    const label = labelOf(row);
    if (!classes.has(label)) classes.set(label, { documents: 0, total: 0, counts: Object.create(null) });
    const stats = classes.get(label);
    stats.documents++;
    for (const [feature, count] of features(row.complaint_text)) {
      vocabulary.add(feature);
      stats.counts[feature] = (stats.counts[feature] || 0) + count;
      stats.total += count;
    }
  }
  return { vocabularySize: vocabulary.size, vocabulary: [...vocabulary], totalDocuments: rows.length, classes: Object.fromEntries(classes) };
}

function probabilities(model, text) {
  const active = features(text);
  const labels = Object.keys(model.classes);
  const known = new Set(model.vocabulary);
  const logs = labels.map(label => {
    const stats = model.classes[label];
    let score = Math.log(stats.documents / model.totalDocuments);
    const denominator = stats.total + ALPHA * model.vocabularySize;
    for (const [feature, count] of active) {
      if (known.has(feature)) {
        const occurrences = stats.counts[feature] || 0;
        score += count * Math.log((occurrences + ALPHA) / denominator);
      }
    }
    return score;
  });
  const peak = Math.max(...logs);
  const exponentials = logs.map(value => Math.exp(value - peak));
  const sum = exponentials.reduce((a, b) => a + b, 0);
  return Object.fromEntries(labels.map((label, i) => [label, exponentials[i] / sum]));
}

function buildModel(rows) {
  const departmentModel = trainModel(rows, row => row.department);
  const subcategoryModels = {};
  for (const department of [...new Set(rows.map(row => row.department))].sort()) {
    subcategoryModels[department] = trainModel(rows.filter(row => row.department === department), row => row.subcategory);
  }
  return { format: 1, modelVersion: 'janaseva-complaints-nb-1', dataset: 'synthetic starter corpus', trainedRows: rows.length, alpha: ALPHA, charFeatureWeight: CHAR_WEIGHT, departmentModel, subcategoryModels };
}

function macroF1(expected, predicted) {
  const labels = [...new Set(expected)];
  return labels.reduce((sum, label) => {
    let tp = 0, fp = 0, fn = 0;
    expected.forEach((truth, i) => { if (truth === label && predicted[i] === label) tp++; else if (truth !== label && predicted[i] === label) fp++; else if (truth === label && predicted[i] !== label) fn++; });
    const p = tp / (tp + fp || 1), r = tp / (tp + fn || 1);
    return sum + (p + r ? 2 * p * r / (p + r) : 0);
  }, 0) / labels.length;
}

function predictDepartment(model, text) {
  const probs = probabilities(model, text);
  return Object.entries(probs).sort((a, b) => b[1] - a[1])[0][0];
}

function main() {
  const rows = parseCsv(fs.readFileSync(DATASET, 'utf8')).filter(row => row.complaint_text && row.department && row.subcategory);
  if (!rows.length) throw new Error('No labeled complaint rows found.');
  const { train, test } = splitRows(rows, row => row.department);
  const evaluationModel = buildModel(train);
  const trainDepartmentPredictions = train.map(row => predictDepartment(evaluationModel.departmentModel, row.complaint_text));
  const trainSubcategoryPredictions = train.map(row => {
    const department = predictDepartment(evaluationModel.departmentModel, row.complaint_text);
    return predictDepartment(evaluationModel.subcategoryModels[department], row.complaint_text);
  });
  const departmentPredictions = test.map(row => predictDepartment(evaluationModel.departmentModel, row.complaint_text));
  const subcategoryPredictions = test.map(row => {
    const department = predictDepartment(evaluationModel.departmentModel, row.complaint_text);
    return predictDepartment(evaluationModel.subcategoryModels[department], row.complaint_text);
  });
  const departmentAccuracy = departmentPredictions.filter((value, i) => value === test[i].department).length / test.length;
  const subcategoryAccuracy = subcategoryPredictions.filter((value, i) => value === test[i].subcategory).length / test.length;
  const report = {
    dataset: 'Synthetic teammate starter dataset; not real citizen data',
    rows: rows.length,
    trainRows: train.length,
    testRows: test.length,
    split: 'stratified by department, deterministic seed 42',
    trainingDepartmentAccuracy: Number((trainDepartmentPredictions.filter((value, i) => value === train[i].department).length / train.length).toFixed(4)),
    trainingSubcategoryAccuracy: Number((trainSubcategoryPredictions.filter((value, i) => value === train[i].subcategory).length / train.length).toFixed(4)),
    departmentAccuracy: Number(departmentAccuracy.toFixed(4)),
    departmentMacroF1: Number(macroF1(test.map(row => row.department), departmentPredictions).toFixed(4)),
    subcategoryAccuracy: Number(subcategoryAccuracy.toFixed(4)),
    subcategoryMacroF1: Number(macroF1(test.map(row => row.subcategory), subcategoryPredictions).toFixed(4)),
    limitation: 'Held-out metrics on synthetic examples do not estimate real-world performance; review every suggestion.'
  };
  const finalModel = buildModel(rows);
  fs.writeFileSync(MODEL_FILE, JSON.stringify(finalModel));
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}

module.exports = { features, normalize, probabilities, trainModel, parseCsv, splitRows };
if (require.main === module) require('./train-v2.cjs').main();
