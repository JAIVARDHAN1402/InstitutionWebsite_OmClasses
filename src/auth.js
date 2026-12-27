const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { get } = require('./db');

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

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, SECRET, { expiresIn: '7d' });
}

async function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Please log in.' });
  let payload;
  try {
    payload = jwt.verify(token, SECRET);
  } catch {
    return res.status(401).json({ error: 'Session expired. Please log in again.' });
  }
  const user = await get('SELECT id, name, username, role, active FROM users WHERE id = ?', payload.id);
  if (!user || !user.active) return res.status(401).json({ error: 'Account not found or disabled.' });
  req.user = user;
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) return res.status(403).json({ error: 'Not allowed.' });
    next();
  };
}

// Simple in-memory login throttling: 10 failed attempts per 15 minutes per IP+username.
const attempts = new Map();
function tooManyAttempts(key) {
  const a = attempts.get(key);
  if (!a) return false;
  if (Date.now() - a.first > 15 * 60 * 1000) { attempts.delete(key); return false; }
  return a.count >= 10;
}
function noteFailure(key) {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > 15 * 60 * 1000) attempts.set(key, { count: 1, first: Date.now() });
  else a.count++;
}
function clearFailures(key) { attempts.delete(key); }

module.exports = { signToken, authenticate, requireRole, tooManyAttempts, noteFailure, clearFailures };
