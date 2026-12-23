const { getSettings } = require('./db');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (message, status = 400) => {
  throw new HttpError(status, message);
};

const pad = (n) => String(n).padStart(2, '0');
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}
const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function datesBetween(from, to) {
  const out = [];
  for (let d = new Date(`${from}T00:00:00Z`); ; d.setUTCDate(d.getUTCDate() + 1)) {
    const s = d.toISOString().slice(0, 10);
    if (s > to) return out;
    out.push(s);
  }
}

function monthDates(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return datesBetween(`${month}-01`, `${month}-${pad(last)}`);
}

function calendar(db) {
  const off = new Set(getSettings(db).weekly_off.split(',').filter(Boolean).map(Number));
  const holidays = new Map(db.prepare('SELECT date, name FROM holidays').all().map((h) => [h.date, h.name]));
  return { off, holidays, isWorkingDay: (d) => !off.has(weekday(d)) && !holidays.has(d) };
}

// One row per day of the month for one staff member.
function attendanceFor(db, user, month) {
  const settings = getSettings(db);
  const cal = calendar(db);
  const lateAfter = minutes(settings.start_time) + Number(settings.grace_minutes);
  const punches = db
    .prepare('SELECT date, time FROM punches WHERE user_id = ? AND date LIKE ? ORDER BY date, time')
    .all(user.id, `${month}-%`);
  const leaves = db
    .prepare(
      `SELECT l.from_date, l.to_date, t.name, t.paid FROM leaves l JOIN leave_types t ON t.id = l.type_id
       WHERE l.user_id = ? AND l.status = 'approved'`,
    )
    .all(user.id);

  const days = monthDates(month).map((date) => {
    const times = punches.filter((p) => p.date === date).map((p) => p.time);
    const leave = leaves.find((l) => date >= l.from_date && date <= l.to_date);
    const row = { date, in: times[0] || null, out: times.length > 1 ? times.at(-1) : null, status: '', note: '' };
    if (times.length) row.status = minutes(row.in) > lateAfter ? 'late' : 'present';
    else if (date < user.joining_date) row.status = '';
    else if (!cal.isWorkingDay(date)) {
      row.status = 'holiday';
      row.note = cal.holidays.get(date) || 'Weekly off';
    } else if (leave) {
      row.status = 'leave';
      row.note = leave.name;
    } else if (date < today()) row.status = 'absent';
    return row;
  });

  const count = (status) => days.filter((d) => d.status === status).length;
  return {
    days,
    summary: { present: count('present') + count('late'), late: count('late'), absent: count('absent'), leave: count('leave') },
  };
}

function parseCsv(text) {
  return String(text)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => line.split(/[,;\t]/).map((c) => c.trim().replace(/^"(.*)"$/, '$1')));
}

// Accepts 2026-03-05 or 05/03/2026 (day first), optionally followed by a time.
function parseStamp(value) {
  const m = /^(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[/-](\d{1,2})[/-](\d{4}))(?:[ T]+(.+))?$/.exec(value);
  if (!m) return null;
  const date = m[1] ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : `${m[6]}-${pad(m[5])}-${pad(m[4])}`;
  return isDate(date) ? { date, time: m[7] ? parseTime(m[7]) : null } : null;
}

function parseTime(value) {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/.exec(value.trim());
  if (!m) return null;
  let hour = Number(m[1]);
  if (m[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  }
  const time = `${pad(hour)}:${m[2]}`;
  return isTime(time) ? time : null;
}

const HEADERS = {
  code: ['employeecode', 'userid', 'acno', 'enrollnumber', 'enrollno', 'empcode'],
  stamp: ['datetime', 'punchtime'],
  date: ['date'],
  time: ['time'],
};

function importPunches(db, text) {
  const rows = parseCsv(text);
  if (rows.length < 2) fail('The file needs a header row and at least one record.');
  const header = rows[0].map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
  const col = (key) => header.findIndex((h) => HEADERS[key].includes(h));
  const [code, date, time] = [col('code'), col('date'), col('time')];
  let stamp = col('stamp');
  // Some devices export a single "Time" column that holds both date and time.
  const combined = stamp >= 0 ? stamp : date < 0 ? time : -1;
  if (code < 0 || (combined < 0 && (date < 0 || time < 0))) {
    fail('Columns needed: employee_code and datetime (or employee_code, date and time).');
  }

  const users = new Map(db.prepare('SELECT id, employee_code FROM users').all().map((u) => [u.employee_code, u.id]));
  const insert = db.prepare("INSERT OR IGNORE INTO punches (user_id, date, time, source) VALUES (?, ?, ?, 'import')");
  const result = { added: 0, duplicates: 0, errors: [] };
  rows.slice(1).forEach((row, i) => {
    const userId = users.get(row[code]);
    const parsed = parseStamp(combined >= 0 ? row[combined] || '' : `${row[date]} ${row[time]}`);
    if (!userId) result.errors.push(`Line ${i + 2}: unknown employee code "${row[code] || ''}"`);
    else if (!parsed?.time) result.errors.push(`Line ${i + 2}: date or time not understood`);
    else if (insert.run(userId, parsed.date, parsed.time).changes) result.added++;
    else result.duplicates++;
  });
  return result;
}

module.exports = {
  HttpError, fail, today, isDate, isMonth, isTime, weekday, datesBetween, monthDates,
  calendar, attendanceFor, importPunches, parseStamp,
};
