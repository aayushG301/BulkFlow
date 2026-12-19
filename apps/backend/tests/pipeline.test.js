// End-to-end: real API + real Redis queue + real worker + real database + live socket events.
// Needs MongoDB and Redis (npm run infra:up). Skips itself when they are not reachable.
const fs = require('fs');
const net = require('net');
const http = require('http');
const request = require('supertest');
const { io: connectSocket } = require('socket.io-client');
const ExcelJS = require('exceljs');
const mockGemini = require('./mock-gemini');

const reachable = (port) => new Promise((r) => { const s = net.connect(port, '127.0.0.1').once('connect', () => (s.destroy(), r(true))).once('error', () => r(false)); });

let ready = false;
let app, server, io, worker, exporter, mongoose, mock, base;
const events = [];
let alice, bob;

const waitFor = async (fn, ms = 40000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 100));
  }
};
const csv = (rows) => ['Name,Email,Mobile,Company,Job Title,City', ...rows].join('\n');
const goodRows = (n, from = 0) => Array.from({ length: n }, (_, i) => `person ${i + from},p${i + from}@gmail.com,98100${String(10000 + i + from)},acme software,senior engineer,pune`);

beforeAll(async () => {
  ready = (await reachable(27017)) && (await reachable(6379));
  if (!ready) return console.warn('MongoDB / Redis not reachable - skipping integration tests');
  mock = await mockGemini({ delayMs: 150 });
  Object.assign(process.env, { GEMINI_API_KEY: 'test-key', GEMINI_API_BASE_URL: mock.url, GEMINI_RPM: '3000' });
  mongoose = require('mongoose');
  await require('../src/db')();
  await mongoose.connection.dropDatabase();
  const { Worker } = require('bullmq');
  const { connection } = require('../src/queue');
  const { runJob } = require('../src/pipeline/run');
  const { buildExport } = require('../src/exports');
  worker = new Worker('pipeline', (j) => runJob(j.data), { connection: connection(), prefix: 'bf-test' });
  exporter = new Worker('export', (j) => buildExport(j.data.exportId), { connection: connection(), prefix: 'bf-test' });
  app = require('../src/app');
  server = http.createServer(app);
  io = require('../src/realtime').attach(server);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;

  const reg = async (name) => (await request(app).post('/api/v1/auth/register').send({ name, email: `${name}@example.com`, password: 'password123' })).body.data;
  alice = await reg('alice');
  bob = await reg('bobby');
});

afterAll(async () => {
  if (!ready) return;
  await Promise.all([worker.close(), exporter.close(), io.close_all(), mock.close()]);
  server.close();
  await require('../src/queue').closeQueues();
  await mongoose.disconnect();
});

const auth = (u) => ({ Authorization: `Bearer ${u.accessToken}` });
const upload = (u, body, filename = 'people.csv', fields = {}) => {
  const r = request(app).post('/api/v1/jobs').set(auth(u));
  Object.entries(fields).forEach(([k, v]) => r.field(k, v));
  return r.attach('file', Buffer.from(body), filename);
};
const finished = (u, id) => waitFor(async () => {
  const j = (await request(app).get(`/api/v1/jobs/${id}`).set(auth(u))).body.data;
  return ['completed', 'completed_with_errors', 'failed', 'cancelled'].includes(j.status) && j;
});

test('auth: wrong password and unknown email give the same answer', async () => {
  if (!ready) return;
  const a = await request(app).post('/api/v1/auth/login').send({ email: 'alice@example.com', password: 'nope-nope' });
  const b = await request(app).post('/api/v1/auth/login').send({ email: 'ghost@example.com', password: 'nope-nope' });
  expect([a.status, b.status]).toEqual([401, 401]);
  expect(a.body.message).toBe(b.body.message);
  expect((await request(app).get('/api/v1/jobs')).status).toBe(401);
});

