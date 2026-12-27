// Copies everything from the local database (data/omclasses.db) into the Turso database.
// Usage: put TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env, then run:  npm run migrate:turso
// WARNING: this REPLACES all data in the Turso database with the local data.

try { process.loadEnvFile(); } catch { /* no .env */ }
const path = require('path');
const fs = require('fs');
const { createClient } = require('@libsql/client');

const TABLES = [
  'users', 'batches', 'subjects', 'students', 'syllabus', 'student_progress', 'timetable', 'extra_classes',
  'announcements', 'fees', 'payments', 'payment_orders', 'attendance', 'tests', 'results', 'enquiries',
];

async function main() {
  if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) {
    throw new Error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env first.');
  }
  const file = path.join(__dirname, '..', 'data', 'omclasses.db');
  if (!fs.existsSync(file)) throw new Error('No local database found at data/omclasses.db');

  // Create the tables in Turso (without demo data).
  process.env.SEED_DEMO = 'false';
  const { client: remote, ready } = require('../src/db');
  await ready;
  const local = createClient({ url: 'file:' + file.replace(/\\/g, '/') });

  // Clear Turso, children first.
  await remote.batch([...TABLES].reverse().map((t) => `DELETE FROM ${t}`), 'write');

  for (const table of TABLES) {
    const remoteCols = new Set((await remote.execute(`PRAGMA table_info(${table})`)).rows.map((r) => r.name));
    const res = await local.execute(`SELECT * FROM ${table}`);
    const cols = res.columns.filter((c) => remoteCols.has(c));
    const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
    const rows = res.rows.map((row) => ({ sql, args: cols.map((c) => row[res.columns.indexOf(c)]) }));
    for (let i = 0; i < rows.length; i += 200) await remote.batch(rows.slice(i, i + 200), 'write');
    console.log(`${table.padEnd(18)} ${rows.length} row(s) copied`);
  }
  console.log('\nDone. Your Turso database now has the same data as the local one.');
}

main().catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
