require('dotenv').config({ quiet: true });
const { z } = require('zod');

const int = (def, min, max) => z.coerce.number().int().min(min).max(max).default(def);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(3000, 1, 65535),
  DB_URI: z.string().min(1, 'DB_URI is required'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  QUEUE_PREFIX: z.string().default('bull'),
  CLIENT_URL: z.string().default('http://localhost:5173'), // comma-separate several origins

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  REFRESH_TOKEN_SECRET: z.string().min(32, 'REFRESH_TOKEN_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  REFRESH_TOKEN_EXPIRES_IN: z.string().default('14d'),

  // AI enrichment (optional - without a key the rule-based provider is used)
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z.string().trim().default('gemini-3.5-flash-lite'),
  GEMINI_API_BASE_URL: z.string().trim().default('https://generativelanguage.googleapis.com/v1beta'),
  GEMINI_RPM: int(60, 1, 3000), // starting request rate; backs off automatically on 429

  // Throughput tuning
  WORKER_CONCURRENCY: int(2, 1, 16), // jobs processed at once per worker process
  CHUNK_SIZE: int(500, 25, 5000), // rows per database write when no AI is involved
  ENRICH_BATCH_SIZE: int(25, 1, 100), // rows per AI request
  ENRICH_CONCURRENCY: int(4, 1, 16), // AI requests in flight per job
  DEFAULT_PHONE_COUNTRY_CODE: z.string().trim().regex(/^\d{1,3}$/).default('91'),

  UPLOAD_DIR: z.string().default('uploads'),
  EXPORT_DIR: z.string().default('exports'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const i of parsed.error.issues) console.error(`  ${i.path.join('.')}: ${i.message}`);
  process.exit(1);
}

const cfg = parsed.data;
cfg.GEMINI_API_KEY = cfg.GEMINI_API_KEY || undefined;
cfg.CLIENT_ORIGINS = cfg.CLIENT_URL.split(',').map((s) => s.trim()).filter(Boolean);
cfg.isProd = cfg.NODE_ENV === 'production';

module.exports = cfg;
