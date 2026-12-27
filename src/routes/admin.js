const express = require('express');
const bcrypt = require('bcryptjs');
const { passwordProblem } = require('../auth');
const {
  get, all, run, tx, recordPayment, generateUsername, createEnrollmentFees,
  deleteStudent, deleteBatch, deleteSubject, deleteSyllabusItem, deleteTest, deleteFee,
} = require('../db');

const router = express.Router();
const bad = (res, msg) => res.status(400).json({ error: msg });
const id = (v) => Number.parseInt(v, 10) || null;

// ---------- Dashboard ----------
router.get('/stats', async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  res.json({
    students: (await get("SELECT COUNT(*) c FROM users WHERE role='student' AND active=1")).c,
    batches: (await get('SELECT COUNT(*) c FROM batches')).c,
    feesDue: (await get("SELECT COALESCE(SUM(amount),0) s FROM fees WHERE status='due'")).s,
    feesOverdue: (await get("SELECT COUNT(*) c FROM fees WHERE status='due' AND due_date < ?", today)).c,
    collected: (await get('SELECT COALESCE(SUM(amount),0) s FROM payments')).s,
    collectedMonth: (await get("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE strftime('%Y-%m', paid_at) = strftime('%Y-%m','now')")).s,
    newEnquiries: (await get("SELECT COUNT(*) c FROM enquiries WHERE status='new'")).c,
    pendingRegistrations: (await get("SELECT COUNT(*) c FROM users WHERE role='student' AND pending=1")).c,
    syllabus: await all(`SELECT b.id, b.name, COUNT(s.id) total, SUM(s.status='completed') done
                   FROM batches b LEFT JOIN syllabus s ON s.batch_id=b.id GROUP BY b.id
                   ORDER BY CASE b.program WHEN 'school' THEN 1 WHEN 'foundation' THEN 2 WHEN 'jee' THEN 3 ELSE 4 END, b.class_level`),
    recentPayments: await all(`SELECT p.*, u.name student FROM payments p JOIN users u ON u.id=p.student_id ORDER BY p.paid_at DESC LIMIT 6`),
    byProgram: await all(`SELECT b.program, COUNT(u.id) c FROM batches b LEFT JOIN students st ON st.batch_id=b.id
                    LEFT JOIN users u ON u.id=st.user_id AND u.active=1 GROUP BY b.program`),
  });
});

// ---------- Batches ----------
router.get('/batches', async (req, res) => {
  res.json(await all(`SELECT b.*, (SELECT COUNT(*) FROM students s JOIN users u ON u.id=s.user_id WHERE s.batch_id=b.id AND u.active=1) students,
                       (SELECT COUNT(*) FROM syllabus y WHERE y.batch_id=b.id) syllabus_count, (SELECT COUNT(*) FROM timetable t WHERE t.batch_id=b.id) timetable_count
                FROM batches b ORDER BY CASE program WHEN 'school' THEN 1 WHEN 'foundation' THEN 2 WHEN 'jee' THEN 3 ELSE 4 END, class_level`));
});
function validBatch(b) {
  if (!b.name) return 'Batch name is required.';
  if (!['school', 'foundation', 'jee', 'neet'].includes(b.program)) return 'Choose a program.';
  const c = Number(b.class_level);
  if (!(c >= 6 && c <= 12)) return 'Class must be between 6 and 12.';
  if (b.program === 'foundation' && ![9, 10].includes(c)) return 'Foundation is for Class 9 and 10.';
  if (b.program === 'jee' && ![11, 12].includes(c)) return 'IIT JEE is for Class 11 and 12.';
  if (b.program === 'neet' && ![11, 12].includes(c)) return 'NEET is for Class 11 and 12.';
  return null;
}
router.post('/batches', async (req, res) => {
  const b = req.body; const err = validBatch(b); if (err) return bad(res, err);
  const r = await run('INSERT INTO batches (name, program, class_level, session, annual_fee, fee_period, description) VALUES (?,?,?,?,?,?,?)',
    b.name, b.program, Number(b.class_level), b.session, Number(b.annual_fee) || 0, b.fee_period === 'monthly' ? 'monthly' : 'yearly', b.description);
  res.json({ id: Number(r.lastInsertRowid) });
});
router.put('/batches/:id', async (req, res) => {
  const b = req.body; const err = validBatch(b); if (err) return bad(res, err);
  await run('UPDATE batches SET name=?, program=?, class_level=?, session=?, annual_fee=?, fee_period=?, description=? WHERE id=?',
    b.name, b.program, Number(b.class_level), b.session, Number(b.annual_fee) || 0, b.fee_period === 'monthly' ? 'monthly' : 'yearly', b.description, id(req.params.id));
  res.json({ ok: true });
});
router.delete('/batches/:id', async (req, res) => {
  await deleteBatch(id(req.params.id));
  res.json({ ok: true });
});

