const mockGemini = require('./mock-gemini');

let mock;
let gemini;
let enrichGroup;

const load = async (opts, env = {}) => {
  mock = await mockGemini(opts);
  jest.resetModules();
  Object.assign(process.env, { GEMINI_API_KEY: 'test-key', GEMINI_API_BASE_URL: mock.url, GEMINI_MODEL: 'gemini-2.5-flash', GEMINI_RPM: '3000', ...env });
  gemini = require('../src/pipeline/gemini');
  ({ enrichGroup } = require('../src/pipeline/enrich'));
};
afterEach(async () => mock && (await mock.close()));

const recs = [{ Name: 'Ada', Company: 'Acme Software', Title: 'Senior Engineer' }, { Name: 'Bob', Company: 'Foo Bank', Title: 'Clerk' }];

test('enriches a whole group with ONE request and whitelists the fields', async () => {
  await load({});
  const r = await enrichGroup(recs, 'gemini');
  expect(mock.state.calls).toBe(1);
  expect(r).toMatchObject({ ai: 2, fallback: 0, model: 'gemini-2.5-flash' });
  expect(r.results[0].data).toMatchObject({ industry: 'Technology', seniority: 'Senior', summary: 'AI summary for row 0' });
  expect(r.results[0].data.hacked).toBeUndefined();
});

test('a retired / unknown model is replaced by one that exists', async () => {
  await load({ models: ['gemini-2.5-flash'] }, { GEMINI_MODEL: 'gemini-retired-model' });
  const r = await enrichGroup(recs, 'gemini');
  expect(r.model).toBe('gemini-2.5-flash');
  expect((await gemini.status()).requestedModel).toBe('gemini-retired-model');
});

test('survives rate limiting (429 + retryDelay)', async () => {
  await load({ failFirst: 1 });
  const t = Date.now();
  const r = await enrichGroup(recs, 'gemini');
  expect(r.ai).toBe(2);
  expect(mock.state.rateLimited).toBe(1);
  expect(Date.now() - t).toBeGreaterThanOrEqual(900);
});

test('retries malformed JSON', async () => {
  await load({ badJsonFirst: 1 });
  expect((await enrichGroup(recs, 'gemini')).ai).toBe(2);
});

test('wrong API key falls back to rules and says why', async () => {
  await load({ key: 'real-key' });
  const r = await enrichGroup(recs, 'gemini');
  expect(r).toMatchObject({ ai: 0, fallback: 2 });
  expect(r.results[0]).toMatchObject({ provider: 'rules', requestedProvider: 'gemini' });
  expect(r.results[0].fallbackReason).toMatch(/rejected the API key/);
  expect(await gemini.status()).toMatchObject({ configured: true, ok: false });
});

test('no key configured: rules provider, clear message', async () => {
  await load({}, { GEMINI_API_KEY: '' });
  expect(await gemini.status()).toMatchObject({ configured: false, ok: false });
  const r = await enrichGroup(recs, 'gemini');
  expect(r.fallback).toBe(2);
});
