// Offline, deterministic enrichment. Derives new fields from the columns it recognises
// and never guesses: if a field cannot be worked out it is simply left out. This is NOT AI -
// it is the "rules" provider and the fallback whenever Gemini cannot be used.
const { detectColumns, findColumn, isBlank } = require('./clean');

const INDUSTRIES = {
  Technology: 'tech software cloud data digital systems infotech cyber networks labs ai it saas robotics analytics',
  Finance: 'bank capital finance financial finserv fin insurance invest wealth credit fund payments securities',
  Healthcare: 'hospital hospitals health healthcare pharma clinic medical biotech diagnostics wellness',
  Education: 'school academy university college institute edu education learning classes',
  Retail: 'retail mart store stores shop fashion mall commerce bazaar',
  'Food & Beverage': 'foods food restaurant cafe beverage beverages kitchen bakery dairy',
  Manufacturing: 'industries manufacturing steel motors auto textiles chemicals engineering plastics',
  'Real Estate': 'realty estate properties builders developers infra construction housing',
  'Logistics & Transport': 'logistics transport cargo freight shipping courier airlines travels',
  'Media & Entertainment': 'media studios entertainment news films pictures productions',
  Consulting: 'consulting consultants advisors advisory associates partners',
};
const SENIORITY = [
  ['C-Level', /\b(ceo|cto|cfo|coo|cmo|cio|cso|ciso|chief|founder|co-?founder|owner|president|managing director|md)\b/i],
  ['VP', /\b(vp|svp|evp|avp|vice president)\b/i],
  ['Director', /\bdirector\b/i],
  ['Head', /\bhead\b/i],
  ['Manager', /\b(manager|mgr)\b/i],
  ['Lead', /\b(lead|team lead|supervisor)\b/i],
  ['Senior', /\b(senior|sr|principal|staff)\b/i],
  ['Intern', /\b(intern|trainee|apprentice)\b/i],
  ['Junior', /\b(junior|jr|associate|assistant|graduate)\b/i],
];
const DEPARTMENTS = [
  ['Executive', /\b(ceo|founder|co-?founder|owner|president|managing director)\b/i],
  ['Engineering', /\b(engineer|engineering|developer|programmer|sde|sdet|devops|sre|architect|cto|software|backend|frontend|full ?stack)\b/i],
  ['Data & Analytics', /\b(data|analyst|analytics|scientist|ml|machine learning|bi)\b/i],
  ['Product', /\b(product|pm)\b/i],
  ['Design', /\b(design|designer|ux|ui|creative)\b/i],
  ['Sales', /\b(sales|business development|bdm|bd|account executive|account manager)\b/i],
  ['Marketing', /\b(marketing|seo|brand|growth|content|cmo|social media)\b/i],
  ['Human Resources', /\b(hr|human resources|talent|recruiter|recruitment|people)\b/i],
  ['Finance', /\b(finance|financial|accountant|accounts|accounting|cfo|audit|auditor|treasury)\b/i],
  ['Operations', /\b(operations|ops|supply chain|logistics|coo|procurement)\b/i],
  ['Customer Support', /\b(support|customer success|customer service|helpdesk)\b/i],
  ['Legal', /\b(legal|counsel|compliance|advocate|lawyer)\b/i],
];
const FREE_MAIL = new Set('gmail.com yahoo.com yahoo.in outlook.com hotmail.com live.com icloud.com aol.com proton.me protonmail.com rediffmail.com zoho.com gmx.com'.split(' '));
const IN = (state) => ({ state, country: 'India' });
const CITIES = {
  bengaluru: IN('Karnataka'), bangalore: IN('Karnataka'), mysuru: IN('Karnataka'), mumbai: IN('Maharashtra'), pune: IN('Maharashtra'),
  nagpur: IN('Maharashtra'), delhi: IN('Delhi'), 'new delhi': IN('Delhi'), noida: IN('Uttar Pradesh'), ghaziabad: IN('Uttar Pradesh'),
  lucknow: IN('Uttar Pradesh'), kanpur: IN('Uttar Pradesh'), mathura: IN('Uttar Pradesh'), agra: IN('Uttar Pradesh'),
  gurgaon: IN('Haryana'), gurugram: IN('Haryana'), faridabad: IN('Haryana'), chandigarh: IN('Chandigarh'), hyderabad: IN('Telangana'),
  chennai: IN('Tamil Nadu'), coimbatore: IN('Tamil Nadu'), kolkata: IN('West Bengal'), ahmedabad: IN('Gujarat'), surat: IN('Gujarat'),
  jaipur: IN('Rajasthan'), indore: IN('Madhya Pradesh'), bhopal: IN('Madhya Pradesh'), kochi: IN('Kerala'), thiruvananthapuram: IN('Kerala'), patna: IN('Bihar'),
  london: { state: 'England', country: 'United Kingdom' }, 'new york': { state: 'New York', country: 'United States' },
  'san francisco': { state: 'California', country: 'United States' }, singapore: { state: null, country: 'Singapore' },
  dubai: { state: 'Dubai', country: 'United Arab Emirates' }, toronto: { state: 'Ontario', country: 'Canada' }, sydney: { state: 'New South Wales', country: 'Australia' },
};
const DIAL = { 91: 'India', 44: 'United Kingdom', 971: 'United Arab Emirates', 65: 'Singapore', 61: 'Australia', 49: 'Germany', 33: 'France', 1: 'United States/Canada' };
const WEIGHTS = { email: 30, phone: 20, name: 15, company: 15, designation: 10, location: 10 };

