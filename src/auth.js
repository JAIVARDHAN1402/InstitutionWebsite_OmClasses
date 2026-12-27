const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { get, run } = require('./db');

function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.VERCEL) throw new Error('JWT_SECRET must be set in the Vercel project environment variables.');
  // No secret configured: generate one and keep it in data/ so logins survive restarts.
  const file = path.join(__dirname, '..', 'data', '.jwt_secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, s);
  return s;
}
const SECRET = loadSecret();

// Login tokens last 7 days, and stop working as soon as the password is changed or reset.
function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role, pv: user.password_changed_at || 0 }, SECRET, { expiresIn: '7d', algorithm: 'HS256' });
}

// Passwords that are published (README / demo) and must never stay in use.
const KNOWN_PASSWORDS = ['OmAdmin@123', 'Student@123', 'admin', 'password', '12345678', '123456'];
function isKnownPassword(pw) {
  return KNOWN_PASSWORDS.some((k) => k.toLowerCase() === String(pw).toLowerCase());
}

/** Returns an error message if the new password is too weak, otherwise null. */
function passwordProblem(pw, user) {
  pw = String(pw || '');
  const min = user.role === 'admin' ? 10 : 8;
  if (pw.length < min) return `Password must be at least ${min} characters.`;
  if (pw.length > 100) return 'Password is too long.';
  if (isKnownPassword(pw) || pw.toLowerCase() === String(user.username).toLowerCase()) return 'This password is too easy to guess. Choose another one.';
  if (user.role === 'admin' && !(/[a-zA-Z]/.test(pw) && /\d/.test(pw))) return 'Admin password must contain letters and numbers.';
  return null;
}

async function setPassword(userId, pw) {
  await run('UPDATE users SET password_hash=?, password_changed_at=?, must_change_password=0 WHERE id=?',
    bcrypt.hashSync(String(pw), 10), Date.now(), userId);
}

async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in.' });
  let payload;
  try {
    payload = jwt.verify(token, SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ error: 'Session expired. Please log in again.' });
  }
  const user = await get('SELECT id, name, username, role, active, password_changed_at, must_change_password FROM users WHERE id = ?', payload.id);
  if (!user || !user.active) return res.status(401).json({ error: 'Account not found or disabled.' });
  if ((payload.pv || 0) !== (user.password_changed_at || 0)) return res.status(401).json({ error: 'Your password was changed. Please log in again.' });
  req.user = { id: user.id, name: user.name, username: user.username, role: user.role, active: user.active, mustChangePassword: !!user.must_change_password };
  if (req.user.mustChangePassword && !req.allowPasswordChange) {
    return res.status(403).json({ error: 'Please set a new password first.', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) return res.status(403).json({ error: 'Not allowed.' });
    next();
  };
}

// Rate limits are stored in the database so they work across all server instances (Vercel runs many).
/** Counts one hit for `key`. Returns true when more than `max` hits happened inside `windowMs`. */
async function hit(key, max, windowMs) {
  const now = Date.now();
  const row = await get(
    `INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start < ? THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start < ? THEN excluded.window_start ELSE rate_limits.window_start END
     RETURNING count`,
    key, now, now - windowMs, now - windowMs);
  if (Math.random() < 0.02) await run('DELETE FROM rate_limits WHERE window_start < ?', now - 24 * 3600 * 1000);
  return row.count > max;
}
async function isLimited(key, max, windowMs) {
  const row = await get('SELECT count, window_start FROM rate_limits WHERE key=?', key);
  return !!row && row.window_start >= Date.now() - windowMs && row.count >= max;
}
async function clearLimit(key) {
  await run('DELETE FROM rate_limits WHERE key=?', key);
}

/** Express middleware: at most `max` requests per IP in `windowMs` for this route. */
function limitByIp(name, max, windowMs, message = 'Too many requests. Please try again later.') {
  return async (req, res, next) => {
    try {
      if (await hit(`${name}:${req.ip}`, max, windowMs)) return res.status(429).json({ error: message });
      next();
    } catch (e) { next(e); }
  };
}

module.exports = {
  signToken, authenticate, requireRole, hit, isLimited, clearLimit, limitByIp,
  isKnownPassword, passwordProblem, setPassword,
};
