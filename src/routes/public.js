const express = require('express');
const bcrypt = require('bcryptjs');
const { get, all, run, tx, generateUsername } = require('../db');
const { signToken, authenticate, tooManyAttempts, noteFailure, clearFailures } = require('../auth');
const payments = require('../payments');

const router = express.Router();

router.post('/auth/login', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!username || !password) return res.status(400).json({ error: 'Enter username and password.' });
  const key = `${req.ip}|${username.toLowerCase()}`;
  if (tooManyAttempts(key)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });

  const user = await get('SELECT * FROM users WHERE username = ?', username);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    noteFailure(key);
    return res.status(401).json({ error: 'Wrong username or password.' });
  }
  if (user.pending) return res.status(403).json({ error: 'Your registration is waiting for approval by the Om Classes office. You can log in once it is approved.' });
  if (!user.active) return res.status(403).json({ error: 'This account is disabled. Contact the office.' });
  clearFailures(key);
  res.json({ token: signToken(user), user: { id: user.id, name: user.name, username: user.username, role: user.role } });
});

router.get('/auth/me', authenticate, async (req, res) => {
  res.json({ user: req.user });
});

router.post('/auth/change-password', authenticate, async (req, res) => {
  const { current, next } = req.body;
  const user = await get('SELECT * FROM users WHERE id = ?', req.user.id);
  if (!bcrypt.compareSync(String(current || ''), user.password_hash)) return res.status(400).json({ error: 'Current password is wrong.' });
  if (!next || String(next).length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  await run('UPDATE users SET password_hash = ? WHERE id = ?', bcrypt.hashSync(String(next), 10), req.user.id);
  res.json({ ok: true });
});

router.get('/public/programs', async (req, res) => {
  res.json(await all('SELECT id, name, program, class_level, session, annual_fee, fee_period, description FROM batches ORDER BY program, class_level'));
});

router.post('/public/enquiry', async (req, res) => {
  const { name, phone, email, class_interest, message } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Please enter your name.' });
  if (!/^[0-9+\-\s]{8,15}$/.test(String(phone || ''))) return res.status(400).json({ error: 'Please enter a valid phone number.' });
  await run('INSERT INTO enquiries (name, phone, email, class_interest, message) VALUES (?,?,?,?,?)',
    String(name).trim().slice(0, 100), String(phone).trim(), String(email || '').slice(0, 120), String(class_interest || '').slice(0, 60), String(message || '').slice(0, 1000));
  res.json({ ok: true });
});

// Student self-registration. The account stays inactive until an admin approves it.
const registrations = new Map(); // ip -> [timestamps]
router.post('/public/register', async (req, res) => {
  const now = Date.now();
  const recent = (registrations.get(req.ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (recent.length >= 5) return res.status(429).json({ error: 'Too many registrations from this device. Please try again later.' });

  const b = req.body || {};
  const str = (v, max) => String(v ?? '').trim().slice(0, max);
  const name = str(b.name, 100), password = String(b.password || '');
  const phone = str(b.phone, 15), parentPhone = str(b.parent_phone, 15);
  if (!name) return res.status(400).json({ error: 'Please enter the student name.' });
  if (!/^[0-9+\-\s]{8,15}$/.test(phone)) return res.status(400).json({ error: 'Please enter a valid phone number.' });
  if (parentPhone && !/^[0-9+\-\s]{8,15}$/.test(parentPhone)) return res.status(400).json({ error: 'Please enter a valid parent phone number.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  const batchId = Number.parseInt(b.batch_id, 10);
  const batch = batchId && await get('SELECT program FROM batches WHERE id=?', batchId);
  if (!batch) return res.status(400).json({ error: 'Please choose your class / program.' });

  let username;
  await tx(async () => {
    username = await generateUsername(batch.program);
    const r = await run("INSERT INTO users (name, username, password_hash, role, phone, email, active, pending) VALUES (?,?,?, 'student', ?, ?, 0, 1)",
      name, username, bcrypt.hashSync(password, 10), phone, str(b.email, 120));
    await run('INSERT INTO students (user_id, batch_id, parent_name, parent_phone, address, dob) VALUES (?,?,?,?,?,?)',
      Number(r.lastInsertRowid), batchId, str(b.parent_name, 100), parentPhone, str(b.address, 300), str(b.dob, 10));
  });
  recent.push(now); registrations.set(req.ip, recent);
  res.json({ ok: true, username });
});

router.get('/config', async (req, res) => {
  // Demo logins shown on the login page. Set SHOW_DEMO_LOGINS=false in .env before going live.
  const demoLogins = process.env.SHOW_DEMO_LOGINS === 'false' ? [] : [
    { role: 'admin', label: 'Admin', username: process.env.ADMIN_USERNAME || 'admin', password: process.env.ADMIN_PASSWORD || 'OmAdmin@123' },
    { role: 'student', label: 'Student', username: '26JL0001', password: 'Student@123' },
  ];
  res.json({ razorpay: payments.razorpayEnabled, demoPayments: payments.demoEnabled, demoLogins });
});

module.exports = router;
