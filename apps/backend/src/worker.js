const { Worker } = require('bullmq');
const mongoose = require('mongoose');
const cfg = require('./config');
const connect = require('./db');
const { connection, closeQueues } = require('./queue');
const { runJob } = require('./pipeline/run');
const { buildExport } = require('./exports');
const gemini = require('./pipeline/gemini');

(async () => {
  await connect();

  const pipeline = new Worker('pipeline', (job) => runJob(job.data), {
    connection: connection(),
    prefix: cfg.QUEUE_PREFIX,
    concurrency: cfg.WORKER_CONCURRENCY,
    lockDuration: 60_000,
  });
  const exporter = new Worker('export', (job) => buildExport(job.data.exportId), { connection: connection(), prefix: cfg.QUEUE_PREFIX, concurrency: 2 });
  for (const w of [pipeline, exporter]) w.on('error', (e) => console.error('[worker]', e.message));
  pipeline.on('failed', (job, e) => console.error(`[pipeline] ${job?.id} crashed:`, e.message));

  const ai = await gemini.status();
  console.log(`BulkFlow worker ready (concurrency ${cfg.WORKER_CONCURRENCY}) - AI: ${ai.ok ? ai.message : ai.message}`);

  const stop = async () => {
    await Promise.allSettled([pipeline.close(), exporter.close(), closeQueues(), mongoose.disconnect()]);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})().catch((e) => {
  console.error('Worker startup failed:', e.message);
  process.exit(1);
});
