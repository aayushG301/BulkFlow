const http = require('http');
const mongoose = require('mongoose');
const cfg = require('./config');
const app = require('./app');
const connect = require('./db');
const { attach } = require('./realtime');
const { closeQueues } = require('./queue');

(async () => {
  await connect();
  const server = http.createServer(app);
  const io = attach(server);
  server.listen(cfg.PORT, () => console.log(`BulkFlow API ready on http://localhost:${cfg.PORT}`));

  const stop = async () => {
    server.close();
    await Promise.allSettled([io.close_all(), closeQueues(), mongoose.disconnect()]);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})().catch((e) => {
  console.error('Startup failed:', e.message);
  process.exit(1);
});
