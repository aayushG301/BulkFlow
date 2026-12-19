// Realtime bridge.
//
//   worker process ──publish──▶ Redis ──subscribe──▶ API process ──emit──▶ browsers
//
// Every event is addressed to a user room (`u:<userId>`). The same stream feeds
// the dashboard, the jobs list and the job page, so there is nothing to
// join/leave and nothing to lose when a socket reconnects.
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const Redis = require('ioredis');
const cfg = require('./config');

const CHANNEL = 'bulkflow:rt';
let pub;

const redis = (opts = {}) => {
  const r = new Redis(cfg.REDIS_URL, { maxRetriesPerRequest: null, ...opts });
  r.on('error', (e) => console.error('[redis]', e.message));
  return r;
};

const getPub = () => (pub ||= redis());

// Fire-and-forget. `volatile` events (progress ticks) may be dropped under load.
const publish = (userId, event, payload, volatile = false) =>
  getPub()
    .publish(CHANNEL, JSON.stringify({ room: `u:${userId}`, event, payload, volatile }))
    .catch((e) => console.error('[realtime] publish failed:', e.message));

function attach(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: cfg.CLIENT_ORIGINS, credentials: true },
    transports: ['websocket', 'polling'],
  });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.headers.authorization?.replace(/^Bearer /, '');
      const { userId } = jwt.verify(token, cfg.JWT_SECRET);
      if (!userId) throw new Error('no user');
      socket.userId = userId;
      next();
    } catch {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => socket.join(`u:${socket.userId}`));

  const sub = redis();
  sub.subscribe(CHANNEL).catch((e) => console.error('[realtime] subscribe failed:', e.message));
  sub.on('message', (_ch, raw) => {
    try {
      const { room, event, payload, volatile } = JSON.parse(raw);
      (volatile ? io.to(room).volatile : io.to(room)).emit(event, payload);
    } catch (e) {
      console.error('[realtime] bad message:', e.message);
    }
  });

  io.close_all = async () => {
    await io.close();
    sub.disconnect();
    pub?.disconnect();
  };
  return io;
}

module.exports = { publish, attach, redis };
