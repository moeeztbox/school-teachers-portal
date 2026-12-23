// Fills an EMPTY database with made-up data for trying the portal. Never use it for real staff.
const { openDb } = require('../src/db');
const { hashPassword } = require('../src/auth');
const lib = require('../src/lib');

const DEMO_PASSWORD = 'Demo@1234';

const db = openDb();
if (db.prepare('SELECT 1 FROM users').get()) {
  console.error('The database already has users, so no demo data was added.');
  process.exit(1);
}

const addUser = db.prepare(
  `INSERT INTO users (employee_code, name, email, role, designation, joining_date, password_hash, must_change_password)
   VALUES (?, ?, ?, ?, ?, '2025-01-01', ?, 0)`,
);
const hash = hashPassword(DEMO_PASSWORD);
const staff = [
  ['100', 'Demo Principal', 'admin@demo.school', 'admin', 'Principal'],
  ['101', 'Demo HR', 'hr@demo.school', 'hr', 'HR Officer'],
  ['102', 'Demo Accountant', 'accounts@demo.school', 'accounts', 'Accountant'],
  ['103', 'Demo Teacher One', 'teacher1@demo.school', 'teacher', 'Math Teacher'],
  ['104', 'Demo Teacher Two', 'teacher2@demo.school', 'teacher', 'English Teacher'],
];
const ids = staff.map((s) => Number(addUser.run(...s, hash).lastInsertRowid));

const punch = db.prepare("INSERT OR IGNORE INTO punches VALUES (?, ?, ?, 'demo')");
const cal = lib.calendar(db);
const end = lib.today();
const start = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
lib.datesBetween(start, end).filter(cal.isWorkingDay).forEach((date, d) => {
  ids.forEach((id, i) => {
    if ((d + i * 3) % 17 === 0) return; // an absent day now and then
    punch.run(id, date, (d + i) % 7 === 0 ? '08:24' : `07:${50 + ((d + i) % 9)}`);
    if (date < end) punch.run(id, date, `14:0${(d + i) % 9}`);
  });
});

const salary = db.prepare('INSERT INTO salaries VALUES (?, ?, ?, ?)');
ids.forEach((id) => salary.run(id, 50000, 5000, 1000));

const lesson = db.prepare('INSERT INTO timetable (user_id, day, period, subject, class_name, room) VALUES (?, ?, ?, ?, ?, ?)');
for (let day = 1; day <= 6; day++) {
  lesson.run(ids[3], day, 1, 'Math', 'Class 8', 'R1');
  lesson.run(ids[3], day, 3, 'Math', 'Class 9', 'R2');
  lesson.run(ids[4], day, 2, 'English', 'Class 8', 'R1');
}
db.prepare('INSERT INTO notices (title, body, date) VALUES (?, ?, ?)')
  .run('Welcome', 'Welcome to the new staff portal.', end);

console.log(`Demo data added. Sign in with any of these (password ${DEMO_PASSWORD}):`);
staff.forEach((s) => console.log(`  ${s[2]}  (${s[3]})`));
