const express = require('express');
const bcrypt = require('bcryptjs');
const { get, all, run, tx, generateUsername } = require('../db');
const { signToken, authenticate, hit, isLimited, clearLimit, limitByIp, isKnownPassword, passwordProblem, setPassword } = require('../auth');
const payments = require('../payments');

const router = express.Router();

// Used to compare against when the username does not exist, so the response time does not reveal valid usernames.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
const MIN = 60 * 1000;

router.post('/auth/login', async (req, res) => {
  const username = String(req.body.username || '').trim().slice(0, 50);
  const password = String(req.body.password || '').slice(0, 200);
  if (!username || !password) return res.status(400).json({ error: 'Enter username and password.' });

  // Brute-force protection: per IP + username, per username (from any IP) and per IP.
  const k1 = `login:${req.ip}|${username.toLowerCase()}`, k2 = `login-user:${username.toLowerCase()}`, k3 = `login-ip:${req.ip}`;
  if (await isLimited(k1, 8, 15 * MIN) || await isLimited(k2, 25, 60 * MIN) || await isLimited(k3, 60, 60 * MIN)) {
    return res.status(429).json({ error: 'Too many failed attempts. Please try again after some time.' });
  }

  const user = await get('SELECT * FROM users WHERE username = ?', username);
  const ok = bcrypt.compareSync(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    await hit(k1, 8, 15 * MIN); await hit(k2, 25, 60 * MIN); await hit(k3, 60, 60 * MIN);
    return res.status(401).json({ error: 'Wrong username or password.' });
  }
  if (user.pending) return res.status(403).json({ error: 'Your registration is waiting for approval by the Om Classes office. You can log in once it is approved.' });
  if (!user.active) return res.status(403).json({ error: 'This account is disabled. Contact the office.' });
  await clearLimit(k1);

  // A published / default password must be replaced before anything else can be done.
  let mustChange = !!user.must_change_password;
  if (!mustChange && isKnownPassword(password)) {
    mustChange = true;
    await run('UPDATE users SET must_change_password=1 WHERE id=?', user.id);
  }
  res.json({
    token: signToken(user),
    mustChangePassword: mustChange,
    user: { id: user.id, name: user.name, username: user.username, role: user.role },
  });
});

const allowPasswordChange = (req, res, next) => { req.allowPasswordChange = true; next(); };

router.get('/auth/me', allowPasswordChange, authenticate, async (req, res) => {
  res.json({ user: req.user });
});

router.post('/auth/change-password', allowPasswordChange, authenticate, limitByIp('pwchange', 10, 15 * MIN), async (req, res) => {
  const { current, next } = req.body;
  const user = await get('SELECT * FROM users WHERE id = ?', req.user.id);
  if (!bcrypt.compareSync(String(current || '').slice(0, 200), user.password_hash)) return res.status(400).json({ error: 'Current password is wrong.' });
  if (String(next) === String(current)) return res.status(400).json({ error: 'New password must be different from the current one.' });
  const weak = passwordProblem(next, user);
  if (weak) return res.status(400).json({ error: weak });
  await setPassword(user.id, next);
  const fresh = await get('SELECT * FROM users WHERE id = ?', user.id);
  // Old logins stop working; this device gets a new token.
  res.json({ ok: true, token: signToken(fresh) });
});

router.get('/public/programs', async (req, res) => {
  res.json(await all('SELECT id, name, program, class_level, session, annual_fee, fee_period, description FROM batches ORDER BY program, class_level'));
});

router.post('/public/enquiry', limitByIp('enquiry', 10, 60 * MIN, 'Too many enquiries from this device. Please call us instead.'), async (req, res) => {
  const { name, phone, email, class_interest, message } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Please enter your name.' });
  if (!/^[0-9+\-\s]{8,15}$/.test(String(phone || ''))) return res.status(400).json({ error: 'Please enter a valid phone number.' });
  await run('INSERT INTO enquiries (name, phone, email, class_interest, message) VALUES (?,?,?,?,?)',
    String(name).trim().slice(0, 100), String(phone).trim(), String(email || '').slice(0, 120), String(class_interest || '').slice(0, 60), String(message || '').slice(0, 1000));
  res.json({ ok: true });
});

// Student self-registration. The account stays inactive until an admin approves it.
router.post('/public/register', limitByIp('register', 5, 60 * MIN, 'Too many registrations from this device. Please try again later.'), async (req, res) => {
  const b = req.body || {};
  const str = (v, max) => String(v ?? '').trim().slice(0, max);
  const name = str(b.name, 100), password = String(b.password || '');
  const phone = str(b.phone, 15), parentPhone = str(b.parent_phone, 15);
  if (!name) return res.status(400).json({ error: 'Please enter the student name.' });
  if (!/^[0-9+\-\s]{8,15}$/.test(phone)) return res.status(400).json({ error: 'Please enter a valid phone number.' });
  if (parentPhone && !/^[0-9+\-\s]{8,15}$/.test(parentPhone)) return res.status(400).json({ error: 'Please enter a valid parent phone number.' });
  const weak = passwordProblem(password, { role: 'student', username: '' });
  if (weak) return res.status(400).json({ error: weak });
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
  res.json({ ok: true, username });
});

router.get('/config', async (req, res) => {
  // Demo logins shown on the login page. Set SHOW_DEMO_LOGINS=false in .env before going live.
  // Never shown on the live (Vercel) site, whatever the setting says.
  const demoLogins = process.env.SHOW_DEMO_LOGINS === 'false' || process.env.VERCEL ? [] : [
    { role: 'admin', label: 'Admin', username: process.env.ADMIN_USERNAME || 'admin', password: process.env.ADMIN_PASSWORD || 'OmAdmin@123' },
    { role: 'student', label: 'Student', username: '26JL0001', password: 'Student@123' },
  ];
  res.json({ razorpay: payments.razorpayEnabled, demoPayments: payments.demoEnabled, demoLogins });
});

module.exports = router;
