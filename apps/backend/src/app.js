const express = require('express');
const fs = require('fs');
const path = require('path');
const helmet = require('helmet');
const cors = require('cors');
const cfg = require('./config');
const { auth, users } = require('./auth');
const jobs = require('./jobs');
const results = require('./results');
const { router: exportsRouter } = require('./exports');
const { router: dashboard, enrichment } = require('./dashboard');
const { notFound, errorHandler } = require('./http');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: cfg.CLIENT_ORIGINS, credentials: true }));
app.use(express.json({ limit: '100kb' }));

app.get('/health', (req, res) => res.json({ success: true, message: 'BulkFlow is running' }));

const api = express.Router();
api.use('/auth', auth);
api.use('/users', users);
api.use('/jobs', jobs);
api.use('/results', results);
api.use('/exports', exportsRouter);
api.use('/dashboard', dashboard);
api.use('/enrichment', enrichment);
app.use('/api/v1', api);

// Serve the built web app (apps/frontend/dist) from the same port when it exists
const dist = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist));
  app.use((req, res, next) => (req.method === 'GET' && !/^\/(api|socket\.io|health)/.test(req.path) ? res.sendFile(path.join(dist, 'index.html')) : next()));
}

app.use(notFound);
app.use(errorHandler);

module.exports = app;
