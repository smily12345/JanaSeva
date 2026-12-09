const CATEGORY_ALIASES = Object.freeze({
  'electricity outage': 'Electricity Outage',
  'power outage': 'Electricity Outage',
  'electrical infrastructure': 'Electricity Outage',
  'streetlight failure': 'Roads and Streetlights',
  'roads and streetlights': 'Roads and Streetlights',
  'water supply': 'Water Supply',
  'water shortage': 'Water Supply',
  'water quality': 'Water Supply',
  'pipeline damage': 'Water Supply',
  'water leakage': 'Water Supply',
  'potholes': 'Roads and Streetlights',
  'road damage': 'Roads and Streetlights',
  'road maintenance': 'Roads and Streetlights',
  'damaged footpaths': 'Roads and Streetlights',
  'waste management': 'Waste Management',
  'garbage collection': 'Waste Management',
  'public cleanliness': 'Waste Management',
  'drainage overflow': 'Waste Management',
  'sewage problem': 'Waste Management',
  'public health': 'Public Health',
  'mosquito problem': 'Public Health',
  'public health concern': 'Public Health',
  'unhygienic public area': 'Public Health'
});

const normalizeLabel = value => String(value || '').normalize('NFC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');

function resolveCategoryPrediction(rawCategory, categories) {
  const raw = String(rawCategory || '').trim();
  const canonicalName = CATEGORY_ALIASES[normalizeLabel(raw)];
  if (!canonicalName) return { mapped: false, category: null, reason: 'unmapped_category' };
  const matches = categories.filter(category => normalizeLabel(category.name) === normalizeLabel(canonicalName));
  if (matches.length !== 1) return { mapped: false, category: null, reason: matches.length ? 'ambiguous_category_mapping' : 'category_not_active' };
  const category = matches[0];
  if (!category.active) return { mapped: false, category: null, reason: 'category_not_active' };
  if (!category.department || category.department.active === false) return { mapped: false, category: null, reason: 'active_department_not_found' };
  return { mapped: true, category, reason: null };
}

module.exports = { CATEGORY_ALIASES, normalizeLabel, resolveCategoryPrediction };
