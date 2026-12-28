const path = require('path');
const fs = require('fs');
const { AsyncLocalStorage } = require('async_hooks');
const bcrypt = require('bcryptjs');

/*
 * Database: Turso (libSQL, SQLite-compatible).
 *   Production (Vercel): set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.
 *   Local development: without TURSO_DATABASE_URL the same code uses the local file data/omclasses.db.
 */
function localUrl() {
  const dir = path.join(__dirname, '..', 'data');
  fs.mkdirSync(dir, { recursive: true });
  return 'file:' + path.join(dir, 'omclasses.db').replace(/\\/g, '/');
}
const remoteUrl = process.env.TURSO_DATABASE_URL;
// Online databases use the pure-JavaScript web client (no native files needed on Vercel).
const { createClient } = /^(libsql|https?):/.test(remoteUrl || '') ? require('@libsql/client/web') : require('@libsql/client');
const client = createClient({
  url: remoteUrl || localUrl(),
  authToken: process.env.TURSO_AUTH_TOKEN || undefined,
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','student')),
  phone TEXT,
  email TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  pending INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  program TEXT NOT NULL CHECK (program IN ('school','foundation','jee','neet')),
  class_level INTEGER NOT NULL CHECK (class_level BETWEEN 6 AND 12),
  session TEXT,
  annual_fee REAL NOT NULL DEFAULT 0,
  fee_period TEXT NOT NULL DEFAULT 'yearly' CHECK (fee_period IN ('monthly','yearly')),
  description TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);
CREATE TABLE IF NOT EXISTS students (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
  roll_no TEXT,
  parent_name TEXT,
  parent_phone TEXT,
  address TEXT,
  dob TEXT,
  joined_on TEXT
);
CREATE TABLE IF NOT EXISTS syllabus (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  chapter TEXT NOT NULL,
  topic TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ongoing','completed')),
  planned_date TEXT,
  completed_date TEXT,
  notes TEXT
);
CREATE TABLE IF NOT EXISTS student_progress (
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  syllabus_id INTEGER NOT NULL REFERENCES syllabus(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, syllabus_id)
);
CREATE TABLE IF NOT EXISTS timetable (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 7),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
  teacher TEXT,
  room TEXT,
  note TEXT
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT,
  batch_id INTEGER REFERENCES batches(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS fees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  amount REAL NOT NULL CHECK (amount > 0),
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','waived')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fee_id INTEGER REFERENCES fees(id) ON DELETE SET NULL,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  method TEXT NOT NULL,
  txn_id TEXT,
  receipt_no TEXT UNIQUE,
  note TEXT,
  paid_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payment_orders (
  order_id TEXT PRIMARY KEY,
  fee_id INTEGER NOT NULL REFERENCES fees(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS attendance (
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('P','A','L')),
  PRIMARY KEY (student_id, date)
);
CREATE TABLE IF NOT EXISTS tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  date TEXT,
  max_marks REAL NOT NULL CHECK (max_marks > 0)
);
CREATE TABLE IF NOT EXISTS results (
  test_id INTEGER NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  marks REAL,
  remarks TEXT,
  PRIMARY KEY (test_id, student_id)
);
CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  class_interest TEXT,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','admitted','closed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS extra_classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
  teacher TEXT,
  room TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
-- Study notes uploaded by the admin. A note goes either to one batch
-- (batch_id, e.g. Class 7 - School) or to every batch of a program
-- (program, e.g. all IIT JEE students). The file itself is kept in
-- note_files so that listing notes never loads file contents.
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER REFERENCES batches(id),
  program TEXT CHECK (program IN ('school','foundation','jee','neet')),
  subject_id INTEGER REFERENCES subjects(id),
  title TEXT NOT NULL,
  description TEXT,
  file_name TEXT,
  file_type TEXT,
  file_size INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS note_files (
  note_id INTEGER PRIMARY KEY REFERENCES notes(id),
  data BLOB NOT NULL
);
-- A student's optional solution / answer to a note.
CREATE TABLE IF NOT EXISTS note_solutions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  note_id INTEGER NOT NULL REFERENCES notes(id),
  student_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (note_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_notes_batch ON notes(batch_id);
CREATE INDEX IF NOT EXISTS idx_notes_program ON notes(program);
CREATE INDEX IF NOT EXISTS idx_extra_batch ON extra_classes(batch_id, date);
CREATE INDEX IF NOT EXISTS idx_syllabus_batch ON syllabus(batch_id, subject_id);
CREATE INDEX IF NOT EXISTS idx_fees_student ON fees(student_id);
CREATE INDEX IF NOT EXISTS idx_attendance_batch ON attendance(batch_id, date);
`;

/** Converts undefined / empty strings to null so the driver accepts them. */
function clean(v) {
  return v === undefined || v === '' ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v;
}

// Queries inside tx() automatically run on the open transaction.
const txStore = new AsyncLocalStorage();
function exec(sql, params) {
  return (txStore.getStore() || client).execute({ sql, args: params.map(clean) });
}
const toObjects = (r) => r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])));

async function run(sql, ...params) {
  const r = await exec(sql, params);
  return { changes: r.rowsAffected, lastInsertRowid: r.lastInsertRowid === undefined ? undefined : Number(r.lastInsertRowid) };
}
async function get(sql, ...params) {
  return toObjects(await exec(sql, params))[0];
}
async function all(sql, ...params) {
  return toObjects(await exec(sql, params));
}
async function tx(fn) {
  if (txStore.getStore()) return fn(); // already inside a transaction
  const t = await client.transaction('write');
  try {
    const result = await txStore.run(t, fn);
    await t.commit();
    return result;
  } catch (e) {
    await t.rollback().catch(() => {});
    throw e;
  } finally {
    t.close();
  }
}

async function nextReceiptNo() {
  const year = new Date().getFullYear();
  const row = await get("SELECT COALESCE(MAX(CAST(substr(receipt_no, 8) AS INTEGER)), 0) AS n FROM payments WHERE receipt_no LIKE ?", `OM${year}-%`);
  return `OM${year}-${String(row.n + 1).padStart(5, '0')}`;
}

/**
 * Student usernames are created automatically as XXYYNNNN:
 *   XX = admission year (2 digits), YY = level code, NNNN = running number for that year + level.
 * e.g. 26SL0001 = first School Level student admitted in 2026.
 */
const LEVEL_CODES = { school: 'SL', foundation: 'FL', jee: 'JL', neet: 'NL' };
async function generateUsername(program, year = new Date().getFullYear()) {
  const prefix = String(Number(year) % 100).padStart(2, '0') + (LEVEL_CODES[program] || 'SL');
  const row = await get("SELECT MAX(CAST(substr(username, 5) AS INTEGER)) n FROM users WHERE username GLOB ?", prefix + '[0-9]*');
  return prefix + String((row.n || 0) + 1).padStart(4, '0');
}

// ---------- Enrollment fees ----------
const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function shiftDate(dateStr, { days = 0, months = 0 } = {}) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setMonth(d.getMonth() + months);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}
const FEE_PLANS = { monthly: ['session', 'month', 'none'], yearly: ['full', 'two', 'three', 'none'] };

/**
 * Creates fee invoices for a student from their batch fee.
 *   Monthly batches: 'session' = every month until March (end of session), 'month' = joining month only.
 *   Yearly batches:  'full' = one payment, 'two' / 'three' = equal installments.
 *   'none' creates nothing. Returns the number of invoices created.
 */
async function createEnrollmentFees(studentId, plan, startDate) {
  const b = await get('SELECT b.* FROM students s JOIN batches b ON b.id = s.batch_id WHERE s.user_id = ?', studentId);
  if (!b || !(b.annual_fee > 0)) return 0;
  if (!FEE_PLANS[b.fee_period].includes(plan)) plan = FEE_PLANS[b.fee_period][0];
  if (plan === 'none') return 0;
  const start = /^\d{4}-\d\d-\d\d$/.test(startDate || '') ? startDate : isoDate(new Date());
  const firstDue = shiftDate(start, { days: 7 });
  const items = [];
  if (b.fee_period === 'monthly') {
    const s = new Date(start + 'T00:00:00');
    // Session runs April to March: count months from the joining month up to the next March.
    const months = plan === 'month' ? 1 : ((2 - s.getMonth() + 12) % 12) + 1;
    for (let i = 0; i < months; i++) {
      const m = new Date(s.getFullYear(), s.getMonth() + i, 1);
      const label = m.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
      items.push([`Monthly fee - ${label}`, b.annual_fee, i === 0 ? firstDue : isoDate(new Date(m.getFullYear(), m.getMonth(), 10))]);
    }
  } else {
    const n = plan === 'three' ? 3 : plan === 'two' ? 2 : 1;
    // Spread installments over the months left in the session (April to March).
    const span = ((2 - new Date(start + 'T00:00:00').getMonth() + 12) % 12) + 1;
    const part = Math.floor(b.annual_fee / n);
    for (let i = 0; i < n; i++) {
      const amount = i === n - 1 ? b.annual_fee - part * (n - 1) : part;
      const title = n === 1 ? `Annual fee${b.session ? ' ' + b.session : ''}` : `Installment ${i + 1} of ${n}${b.session ? ' (' + b.session + ')' : ''}`;
      items.push([title, amount, i === 0 ? firstDue : shiftDate(start, { months: Math.max(i, Math.round((span / n) * i)) })]);
    }
  }
  for (const [title, amount, due] of items) await run('INSERT INTO fees (student_id, title, amount, due_date) VALUES (?,?,?,?)', studentId, title, amount, due);
  return items.length;
}

async function recordPayment({ feeId, studentId, amount, method, txnId, note }) {
  return tx(async () => {
    // Only a fee that is still due can be marked paid, so the same fee is never paid twice.
    const u = await run("UPDATE fees SET status='paid' WHERE id=? AND status='due'", feeId);
    if (!u.changes) return null;
    const receipt = await nextReceiptNo();
    const r = await run(
      'INSERT INTO payments (fee_id, student_id, amount, method, txn_id, receipt_no, note) VALUES (?,?,?,?,?,?,?)',
      feeId, studentId, amount, method, txnId, receipt, note
    );
    return { id: r.lastInsertRowid, receipt_no: receipt };
  });
}

// ---------- Deleting with related records ----------
// Related rows are removed explicitly so deletes work the same on every connection.
async function deleteStudent(uid) {
  await tx(async () => {
    for (const t of ['student_progress', 'attendance', 'results', 'payment_orders', 'payments', 'fees', 'note_solutions']) {
      await run(`DELETE FROM ${t} WHERE student_id=?`, uid);
    }
    await run('DELETE FROM students WHERE user_id=?', uid);
    await run("DELETE FROM users WHERE id=? AND role='student'", uid);
  });
}
async function deleteBatch(bid) {
  await tx(async () => {
    await run('DELETE FROM student_progress WHERE syllabus_id IN (SELECT id FROM syllabus WHERE batch_id=?)', bid);
    await run('DELETE FROM results WHERE test_id IN (SELECT id FROM tests WHERE batch_id=?)', bid);
    await run('DELETE FROM note_solutions WHERE note_id IN (SELECT id FROM notes WHERE batch_id=?)', bid);
    await run('DELETE FROM note_files WHERE note_id IN (SELECT id FROM notes WHERE batch_id=?)', bid);
    await run('DELETE FROM notes WHERE batch_id=?', bid);
    for (const t of ['syllabus', 'timetable', 'extra_classes', 'tests', 'attendance', 'announcements']) {
      await run(`DELETE FROM ${t} WHERE batch_id=?`, bid);
    }
    await run('UPDATE students SET batch_id=NULL WHERE batch_id=?', bid);
    await run('DELETE FROM batches WHERE id=?', bid);
  });
}
async function deleteSubject(sid) {
  await tx(async () => {
    await run('DELETE FROM student_progress WHERE syllabus_id IN (SELECT id FROM syllabus WHERE subject_id=?)', sid);
    await run('DELETE FROM syllabus WHERE subject_id=?', sid);
    for (const t of ['timetable', 'extra_classes', 'tests', 'notes']) await run(`UPDATE ${t} SET subject_id=NULL WHERE subject_id=?`, sid);
    await run('DELETE FROM subjects WHERE id=?', sid);
  });
}
async function deleteSyllabusItem(id) {
  await tx(async () => {
    await run('DELETE FROM student_progress WHERE syllabus_id=?', id);
    await run('DELETE FROM syllabus WHERE id=?', id);
  });
}
async function deleteTest(id) {
  await tx(async () => {
    await run('DELETE FROM results WHERE test_id=?', id);
    await run('DELETE FROM tests WHERE id=?', id);
  });
}
async function deleteNote(id) {
  await tx(async () => {
    await run('DELETE FROM note_solutions WHERE note_id=?', id);
    await run('DELETE FROM note_files WHERE note_id=?', id);
    await run('DELETE FROM notes WHERE id=?', id);
  });
}
async function deleteFee(id) {
  await tx(async () => {
    await run('DELETE FROM payment_orders WHERE fee_id=?', id);
    await run('UPDATE payments SET fee_id=NULL WHERE fee_id=?', id);
    await run('DELETE FROM fees WHERE id=?', id);
  });
}

// ---------- Setup: tables, migrations, first admin, demo data ----------
async function hasColumn(table, column) {
  return (await all(`PRAGMA table_info(${table})`)).some((c) => c.name === column);
}

async function init() {
  await client.executeMultiple(SCHEMA);

  // Migrations for databases created by older versions.
  if (!(await hasColumn('batches', 'fee_period'))) {
    await client.execute("ALTER TABLE batches ADD COLUMN fee_period TEXT NOT NULL DEFAULT 'yearly' CHECK (fee_period IN ('monthly','yearly'))");
  }
  if (!(await hasColumn('users', 'pending'))) {
    await client.execute('ALTER TABLE users ADD COLUMN pending INTEGER NOT NULL DEFAULT 0');
  }
  // Security: logins are invalidated when the password changes; known default passwords must be changed.
  if (!(await hasColumn('users', 'password_changed_at'))) {
    await client.execute('ALTER TABLE users ADD COLUMN password_changed_at INTEGER NOT NULL DEFAULT 0');
  }
  if (!(await hasColumn('users', 'must_change_password'))) {
    await client.execute('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
  }

  for (const s of ['Physics', 'Chemistry', 'Mathematics', 'Biology']) {
    await run('INSERT OR IGNORE INTO subjects (name) VALUES (?)', s);
  }

  const isEmpty = !(await get('SELECT id FROM batches LIMIT 1')) && !(await get("SELECT id FROM users WHERE role='student' LIMIT 1"));

  if (!(await get("SELECT id FROM users WHERE role='admin' LIMIT 1"))) {
    const username = process.env.ADMIN_USERNAME || 'admin';
    const password = process.env.ADMIN_PASSWORD || 'OmAdmin@123';
    await run("INSERT INTO users (name, username, password_hash, role) VALUES (?,?,?, 'admin')", 'Administrator', username, bcrypt.hashSync(password, 10));
    console.log(`Created admin account "${username}" (password from ADMIN_PASSWORD / README).`);
  }

  if (isEmpty && process.env.SEED_DEMO !== 'false') await seedDemo();
}

async function seedDemo() {
  const session = '2026-27';
  const batchDefs = [];
  for (let c = 6; c <= 12; c++) batchDefs.push([`Class ${c} - School`, 'school', c, 1500, `CBSE / ICSE / State board Physics, Chemistry, Maths & Biology for Class ${c}.`]);
  batchDefs.push(['Class 9 - Foundation', 'foundation', 9, 45000, 'IIT-JEE / Olympiad foundation for Class 9.']);
  batchDefs.push(['Class 10 - Foundation', 'foundation', 10, 45000, 'IIT-JEE / Olympiad foundation for Class 10.']);
  batchDefs.push(['Class 11 - IIT JEE', 'jee', 11, 80000, 'School + IIT-JEE Main & Advanced preparation, first year.']);
  batchDefs.push(['Class 12 - IIT JEE', 'jee', 12, 85000, 'IIT-JEE Main & Advanced preparation, second year.']);
  batchDefs.push(['Class 11 - NEET', 'neet', 11, 70000, 'NEET (UG) preparation with Physics, Chemistry & Biology, first year.']);
  batchDefs.push(['Class 12 - NEET', 'neet', 12, 70000, 'NEET (UG) preparation with Physics, Chemistry & Biology, second year.']);
  const batchIds = {};
  for (const [name, program, cls, fee, desc] of batchDefs) {
    const r = await run('INSERT INTO batches (name, program, class_level, session, annual_fee, fee_period, description) VALUES (?,?,?,?,?,?,?)', name, program, cls, session, fee, program === 'school' ? 'monthly' : 'yearly', desc);
    batchIds[name] = Number(r.lastInsertRowid);
  }
  const subj = Object.fromEntries((await all('SELECT id, name FROM subjects')).map((s) => [s.name, s.id]));

  const syllabi = {
    'Class 11 - IIT JEE': {
      Physics: ['Units & Measurements', 'Kinematics', 'Laws of Motion', 'Work, Energy & Power', 'Rotational Motion', 'Gravitation', 'Properties of Solids & Liquids', 'Thermodynamics', 'Kinetic Theory of Gases', 'Oscillations & Waves'],
      Chemistry: ['Some Basic Concepts of Chemistry', 'Atomic Structure', 'Classification of Elements & Periodicity', 'Chemical Bonding', 'Thermodynamics', 'Equilibrium', 'Redox Reactions', 'p-Block Elements (13 & 14)', 'Organic Chemistry: Basic Principles', 'Hydrocarbons'],
      Mathematics: ['Sets, Relations & Functions', 'Trigonometric Functions', 'Complex Numbers', 'Quadratic Equations', 'Sequences & Series', 'Permutations & Combinations', 'Binomial Theorem', 'Straight Lines', 'Conic Sections', 'Limits & Derivatives', 'Statistics & Probability'],
    },
    'Class 11 - NEET': {
      Physics: ['Units & Measurements', 'Kinematics', 'Laws of Motion', 'Work, Energy & Power', 'Rotational Motion', 'Gravitation', 'Thermodynamics', 'Oscillations & Waves'],
      Chemistry: ['Some Basic Concepts of Chemistry', 'Atomic Structure', 'Chemical Bonding', 'Thermodynamics', 'Equilibrium', 'Organic Chemistry: Basic Principles', 'Hydrocarbons'],
      Biology: ['The Living World', 'Biological Classification', 'Plant Kingdom', 'Animal Kingdom', 'Morphology of Flowering Plants', 'Cell: The Unit of Life', 'Biomolecules', 'Cell Cycle & Cell Division', 'Photosynthesis in Higher Plants', 'Respiration in Plants', 'Body Fluids & Circulation', 'Neural Control & Coordination'],
    },
    'Class 10 - School': {
      Physics: ['Light: Reflection & Refraction', 'Human Eye & Colourful World', 'Electricity', 'Magnetic Effects of Current'],
      Chemistry: ['Chemical Reactions & Equations', 'Acids, Bases & Salts', 'Metals & Non-metals', 'Carbon & its Compounds'],
      Mathematics: ['Real Numbers', 'Polynomials', 'Pair of Linear Equations', 'Quadratic Equations', 'Arithmetic Progressions', 'Triangles', 'Coordinate Geometry', 'Trigonometry', 'Circles', 'Surface Areas & Volumes', 'Statistics & Probability'],
      Biology: ['Life Processes', 'Control & Coordination', 'How do Organisms Reproduce', 'Heredity & Evolution', 'Our Environment'],
    },
    'Class 9 - Foundation': {
      Physics: ['Motion', 'Force & Laws of Motion', 'Gravitation', 'Work & Energy', 'Sound'],
      Chemistry: ['Matter in Our Surroundings', 'Is Matter Around Us Pure', 'Atoms & Molecules', 'Structure of the Atom'],
      Mathematics: ['Number Systems', 'Polynomials', 'Coordinate Geometry', 'Linear Equations in Two Variables', 'Lines & Angles', 'Triangles', 'Quadrilaterals', 'Circles', 'Heron\'s Formula', 'Statistics'],
    },
  };
  for (const [batchName, bySubject] of Object.entries(syllabi)) {
    for (const [sName, chapters] of Object.entries(bySubject)) {
      for (const [i, ch] of chapters.entries()) {
        const status = i < 2 ? 'completed' : i === 2 ? 'ongoing' : 'pending';
        await run('INSERT INTO syllabus (batch_id, subject_id, chapter, sort_order, status, completed_date) VALUES (?,?,?,?,?,?)',
          batchIds[batchName], subj[sName], ch, i + 1, status, status === 'completed' ? '2026-11-15' : null);
      }
    }
  }

  const jee11 = batchIds['Class 11 - IIT JEE'];
  const slots = [
    [1, '16:00', '17:30', 'Physics', 'Manoj Singh'], [1, '17:45', '19:15', 'Mathematics', 'Manoj Singh'],
    [2, '16:00', '17:30', 'Chemistry', 'Nisha Singh'], [2, '17:45', '19:15', 'Physics', 'Manoj Singh'],
    [3, '16:00', '17:30', 'Mathematics', 'Manoj Singh'], [3, '17:45', '19:15', 'Chemistry', 'Nisha Singh'],
    [4, '16:00', '17:30', 'Physics', 'Manoj Singh'], [4, '17:45', '19:15', 'Mathematics', 'Manoj Singh'],
    [5, '16:00', '17:30', 'Chemistry', 'Nisha Singh'], [5, '17:45', '19:15', 'Mathematics', 'Manoj Singh'],
    [6, '10:00', '13:00', 'Physics', 'Weekly Test'],
  ];
  for (const [d, s, e, sub, t] of slots) {
    await run('INSERT INTO timetable (batch_id, day, start_time, end_time, subject_id, teacher, room) VALUES (?,?,?,?,?,?,?)', jee11, d, s, e, subj[sub], t, 'Room 1');
  }

  const stu = await run(
    "INSERT INTO users (name, username, password_hash, role, phone, email) VALUES (?,?,?, 'student', ?, ?)",
    'Demo Student', '26JL0001', bcrypt.hashSync('Student@123', 10), '9000000000', 'student1@example.com'
  );
  const sid = Number(stu.lastInsertRowid);
  await run('INSERT INTO students (user_id, batch_id, roll_no, parent_name, parent_phone, joined_on) VALUES (?,?,?,?,?,?)', sid, jee11, 'JEE11-001', 'Demo Parent', '9000000001', '2026-04-01');
  const f1 = await run('INSERT INTO fees (student_id, title, amount, due_date, status) VALUES (?,?,?,?,?)', sid, 'Installment 1 (Apr)', 40000, '2026-04-10', 'paid');
  await run('INSERT INTO payments (fee_id, student_id, amount, method, txn_id, receipt_no) VALUES (?, ?, 40000, ?, ?, ?)', Number(f1.lastInsertRowid), sid, 'cash', null, 'OM2026-00001');
  await run('INSERT INTO fees (student_id, title, amount, due_date) VALUES (?,?,?,?)', sid, 'Installment 2 (Aug)', 40000, '2026-08-10');
  await run('INSERT INTO fees (student_id, title, amount, due_date) VALUES (?,?,?,?)', sid, 'Installment 3 (Dec)', 40000, '2026-12-10');

  await run('INSERT INTO announcements (title, body, batch_id) VALUES (?,?,?)', 'Welcome to Om Classes!', 'The new session has started. Check your timetable and syllabus on the portal.', null);
  await run('INSERT INTO announcements (title, body, batch_id) VALUES (?,?,?)', 'Weekly test on Saturday', 'Syllabus: Kinematics and Laws of Motion. Reporting time 9:45 AM.', jee11);

  const t = await run('INSERT INTO tests (batch_id, subject_id, name, date, max_marks) VALUES (?,?,?,?,?)', jee11, subj.Physics, 'Physics Unit Test 1', '2026-11-20', 100);
  await run('INSERT INTO results (test_id, student_id, marks, remarks) VALUES (?,?,?,?)', Number(t.lastInsertRowid), sid, 78, 'Good work');

  const today = new Date();
  for (let i = 1; i <= 10; i++) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    if (d.getDay() === 0) continue;
    await run('INSERT OR IGNORE INTO attendance (student_id, batch_id, date, status) VALUES (?,?,?,?)', sid, jee11, d.toISOString().slice(0, 10), i === 4 ? 'A' : 'P');
  }
  console.log('Seeded demo data (demo student: 26JL0001).');
}

// Started once per process (or per serverless cold start); requests wait for it.
const ready = init();

module.exports = {
  client, ready, run, get, all, tx, recordPayment, generateUsername, LEVEL_CODES, createEnrollmentFees,
  deleteStudent, deleteBatch, deleteSubject, deleteSyllabusItem, deleteTest, deleteFee, deleteNote,
};
