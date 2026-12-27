try { process.loadEnvFile(); } catch { /* no .env file: use defaults */ }

const path = require('path');
const express = require('express');
require('./src/db'); // creates tables and seeds on first run
const { authenticate, requireRole } = require('./src/auth');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use('/api', require('./src/routes/public'));
app.use('/api/admin', authenticate, requireRole('admin'), require('./src/routes/admin'));
app.use('/api/student', authenticate, requireRole('student'), require('./src/routes/student'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => console.log(`Om Classes running at http://localhost:${PORT}`));