const industryOf = (company) => {
  const words = String(company).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (const [industry, list] of Object.entries(INDUSTRIES))
    if (list.split(' ').some((k) => words.some((w) => (k.length >= 4 ? w === k || w.startsWith(k) : w === k)))) return industry;
  return null;
};
const firstMatch = (rules, text) => rules.find(([, re]) => re.test(text))?.[0] ?? null;

const countryFromPhone = (phone) => {
  if (typeof phone !== 'string' || !phone.startsWith('+')) return null;
  for (const n of [3, 2, 1]) if (DIAL[phone.slice(1, 1 + n)]) return DIAL[phone.slice(1, 1 + n)];
  return null;
};

const deriveFields = (record) => {
  const keys = Object.keys(record);
  const det = detectColumns(keys);
  const out = {};
  const add = (k, v) => v != null && !(k in record) && (out[k] = v); // never overwrite the file's own columns

  const [company, title, email, phone] = ['company', 'designation', 'email', 'phone'].map((t) => findColumn(det, t));
  if (company && !isBlank(record[company])) add('industry', industryOf(record[company]));
  if (title && !isBlank(record[title])) {
    add('seniority', firstMatch(SENIORITY, String(record[title])) || 'Individual Contributor');
    add('department', firstMatch(DEPARTMENTS, String(record[title])));
  }

  let domain = null;
  if (email && typeof record[email] === 'string' && record[email].includes('@')) {
    domain = record[email].split('@')[1].toLowerCase();
    add('email_type', FREE_MAIL.has(domain) ? 'personal' : 'work');
  }

  let country = null;
  for (const k of keys) {
    if (det[k] !== 'location' || isBlank(record[k])) continue;
    const known = CITIES[String(record[k]).split(',')[0].trim().toLowerCase()];
    if (known) {
      add('state', known.state);
      country = known.country;
      break;
    }
  }
  add('country', country || (phone ? countryFromPhone(record[phone]) : null));

  // Weighted completeness of the columns the file actually has
  const present = Object.keys(WEIGHTS).filter((t) => findColumn(det, t));
  if (present.length) {
    let earned = 0;
    let possible = 0;
    const notes = [];
    for (const t of present) {
      possible += WEIGHTS[t];
      if (keys.some((k) => det[k] === t && !isBlank(record[k]))) earned += WEIGHTS[t];
      else notes.push(`missing ${t}`);
    }
    if (domain && FREE_MAIL.has(domain) && company && !isBlank(record[company])) notes.push(`personal email address (${domain}) used for a work contact`);
    add('data_quality_score', Math.round((earned / possible) * 100));
    add('data_quality_notes', notes);
  }
  return out;
};

module.exports = { deriveFields };
