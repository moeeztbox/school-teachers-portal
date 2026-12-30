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
  ['100', 'Demo Owner', 'admin@demo.school', 'admin', 'Owner'],
  ['103', 'Demo Teacher', 'teacher1@demo.school', 'teacher', 'Math Teacher'],
  ['101', 'Demo Coordinator', 'coordinator@demo.school', 'teacher', 'Wing 1 Coordinator'],
];
const ids = staff.map((s) => Number(addUser.run(...s, hash).lastInsertRowid));

const [ownerId, teacherId, coordinatorId] = ids;
const end = lib.today();
const year = Number(end.slice(0, 4));
const shift = (days) => new Date(Date.parse(end) + days * 864e5).toISOString().slice(0, 10);
db.exec('BEGIN');

// Holidays go in first, so attendance and leave days skip them.
const holiday = db.prepare('INSERT INTO holidays VALUES (?, ?)');
[year, year + 1].forEach((y) => [
  ['02-05', 'Kashmir Day'], ['03-23', 'Pakistan Day'], ['05-01', 'Labour Day'],
  ['08-14', 'Independence Day'], ['11-09', 'Iqbal Day'], ['12-25', 'Quaid-e-Azam Day'],
].forEach(([day, name]) => holiday.run(`${y}-${day}`, name)));
const cal = lib.calendar(db);

// The first working day on or after a date, staying in the same year.
const workingDay = (date) => {
  let d = date;
  while (!cal.isWorkingDay(d)) d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
  return d;
};
const leave = db.prepare(
  `INSERT INTO leaves (user_id, type_id, from_date, to_date, days, reason, status, decided_by)
   VALUES (?, (SELECT id FROM leave_types WHERE name = ?), ?, ?, 1, ?, ?, ?)`,
);
const onLeave = new Set();
[
  [teacherId, 'Sick', -48, 'Fever', 'approved'],
  [teacherId, 'Casual', -20, 'Family function', 'approved'],
  [teacherId, 'Casual', -9, 'Personal work', 'rejected'],
  [teacherId, 'Annual', 6, 'Visit to village', 'pending'],
  [ownerId, 'Casual', -34, 'Personal work', 'approved'],
].forEach(([id, type, offset, reason, status]) => {
  const date = workingDay(shift(offset));
  leave.run(id, type, date, date, reason, status, status === 'pending' ? null : ownerId);
  if (status === 'approved') onLeave.add(`${id} ${date}`);
});

// Attendance from the start of the month six months ago until today.
const [y, m] = end.split('-').map(Number);
const monthsAgo = (n) => new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
// Repeatable "random" numbers, so times look natural but are the same on every run.
let state = 20260101;
const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
const between = (low, high) => low + Math.floor(random() * (high - low + 1));
const clock = (hour, minute) => `${String(hour + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

const punch = db.prepare("INSERT OR IGNORE INTO punches VALUES (?, ?, ?, 'demo')");
lib.datesBetween(`${monthsAgo(6)}-01`, end).filter(cal.isWorkingDay).forEach((date) => {
  ids.forEach((id) => {
    if (onLeave.has(`${id} ${date}`) || (date < end && random() < 0.04)) return; // leave, or an absent day
    const late = random() < 0.11;
    punch.run(id, date, late ? clock(8, between(11, 34)) : clock(7, between(36, 68)));
    if (date < end) punch.run(id, date, clock(14, between(0, 22)));
  });
});

// Salaries, and payslips for the last six complete months. Extra duty and deductions vary.
const salary = db.prepare('INSERT INTO salaries VALUES (?, ?, ?, ?)');
const payslip = db.prepare(
  `INSERT INTO payslips (user_id, month, basic, allowances, deductions, unpaid_days, absent_days, leave_deduction, net)
   VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?)`,
);
const extra = [0, 1500, 0, 4000, 800, 2500]; // oldest month first
const cut = [0, 0, 1200, 0, 2000, 0];
[[ownerId, 90000, 15000, 3000], [teacherId, 45000, 5000, 1000], [coordinatorId, 60000, 8000, 1500]].forEach(([id, basic, allowances, deductions]) => {
  salary.run(id, basic, allowances, deductions);
  [6, 5, 4, 3, 2, 1].map(monthsAgo).forEach((month, i) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    const absent = lib.attendanceFor(db, user, month).summary.absent;
    const paid = allowances + extra[i];
    const taken = deductions + cut[i];
    payslip.run(id, month, basic, paid, taken, absent, basic + paid - taken);
  });
});

// The teacher's week: Monday to Saturday.
const lesson = db.prepare('INSERT INTO timetable (user_id, day, period, subject, class_name, room) VALUES (?, ?, ?, ?, ?, ?)');
const week = [
  [1, 'Math', 'Class 8', 'R1'], [2, 'Math', 'Class 9', 'R2'], [3, 'General Science', 'Class 7', 'Lab'],
  [5, 'Math', 'Class 10', 'R4'], [6, 'Computer', 'Class 8', 'Computer Lab'],
];
for (let day = 1; day <= 6; day++) {
  week.filter((_, i) => (i + day) % 5 !== 0).forEach((l) => lesson.run(teacherId, day, ...l));
}

const notice = db.prepare('INSERT INTO notices (title, body, date) VALUES (?, ?, ?)');
[
  ['Welcome', 'Welcome to the new Teacher Portal.', -30],
  ['Staff meeting', 'Staff meeting on Saturday at 1:00 PM in the staff room.', -12],
  ['Exam papers', 'Please submit mid-term question papers to the office this week.', -7],
  ['Winter timings', 'School starts at 8:00 AM. Please be on time for assembly.', -3],
  ['Parent teacher meeting', 'Keep student results ready for the parent teacher meeting.', -1],
].forEach(([title, body, offset]) => notice.run(title, body, shift(offset)));
db.prepare('INSERT INTO notices (title, body, date, user_id) VALUES (?, ?, ?, ?)')
  .run('Class register', 'Please bring your Class 8 attendance register to the office.', shift(-2), teacherId);
const wing = db.prepare("INSERT INTO wings (name, classes) VALUES ('Wing 1', 'Class 1 to 5')").run().lastInsertRowid;
db.prepare("UPDATE users SET position = 'teacher', wing_id = ? WHERE id = ?").run(wing, teacherId);
db.prepare("UPDATE users SET position = 'coordinator' WHERE id = ?").run(coordinatorId);
db.prepare('UPDATE wings SET coordinator_id = ? WHERE id = ?').run(coordinatorId, wing);
db.exec('COMMIT');

console.log(`Demo data added. Sign in with any of these (password ${DEMO_PASSWORD}):`);
staff.forEach((s) => console.log(`  ${s[2]}  (${s[3]})`));