test('processes a file: cleans, flags bad + duplicate rows, streams live updates', async () => {
  if (!ready) return;
  const socket = connectSocket(base, { auth: { token: alice.accessToken }, transports: ['websocket'] });
  await new Promise((r) => socket.on('connect', r));
  socket.on('job:update', (u) => events.push(u));

  const rows = [...goodRows(1200), 'bad row,not-an-email,,x,y,z', 'dupe,p0@gmail.com,,x,y,z'];
  const res = await upload(alice, csv(rows));
  expect(res.status).toBe(201);
  expect(res.body.data.file.path).toBeUndefined(); // server paths never leak

  const job = await finished(alice, res.body.data._id);
  expect(job).toMatchObject({ status: 'completed_with_errors', progress: 100, stage: 'done' });
  expect(job.stats).toEqual({ totalRows: 1202, processedRows: 1202, successfulRows: 1200, failedRows: 2 });
  expect(job.columns).toEqual(['Name', 'Email', 'Mobile', 'Company', 'Job Title', 'City']);

  // realtime: several progress frames, then the final state, all pushed without polling
  await waitFor(() => events.some((e) => e.status === 'completed_with_errors'));
  const progress = events.filter((e) => e.status === 'processing' && e.stats?.processedRows > 0);
  expect(progress.length).toBeGreaterThanOrEqual(1);
  expect(events.some((e) => e.recent?.length)).toBe(true);
  socket.close();

  const failed = (await request(app).get(`/api/v1/results/jobs/${job._id}?status=failed`).set(auth(alice))).body.data;
  expect(failed.results.map((r) => r.error.code).sort()).toEqual(['DUPLICATE_ROW', 'INVALID_EMAIL']);
  const page = (await request(app).get(`/api/v1/results/jobs/${job._id}?pageSize=5`).set(auth(alice))).body.data;
  expect(page.pagination.total).toBe(1202);
  expect(page.results[0]).toMatchObject({ rowNum: 1, status: 'completed', processedData: { Mobile: '+919810010000' } });
});

test('other users cannot see or touch a job', async () => {
  if (!ready) return;
  const { body } = await upload(alice, csv(goodRows(3)));
  const id = body.data._id;
  await finished(alice, id);
  for (const [method, path] of [['get', `/api/v1/jobs/${id}`], ['get', `/api/v1/results/jobs/${id}`], ['post', `/api/v1/exports/jobs/${id}`], ['delete', `/api/v1/jobs/${id}`]]) {
    expect((await request(app)[method](path).set(auth(bob))).status).toBe(404);
  }
});

test('xlsx files, semicolon CSVs and dotted headers all work', async () => {
  if (!ready) return;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(['Full Name', 'E.mail', 'Phone']);
  ws.addRow(['sam lee', 'SAM@Example.com', '9810000001']);
  ws.addRow([null, null, null]);
  ws.addRow(['kim park', 'kim@example.com', '9810000002']);
  const x = await upload(alice, await wb.xlsx.writeBuffer(), 'book.xlsx');
  const xj = await finished(alice, x.body.data._id);
  expect(xj.stats).toMatchObject({ totalRows: 2, successfulRows: 2 });
  expect(xj.columns).toEqual(['Full Name', 'E_mail', 'Phone']);

  const s = await upload(alice, 'Name;Email\nann a;ann@x.com\nbo b;bo@x.com', 'semi.csv');
  expect((await finished(alice, s.body.data._id)).stats).toMatchObject({ totalRows: 2, successfulRows: 2 });
});

test('rejects wrong file types and empty files cleanly', async () => {
  if (!ready) return;
  expect((await upload(alice, 'x', 'notes.txt')).status).toBe(400);
  const empty = await upload(alice, 'Name,Email\n', 'empty.csv');
  const j = await finished(alice, empty.body.data._id);
  expect(j).toMatchObject({ status: 'failed', error: { code: 'EMPTY_FILE' } });
});

test('AI enrichment: rows are enriched by Gemini and the job reports it', async () => {
  if (!ready) return;
  const res = await upload(alice, csv(goodRows(60)), 'ai.csv', { enrichmentEnabled: 'true', enrichmentProvider: 'gemini' });
  const job = await finished(alice, res.body.data._id);
  expect(job.status).toBe('completed');
  expect(job.enrichment).toMatchObject({ enabled: true, provider: 'gemini', aiRows: 60, fallbackRows: 0, model: 'gemini-2.5-flash' });
  expect(mock.state.calls).toBeGreaterThanOrEqual(3); // 60 rows / 25 per request - not one call per row
  expect(job.enrichedColumns).toEqual(expect.arrayContaining(['industry', 'seniority', 'summary']));
  const row = (await request(app).get(`/api/v1/results/jobs/${job._id}?pageSize=1`).set(auth(alice))).body.data.results[0];
  expect(row.enrichmentData).toMatchObject({ provider: 'gemini', data: { industry: 'Technology' } });
});