// ---------- Subjects ----------
router.get('/subjects', async (req, res) => res.json(await all('SELECT * FROM subjects ORDER BY id')));
router.post('/subjects', async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return bad(res, 'Subject name is required.');
  if (await get('SELECT id FROM subjects WHERE name=?', name)) return bad(res, 'Subject already exists.');
  await run('INSERT INTO subjects (name) VALUES (?)', name);
  res.json({ ok: true });
});
router.delete('/subjects/:id', async (req, res) => {
  await deleteSubject(id(req.params.id));
  res.json({ ok: true });
});

// ---------- Students ----------
router.get('/students', async (req, res) => {
  const q = `%${req.query.q || ''}%`;
  res.json(await all(`SELECT u.id, u.name, u.username, u.phone, u.email, u.active, u.pending, u.created_at, s.batch_id, s.roll_no, s.parent_name, s.parent_phone,
                       s.address, s.dob, s.joined_on, b.name batch_name,
                       (SELECT COALESCE(SUM(amount),0) FROM fees f WHERE f.student_id=u.id AND f.status='due') fee_due,
                       (SELECT COUNT(*) FROM fees f WHERE f.student_id=u.id) fee_count
                FROM users u LEFT JOIN students s ON s.user_id=u.id LEFT JOIN batches b ON b.id=s.batch_id
                WHERE u.role='student' AND (? IS NULL OR s.batch_id = ?) AND (? = 0 OR u.pending = 1)
                  AND (u.name LIKE ? OR u.username LIKE ? OR IFNULL(s.roll_no,'') LIKE ? OR IFNULL(u.phone,'') LIKE ?)
                ORDER BY u.pending DESC, u.active DESC, u.name`,
    id(req.query.batch_id), id(req.query.batch_id), req.query.pending === '1' ? 1 : 0, q, q, q, q));
});
router.post('/students', async (req, res) => {
  const s = req.body;
  if (!s.name || !s.password) return bad(res, 'Name and password are required.');
  const weak = passwordProblem(s.password, { role: 'student', username: '' });
  if (weak) return bad(res, weak);
  const batch = await get('SELECT program FROM batches WHERE id=?', id(s.batch_id));
  if (!batch) return bad(res, 'Choose a batch. The username is created from the batch level.');
  const joined = /^\d{4}-\d\d-\d\d$/.test(s.joined_on || '') ? s.joined_on : new Date().toISOString().slice(0, 10);
  let username, feesCreated = 0;
  const newId = await tx(async () => {
    username = await generateUsername(batch.program, joined.slice(0, 4));
    const r = await run("INSERT INTO users (name, username, password_hash, role, phone, email) VALUES (?,?,?, 'student', ?, ?)",
      s.name, username, bcrypt.hashSync(String(s.password), 10), s.phone, s.email);
    const uid = Number(r.lastInsertRowid);
    await run('INSERT INTO students (user_id, batch_id, roll_no, parent_name, parent_phone, address, dob, joined_on) VALUES (?,?,?,?,?,?,?,?)',
      uid, id(s.batch_id), s.roll_no, s.parent_name, s.parent_phone, s.address, s.dob, joined);
    feesCreated = await createEnrollmentFees(uid, s.fee_plan, joined);
    return uid;
  });
  res.json({ id: newId, username, feesCreated });
});
router.put('/students/:id', async (req, res) => {
  const s = req.body; const uid = id(req.params.id);
  if (!s.name) return bad(res, 'Name is required.');
  await tx(async () => {
    const active = s.active === false || s.active === 0 ? 0 : 1;
    await run("UPDATE users SET name=?, phone=?, email=?, active=?, pending=CASE WHEN ?=1 THEN 0 ELSE pending END WHERE id=? AND role='student'", s.name, s.phone, s.email, active, active, uid);
    await run('INSERT OR IGNORE INTO students (user_id) VALUES (?)', uid);
    await run('UPDATE students SET batch_id=?, roll_no=?, parent_name=?, parent_phone=?, address=?, dob=?, joined_on=? WHERE user_id=?',
      id(s.batch_id), s.roll_no, s.parent_name, s.parent_phone, s.address, s.dob, s.joined_on, uid);
  });
  res.json({ ok: true });
});
router.post('/students/:id/approve', async (req, res) => {
  const uid = id(req.params.id);
  const u = await get("SELECT id FROM users WHERE id=? AND role='student' AND pending=1", uid);
  if (!u) return res.status(404).json({ error: 'Registration not found or already approved.' });
  let feesCreated = 0;
  await tx(async () => {
    await run('UPDATE users SET active=1, pending=0 WHERE id=?', uid);
    if (req.body.roll_no) await run('UPDATE students SET roll_no=? WHERE user_id=?', req.body.roll_no, uid);
    if (id(req.body.batch_id)) await run('UPDATE students SET batch_id=? WHERE user_id=?', id(req.body.batch_id), uid);
    await run("UPDATE students SET joined_on=COALESCE(joined_on, date('now', 'localtime')) WHERE user_id=?", uid);
    feesCreated = await createEnrollmentFees(uid, req.body.fee_plan);
  });
  res.json({ ok: true, feesCreated });
});
router.post('/students/:id/generate-fees', async (req, res) => {
  const uid = id(req.params.id);
  const st = await get("SELECT s.batch_id, s.joined_on FROM students s JOIN users u ON u.id=s.user_id WHERE s.user_id=? AND u.role='student'", uid);
  if (!st || !st.batch_id) return bad(res, 'Put the student in a batch first.');
  const b = await get('SELECT annual_fee FROM batches WHERE id=?', st.batch_id);
  if (!(b.annual_fee > 0)) return bad(res, 'This batch has no fee set. Set it on the Batches page first.');
  if (req.body.fee_plan === 'none') return bad(res, 'Choose how the fees should be created.');
  const created = await tx(async () => await createEnrollmentFees(uid, req.body.fee_plan, req.body.start_date || st.joined_on));
  res.json({ created });
});
router.post('/students/:id/reset-password', async (req, res) => {
  const pw = String(req.body.password || '');
  const stu = await get("SELECT id, username, role FROM users WHERE id=? AND role='student'", id(req.params.id));
  if (!stu) return res.status(404).json({ error: 'Student not found.' });
  const weak = passwordProblem(pw, stu);
  if (weak) return bad(res, weak);
  // Changing password_changed_at logs the student out everywhere.
  await run('UPDATE users SET password_hash=?, password_changed_at=?, must_change_password=0 WHERE id=?', bcrypt.hashSync(pw, 10), Date.now(), stu.id);
  res.json({ ok: true });
});
router.delete('/students/:id', async (req, res) => {
  await deleteStudent(id(req.params.id));
  res.json({ ok: true });
});

