const express = require('express');
const { get, all, run, recordPayment } = require('../db');
const { sendNoteFile } = require('../notes');
const payments = require('../payments');

const router = express.Router();
const id = (v) => Number.parseInt(v, 10) || null;

async function profile(uid) {
  return await get(`SELECT u.id, u.name, u.username, u.phone, u.email, s.batch_id, s.roll_no, s.parent_name, s.parent_phone, s.address, s.dob, s.joined_on,
                     b.name batch_name, b.program, b.class_level, b.session
              FROM users u LEFT JOIN students s ON s.user_id=u.id LEFT JOIN batches b ON b.id=s.batch_id WHERE u.id=?`, uid);
}

async function syllabusFor(uid, batchId) {
  return await all(`SELECT s.id, s.chapter, s.topic, s.sort_order, s.status, s.planned_date, s.completed_date, s.notes, sub.id subject_id, sub.name subject,
                     CASE WHEN p.syllabus_id IS NULL THEN 0 ELSE 1 END my_done
              FROM syllabus s JOIN subjects sub ON sub.id=s.subject_id
              LEFT JOIN student_progress p ON p.syllabus_id=s.id AND p.student_id=?
              WHERE s.batch_id=? ORDER BY sub.id, s.sort_order, s.id`, uid, batchId);
}

router.get('/me', async (req, res) => res.json(await profile(req.user.id)));

router.get('/dashboard', async (req, res) => {
  const me = await profile(req.user.id);
  const syl = me.batch_id ? await syllabusFor(req.user.id, me.batch_id) : [];
  res.json({
    me,
    syllabus: {
      total: syl.length,
      classDone: syl.filter((s) => s.status === 'completed').length,
      myDone: syl.filter((s) => s.my_done).length,
      ongoing: syl.filter((s) => s.status === 'ongoing'),
    },
    notes: me.batch_id ? await all(`SELECT n.id, n.title, n.created_at, sub.name subject FROM notes n LEFT JOIN subjects sub ON sub.id=n.subject_id
                              WHERE n.batch_id=? OR n.program=? ORDER BY n.created_at DESC, n.id DESC LIMIT 5`, me.batch_id, me.program) : [],
    fees: await get(`SELECT COALESCE(SUM(CASE WHEN status='due' THEN amount END),0) due, SUM(status='due') n, MIN(CASE WHEN status='due' THEN due_date END) next_due, COUNT(*) total FROM fees WHERE student_id=?`, req.user.id),
    announcements: await all(`SELECT * FROM announcements WHERE batch_id IS NULL OR batch_id=? ORDER BY created_at DESC, id DESC LIMIT 5`, me.batch_id),
  });
});

router.get('/syllabus', async (req, res) => {
  const me = await profile(req.user.id);
  res.json(me.batch_id ? await syllabusFor(req.user.id, me.batch_id) : []);
});

router.post('/syllabus/:id/toggle', async (req, res) => {
  const me = await profile(req.user.id);
  const item = await get('SELECT id FROM syllabus WHERE id=? AND batch_id=?', id(req.params.id), me.batch_id);
  if (!item) return res.status(404).json({ error: 'Topic not found.' });
  const existing = await get('SELECT 1 x FROM student_progress WHERE student_id=? AND syllabus_id=?', req.user.id, item.id);
  if (existing) await run('DELETE FROM student_progress WHERE student_id=? AND syllabus_id=?', req.user.id, item.id);
  else await run('INSERT INTO student_progress (student_id, syllabus_id) VALUES (?,?)', req.user.id, item.id);
  res.json({ done: !existing });
});

// ---------- Notes ----------
// A student sees notes sent to their batch or to their whole program.
async function myNote(req) {
  const me = await profile(req.user.id);
  if (!me.batch_id) return null;
  return await get('SELECT id, file_name, file_type FROM notes WHERE id=? AND (batch_id=? OR program=?)', id(req.params.id), me.batch_id, me.program);
}
router.get('/notes', async (req, res) => {
  const me = await profile(req.user.id);
  res.json(me.batch_id ? await all(`SELECT n.id, n.title, n.description, n.file_name, n.file_size, n.created_at, sub.name subject,
                                     x.body my_solution, x.submitted_at
                              FROM notes n LEFT JOIN subjects sub ON sub.id=n.subject_id
                              LEFT JOIN note_solutions x ON x.note_id=n.id AND x.student_id=?
                              WHERE n.batch_id=? OR n.program=? ORDER BY n.created_at DESC, n.id DESC`, req.user.id, me.batch_id, me.program) : []);
});
router.get('/notes/:id/file', async (req, res) => {
  const note = await myNote(req);
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  await sendNoteFile(res, note);
});
// Optional: the student pastes their solution / answer. Sending an empty text removes it.
router.put('/notes/:id/solution', async (req, res) => {
  const note = await myNote(req);
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  const body = String(req.body.body || '').trim();
  if (body.length > 20000) return res.status(400).json({ error: 'The solution is too long (limit 20,000 characters).' });
  if (!body) {
    await run('DELETE FROM note_solutions WHERE note_id=? AND student_id=?', note.id, req.user.id);
    return res.json({ ok: true, removed: true });
  }
  await run(`INSERT INTO note_solutions (note_id, student_id, body) VALUES (?,?,?)
             ON CONFLICT(note_id, student_id) DO UPDATE SET body=excluded.body, submitted_at=datetime('now')`, note.id, req.user.id, body);
  res.json({ ok: true });
});

router.get('/announcements', async (req, res) => {
  const me = await profile(req.user.id);
  res.json(await all('SELECT * FROM announcements WHERE batch_id IS NULL OR batch_id=? ORDER BY created_at DESC, id DESC', me.batch_id));
});

