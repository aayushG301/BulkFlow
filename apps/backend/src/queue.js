const { Queue } = require('bullmq');
const cfg = require('./config');
const { redis } = require('./realtime');

const connection = () => redis();

let pipelineQueue, exportQueue, flags;

const queues = () => {
  pipelineQueue ||= new Queue('pipeline', {
    connection: connection(),
    prefix: cfg.QUEUE_PREFIX,
    defaultJobOptions: { attempts: 1, removeOnComplete: { age: 3600, count: 200 }, removeOnFail: { age: 86400 } },
  });
  exportQueue ||= new Queue('export', {
    connection: connection(),
    prefix: cfg.QUEUE_PREFIX,
    defaultJobOptions: { attempts: 1, removeOnComplete: { age: 3600, count: 200 }, removeOnFail: { age: 86400 } },
  });
  return { pipelineQueue, exportQueue };
};

// mode: "full" parses the file and processes every row; "retry" only re-runs failed rows
const enqueueRun = async (jobId, mode = 'full') => {
  const id = `run-${jobId}-${Date.now()}`;
  await queues().pipelineQueue.add('run', { jobId: String(jobId), mode }, { jobId: id });
  return id;
};

const enqueueExport = (exportId) =>
  queues().exportQueue.add('export', { exportId: String(exportId) }, { jobId: `exp-${exportId}` });

const removeQueued = async (queueId) => {
  if (!queueId) return;
  try {
    await (await queues().pipelineQueue.getJob(queueId))?.remove();
  } catch {
    /* already running - the worker stops through the cancel flag */
  }
};

// Cancel flag lives in Redis so a running worker notices within one batch
const redisFlags = () => (flags ||= redis());
const setCancelled = (jobId) => redisFlags().set(`bf:cancel:${jobId}`, '1', 'EX', 3600);
const clearCancelled = (jobId) => redisFlags().del(`bf:cancel:${jobId}`);
const isCancelled = async (jobId) => (await redisFlags().exists(`bf:cancel:${jobId}`)) === 1;

const closeQueues = async () => {
  await Promise.all([pipelineQueue?.close(), exportQueue?.close(), flags?.quit()].filter(Boolean));
};

module.exports = { enqueueRun, enqueueExport, removeQueued, setCancelled, clearCancelled, isCancelled, closeQueues, connection };
