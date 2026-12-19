// Isolated test environment: own database, own queue prefix, own folders
const os = require('os');
const path = require('path');
const tmp = path.join(os.tmpdir(), `bulkflow-test-${process.pid}`);
Object.assign(process.env, {
  NODE_ENV: 'test',
  DB_URI: process.env.TEST_DB_URI || 'mongodb://127.0.0.1:27017/bulkflow_test',
  QUEUE_PREFIX: 'bf-test',
  JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
  REFRESH_TOKEN_SECRET: 'test-refresh-test-refresh-test-refresh-1',
  UPLOAD_DIR: path.join(tmp, 'uploads'),
  EXPORT_DIR: path.join(tmp, 'exports'),
  GEMINI_API_KEY: '',
});