// ---------- Syllabus ----------
router.get('/syllabus', async (req, res) => {
  const bid = id(req.query.batch_id);
  if (!bid) return bad(res, 'Choose a batch.');
  res.json(await all(`SELECT s.*, sub.name subject FROM syllabus s JOIN subjects sub ON sub.id=s.subject_id
                WHERE s.batch_id=? AND (? IS NULL OR s.subject_id=?) ORDER BY sub.id, s.sort_order, s.id`,
    bid, id(req.query.subject_id), id(req.query.subject_id)));
});
router.post('/syllabus', async (req, res) => {
  const s = req.body;
  if (!id(s.batch_id) || !id(s.subject_id) || !s.chapter) return bad(res, 'Batch, subject and chapter are required.');
  const order = s.sort_order || ((await get('SELECT COALESCE(MAX(sort_order),0)+1 n FROM syllabus WHERE batch_id=? AND subject_id=?', id(s.batch_id), id(s.subject_id))).n);
  await run('INSERT INTO syllabus (batch_id, subject_id, chapter, topic, sort_order, status, planned_date, notes) VALUES (?,?,?,?,?,?,?,?)',
    id(s.batch_id), id(s.subject_id), s.chapter, s.topic, Number(order), s.status || 'pending', s.planned_date, s.notes);
  res.json({ ok: true });
});
router.post('/syllabus/bulk', async (req, res) => {
  const { batch_id, subject_id, lines } = req.body;
  const chapters = String(lines || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!id(batch_id) || !id(subject_id) || !chapters.length) return bad(res, 'Batch, subject and at least one chapter are required.');
  await tx(async () => {
    let n = await get('SELECT COALESCE(MAX(sort_order),0) n FROM syllabus WHERE batch_id=? AND subject_id=?', id(batch_id), id(subject_id)).n;
    for (const ch of chapters) await run('INSERT INTO syllabus (batch_id, subject_id, chapter, sort_order) VALUES (?,?,?,?)', id(batch_id), id(subject_id), ch, ++n);
  });
  res.json({ added: chapters.length });
});
router.put('/syllabus/:id', async (req, res) => {
  const s = req.body;
  if (!s.chapter) return bad(res, 'Chapter is required.');
  if (!['pending', 'ongoing', 'completed'].includes(s.status)) return bad(res, 'Invalid status.');
  const completed = s.status === 'completed' ? (s.completed_date || new Date().toISOString().slice(0, 10)) : null;
  await run('UPDATE syllabus SET subject_id=?, chapter=?, topic=?, sort_order=?, status=?, planned_date=?, completed_date=?, notes=? WHERE id=?',
    id(s.subject_id), s.chapter, s.topic, Number(s.sort_order) || 0, s.status, s.planned_date, completed, s.notes, id(req.params.id));
  res.json({ ok: true });
});
router.patch('/syllabus/:id/status', async (req, res) => {
  const { status } = req.body;
  if (!['pending', 'ongoing', 'completed'].includes(status)) return bad(res, 'Invalid status.');
  await run('UPDATE syllabus SET status=?, completed_date=? WHERE id=?', status, status === 'completed' ? new Date().toISOString().slice(0, 10) : null, id(req.params.id));
  res.json({ ok: true });
});
router.delete('/syllabus/:id', async (req, res) => {
  await deleteSyllabusItem(id(req.params.id));
  res.json({ ok: true });
});

