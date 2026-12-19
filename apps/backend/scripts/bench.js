// End-to-end benchmark: registers a throwaway user, uploads a generated CSV and times the
// pipeline through the real API + socket stream.   usage: node scripts/bench.js [rows] [--ai]
const { io } = require('socket.io-client');
const base = process.env.API || 'http://localhost:3000';
const rows = Number(process.argv[2]) || 5000;
const ai = process.argv.includes('--ai');

const names = ['ada lovelace', 'ALAN TURING', 'grace hopper', 'linus torvalds', 'margaret hamilton'];
const csv = ['Name,Email,Mobile,Company,Job Title,City'];
for (let i = 0; i < rows; i++) {
  const bad = i % 50 === 7; // ~2% invalid emails
  csv.push([`${names[i % 5]} ${i}`, bad ? 'not-an-email' : `User${i}@${i % 9 ? 'gmail.com' : 'gmial.com'}`, `98${String(10000000 + i).slice(-8)}`, 'acme software pvt ltd', 'senior software engineer', 'pune'].join(','));
}

(async () => {
  const j = (r) => r.json();
  const creds = { name: 'Bench User', email: `bench${Date.now()}@example.com`, password: 'benchmark-pass' };
  const { data } = await fetch(`${base}/api/v1/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(creds) }).then(j);
  const token = data.accessToken;
  const sock = io(base, { auth: { token }, transports: ['websocket'] });
  await new Promise((r) => sock.on('connect', r));

  const form = new FormData();
  form.append('file', new Blob([csv.join('\n')], { type: 'text/csv' }), 'bench.csv');
  form.append('enrichmentEnabled', String(ai));
  if (ai) form.append('enrichmentProvider', 'gemini');
  const t0 = Date.now();
  let updates = 0;
  let first = null;
  const done = new Promise((resolve) =>
    sock.on('job:update', (u) => {
      updates++;
      first ??= Date.now() - t0;
      if (['completed', 'completed_with_errors', 'failed'].includes(u.status)) resolve(u);
    }),
  );
  const created = await fetch(`${base}/api/v1/jobs`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form }).then(j);
  const final = await done;
  const ms = Date.now() - t0;
  console.log(JSON.stringify({ rows, status: final.status, stats: final.stats, enrichment: final.enrichment, totalMs: ms, rowsPerSec: Math.round(rows / (ms / 1000)), liveUpdates: updates, firstUpdateMs: first, jobId: created.data?._id }, null, 1));
  sock.close();
})();
