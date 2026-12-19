const mongoose = require('mongoose');
const { Schema } = mongoose;

const STATUSES = ['queued', 'processing', 'completed', 'completed_with_errors', 'failed', 'cancelled'];
const ACTIVE = ['queued', 'processing'];
const DONE = ['completed', 'completed_with_errors'];

const hidden = { type: String, default: null, select: false };

const User = mongoose.model(
  'User',
  new Schema(
    {
      name: { type: String, required: true, trim: true },
      email: { type: String, required: true, unique: true, lowercase: true, trim: true },
      password: { type: String, required: true, select: false },
      role: { type: String, enum: ['user', 'manager', 'admin'], default: 'user' },
      isActive: { type: Boolean, default: true },
      lastLoginAt: { type: Date, default: null },
      refreshToken: hidden,
    },
    { timestamps: true },
  ),
);

const counts = () => ({ totalRows: 0, processedRows: 0, successfulRows: 0, failedRows: 0 });

const jobSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: STATUSES, default: 'queued' },
    stage: { type: String, default: 'queued' }, // queued | parsing | cleaning | enriching | saving | done
    progress: { type: Number, default: 0, min: 0, max: 100 },
    stats: { type: Object, default: counts },
    file: {
      name: String,
      size: Number,
      type: { type: String },
      path: String, // server-side location; always stripped by jobDTO before leaving the API
    },
    enrichment: {
      enabled: { type: Boolean, default: false },
      provider: { type: String, default: null }, // requested: gemini | rules
      model: { type: String, default: null }, // model that actually answered
      aiRows: { type: Number, default: 0 },
      fallbackRows: { type: Number, default: 0 },
      lastError: { type: String, default: null },
    },
    columns: { type: [String], default: [] },
    enrichedColumns: { type: [String], default: [] },
    error: { message: { type: String, default: null }, code: { type: String, default: null } },
    queueId: String,
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, minimize: false },
);
jobSchema.index({ userId: 1, createdAt: -1 });
jobSchema.index({ userId: 1, status: 1, createdAt: -1 });
const Job = mongoose.model('Job', jobSchema);

// Rows are written with the raw driver in bulk (see pipeline/run.js), so this
// schema mainly documents the shape and owns the indexes.
const resultSchema = new Schema(
  {
    jobId: { type: Schema.Types.ObjectId, required: true },
    rowNum: { type: Number, required: true },
    status: { type: String, enum: ['completed', 'failed'], required: true },
    originalData: { type: Object, required: true },
    processedData: { type: Object, default: null },
    enrichmentData: { type: Object, default: null },
    changes: { type: [String], default: [] },
    warnings: { type: [String], default: [] },
    error: { message: { type: String, default: null }, code: { type: String, default: null } },
    processedAt: { type: Date, default: null },
  },
  { versionKey: false, minimize: false },
);
resultSchema.index({ jobId: 1, rowNum: 1 }, { unique: true });
resultSchema.index({ jobId: 1, status: 1, rowNum: 1 });
const Result = mongoose.model('Result', resultSchema);

const Export = mongoose.model(
  'Export',
  new Schema(
    {
      jobId: { type: Schema.Types.ObjectId, required: true, index: true },
      userId: { type: Schema.Types.ObjectId, required: true },
      format: { type: String, default: 'csv' },
      status: { type: String, enum: ['queued', 'processing', 'completed', 'failed'], default: 'queued' },
      fileName: { type: String, default: null },
      filePath: { type: String, default: null, select: false },
      rowCount: { type: Number, default: null },
      size: { type: Number, default: null },
      error: { message: { type: String, default: null }, code: { type: String, default: null } },
      completedAt: { type: Date, default: null },
    },
    { timestamps: true },
  ),
);

// Strip server-only fields before a job leaves the API
const jobDTO = (j) => {
  if (!j) return j;
  const o = typeof j.toObject === 'function' ? j.toObject() : { ...j };
  if (o.file) delete o.file.path;
  delete o.queueId;
  delete o.__v;
  return o;
};

module.exports = { User, Job, Result, Export, STATUSES, ACTIVE, DONE, counts, jobDTO };
