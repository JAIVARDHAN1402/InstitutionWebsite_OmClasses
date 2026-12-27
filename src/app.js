// The Express app, shared by the local server (server.js) and Vercel (api/index.js).
try { process.loadEnvFile(); } catch { /* no .env file: use environment variables / defaults */ }

const path = require('path');
const express = require('express');
const { ready } = require('./db');
const { authenticate, requireRole } = require('./auth');
const { HEADERS } = require('./security-headers');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '300kb', strict: true }));
app.use((req, res, next) => {
  if (req.body === undefined) req.body = {};
  for (const [k, v] of Object.entries(HEADERS)) {
    if (k === 'Strict-Transport-Security' && !req.secure) continue; // HTTPS only
    res.setHeader(k, v);
  }
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});

// Wait until the database tables are ready before handling API requests.
app.use('/api', async (req, res, next) => {
  try { await ready; next(); } catch (e) { next(e); }
});
app.use('/api', require('./routes/public'));
app.use('/api/admin', authenticate, requireRole('admin'), require('./routes/admin'));
app.use('/api/student', authenticate, requireRole('student'), require('./routes/student'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Locally Express serves the pages; on Vercel the public/ folder is served directly.
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request.' });
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

module.exports = app;
