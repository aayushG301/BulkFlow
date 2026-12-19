const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { z } = require('zod');
const cfg = require('./config');
const { Job, Result, Export, STATUSES, ACTIVE, jobDTO } = require('./models');
const { requireAuth } = require('./auth');
const { httpError, ok, paging, pageMeta, needId } = require('./http');
const { enqueueRun, removeQueued, setCancelled, clearCancelled } = require('./queue');
const { publish } = require('./realtime');

const router = express.Router();
router.use(requireAuth);

const uploadDir = path.resolve(cfg.UPLOAD_DIR);
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    ['.csv', '.xlsx'].includes(path.extname(file.originalname).toLowerCase()) ? cb(null, true) : cb(Object.assign(new Error('Only CSV and XLSX files are supported'), { status: 400 })),
});

const unlink = (p) => p && fs.promises.unlink(p).catch(() => {});

const owned = async (id, userId, select = '') => {
  const job = await Job.findOne({ _id: needId(id, 'job id'), userId }).select(select);
  if (!job) throw httpError(404, 'Job not found');
  return job;
};
const announce = (userId, job) => publish(userId, 'job:update', { ...jobDTO(job), jobId: String(job._id), recent: [] });

const createSchema = z.object({
  name: z.string().trim().max(100).optional(),
  enrichmentEnabled: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  enrichmentProvider: z.enum(['gemini', 'rules']).optional(),
});

// Upload a file and start processing in a single request
router.post('/', upload.single('file'), async (req, res) => {
  if (!req.file) throw httpError(400, 'A CSV or XLSX file is required');
  let body;
  try {
    body = createSchema.parse(req.body);
  } catch (e) {
    await unlink(req.file.path);
    throw e;
  }
  const enabled = body.enrichmentEnabled;
  const job = await Job.create({
    name: body.name || req.file.originalname.replace(/\.[^.]+$/, ''),
    userId: req.user.id,
    file: { name: req.file.originalname, size: req.file.size, type: req.file.mimetype, path: req.file.path },
    enrichment: { enabled, provider: enabled ? body.enrichmentProvider || 'rules' : null },
  });
  try {
    job.queueId = await enqueueRun(job._id, 'full');
    await job.save();
  } catch (e) {
    await Job.updateOne({ _id: job._id }, { status: 'failed', stage: 'failed', error: { message: 'Could not queue the job - is Redis running?', code: 'QUEUE_ERROR' } });
    throw httpError(503, 'Could not queue the job - is Redis running?');
  }
  announce(req.user.id, job);
  ok(res, jobDTO(job), 'Upload received - processing has started', 201);
});

router.get('/', async (req, res) => {
  const p = paging(req.query, 10);
  const status = STATUSES.includes(req.query.status) ? req.query.status : undefined;
  const filter = { userId: req.user.id, ...(status && { status }) };
  if (req.query.q) filter.name = { $regex: String(req.query.q).slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const [jobs, total] = await Promise.all([
    Job.find(filter).sort({ createdAt: -1 }).skip(p.skip).limit(p.limit).lean(),
    Job.countDocuments(filter),
  ]);
  ok(res, { jobs: jobs.map(jobDTO), pagination: pageMeta(p, total) });
});

router.get('/:id', async (req, res) => ok(res, jobDTO((await owned(req.params.id, req.user.id)).toObject())));

router.patch('/:id', async (req, res) => {
  const { name } = z.object({ name: z.string().trim().min(1).max(100) }).parse(req.body);
  const job = await Job.findOneAndUpdate({ _id: needId(req.params.id), userId: req.user.id }, { name }, { returnDocument: 'after' });
  if (!job) throw httpError(404, 'Job not found');
  announce(req.user.id, job);
  ok(res, jobDTO(job), 'Job renamed');
});

router.patch('/:id/cancel', async (req, res) => {
  const job = await Job.findOneAndUpdate(
    { _id: needId(req.params.id), userId: req.user.id, status: { $in: ACTIVE } },
    { $set: { status: 'cancelled', stage: 'cancelled', completedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!job) {
    const existing = await owned(req.params.id, req.user.id);
    throw httpError(400, `Job cannot be cancelled because it is already ${existing.status.replace(/_/g, ' ')}`);
  }
  await setCancelled(job._id);
  await removeQueued(job.queueId);
  announce(req.user.id, job);
  ok(res, jobDTO(job), 'Job cancelled');
});

router.post('/:id/retry', async (req, res) => {
  const id = needId(req.params.id);
  const locked = await Job.findOneAndUpdate(
    { _id: id, userId: req.user.id, status: { $in: ['failed', 'completed_with_errors', 'cancelled'] } },
    { $set: { status: 'queued', stage: 'queued', error: { message: null, code: null }, completedAt: null } },
    { returnDocument: 'before' },
  );
  if (!locked) {
    const existing = await owned(id, req.user.id);
    throw httpError(409, `Job cannot be retried while it is ${existing.status.replace(/_/g, ' ')}`);
  }
  // Rows exist -> only failed rows are redone. No rows (parse failed / cancelled early) -> start over.
  const hasRows = await Result.exists({ jobId: id });
  const mode = hasRows && locked.status !== 'cancelled' ? 'retry' : 'full';
  if (mode === 'full') await Job.updateOne({ _id: id }, { $set: { progress: 0, stats: { totalRows: 0, processedRows: 0, successfulRows: 0, failedRows: 0 } } });
  await clearCancelled(id);
  const queueId = await enqueueRun(id, mode);
  const job = await Job.findByIdAndUpdate(id, { queueId }, { returnDocument: 'after' });
  announce(req.user.id, job);
  ok(res, jobDTO(job), mode === 'retry' ? 'Retrying failed rows' : 'Job restarted');
});

router.delete('/:id', async (req, res) => {
  const job = await owned(req.params.id, req.user.id);
  if (job.status === 'processing') throw httpError(400, 'Cancel the job before deleting it');
  await removeQueued(job.queueId);
  const exports = await Export.find({ jobId: job._id }).select('+filePath');
  await Promise.all([
    Result.deleteMany({ jobId: job._id }),
    Export.deleteMany({ jobId: job._id }),
    Job.deleteOne({ _id: job._id }),
    unlink(job.file?.path),
    ...exports.map((e) => unlink(e.filePath)),
  ]);
  publish(req.user.id, 'job:deleted', { jobId: String(job._id) });
  ok(res, null, 'Job deleted');
});

module.exports = router;
