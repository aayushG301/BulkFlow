const { processRow, createTracker, seedTracker, normalizeEmail, normalizePhone } = require('../src/pipeline/clean');
const { deriveFields } = require('../src/pipeline/rules');

const run = (row, opts) => processRow(row, opts);
const fails = (row, code, opts) => expect(() => run(row, opts)).toThrow(expect.objectContaining({ code }));

describe('row cleaning', () => {
  test('tidies names, company, job title and fixes email/phone', () => {
    const { processedData: d, changes } = run({ Name: '  ada   LOVELACE ', Email: 'ADA@gmial.com', Mobile: '(098) 100 00001', Company: 'acme software pvt ltd', Title: 'senior software engineer' });
    expect(d).toMatchObject({ Name: 'Ada Lovelace', Email: 'ada@gmail.com', Mobile: '+919810000001', Company: 'Acme Software Pvt Ltd', Title: 'Senior Software Engineer', first_name: 'Ada', last_name: 'Lovelace', email_domain: 'gmail.com' });
    expect(changes.join()).toMatch(/domain typo fixed/);
  });
  test('keeps already-fine brands untouched', () => {
    expect(run({ Company: 'eBay', Name: 'x y' }).processedData.Company).toBe('eBay');
    expect(run({ Company: 'IBM', Name: 'x y' }).processedData.Company).toBe('IBM');
  });
  test('rejects bad email, bad phone and empty rows with codes', () => {
    fails({ Email: 'not-an-email' }, 'INVALID_EMAIL');
    fails({ Phone: '12345' }, 'INVALID_PHONE');
    fails({ Name: ' ', Email: '' }, 'EMPTY_DATA');
  });
  test('blank email is allowed but warned about', () => {
    const r = run({ Name: 'Sam Lee', Email: '', Phone: '' });
    expect(r.warnings.join()).toMatch(/cannot be reached/);
  });
  test('duplicates: first wins, later rows are rejected', () => {
    const tracker = createTracker();
    run({ Email: 'a@x.com' }, { tracker, rowNum: 1 });
    fails({ Email: 'A@X.com' }, 'DUPLICATE_ROW', { tracker, rowNum: 2 });
    run({ Email: 'b@x.com' }, { tracker, rowNum: 3 });
  });
  test('retry seeding remembers rows finished earlier', () => {
    const tracker = seedTracker(createTracker(), [{ rowNum: 1, processedData: { Email: 'a@x.com', Phone: '+919810000001' } }]);
    fails({ Email: 'a@x.com' }, 'DUPLICATE_ROW', { tracker, rowNum: 9 });
  });
  test('email / phone helpers', () => {
    expect(normalizeEmail(' mailto:Bob@Example.COM ').value).toBe('bob@example.com');
    expect(normalizePhone('+44 20 7946 0958').value).toBe('+442079460958');
    expect(normalizePhone('09810000001').value).toBe('+919810000001');
    expect(normalizePhone('1234567890').error).toMatch(/Indian mobile/);
  });
});

describe('rule-based enrichment', () => {
  test('derives fields without overwriting the file\'s own columns', () => {
    const f = deriveFields({ Name: 'Ada', Email: 'ada@acme.com', Company: 'Acme Software', Title: 'VP of Sales', City: 'Pune', industry: 'Mine' });
    expect(f).toMatchObject({ seniority: 'VP', department: 'Sales', state: 'Maharashtra', country: 'India', email_type: 'work' });
    expect(f.industry).toBeUndefined();
  });
});