router.get('/results', async (req, res) => {
  res.json(await all(`SELECT t.name, t.date, t.max_marks, sub.name subject, r.marks, r.remarks,
                       (SELECT ROUND(AVG(marks),1) FROM results r2 WHERE r2.test_id=t.id) class_avg,
                       (SELECT MAX(marks) FROM results r2 WHERE r2.test_id=t.id) top_marks
                FROM results r JOIN tests t ON t.id=r.test_id LEFT JOIN subjects sub ON sub.id=t.subject_id
                WHERE r.student_id=? AND r.marks IS NOT NULL ORDER BY t.date DESC`, req.user.id));
});

// Finishes payments whose window closed before the site was told: Razorpay is asked directly.
async function settleOpenOrders(studentId) {
  if (!payments.razorpayEnabled) return;
  const open = await all('SELECT * FROM payment_orders WHERE student_id=? ORDER BY created_at DESC LIMIT 5', studentId);
  for (const o of open) {
    try {
      const p = await payments.capturedPayment(o.order_id);
      if (p && Math.round(p.amount) === Math.round(o.amount * 100)) {
        await recordPayment({ feeId: o.fee_id, studentId, amount: o.amount, method: 'razorpay', txnId: p.id });
        await run('DELETE FROM payment_orders WHERE order_id=?', o.order_id);
      } else if (!p && Date.parse(o.created_at.replace(' ', 'T') + 'Z') < Date.now() - 3 * 864e5) {
        await run('DELETE FROM payment_orders WHERE order_id=?', o.order_id);
      }
    } catch { /* try again next time */ }
  }
}

router.get('/fees', async (req, res) => {
  await settleOpenOrders(req.user.id);
  res.json({
    fees: await all(`SELECT f.*, (SELECT receipt_no FROM payments p WHERE p.fee_id=f.id ORDER BY id DESC LIMIT 1) receipt_no
               FROM fees f WHERE student_id=? ORDER BY f.due_date IS NULL, f.due_date`, req.user.id),
    payments: await all('SELECT p.*, f.title fee_title FROM payments p LEFT JOIN fees f ON f.id=p.fee_id WHERE p.student_id=? ORDER BY p.paid_at DESC', req.user.id),
    razorpay: payments.razorpayEnabled,
    demo: payments.demoEnabled,
    testMode: payments.testMode,
  });
});

router.get('/receipt/:receipt', async (req, res) => {
  const p = await get(`SELECT p.*, f.title fee_title FROM payments p LEFT JOIN fees f ON f.id=p.fee_id WHERE p.receipt_no=? AND p.student_id=?`, req.params.receipt, req.user.id);
  if (!p) return res.status(404).json({ error: 'Receipt not found.' });
  res.json({ payment: p, student: await profile(req.user.id) });
});

async function dueFee(req) {
  return await get("SELECT * FROM fees WHERE id=? AND student_id=? AND status='due'", id(req.params.id), req.user.id);
}

// Step 1 of online payment: create a Razorpay order (or tell the page to use demo mode).
router.post('/fees/:id/order', async (req, res, next) => {
  try {
    const fee = await dueFee(req);
    if (!fee) return res.status(404).json({ error: 'This fee is not due.' });
    if (!payments.razorpayEnabled) {
      if (!payments.demoEnabled) return res.status(503).json({ error: 'Online payment is not available. Please pay at the office.' });
      return res.json({ mode: 'demo', amount: fee.amount });
    }
    const order = await payments.createOrder(fee.amount, `fee_${fee.id}`);
    await run('INSERT INTO payment_orders (order_id, fee_id, student_id, amount) VALUES (?,?,?,?)', order.id, fee.id, req.user.id, fee.amount);
    const me = await profile(req.user.id);
    res.json({ mode: 'razorpay', key: payments.KEY_ID, order_id: order.id, amount: order.amount, name: me.name, email: me.email, phone: me.phone, title: fee.title });
  } catch (e) { next(e); }
});

// Step 2: verify the Razorpay signature, then mark the fee paid.
router.post('/fees/:id/verify', async (req, res) => {
  const fee = await dueFee(req);
  if (!fee) return res.status(404).json({ error: 'This fee is not due.' });
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
  const order = await get('SELECT * FROM payment_orders WHERE order_id=? AND fee_id=? AND student_id=?', razorpay_order_id, fee.id, req.user.id);
  if (!order || !payments.verifySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return res.status(400).json({ error: 'Payment could not be verified. If money was deducted, contact the office with your transaction ID.' });
  }
  const r = await recordPayment({ feeId: fee.id, studentId: req.user.id, amount: fee.amount, method: 'razorpay', txnId: razorpay_payment_id });
  await run('DELETE FROM payment_orders WHERE order_id=?', razorpay_order_id);
  if (!r) return res.status(409).json({ error: 'This fee is already paid.' });
  res.json(r);
});

// Demo mode only (no gateway configured): records a simulated payment.
router.post('/fees/:id/demo-pay', async (req, res) => {
  if (!payments.demoEnabled) return res.status(403).json({ error: 'Demo payments are turned off.' });
  const fee = await dueFee(req);
  if (!fee) return res.status(404).json({ error: 'This fee is not due.' });
  const r = await recordPayment({ feeId: fee.id, studentId: req.user.id, amount: fee.amount, method: 'demo', txnId: 'DEMO-' + Date.now(), note: 'Simulated payment (demo mode)' });
  if (!r) return res.status(409).json({ error: 'This fee is already paid.' });
  res.json(r);
});

module.exports = router;