// ---------- Timetable ----------
router.get('/timetable', async (req, res) => {
  res.json(await all(`SELECT t.*, sub.name subject, b.name batch_name FROM timetable t LEFT JOIN subjects sub ON sub.id=t.subject_id
                JOIN batches b ON b.id=t.batch_id WHERE (? IS NULL OR t.batch_id=?) ORDER BY t.day, t.start_time`,
    id(req.query.batch_id), id(req.query.batch_id)));
});
function validSlot(t) {
  if (!id(t.batch_id)) return 'Choose a batch.';
  if (!(Number(t.day) >= 1 && Number(t.day) <= 7)) return 'Choose a day.';
  if (!/^\d\d:\d\d$/.test(t.start_time || '') || !/^\d\d:\d\d$/.test(t.end_time || '')) return 'Enter start and end time.';
  if (t.end_time <= t.start_time) return 'End time must be after start time.';
  return null;
}
async function clash(t, exceptId) {
  return await get(`SELECT t.*, sub.name subject FROM timetable t LEFT JOIN subjects sub ON sub.id=t.subject_id
              WHERE t.batch_id=? AND t.day=? AND t.id IS NOT ? AND t.start_time < ? AND t.end_time > ?`,
    id(t.batch_id), Number(t.day), exceptId, t.end_time, t.start_time);
}
router.post('/timetable', async (req, res) => {
  const t = req.body; const err = validSlot(t); if (err) return bad(res, err);
  const c = await clash(t, null);
  if (c) return bad(res, `Clashes with ${c.subject || 'a class'} (${c.start_time}-${c.end_time}).`);
  await run('INSERT INTO timetable (batch_id, day, start_time, end_time, subject_id, teacher, room, note) VALUES (?,?,?,?,?,?,?,?)',
    id(t.batch_id), Number(t.day), t.start_time, t.end_time, id(t.subject_id), t.teacher, t.room, t.note);
  res.json({ ok: true });
});
router.put('/timetable/:id', async (req, res) => {
  const t = req.body; const err = validSlot(t); if (err) return bad(res, err);
  const c = await clash(t, id(req.params.id));
  if (c) return bad(res, `Clashes with ${c.subject || 'a class'} (${c.start_time}-${c.end_time}).`);
  await run('UPDATE timetable SET batch_id=?, day=?, start_time=?, end_time=?, subject_id=?, teacher=?, room=?, note=? WHERE id=?',
    id(t.batch_id), Number(t.day), t.start_time, t.end_time, id(t.subject_id), t.teacher, t.room, t.note, id(req.params.id));
  res.json({ ok: true });
});
router.delete('/timetable/:id', async (req, res) => {
  await run('DELETE FROM timetable WHERE id=?', id(req.params.id));
  res.json({ ok: true });
});

