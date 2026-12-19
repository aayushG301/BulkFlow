const express = require('express');
const { Job, ACTIVE, DONE, jobDTO } = require('./models');
const { requireAuth } = require('./auth');
const { ok } = require('./http');
const gemini = require('./pipeline/gemini');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const [all, recent, ai] = await Promise.all([
    Job.find({ userId: req.user.id }).select('status stats enrichment.aiRows enrichment.fallbackRows').lean(),
    Job.find({ userId: req.user.id }).sort({ createdAt: -1 }).limit(6).lean(),
    gemini.status(),
  ]);

  const t = { totalJobs: all.length, activeJobs: 0, completedJobs: 0, failedJobs: 0, totalRows: 0, processedRows: 0, successfulRows: 0, failedRows: 0, aiRows: 0, fallbackRows: 0 };
  for (const j of all) {
    if (ACTIVE.includes(j.status)) t.activeJobs++;
    else if (DONE.includes(j.status)) t.completedJobs++;
    else if (j.status === 'failed') t.failedJobs++;
    for (const k of ['totalRows', 'processedRows', 'successfulRows', 'failedRows']) t[k] += j.stats?.[k] || 0;
    t.aiRows += j.enrichment?.aiRows || 0;
    t.fallbackRows += j.enrichment?.fallbackRows || 0;
  }
  ok(res, {
    summary: { totalJobs: t.totalJobs, activeJobs: t.activeJobs, completedJobs: t.completedJobs, failedJobs: t.failedJobs },
    processing: { totalRows: t.totalRows, processedRows: t.processedRows, successfulRows: t.successfulRows, failedRows: t.failedRows, remainingRows: Math.max(0, t.totalRows - t.processedRows) },
    ai: { rows: t.aiRows, fallbackRows: t.fallbackRows, status: ai },
    recentJobs: recent.map(jobDTO),
  });
});

// Live AI health check; ?probe=1 sends one tiny real request to Gemini
const enrichment = express.Router();
enrichment.get('/status', requireAuth, async (req, res) => ok(res, await gemini.status({ probe: req.query.probe === '1' })));

module.exports = { router, enrichment };
