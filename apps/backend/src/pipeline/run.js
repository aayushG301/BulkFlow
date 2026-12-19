// The whole job lifecycle in one pass:
//   parse -> clean (in memory) -> [enrich] -> bulk-write -> progress
//
// Why this is fast:
//  * rows are cleaned in memory and written once, already finished (no "insert pending rows,
//    then query them, then update each one" round trips)
//  * one bulk insert per group of rows, not several queries per batch
//  * progress goes to browsers over Redis -> Socket.IO immediately; the database copy of the
//    progress is written at most ~1.3x per second
//  * the cancel flag lives in Redis (local), so checking it costs microseconds
const cfg = require('../config');
const { Job, Result, jobDTO } = require('../models');
const { publish } = require('../realtime');
const { isCancelled, clearCancelled } = require('../queue');
const { parseFile } = require('./parse');
const { processRow, createTracker, seedTracker } = require('./clean');
const { enrichGroup } = require('./enrich');

const EMIT_EVERY = 100; // ms between live updates
const PERSIST_EVERY = 750; // ms between progress writes to the database
const RECENT = 8;

class Cancelled extends Error {}

// Publishes the job's final stored state to the owner's browsers
const announce = async (jobId, userId, extra = {}) => {
  const doc = await Job.findById(jobId).lean();
  if (doc) publish(userId, 'job:update', { ...jobDTO(doc), jobId: String(jobId), recent: [], ...extra });
};
const tick = () => new Promise((r) => setImmediate(r));
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

