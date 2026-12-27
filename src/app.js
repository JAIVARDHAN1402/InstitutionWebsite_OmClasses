// The Express app, shared by the local server (server.js) and Vercel (api/index.js).
try { process.loadEnvFile(); } catch { /* no .env file: use environment variables / defaults */ }

const path = require('path');
const express = require('express');
const { ready } = require('./db');
const { authenticate, requireRole } = require('./auth');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  if (req.body === undefined) req.body = {};
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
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
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

module.exports = app;
