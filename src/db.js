const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  employee_code TEXT NOT NULL UNIQUE,      -- must match the ID on the attendance device
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('admin','hr','accounts','teacher')),
  designation TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  joining_date TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS punches (
  user_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (user_id, date, time)
);
CREATE TABLE IF NOT EXISTS leave_types (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  days_per_year INTEGER NOT NULL,
  paid INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS leaves (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type_id INTEGER NOT NULL REFERENCES leave_types(id),
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  days INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by INTEGER REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS timetable (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  day INTEGER NOT NULL CHECK (day BETWEEN 0 AND 6),
  period INTEGER NOT NULL,
  subject TEXT NOT NULL,
  class_name TEXT NOT NULL,
  room TEXT NOT NULL DEFAULT '',
  UNIQUE (user_id, day, period),
  UNIQUE (class_name, day, period)
);
CREATE TABLE IF NOT EXISTS salaries (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  basic INTEGER NOT NULL,
  allowances INTEGER NOT NULL DEFAULT 0,
  deductions INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS payslips (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  month TEXT NOT NULL,
  basic INTEGER NOT NULL,
  allowances INTEGER NOT NULL,
  deductions INTEGER NOT NULL,
  unpaid_days INTEGER NOT NULL,
  absent_days INTEGER NOT NULL,
  leave_deduction INTEGER NOT NULL,
  net INTEGER NOT NULL,
  UNIQUE (user_id, month)
);
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  date TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notice_reads (
  user_id INTEGER NOT NULL REFERENCES users(id),
  notice_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, notice_id)
);
CREATE TABLE IF NOT EXISTS wings (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  classes TEXT NOT NULL,
  coordinator_id INTEGER REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS holidays (
  date TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const DEFAULT_SETTINGS = {
  school_name: 'National Public High School',
  start_time: '08:00',
  end_time: '14:00',
  grace_minutes: '10',
  weekly_off: '0', // 0 = Sunday; comma separated for more days
};

function openDb(file = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'portal.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  // Columns added after the first version, so older databases get them too.
  const addColumn = (table, column, definition) => {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };
  addColumn('users', 'position', "TEXT NOT NULL DEFAULT ''"); // principal, vice_principal, coordinator, teacher
  addColumn('users', 'wing_id', 'INTEGER REFERENCES wings(id)'); // the wing a teacher belongs to
  addColumn('users', 'photo_url', "TEXT NOT NULL DEFAULT ''");
  addColumn('notices', 'user_id', 'INTEGER REFERENCES users(id)'); // empty = for everyone
  addColumn('leave_types', 'max_per_request', 'INTEGER NOT NULL DEFAULT 0'); // 0 = no limit
  addColumn('leave_types', 'notice_days', 'INTEGER NOT NULL DEFAULT 0'); // apply this many days early
  const setting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) setting.run(k, v);
  if (!db.prepare('SELECT 1 FROM leave_types').get()) {
    const add = db.prepare('INSERT INTO leave_types (name, days_per_year, paid) VALUES (?, ?, ?)');
    add.run('Casual', 10, 1);
    add.run('Sick', 8, 1);
    add.run('Annual', 14, 1);
    add.run('Unpaid', 30, 0);
  }
  return db;
}

const getSettings = (db) =>
  Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));

module.exports = { openDb, getSettings };