// Runs fn over items with at most `limit` in flight; stops handing out work after the first failure
const pool = async (items, limit, fn) => {
  let next = 0;
  let failure;
  const lane = async () => {
    while (!failure && next < items.length) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (e) {
        failure ||= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  if (failure) throw failure;
};

const preview = (data) =>
  Object.values(data || {})
    .filter((v) => v !== null && v !== '' && typeof v !== 'object')
    .slice(0, 3)
    .join(' · ');

async function runJob({ jobId, mode = 'full' }) {
  const job = await Job.findById(jobId).lean();
  if (!job || !['queued', 'processing'].includes(job.status)) return { skipped: true };
  const userId = job.userId;
  const enrich = job.enrichment?.enabled ? job.enrichment.provider || 'rules' : null;
  const startedAt = job.startedAt || new Date();

  // ---- live state ------------------------------------------------------
  const s = { total: job.stats?.totalRows || 0, processed: 0, ok: 0, failed: 0 };
  const ai = { aiRows: 0, fallbackRows: 0, model: job.enrichment?.model || null, lastError: null };
  let stage = 'parsing';
  let lastEmit = 0;
  let lastPersist = 0;
  let persistChain = Promise.resolve();
  let rateFrom = Date.now();
  let rateBase = 0;
  const recent = [];

  const snapshot = () => {
    const elapsed = (Date.now() - rateFrom) / 1000;
    const done = s.processed - rateBase;
    const rate = elapsed > 0.2 ? Math.round(done / elapsed) : 0;
    return {
      jobId: String(jobId),
      status: 'processing',
      stage,
      progress: s.total ? Math.min(99, Math.floor((s.processed / s.total) * 100)) : 0,
      stats: { totalRows: s.total, processedRows: s.processed, successfulRows: s.ok, failedRows: s.failed },
      rate,
      etaMs: rate ? Math.round(((s.total - s.processed) / rate) * 1000) : null,
      enrichment: { enabled: !!enrich, provider: enrich, ...ai },
      startedAt,
    };
  };

  const push = (force = false, extra = {}) => {
    const now = Date.now();
    if (!force && now - lastEmit < EMIT_EVERY) return;
    lastEmit = now;
    const snap = snapshot();
    publish(userId, 'job:update', { ...snap, recent: recent.splice(0).slice(-RECENT), ...extra }, !force);
    if (force || now - lastPersist >= PERSIST_EVERY) {
      lastPersist = now;
      const { progress, stats, stage: st, enrichment } = snap;
      persistChain = persistChain
        .then(() => Job.updateOne({ _id: jobId, status: 'processing' }, { $set: { progress, stats, stage: st, enrichment } }))
        .catch((e) => console.error('[pipeline] progress write failed:', e.message));
    }
  };

  const guard = async () => {
    if (await isCancelled(jobId)) throw new Cancelled();
  };

  try {
    await clearCancelled(jobId);
    await Job.updateOne(
      { _id: jobId, status: { $in: ['queued', 'processing'] } },
      { $set: { status: 'processing', stage: 'parsing', startedAt, completedAt: null, error: { message: null, code: null } } },
    );
    push(true);

    // ---- 1. load the rows to work on ------------------------------------
    let items; // [{ _id?, rowNum, original }]
    const tracker = createTracker();
    let columns = job.columns;

    if (mode === 'retry') {
      const [failed, done] = await Promise.all([
        Result.collection.find({ jobId: job._id, status: 'failed' }).sort({ rowNum: 1 }).toArray(),
        Result.collection.find({ jobId: job._id, status: 'completed' }, { projection: { rowNum: 1, processedData: 1 } }).toArray(),
      ]);
      seedTracker(tracker, done);
      items = failed.map((r) => ({ _id: r._id, rowNum: r.rowNum, original: r.originalData }));
      s.ok = s.processed = done.length;
      s.total = done.length + failed.length;
    } else {
      if (job.startedAt) await Result.deleteMany({ jobId: job._id }); // a restarted run begins clean; a brand-new job has nothing to delete
      const parsed = await parseFile(job.file.path);
      if (!parsed.rows.length) throw Object.assign(new Error('Uploaded file contains no data rows'), { code: 'EMPTY_FILE' });
      columns = parsed.columns;
      items = parsed.rows.map((original, i) => ({ rowNum: i + 1, original }));
      s.total = items.length;
    }
    rateBase = s.processed;
    rateFrom = Date.now();
    await Job.updateOne({ _id: jobId }, { $set: { 'stats.totalRows': s.total, columns } });
    stage = 'cleaning';
    push(true);

    // ---- 2. clean everything in memory (yielding so the queue keeps its lock)
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      try {
        Object.assign(it, { ok: true }, processRow(it.original, { tracker, rowNum: it.rowNum }));
      } catch (e) {
        Object.assign(it, { ok: false, error: { message: e.message, code: e.code || 'PROCESSING_ERROR' } });
      }
      if (i % 2000 === 1999) {
        await tick();
        await guard();
      }
    }

    // ---- 3. enrich + save, group by group --------------------------------
    stage = enrich === 'gemini' ? 'enriching' : 'saving';
    rateFrom = Date.now();
    rateBase = s.processed;
    push(true);

    const enrichedKeys = new Set();
    const useAI = enrich === 'gemini';
    const groups = chunk(items, useAI ? cfg.ENRICH_BATCH_SIZE : cfg.CHUNK_SIZE);

    await pool(groups, useAI ? cfg.ENRICH_CONCURRENCY : 1, async (group) => {
      await guard();
      const good = group.filter((it) => it.ok);
      if (enrich && good.length) {
        const r = await enrichGroup(good.map((it) => it.processedData), enrich);
        good.forEach((it, i) => {
          it.enrichment = r.results[i];
          Object.keys(r.results[i].data).forEach((k) => enrichedKeys.add(k));
        });
        ai.aiRows += r.ai;
        ai.fallbackRows += r.fallback;
        if (r.model) ai.model = r.model;
        if (r.error) ai.lastError = r.error;
      }

      const now = new Date();
      const docs = group.map((it) => ({
        ...(it._id && { _id: it._id }),
        jobId: job._id,
        rowNum: it.rowNum,
        status: it.ok ? 'completed' : 'failed',
        originalData: it.original,
        processedData: it.ok ? it.processedData : null,
        enrichmentData: it.enrichment || null,
        changes: it.ok ? it.changes : [],
        warnings: it.ok ? it.warnings : [],
        error: it.ok ? { message: null, code: null } : it.error,
        processedAt: now,
      }));
      if (mode === 'retry') {
        await Result.collection.bulkWrite(docs.map(({ _id, ...doc }) => ({ updateOne: { filter: { _id }, update: { $set: doc } } })), { ordered: false });
      } else {
        await Result.collection.insertMany(docs, { ordered: false });
      }

      const okCount = good.length;
      s.ok += okCount;
      s.failed += group.length - okCount;
      s.processed += group.length;
      for (const it of group.slice(-RECENT)) {
        recent.push({ n: it.rowNum, ok: it.ok, p: it.ok ? preview(it.processedData) : it.original && preview(it.original), e: it.ok ? null : it.error.message, ai: it.enrichment?.provider === 'gemini' });
      }
      push();
    });

    // ---- 4. finish ---------------------------------------------------------
    await persistChain;
    const status = s.failed > 0 ? 'completed_with_errors' : 'completed';
    const completedAt = new Date();
    const res = await Job.updateOne(
      { _id: jobId, status: 'processing' },
      {
        $set: {
          status, stage: 'done', progress: 100, completedAt, columns,
          stats: { totalRows: s.total, processedRows: s.processed, successfulRows: s.ok, failedRows: s.failed },
          enrichedColumns: [...enrichedKeys],
          enrichment: { enabled: !!enrich, provider: enrich, ...ai },
        },
      },
    );
    if (res.modifiedCount) await announce(jobId, userId, { rate: 0, etaMs: 0 });
    return { status, ...s };
  } catch (e) {
    await persistChain;
    if (e instanceof Cancelled) return { status: 'cancelled' }; // the API already marked the job cancelled
    console.error(`[pipeline] job ${jobId} failed:`, e.message);
    const error = { message: e.message, code: e.code || 'PROCESSING_ERROR' };
    const res = await Job.updateOne(
      { _id: jobId, status: { $in: ['queued', 'processing'] } },
      { $set: { status: 'failed', stage: 'failed', error, completedAt: new Date() } },
    ).catch(() => null);
    if (res?.modifiedCount) await announce(jobId, userId);
    return { status: 'failed', error };
  }
}

module.exports = { runJob };