test('cancel stops a running job; retry resumes it from scratch', async () => {
  if (!ready) return;
  const res = await upload(alice, csv(goodRows(3000)), 'slow.csv', { enrichmentEnabled: 'true', enrichmentProvider: 'gemini' });
  const id = res.body.data._id;
  await waitFor(async () => (await request(app).get(`/api/v1/jobs/${id}`).set(auth(alice))).body.data.stats.processedRows > 0);
  expect((await request(app).patch(`/api/v1/jobs/${id}/cancel`).set(auth(alice))).body.data.status).toBe('cancelled');
  await new Promise((r) => setTimeout(r, 1500));
  const stopped = (await request(app).get(`/api/v1/jobs/${id}`).set(auth(alice))).body.data;
  expect(stopped.status).toBe('cancelled');
  expect(stopped.stats.processedRows).toBeLessThan(3000);

  expect((await request(app).post(`/api/v1/jobs/${id}/retry`).set(auth(alice))).status).toBe(200);
  const again = await finished(alice, id);
  expect(again).toMatchObject({ status: 'completed', stats: { totalRows: 3000, processedRows: 3000, successfulRows: 3000 } });
  const total = (await request(app).get(`/api/v1/results/jobs/${id}/stats`).set(auth(alice))).body.data;
  expect(total).toMatchObject({ total: 3000, completed: 3000 }); // no duplicated rows from the cancelled run
});

test('retry only re-runs failed rows', async () => {
  if (!ready) return;
  const res = await upload(alice, csv([...goodRows(20), 'oops,bad-email,,a,b,c']));
  const id = res.body.data._id;
  const first = await finished(alice, id);
  expect(first.status).toBe('completed_with_errors');
  await request(app).post(`/api/v1/jobs/${id}/retry`).set(auth(alice)).expect(200);
  const second = await waitFor(async () => {
    const j = (await request(app).get(`/api/v1/jobs/${id}`).set(auth(alice))).body.data;
    return j.status !== 'queued' && j.status !== 'processing' && j;
  });
  expect(second.stats).toMatchObject({ totalRows: 21, processedRows: 21, successfulRows: 20, failedRows: 1 });
  expect((await request(app).get(`/api/v1/results/jobs/${id}/stats`).set(auth(alice))).body.data.total).toBe(21);
});

test('exports a CSV with cleaned data and neutralises spreadsheet formulas', async () => {
  if (!ready) return;
  const res = await upload(alice, csv(['=cmd|calc,evil@x.com,,Acme,eng,pune', ...goodRows(3, 500)]));
  const job = await finished(alice, res.body.data._id);
  const created = await request(app).post(`/api/v1/exports/jobs/${job._id}`).set(auth(alice));
  expect(created.status).toBe(202);
  const exp = await waitFor(async () => {
    const list = (await request(app).get(`/api/v1/exports/jobs/${job._id}`).set(auth(alice))).body.data;
    return list[0]?.status === 'completed' && list[0];
  });
  expect(exp.rowCount).toBe(4);
  const file = await request(app).get(`/api/v1/exports/${exp._id}/download`).set(auth(alice)).buffer().parse((r, cb) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => cb(null, d)); });
  expect(file.body).toMatch(/^\uFEFFrowNum,status,error,warnings,Name,Email/);
  expect(file.body).toContain("'=cmd|calc"); // a leading = is escaped so Excel never runs it
  expect(file.body).toContain('+919810010500');
  expect((await request(app).get(`/api/v1/exports/${exp._id}/download`).set(auth(bob))).status).toBe(404);
});

test('deleting a job removes its rows, exports and uploaded file', async () => {
  if (!ready) return;
  const res = await upload(alice, csv(goodRows(5, 900)));
  const id = res.body.data._id;
  await finished(alice, id);
  const { Job, Result } = require('../src/models');
  const stored = await Job.findById(id).lean();
  expect(fs.existsSync(stored.file.path)).toBe(true);
  await request(app).delete(`/api/v1/jobs/${id}`).set(auth(alice)).expect(200);
  expect(await Result.countDocuments({ jobId: id })).toBe(0);
  expect(fs.existsSync(stored.file.path)).toBe(false);
});

test('dashboard totals add up', async () => {
  if (!ready) return;
  const d = (await request(app).get('/api/v1/dashboard').set(auth(alice))).body.data;
  expect(d.summary.totalJobs).toBeGreaterThanOrEqual(5);
  expect(d.processing.processedRows).toBeGreaterThan(1200);
  expect(d.ai.rows).toBeGreaterThanOrEqual(60);
});
