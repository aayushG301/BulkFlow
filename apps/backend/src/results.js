const express = require('express');
const mongoose = require('mongoose');
const { Job, Result } = require('./models');
const { requireAuth } = require('./auth');
const { httpError, ok, paging, pageMeta, needId } = require('./http');

const router = express.Router();
router.use(requireAuth);

const ownJob = async (id, userId) => {
  const job = await Job.findOne({ _id: needId(id, 'job id'), userId }).select('stats').lean();
  if (!job) throw httpError(404, 'Job not found');
  return job;
};

router.get('/jobs/:jobId', async (req, res) => {
  const p = paging(req.query, 25);
  const status = ['completed', 'failed'].includes(req.query.status) ? req.query.status : undefined;
  const filter = { jobId: new mongoose.Types.ObjectId(needId(req.params.jobId, 'job id')), ...(status && { status }) };
  const [job, results, total] = await Promise.all([
    ownJob(req.params.jobId, req.user.id),
    Result.find(filter).sort({ rowNum: 1 }).skip(p.skip).limit(p.limit).lean(),
    Result.countDocuments(filter),
  ]);
  void job;
  ok(res, { results, pagination: pageMeta(p, total) });
});

router.get('/jobs/:jobId/stats', async (req, res) => {
  await ownJob(req.params.jobId, req.user.id);
  const rows = await Result.aggregate([
    { $match: { jobId: new mongoose.Types.ObjectId(req.params.jobId) } },
    { $group: { _id: '$status', n: { $sum: 1 } } },
  ]);
  const stats = { total: 0, completed: 0, failed: 0 };
  for (const r of rows) {
    stats[r._id] = r.n;
    stats.total += r.n;
  }
  ok(res, stats);
});

router.get('/:id', async (req, res) => {
  const result = await Result.findById(needId(req.params.id, 'result id')).lean();
  if (!result) throw httpError(404, 'Result not found');
  await ownJob(result.jobId, req.user.id);
  ok(res, result);
});

module.exports = router;