// ---------- Extra (one-off) classes ----------
function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Classes scheduled for a single date, outside the weekly timetable.
router.get('/extra-classes', async (req, res) => {
  const upcoming = req.query.all === '1' ? null : localDate();
  res.json(await all(`SELECT e.*, sub.name subject, b.name batch_name FROM extra_classes e LEFT JOIN subjects sub ON sub.id=e.subject_id
                JOIN batches b ON b.id=e.batch_id WHERE (? IS NULL OR e.batch_id=?) AND (? IS NULL OR e.date >= ?)
                ORDER BY e.date, e.start_time`, id(req.query.batch_id), id(req.query.batch_id), upcoming, upcoming));
});
async function extraClash(e, exceptId) {
  const dow = new Date(e.date + 'T00:00:00').getDay() || 7;
  const weekly = await get(`SELECT t.start_time, t.end_time, sub.name subject FROM timetable t LEFT JOIN subjects sub ON sub.id=t.subject_id
                      WHERE t.batch_id=? AND t.day=? AND t.start_time < ? AND t.end_time > ?`, id(e.batch_id), dow, e.end_time, e.start_time);
  if (weekly) return `regular ${weekly.subject || 'class'} (${weekly.start_time}-${weekly.end_time})`;
  const extra = await get(`SELECT e.start_time, e.end_time, sub.name subject FROM extra_classes e LEFT JOIN subjects sub ON sub.id=e.subject_id
                     WHERE e.batch_id=? AND e.date=? AND e.id IS NOT ? AND e.start_time < ? AND e.end_time > ?`, id(e.batch_id), e.date, exceptId, e.end_time, e.start_time);
  if (extra) return `extra ${extra.subject || 'class'} (${extra.start_time}-${extra.end_time})`;
  return null;
}
function validExtra(e) {
  if (!id(e.batch_id)) return 'Choose a batch.';
  if (!/^\d{4}-\d\d-\d\d$/.test(e.date || '')) return 'Choose a date.';
  if (!/^\d\d:\d\d$/.test(e.start_time || '') || !/^\d\d:\d\d$/.test(e.end_time || '')) return 'Enter start and end time.';
  if (e.end_time <= e.start_time) return 'End time must be after start time.';
  return null;
}
router.post('/extra-classes', async (req, res) => {
  const e = req.body; const err = validExtra(e); if (err) return bad(res, err);
  if (e.date < localDate()) return bad(res, 'The date is in the past.');
  const c = await extraClash(e, null);
  if (c) return bad(res, `Clashes with ${c} on that day.`);
  await tx(async () => {
    await run('INSERT INTO extra_classes (batch_id, date, start_time, end_time, subject_id, teacher, room, note) VALUES (?,?,?,?,?,?,?,?)',
      id(e.batch_id), e.date, e.start_time, e.end_time, id(e.subject_id), e.teacher, e.room, e.note);
    if (e.announce) {
      const subject = id(e.subject_id) ? (await get('SELECT name FROM subjects WHERE id=?', id(e.subject_id)))?.name : null;
      const d = new Date(e.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
      await run('INSERT INTO announcements (title, body, batch_id) VALUES (?,?,?)',
        `Extra class: ${subject || e.note || 'Class'} on ${d}`,
        [`Time: ${e.start_time} - ${e.end_time}`, e.teacher && `Teacher: ${e.teacher}`, e.room && `Room: ${e.room}`, e.note].filter(Boolean).join('\n'),
        id(e.batch_id));
    }
  });
  res.json({ ok: true });
});
router.put('/extra-classes/:id', async (req, res) => {
  const e = req.body; const err = validExtra(e); if (err) return bad(res, err);
  const c = await extraClash(e, id(req.params.id));
  if (c) return bad(res, `Clashes with ${c} on that day.`);
  await run('UPDATE extra_classes SET batch_id=?, date=?, start_time=?, end_time=?, subject_id=?, teacher=?, room=?, note=? WHERE id=?',
    id(e.batch_id), e.date, e.start_time, e.end_time, id(e.subject_id), e.teacher, e.room, e.note, id(req.params.id));
  res.json({ ok: true });
});
router.delete('/extra-classes/:id', async (req, res) => {
  await run('DELETE FROM extra_classes WHERE id=?', id(req.params.id));
  res.json({ ok: true });
});

// ---------- Announcements ----------
router.get('/announcements', async (req, res) => {
  res.json(await all('SELECT a.*, b.name batch_name FROM announcements a LEFT JOIN batches b ON b.id=a.batch_id ORDER BY a.created_at DESC, a.id DESC'));
});
router.post('/announcements', async (req, res) => {
  const { title, body, batch_id } = req.body;
  if (!title) return bad(res, 'Title is required.');
  await run('INSERT INTO announcements (title, body, batch_id) VALUES (?,?,?)', title, body, id(batch_id));
  res.json({ ok: true });
});
router.delete('/announcements/:id', async (req, res) => {
  await run('DELETE FROM announcements WHERE id=?', id(req.params.id));
  res.json({ ok: true });
});

// ---------- Fees ----------
router.get('/fees', async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const status = ['due', 'paid', 'waived', 'overdue'].includes(req.query.status) ? req.query.status : null;
  res.json(await all(`SELECT f.*, u.name student, st.roll_no, b.name batch_name,
                       (SELECT receipt_no FROM payments p WHERE p.fee_id=f.id ORDER BY id DESC LIMIT 1) receipt_no
                FROM fees f JOIN users u ON u.id=f.student_id LEFT JOIN students st ON st.user_id=u.id LEFT JOIN batches b ON b.id=st.batch_id
                WHERE (? IS NULL OR st.batch_id=?) AND (? IS NULL OR f.student_id=?)
                  AND (? IS NULL OR (CASE WHEN ?='overdue' THEN f.status='due' AND f.due_date < ? ELSE f.status=? END))
                ORDER BY f.due_date IS NULL, f.due_date, u.name`,
    id(req.query.batch_id), id(req.query.batch_id), id(req.query.student_id), id(req.query.student_id), status, status, today, status));
});
router.post('/fees', async (req, res) => {
  const { student_id, batch_id, title, amount, due_date } = req.body;
  if (!title || !(Number(amount) > 0)) return bad(res, 'Title and a positive amount are required.');
  let ids = [];
  if (id(student_id)) ids = [id(student_id)];
  else if (id(batch_id)) ids = (await all("SELECT s.user_id id FROM students s JOIN users u ON u.id=s.user_id WHERE s.batch_id=? AND u.active=1", id(batch_id))).map((r) => r.id);
  if (!ids.length) return bad(res, 'Choose a student or a batch that has students.');
  await tx(async () => {
    for (const sid of ids) await run('INSERT INTO fees (student_id, title, amount, due_date) VALUES (?,?,?,?)', sid, title, Number(amount), due_date);
  });
  res.json({ created: ids.length });
});
router.put('/fees/:id', async (req, res) => {
  const { title, amount, due_date, status } = req.body;
  if (!title || !(Number(amount) > 0)) return bad(res, 'Title and a positive amount are required.');
  if (!['due', 'paid', 'waived'].includes(status)) return bad(res, 'Invalid status.');
  await run('UPDATE fees SET title=?, amount=?, due_date=?, status=? WHERE id=?', title, Number(amount), due_date, status, id(req.params.id));
  res.json({ ok: true });
});
router.delete('/fees/:id', async (req, res) => {
  await deleteFee(id(req.params.id));
  res.json({ ok: true });
});
router.post('/fees/:id/record-payment', async (req, res) => {
  const fee = await get('SELECT * FROM fees WHERE id=?', id(req.params.id));
  if (!fee) return res.status(404).json({ error: 'Fee not found.' });
  if (fee.status !== 'due') return bad(res, 'This fee is not due.');
  const method = ['cash', 'upi', 'cheque', 'bank', 'card'].includes(req.body.method) ? req.body.method : 'cash';
  const r = await recordPayment({ feeId: fee.id, studentId: fee.student_id, amount: fee.amount, method, txnId: req.body.txn_id, note: req.body.note });
  res.json(r);
});
router.get('/payments', async (req, res) => {
  res.json(await all(`SELECT p.*, u.name student, f.title fee_title, b.name batch_name FROM payments p JOIN users u ON u.id=p.student_id
                LEFT JOIN fees f ON f.id=p.fee_id LEFT JOIN students st ON st.user_id=u.id LEFT JOIN batches b ON b.id=st.batch_id
                ORDER BY p.paid_at DESC, p.id DESC LIMIT 500`));
});

