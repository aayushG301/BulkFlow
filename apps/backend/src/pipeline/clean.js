// Row cleaning & validation. Pure functions, no I/O: a whole batch is processed in microseconds.
const cfg = require('../config');

const ALIASES = {
  name: 'name fullname contactname customername leadname personname clientname',
  email: 'email emailaddress emailid mail mailid workemail',
  phone: 'phone phonenumber phoneno mobile mobilenumber mobileno contact contactnumber contactno cell cellphone telephone tel whatsapp',
  company: 'company companyname organization organisation org employer firm business businessname',
  designation: 'designation jobtitle title role position jobrole jobposition',
  location: 'location city town place address region state country',
};
const TYPE_BY_HEADER = {};
for (const [type, words] of Object.entries(ALIASES)) for (const w of words.split(' ')) TYPE_BY_HEADER[w] = type;

const ACRONYMS = new Set('ceo cto cfo coo cmo cio cso ciso vp svp evp avp hr qa ui ux it sde sdet pm seo sre ai ml bd bdm sdr crm erp'.split(' '));
const SMALL_WORDS = new Set(['of', 'and', 'the', 'in', 'for', 'at', 'to', '&']);
const COMPANY_SUFFIX = { pvt: 'Pvt', ltd: 'Ltd', llc: 'LLC', llp: 'LLP', inc: 'Inc', corp: 'Corp', co: 'Co', plc: 'PLC', gmbh: 'GmbH', ag: 'AG' };
const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'miss', 'dr', 'prof', 'shri', 'smt', 'sir']);
const DOMAIN_FIXES = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com',
  'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com',
};

const rowError = (message, code) => Object.assign(new Error(message), { code });

// ---- text helpers
const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const cleanText = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return v;
  const t = v.replace(/\s+/g, ' ').trim();
  return t === '' ? null : t;
};
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w);
const titleCase = (s) =>
  typeof s !== 'string'
    ? s
    : s.split(' ').map((w) => w.split(/([-'’.])/).map((p) => (/^[-'’.]$/.test(p) ? p : cap(p))).join('')).join(' ');

const cleanName = (v) => titleCase(cleanText(v));
const cleanLocation = (v) => {
  const t = cleanText(v);
  return typeof t === 'string' ? titleCase(t.replace(/\s*,\s*/g, ', ').replace(/^,\s*|,\s*$/g, '').trim()) : t;
};
const cleanDesignation = (v) => {
  const t = cleanText(v);
  if (typeof t !== 'string') return t;
  return t
    .split(' ')
    .map((w, i) => {
      const bare = w.toLowerCase().replace(/[^a-z&]/g, '');
      if (ACRONYMS.has(bare)) return w.toUpperCase();
      if (i > 0 && SMALL_WORDS.has(bare)) return w.toLowerCase();
      return titleCase(w);
    })
    .join(' ');
};
// Only fixes names that are clearly all-lower or ALL-UPPER; "eBay" / "McKinsey & Company" are left alone
const cleanCompany = (v) => {
  const t = cleanText(v);
  if (typeof t !== 'string' || !/[a-z]/i.test(t)) return t;
  const lower = t === t.toLowerCase();
  const upper = t === t.toUpperCase();
  if (!lower && !upper) return t;
  if (upper && !t.includes(' ') && t.length <= 4) return t; // IBM
  return t
    .split(' ')
    .map((w) => {
      const s = COMPANY_SUFFIX[w.toLowerCase().replace(/[^a-z]/g, '')];
      return s ? w.replace(/[a-z]+/i, s) : titleCase(w);
    })
    .join(' ');
};

// ---- email
const EMAIL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

const normalizeEmail = (raw) => {
  const text = cleanText(raw);
  if (text === null) return { value: null, changes: [], error: null };
  const changes = [];
  let email = String(text).replace(/^mailto:/i, '').replace(/\s+/g, '');
  if (email !== text) changes.push('email cleaned of spaces');
  if (email !== email.toLowerCase()) changes.push('email lowercased');
  email = email.toLowerCase();
  const [local, domain] = email.split('@');
  if (domain && DOMAIN_FIXES[domain]) {
    changes.push(`email domain typo fixed (${domain} → ${DOMAIN_FIXES[domain]})`);
    email = `${local}@${DOMAIN_FIXES[domain]}`;
  }
  const error = email.length > 254 || !EMAIL_RE.test(email) ? `"${text}" is not a valid email address` : null;
  return { value: email, changes, error };
};

// ---- phone: returns E.164-style "+<country><number>"
const normalizePhone = (raw, cc = '91') => {
  const text = cleanText(raw);
  if (text === null) return { value: null, changes: [], warnings: [], error: null };
  const original = String(text);
  const base = original.replace(/\s*(?:ext\.?|extension|x)\s*\d+$/i, '').trim();
  const intl = base.startsWith('+') || base.startsWith('00');
  let digits = base.replace(/\D/g, '');
  if (base.startsWith('00')) digits = digits.slice(2);

  const warnings = [];
  const fail = (m) => ({ value: original, changes: [], warnings, error: m });
  let out;

  if (intl) {
    if (digits.length < 8 || digits.length > 15) return fail(`"${original}" is not a valid international phone number`);
    out = `+${digits}`;
  } else {
    if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1); // national trunk prefix
    if (digits.length > 11) digits = digits.replace(/^0+/, '');
    if (digits.length === 10) out = `+${cc}${digits}`;
    else if (digits.length === cc.length + 10 && digits.startsWith(cc)) out = `+${digits}`;
    else if (digits.length >= 11 && digits.length <= 15) {
      out = `+${digits}`;
      warnings.push(`phone "${original}" assumed to already include a country code`);
    } else return fail(`"${original}" is not a valid phone number`);
  }
  if (out.startsWith('+91') && out.length === 13 && !/[6-9]/.test(out[3])) return fail(`"${original}" is not a valid Indian mobile number`);
  return { value: out, changes: out !== original ? ['phone normalised to international format'] : [], warnings, error: null };
};

