const express = require('express');
const bcrypt = require('bcryptjs');
const { passwordProblem } = require('../auth');
const {
  get, all, run, tx, recordPayment, generateUsername, createEnrollmentFees,
  deleteStudent, deleteBatch, deleteSubject, deleteSyllabusItem, deleteTest, deleteFee, deleteNote,
} = require('../db');
const { PROGRAMS, checkFile, readUpload, sendNoteFile } = require('../notes');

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
                       (SELECT COUNT(*) FROM syllabus y WHERE y.batch_id=b.id) syllabus_count, (SELECT COUNT(*) FROM notes n WHERE n.batch_id=b.id OR n.program=b.program) notes_count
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

// ---------- Notes ----------
// A note goes to one batch (batch_id) or to every batch of a program (program).
const noteTarget = (body) => {
  const t = String(body.target || '');
  if (t.startsWith('program:') && PROGRAMS.includes(t.slice(8))) return { batch_id: null, program: t.slice(8) };
  if (t.startsWith('batch:') && id(t.slice(6))) return { batch_id: id(t.slice(6)), program: null };
  return null;
};
router.get('/notes', async (req, res) => {
  res.json(await all(`SELECT n.id, n.batch_id, n.program, n.subject_id, n.title, n.description, n.file_name, n.file_size, n.created_at,
                       b.name batch_name, sub.name subject,
                       (SELECT COUNT(*) FROM note_solutions x WHERE x.note_id=n.id) solutions,
                       (SELECT COUNT(*) FROM students st JOIN users u ON u.id=st.user_id JOIN batches sb ON sb.id=st.batch_id
                         WHERE u.active=1 AND u.pending=0 AND (st.batch_id=n.batch_id OR sb.program=n.program)) recipients
                FROM notes n LEFT JOIN batches b ON b.id=n.batch_id LEFT JOIN subjects sub ON sub.id=n.subject_id
                ORDER BY n.created_at DESC, n.id DESC`));
});
router.post('/notes', async (req, res) => {
  const { title, description, subject_id } = req.body;
  const target = noteTarget(req.body);
  if (!target) return bad(res, 'Choose who should receive this note.');
  if (!String(title || '').trim()) return bad(res, 'Enter a title.');
  if (target.batch_id && !(await get('SELECT id FROM batches WHERE id=?', target.batch_id))) return bad(res, 'That batch does not exist.');
  const r = await run('INSERT INTO notes (batch_id, program, subject_id, title, description) VALUES (?,?,?,?,?)',
    target.batch_id, target.program, id(subject_id), String(title).trim().slice(0, 200), String(description || '').trim().slice(0, 5000));
  res.json({ id: r.lastInsertRowid });
});
router.put('/notes/:id', async (req, res) => {
  const { title, description, subject_id } = req.body;
  const target = noteTarget(req.body);
  if (!target) return bad(res, 'Choose who should receive this note.');
  if (!String(title || '').trim()) return bad(res, 'Enter a title.');
  await run('UPDATE notes SET batch_id=?, program=?, subject_id=?, title=?, description=? WHERE id=?',
    target.batch_id, target.program, id(subject_id), String(title).trim().slice(0, 200), String(description || '').trim().slice(0, 5000), id(req.params.id));
  res.json({ ok: true });
});
// The file is sent as the raw request body; its name comes in the X-File-Name header.
router.put('/notes/:id/file', readUpload, async (req, res) => {
  const note = await get('SELECT id FROM notes WHERE id=?', id(req.params.id));
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  const f = checkFile(req.get('X-File-Name'), Buffer.isBuffer(req.body) ? req.body : null);
  if (typeof f === 'string') return bad(res, f);
  await tx(async () => {
    await run('INSERT INTO note_files (note_id, data) VALUES (?,?) ON CONFLICT(note_id) DO UPDATE SET data=excluded.data', note.id, req.body);
    await run('UPDATE notes SET file_name=?, file_type=?, file_size=? WHERE id=?', f.name, f.mime, req.body.length, note.id);
  });
  res.json({ ok: true, file_name: f.name });
});
router.delete('/notes/:id/file', async (req, res) => {
  await tx(async () => {
    await run('DELETE FROM note_files WHERE note_id=?', id(req.params.id));
    await run('UPDATE notes SET file_name=NULL, file_type=NULL, file_size=NULL WHERE id=?', id(req.params.id));
  });
  res.json({ ok: true });
});
router.get('/notes/:id/file', async (req, res) => {
  const note = await get('SELECT id, file_name, file_type FROM notes WHERE id=?', id(req.params.id));
  if (!note) return res.status(404).json({ error: 'Note not found.' });
  await sendNoteFile(res, note);
});
router.get('/notes/:id/solutions', async (req, res) => {
  res.json(await all(`SELECT x.id, x.body, x.submitted_at, u.name, u.username, b.name batch_name FROM note_solutions x
                JOIN users u ON u.id=x.student_id LEFT JOIN students st ON st.user_id=u.id LEFT JOIN batches b ON b.id=st.batch_id
                WHERE x.note_id=? ORDER BY x.submitted_at DESC`, id(req.params.id)));
});
router.delete('/notes/:id', async (req, res) => {
  await deleteNote(id(req.params.id));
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
  if (!r) return res.status(409).json({ error: 'This fee is already paid.' });
  res.json(r);
});
router.get('/payments', async (req, res) => {
  res.json(await all(`SELECT p.*, u.name student, f.title fee_title, b.name batch_name FROM payments p JOIN users u ON u.id=p.student_id
                LEFT JOIN fees f ON f.id=p.fee_id LEFT JOIN students st ON st.user_id=u.id LEFT JOIN batches b ON b.id=st.batch_id
                ORDER BY p.paid_at DESC, p.id DESC LIMIT 500`));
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