// ---------- Attendance ----------
router.get('/attendance', async (req, res) => {
  const bid = id(req.query.batch_id); const date = req.query.date;
  if (!bid || !/^\d{4}-\d\d-\d\d$/.test(date || '')) return bad(res, 'Choose a batch and date.');
  res.json(await all(`SELECT u.id, u.name, s.roll_no, a.status FROM students s JOIN users u ON u.id=s.user_id
                LEFT JOIN attendance a ON a.student_id=u.id AND a.date=? WHERE s.batch_id=? AND u.active=1 ORDER BY s.roll_no, u.name`, date, bid));
});
router.post('/attendance', async (req, res) => {
  const { batch_id, date, records } = req.body;
  if (!id(batch_id) || !/^\d{4}-\d\d-\d\d$/.test(date || '') || !Array.isArray(records)) return bad(res, 'Invalid attendance data.');
  await tx(async () => {
    for (const r of records) {
      if (!['P', 'A', 'L'].includes(r.status)) continue;
      await run(`INSERT INTO attendance (student_id, batch_id, date, status) VALUES (?,?,?,?)
           ON CONFLICT(student_id, date) DO UPDATE SET status=excluded.status, batch_id=excluded.batch_id`, id(r.student_id), id(batch_id), date, r.status);
    }
  });
  res.json({ ok: true });
});

