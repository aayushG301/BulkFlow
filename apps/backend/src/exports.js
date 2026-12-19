const express = require('express');
const fs = require('fs');
const path = require('path');
const { Job, Result, Export, DONE } = require('./models');
const cfg = require('./config');
const { requireAuth } = require('./auth');
const { httpError, ok, needId } = require('./http');
const { enqueueExport } = require('./queue');
const { publish } = require('./realtime');

const exportDir = path.resolve(cfg.EXPORT_DIR);

// Spreadsheet apps run text starting with = or @ as a formula; neutralise it
const safe = (t) => (/^[=@]/.test(t) || /^[+-](?!\d)/.test(t) ? `'${t}` : t);
const cell = (v) => {
  if (v === null || v === undefined) return '';
  let s = Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
  s = safe(s);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Called by the export worker. Streams rows from the database straight into the file.
async function buildExport(exportId) {
  const exp = await Export.findById(exportId);
  if (!exp) return;
  const emit = () => publish(exp.userId, 'export:update', { ...exp.toObject(), filePath: undefined });
  exp.status = 'processing';
  await exp.save();
  emit();
  try {
    const job = await Job.findById(exp.jobId).lean();
    if (!job) throw Object.assign(new Error('Job no longer exists'), { code: 'JOB_MISSING' });
    await fs.promises.mkdir(exportDir, { recursive: true });
    const slug = job.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'export';
    const fileName = `bulkflow-${slug}-${Date.now()}.csv`;
    const filePath = path.join(exportDir, fileName);
    const out = fs.createWriteStream(filePath);
    const write = (line) => (out.write(line) ? null : new Promise((r) => out.once('drain', r)));

    const cols = job.columns || [];
    const extra = job.enrichedColumns || [];
    await write(`\uFEFF${['rowNum', 'status', 'error', 'warnings', ...cols, ...(extra.length ? ['enrichment_source'] : []), ...extra.map((c) => `enriched_${c}`)].map(cell).join(',')}\n`);

    let count = 0;
    for await (const r of Result.find({ jobId: job._id }).sort({ rowNum: 1 }).lean().cursor()) {
      const src = r.processedData || {};
      const row = [r.rowNum, r.status, r.error?.message, r.warnings, ...cols.map((c) => src[c] ?? r.originalData?.[c])];
      if (extra.length) row.push(r.enrichmentData?.provider, ...extra.map((c) => r.enrichmentData?.data?.[c]));
      await write(`${row.map(cell).join(',')}\n`);
      count++;
    }
    await new Promise((resolve, reject) => out.end((e) => (e ? reject(e) : resolve())));
    Object.assign(exp, { status: 'completed', fileName, filePath, rowCount: count, size: (await fs.promises.stat(filePath)).size, completedAt: new Date() });
  } catch (e) {
    Object.assign(exp, { status: 'failed', error: { message: e.message, code: e.code || 'EXPORT_ERROR' } });
  }
  await exp.save();
  emit();
}

const router = express.Router();
router.use(requireAuth);

router.post('/jobs/:jobId', async (req, res) => {
  const job = await Job.findOne({ _id: needId(req.params.jobId, 'job id'), userId: req.user.id }).select('status').lean();
  if (!job) throw httpError(404, 'Job not found');
  if (!DONE.includes(job.status)) throw httpError(400, 'Results can only be exported once processing has finished');
  const pending = await Export.findOne({ jobId: job._id, status: { $in: ['queued', 'processing'] } });
  if (pending) return ok(res, pending, 'Export already in progress', 202);
  const exp = await Export.create({ jobId: job._id, userId: req.user.id });
  await enqueueExport(exp._id);
  ok(res, exp, 'Export queued', 202);
});

router.get('/jobs/:jobId', async (req, res) =>
  ok(res, await Export.find({ jobId: needId(req.params.jobId, 'job id'), userId: req.user.id }).sort({ createdAt: -1 }).limit(20).lean()));

router.get('/:id/download', async (req, res) => {
  const exp = await Export.findOne({ _id: needId(req.params.id), userId: req.user.id }).select('+filePath');
  if (!exp) throw httpError(404, 'Export not found');
  if (exp.status !== 'completed') throw httpError(400, 'Export is not ready yet');
  const file = path.resolve(exp.filePath || '');
  if (!file.startsWith(exportDir + path.sep)) throw httpError(400, 'Invalid export file path');
  if (!fs.existsSync(file)) throw httpError(404, 'The export file no longer exists - create a new export');
  res.download(file, exp.fileName);
});

module.exports = { router, buildExport };