const splitName = (full) => {
  if (typeof full !== 'string' || !full.trim()) return {};
  const parts = full.split(' ').filter((p) => !HONORIFICS.has(p.toLowerCase().replace(/\./g, '')));
  return parts.length ? { first: parts[0], last: parts.length > 1 ? parts.at(-1) : null } : {};
};

// ---- column detection (cached: every row in a file shares the same headers)
const cache = new Map();
const detectColumns = (keys) => {
  const sig = keys.join('\u0001');
  let d = cache.get(sig);
  if (!d) {
    d = {};
    for (const k of keys) {
      const type = TYPE_BY_HEADER[String(k).toLowerCase().replace(/[^a-z0-9]/g, '')];
      if (type) d[k] = type;
    }
    if (cache.size > 50) cache.clear();
    cache.set(sig, d);
  }
  return d;
};
const findColumn = (detected, type) => Object.keys(detected).find((k) => detected[k] === type);

// ---- duplicates: the first row with an email / phone wins, later ones are rejected
const createTracker = () => {
  const emails = new Map();
  const phones = new Map();
  return {
    find: ({ email, phone }) =>
      (email && emails.has(email) && { rowNum: emails.get(email), field: 'email' }) ||
      (phone && phones.has(phone) && { rowNum: phones.get(phone), field: 'phone number' }) ||
      null,
    add: ({ email, phone }, rowNum) => {
      if (email && !emails.has(email)) emails.set(email, rowNum);
      if (phone && !phones.has(phone)) phones.set(phone, rowNum);
    },
  };
};

// Rebuild a tracker from rows finished in an earlier run (used when retrying)
const seedTracker = (tracker, done) => {
  for (const { rowNum, processedData: d } of done) {
    if (!d || typeof d !== 'object') continue;
    const det = detectColumns(Object.keys(d));
    const ek = findColumn(det, 'email');
    const pk = findColumn(det, 'phone');
    tracker.add({ email: ek ? d[ek] : null, phone: pk ? d[pk] : null }, rowNum);
  }
  return tracker;
};

// ---- the main entry: cleans one row or throws an error carrying a `.code`
const TIDY = { name: cleanName, location: cleanLocation, designation: cleanDesignation, company: cleanCompany };

const processRow = (row, { tracker, rowNum, countryCode = cfg.DEFAULT_PHONE_COUNTRY_CODE } = {}) => {
  if (!row || typeof row !== 'object') throw rowError('Processing data must be an object', 'INVALID_PROCESSING_DATA');
  const keys = Object.keys(row);
  if (keys.every((k) => isBlank(row[k]))) throw rowError('Row is empty', 'EMPTY_DATA');

  const detected = detectColumns(keys);
  const out = {};
  const changes = [];
  const warnings = [];

  for (const key of keys) {
    const raw = row[key];
    const type = detected[key];
    let value;

    if (type === 'email') {
      const r = normalizeEmail(raw);
      if (r.error) throw rowError(`${key}: ${r.error}`, 'INVALID_EMAIL');
      value = r.value;
      r.changes.forEach((c) => changes.push(`${key}: ${c}`));
    } else if (type === 'phone') {
      const r = normalizePhone(raw, countryCode);
      if (r.error) throw rowError(`${key}: ${r.error}`, 'INVALID_PHONE');
      value = r.value;
      r.changes.forEach((c) => changes.push(`${key}: ${c}`));
      r.warnings.forEach((w) => warnings.push(`${key}: ${w}`));
    } else {
      value = TIDY[type] ? TIDY[type](raw) : cleanText(raw);
      if (value !== raw && !(isBlank(raw) && value === null)) changes.push(`${key}: tidied`);
    }
    out[key] = value;
    if (type && isBlank(value)) warnings.push(`${key}: no value provided`);
  }

  const emailKey = findColumn(detected, 'email');
  const phoneKey = findColumn(detected, 'phone');
  const nameKey = findColumn(detected, 'name');
  const email = emailKey ? out[emailKey] : null;
  const phone = phoneKey ? out[phoneKey] : null;
  if ((emailKey || phoneKey) && !email && !phone) warnings.push('no email or phone - this contact cannot be reached');

  if (tracker) {
    const dup = tracker.find({ email, phone });
    if (dup) throw rowError(`Duplicate of row ${dup.rowNum} (same ${dup.field})`, 'DUPLICATE_ROW');
    tracker.add({ email, phone }, rowNum);
  }

  // Helper columns never overwrite a column the file already has
  const helper = (k, v) => v != null && !(k in out) && (out[k] = v);
  if (nameKey) {
    const { first, last } = splitName(out[nameKey]);
    helper('first_name', first);
    helper('last_name', last);
  }
  if (email) helper('email_domain', email.split('@')[1]);

  return { processedData: out, changes, warnings };
};

module.exports = { processRow, createTracker, seedTracker, detectColumns, findColumn, isBlank, normalizeEmail, normalizePhone, titleCase };