// ---------- Tests & results ----------
router.get('/tests', async (req, res) => {
  res.json(await all(`SELECT t.*, sub.name subject, b.name batch_name, (SELECT COUNT(*) FROM results r WHERE r.test_id=t.id AND r.marks IS NOT NULL) graded,
                       (SELECT ROUND(AVG(marks),1) FROM results r WHERE r.test_id=t.id) avg_marks
                FROM tests t LEFT JOIN subjects sub ON sub.id=t.subject_id JOIN batches b ON b.id=t.batch_id
                WHERE (? IS NULL OR t.batch_id=?) ORDER BY t.date DESC, t.id DESC`, id(req.query.batch_id), id(req.query.batch_id)));
});
router.post('/tests', async (req, res) => {
  const t = req.body;
  if (!id(t.batch_id) || !t.name || !(Number(t.max_marks) > 0)) return bad(res, 'Batch, test name and max marks are required.');
  await run('INSERT INTO tests (batch_id, subject_id, name, date, max_marks) VALUES (?,?,?,?,?)', id(t.batch_id), id(t.subject_id), t.name, t.date, Number(t.max_marks));
  res.json({ ok: true });
});
router.delete('/tests/:id', async (req, res) => {
  await deleteTest(id(req.params.id));
  res.json({ ok: true });
});
router.get('/tests/:id/results', async (req, res) => {
  const t = await get('SELECT * FROM tests WHERE id=?', id(req.params.id));
  if (!t) return res.status(404).json({ error: 'Test not found.' });
  res.json({ test: t, rows: await all(`SELECT u.id, u.name, s.roll_no, r.marks, r.remarks FROM students s JOIN users u ON u.id=s.user_id
                                 LEFT JOIN results r ON r.student_id=u.id AND r.test_id=? WHERE s.batch_id=? AND u.active=1 ORDER BY s.roll_no, u.name`, t.id, t.batch_id) });
});
router.post('/tests/:id/results', async (req, res) => {
  const t = await get('SELECT * FROM tests WHERE id=?', id(req.params.id));
  if (!t) return res.status(404).json({ error: 'Test not found.' });
  const records = Array.isArray(req.body.records) ? req.body.records : [];
  for (const r of records) {
    if (r.marks !== '' && r.marks != null && (Number(r.marks) < 0 || Number(r.marks) > t.max_marks)) return bad(res, `Marks must be between 0 and ${t.max_marks}.`);
  }
  await tx(async () => {
    for (const r of records) {
      const marks = r.marks === '' || r.marks == null ? null : Number(r.marks);
      await run(`INSERT INTO results (test_id, student_id, marks, remarks) VALUES (?,?,?,?)
           ON CONFLICT(test_id, student_id) DO UPDATE SET marks=excluded.marks, remarks=excluded.remarks`, t.id, id(r.student_id), marks, r.remarks);
    }
  });
  res.json({ ok: true });
});

// ---------- Enquiries ----------
router.get('/enquiries', async (req, res) => res.json(await all('SELECT * FROM enquiries ORDER BY created_at DESC, id DESC')));
router.patch('/enquiries/:id', async (req, res) => {
  if (!['new', 'contacted', 'admitted', 'closed'].includes(req.body.status)) return bad(res, 'Invalid status.');
  await run('UPDATE enquiries SET status=? WHERE id=?', req.body.status, id(req.params.id));
  res.json({ ok: true });
});
router.delete('/enquiries/:id', async (req, res) => {
  await run('DELETE FROM enquiries WHERE id=?', id(req.params.id));
  res.json({ ok: true });
});

module.exports = router;
