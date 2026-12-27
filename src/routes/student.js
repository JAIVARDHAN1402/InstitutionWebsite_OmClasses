const express = require('express');
const { get, all, run, recordPayment } = require('../db');
const payments = require('../payments');

const router = express.Router();
const id = (v) => Number.parseInt(v, 10) || null;

function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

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
  const today = new Date();
  const dow = today.getDay() === 0 ? 7 : today.getDay();
  const att = await get(`SELECT COUNT(*) total, SUM(status='P') present, SUM(status='L') late FROM attendance WHERE student_id=?`, req.user.id);
  res.json({
    me,
    syllabus: {
      total: syl.length,
      classDone: syl.filter((s) => s.status === 'completed').length,
      myDone: syl.filter((s) => s.my_done).length,
      ongoing: syl.filter((s) => s.status === 'ongoing'),
    },
    todayClasses: me.batch_id ? await all(`SELECT t.start_time, t.end_time, t.teacher, t.room, t.note, sub.name subject, 0 extra FROM timetable t LEFT JOIN subjects sub ON sub.id=t.subject_id
                                     WHERE t.batch_id=? AND t.day=?
                                     UNION ALL
                                     SELECT e.start_time, e.end_time, e.teacher, e.room, e.note, sub.name subject, 1 extra FROM extra_classes e LEFT JOIN subjects sub ON sub.id=e.subject_id
                                     WHERE e.batch_id=? AND e.date=?
                                     ORDER BY start_time`, me.batch_id, dow, me.batch_id, localDate()) : [],
    upcomingExtra: me.batch_id ? await all(`SELECT e.*, sub.name subject FROM extra_classes e LEFT JOIN subjects sub ON sub.id=e.subject_id
                                      WHERE e.batch_id=? AND e.date > ? ORDER BY e.date, e.start_time LIMIT 5`, me.batch_id, localDate()) : [],
    fees: await get(`SELECT COALESCE(SUM(CASE WHEN status='due' THEN amount END),0) due, SUM(status='due') n, MIN(CASE WHEN status='due' THEN due_date END) next_due, COUNT(*) total FROM fees WHERE student_id=?`, req.user.id),
    attendance: { total: att.total, present: (att.present || 0) + (att.late || 0) },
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

router.get('/timetable', async (req, res) => {
  const me = await profile(req.user.id);
  res.json(me.batch_id ? await all(`SELECT t.*, sub.name subject FROM timetable t LEFT JOIN subjects sub ON sub.id=t.subject_id
                              WHERE t.batch_id=? ORDER BY t.day, t.start_time`, me.batch_id) : []);
});

router.get('/extra-classes', async (req, res) => {
  const me = await profile(req.user.id);
  res.json(me.batch_id ? await all(`SELECT e.*, sub.name subject FROM extra_classes e LEFT JOIN subjects sub ON sub.id=e.subject_id
                              WHERE e.batch_id=? AND e.date >= ? ORDER BY e.date, e.start_time`, me.batch_id, localDate()) : []);
});

router.get('/announcements', async (req, res) => {
  const me = await profile(req.user.id);
  res.json(await all('SELECT * FROM announcements WHERE batch_id IS NULL OR batch_id=? ORDER BY created_at DESC, id DESC', me.batch_id));
});

router.get('/attendance', async (req, res) => {
  res.json(await all('SELECT date, status FROM attendance WHERE student_id=? ORDER BY date DESC', req.user.id));
});

router.get('/results', async (req, res) => {
  res.json(await all(`SELECT t.name, t.date, t.max_marks, sub.name subject, r.marks, r.remarks,
                       (SELECT ROUND(AVG(marks),1) FROM results r2 WHERE r2.test_id=t.id) class_avg,
                       (SELECT MAX(marks) FROM results r2 WHERE r2.test_id=t.id) top_marks
                FROM results r JOIN tests t ON t.id=r.test_id LEFT JOIN subjects sub ON sub.id=t.subject_id
                WHERE r.student_id=? AND r.marks IS NOT NULL ORDER BY t.date DESC`, req.user.id));
});

router.get('/fees', async (req, res) => {
  res.json({
    fees: await all(`SELECT f.*, (SELECT receipt_no FROM payments p WHERE p.fee_id=f.id ORDER BY id DESC LIMIT 1) receipt_no
               FROM fees f WHERE student_id=? ORDER BY f.due_date IS NULL, f.due_date`, req.user.id),
    payments: await all('SELECT p.*, f.title fee_title FROM payments p LEFT JOIN fees f ON f.id=p.fee_id WHERE p.student_id=? ORDER BY p.paid_at DESC', req.user.id),
    razorpay: payments.razorpayEnabled,
    demo: payments.demoEnabled,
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
  res.json(r);
});

// Demo mode only (no gateway configured): records a simulated payment.
router.post('/fees/:id/demo-pay', async (req, res) => {
  if (!payments.demoEnabled) return res.status(403).json({ error: 'Demo payments are turned off.' });
  const fee = await dueFee(req);
  if (!fee) return res.status(404).json({ error: 'This fee is not due.' });
  const r = await recordPayment({ feeId: fee.id, studentId: req.user.id, amount: fee.amount, method: 'demo', txnId: 'DEMO-' + Date.now(), note: 'Simulated payment (demo mode)' });
  res.json(r);
});

module.exports = router;
