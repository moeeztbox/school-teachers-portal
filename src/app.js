const express = require('express');
const path = require('node:path');
const crypto = require('node:crypto');
const { getSettings } = require('./db');
const auth = require('./auth');
const lib = require('./lib');
const { fail } = lib;

const ROLES = ['admin', 'hr', 'accounts', 'teacher'];
const MAX_FAILS = 5;
const LOCK_MS = 10 * 60 * 1000;

const publicUser = ({ password_hash, ...u }) => u;
const text = (value, label, max = 200) => {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!v) fail(`${label} is required.`);
  if (v.length > max) fail(`${label} is too long.`);
  return v;
};
const optional = (value, max = 200) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const money = (value, label) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 1e9) fail(`${label} must be a whole number, 0 or more.`);
  return n;
};
const tempPassword = () => crypto.randomBytes(9).toString('base64url');
// The admin may type a password; left empty, one is generated.
const chosenPassword = (value) => {
  if (!value) return tempPassword();
  if (typeof value !== 'string' || value.length < 8 || value.length > 100) fail('Password needs at least 8 characters.');
  return value;
};

function createApp(db, { sessionSecret } = {}) {
  const app = express();
  const attempts = new Map();

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' https:; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Other websites cannot send JSON here without permission, which blocks forged requests.
    if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'Send JSON.' });
    next();
  });
  api.use(express.json({ limit: '2mb' }));

  const get = (sql, ...p) => db.prepare(sql).get(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const findUser = (id) => get('SELECT * FROM users WHERE id = ?', Number(id)) || fail('Staff member not found.', 404);
  const allow = (...roles) => (req, res, next) =>
    roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'You are not allowed to do this.' });
  const monthOf = (req) => {
    const month = req.query.month || lib.today().slice(0, 7);
    return lib.isMonth(month) ? month : fail('Month must look like 2026-03.');
  };
  // The teachers in the wing(s) this person coordinates. Empty for everyone else.
  const team = (userId) => all(
    `SELECT u.id, u.name, u.employee_code, w.name AS wing, w.classes FROM wings w JOIN users u ON u.wing_id = w.id
     WHERE w.coordinator_id = ? AND u.active = 1 AND u.role = 'teacher' AND u.id <> ? ORDER BY u.name`,
    userId, userId,
  );
  const inTeam = (req, userId) => team(req.user.id).some((m) => m.id === Number(userId));
  // Own records by default; the listed roles may ask for someone else's with ?user=ID,
  // and so may a coordinator for a teacher in their wing (except for salary).
  const target = (req, ...roles) => {
    if (!req.query.user || Number(req.query.user) === req.user.id) return req.user;
    const wingAccess = roles.includes('hr') && inTeam(req, req.query.user);
    if (!roles.includes(req.user.role) && !wingAccess) fail('You are not allowed to see this.', 403);
    return findUser(req.query.user);
  };

  // ---------- login ----------
  api.post('/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const key = `${req.ip}|${email}`;
    const entry = attempts.get(key);
    if (entry && entry.count >= MAX_FAILS && Date.now() - entry.last < LOCK_MS) {
      fail('Too many wrong attempts. Try again in 10 minutes.', 429);
    }
    const user = get('SELECT * FROM users WHERE email = ? AND active = 1', email);
    if (!user || !auth.verifyPassword(password, user.password_hash)) {
      attempts.set(key, { count: (entry && Date.now() - entry.last < LOCK_MS ? entry.count : 0) + 1, last: Date.now() });
      fail('Wrong email or password.', 401);
    }
    attempts.delete(key);
    const token = sessionSecret ? auth.signSession(user.email, sessionSecret) : auth.createSession(db, user.id);
    res.cookie('session', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      maxAge: auth.SESSION_MS,
    });
    res.json({ token, user: publicUser(user) });
  });

  api.use((req, res, next) => {
    req.token = auth.readToken(req);
    req.user = sessionSecret ? auth.userForSigned(db, req.token, sessionSecret) : auth.userForToken(db, req.token);
    if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
    next();
  });

  api.post('/logout', (req, res) => {
    run('DELETE FROM sessions WHERE token_hash = ?', auth.sha256(req.token));
    res.clearCookie('session').json({ ok: true });
  });
  // Notices for everyone, plus the ones sent only to this person.
  const inbox = (userId) => all(
    `SELECT n.*, r.notice_id IS NOT NULL AS seen FROM notices n
     LEFT JOIN notice_reads r ON r.notice_id = n.id AND r.user_id = ?
     WHERE n.user_id IS NULL OR n.user_id = ? ORDER BY n.id DESC LIMIT 100`,
    userId, userId,
  );
  api.get('/me', (req, res) => res.json({
    user: publicUser(req.user), settings: getSettings(db), unread: inbox(req.user.id).filter((n) => !n.seen).length,
    team: team(req.user.id),
  }));
  api.post('/password', (req, res) => {
    const { current, next: password, confirm } = req.body;
    if (confirm !== undefined && confirm !== password) fail('The two new passwords do not match.');
    if (!auth.verifyPassword(String(current || ''), req.user.password_hash)) fail('Current password is wrong.');
    if (typeof password !== 'string' || password.length < 8) fail('New password needs at least 8 characters.');
    if (password === current) fail('New password must be different.');
    run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', auth.hashPassword(password), req.user.id);
    run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', req.user.id, auth.sha256(req.token));
    res.json({ ok: true });
  });

  // Nothing else works until a temporary password has been replaced.
  api.use((req, res, next) =>
    req.user.must_change_password ? res.status(403).json({ error: 'Change your password first.' }) : next(),
  );

  // ---------- staff ----------
  // HR manages teachers only; the admin manages everyone.
  const canManage = (actor, role) => actor.role === 'admin' || (actor.role === 'hr' && role === 'teacher');
  const userFields = (body) => {
    const u = {
      employee_code: text(body.employee_code, 'Employee code', 30),
      name: text(body.name, 'Name', 100),
      email: text(body.email, 'Email', 150).toLowerCase(),
      role: ROLES.includes(body.role) ? body.role : fail('Choose a role.'),
      designation: optional(body.designation, 100),
      phone: optional(body.phone, 30),
      joining_date: lib.isDate(body.joining_date) ? body.joining_date : fail('Joining date is required.'),
    };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u.email)) fail('Email is not valid.');
    return u;
  };
  const unique = (fn, message = 'That email or employee code is already used.') => {
    try {
      return fn();
    } catch (e) {
      if (/UNIQUE/.test(e.message)) fail(message);
      throw e;
    }
  };

  api.get('/users', allow('admin', 'hr', 'accounts'), (req, res) =>
    res.json(all('SELECT * FROM users ORDER BY active DESC, name').map(publicUser)),
  );
  api.post('/users', allow('admin', 'hr'), (req, res) => {
    const u = userFields(req.body);
    if (!canManage(req.user, u.role)) fail('HR can only add teachers.', 403);
    const password = chosenPassword(req.body.password);
    unique(() =>
      run(
        `INSERT INTO users (employee_code, name, email, role, designation, phone, joining_date, password_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ...Object.values(u), auth.hashPassword(password),
      ),
    );
    res.status(201).json({ temporaryPassword: password });
  });
  const managed = (req) => {
    const user = findUser(req.params.id);
    if (!canManage(req.user, user.role)) fail('You cannot change this account.', 403);
    return user;
  };
  api.put('/users/:id', allow('admin', 'hr'), (req, res) => {
    const user = managed(req);
    const u = userFields(req.body);
    if (!canManage(req.user, u.role)) fail('HR cannot give this role.', 403);
    if (user.id === req.user.id && u.role !== user.role) fail('You cannot change your own role.');
    unique(() =>
      run(
        `UPDATE users SET employee_code = ?, name = ?, email = ?, role = ?, designation = ?, phone = ?, joining_date = ?
         WHERE id = ?`,
        ...Object.values(u), user.id,
      ),
    );
    res.json({ ok: true });
  });
  // "Remove" means deactivate, so that old attendance and salary records stay.
  api.post('/users/:id/active', allow('admin', 'hr'), (req, res) => {
    const user = managed(req);
    if (user.id === req.user.id) fail('You cannot deactivate yourself.');
    run('UPDATE users SET active = ? WHERE id = ?', req.body.active ? 1 : 0, user.id);
    run('DELETE FROM sessions WHERE user_id = ?', user.id);
    res.json({ ok: true });
  });
  api.post('/users/:id/reset-password', allow('admin', 'hr'), (req, res) => {
    const user = managed(req);
    if (user.id === req.user.id) fail('Use "Change password" for your own account.');
    const password = chosenPassword(req.body.password);
    run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', auth.hashPassword(password), user.id);
    run('DELETE FROM sessions WHERE user_id = ?', user.id);
    res.json({ temporaryPassword: password });
  });

  // ---------- profile photo (a link to an image) ----------
  api.post('/photo', allow('admin'), (req, res) => {
    const url = typeof req.body.photo_url === 'string' ? req.body.photo_url.trim() : '';
    if (url && (!/^https:\/\/\S+$/.test(url) || url.length > 500)) fail('Paste an image link that starts with https://');
    run('UPDATE users SET photo_url = ? WHERE id = ?', url, req.user.id);
    res.json({ ok: true });
  });

  // ---------- organization: positions and wings ----------
  const POSITIONS = ['', 'principal', 'vice_principal', 'coordinator', 'teacher'];
  api.get('/organization', allow('admin', 'hr'), (req, res) => res.json({
    people: all(`SELECT id, name, designation, wing_id,
      CASE WHEN position = '' AND role = 'teacher' THEN 'teacher' ELSE position END AS position
      FROM users WHERE active = 1 ORDER BY name`),
    wings: all('SELECT * FROM wings ORDER BY name'),
  }));
  api.post('/users/:id/position', allow('admin'), (req, res) => {
    const user = findUser(req.params.id);
    const position = POSITIONS.includes(req.body.position) ? req.body.position : fail('Choose a position.');
    if (position === 'principal' && get("SELECT 1 FROM users WHERE position = 'principal' AND active = 1 AND id <> ?", user.id)) {
      fail('There is already a principal. Change that person first.');
    }
    run('UPDATE users SET position = ? WHERE id = ?', position, user.id);
    if (position !== 'coordinator') run('UPDATE wings SET coordinator_id = NULL WHERE coordinator_id = ?', user.id);
    if (position !== 'teacher') run('UPDATE users SET wing_id = NULL WHERE id = ?', user.id);
    res.json({ ok: true });
  });
  const isTeacher = "(position = 'teacher' OR (position = '' AND role = 'teacher'))";
  api.post('/wings', allow('admin'), (req, res) => {
    const name = text(req.body.name, 'Wing name', 60);
    const classes = text(req.body.classes, 'Classes', 100);
    const coordinator = req.body.coordinator_id ? findUser(req.body.coordinator_id) : null;
    if (coordinator && (coordinator.position !== 'coordinator' || !coordinator.active)) fail('Choose a coordinator.');
    const teachers = (Array.isArray(req.body.teacher_ids) ? req.body.teacher_ids : []).map((id) => findUser(id).id);
    let id = Number(req.body.id) || null;
    unique(() => {
      if (id) run('UPDATE wings SET name = ?, classes = ?, coordinator_id = ? WHERE id = ?', name, classes, coordinator?.id ?? null, id);
      else id = Number(run('INSERT INTO wings (name, classes, coordinator_id) VALUES (?, ?, ?)', name, classes, coordinator?.id ?? null).lastInsertRowid);
    }, 'A wing with this name already exists.');
    run('UPDATE users SET wing_id = NULL WHERE wing_id = ?', id);
    for (const teacher of teachers) run(`UPDATE users SET wing_id = ? WHERE id = ? AND ${isTeacher}`, id, teacher);
    res.json({ ok: true });
  });
  api.post('/wings/:id/delete', allow('admin'), (req, res) => {
    const id = Number(req.params.id);
    run('UPDATE users SET wing_id = NULL WHERE wing_id = ?', id);
    run('DELETE FROM wings WHERE id = ?', id);
    res.json({ ok: true });
  });

  // ---------- attendance ----------
  api.get('/attendance', (req, res) =>
    res.json(lib.attendanceFor(db, target(req, 'admin', 'hr', 'accounts'), monthOf(req))),
  );
  api.post('/attendance/import', allow('admin', 'hr'), (req, res) =>
    res.json(lib.importPunches(db, text(req.body.csv, 'File', 2_000_000))),
  );
  api.post('/attendance/punch', allow('admin', 'hr'), (req, res) => {
    const user = findUser(req.body.user_id);
    const { date, time } = req.body;
    if (!lib.isDate(date) || !lib.isTime(time)) fail('Give a valid date and time.');
    if (date > lib.today()) fail('The date is in the future.');
    if (user.id === req.user.id && req.user.role !== 'admin') fail('Ask the admin to correct your own attendance.', 403);
    run("INSERT OR IGNORE INTO punches (user_id, date, time, source) VALUES (?, ?, ?, 'manual')", user.id, date, time);
    res.json({ ok: true });
  });

  // ---------- leaves ----------
  const balances = (userId, year) =>
    all(
      `SELECT t.id, t.name, t.days_per_year AS total, t.paid, t.max_per_request, t.notice_days,
         COALESCE(SUM(CASE WHEN l.status = 'approved' THEN l.days END), 0) AS used,
         COALESCE(SUM(CASE WHEN l.status = 'pending' THEN l.days END), 0) AS pending
       FROM leave_types t
       LEFT JOIN leaves l ON l.type_id = t.id AND l.user_id = ? AND l.from_date LIKE ?
       GROUP BY t.id ORDER BY t.id`,
      userId, `${year}-%`,
    ).map((b) => ({ ...b, left: b.total - b.used }));
  const leaveList = `SELECT l.*, t.name AS type, u.name AS staff FROM leaves l
    JOIN leave_types t ON t.id = l.type_id JOIN users u ON u.id = l.user_id`;

  api.get('/leaves', (req, res) => {
    const user = target(req, 'admin', 'hr');
    res.json({
      balances: balances(user.id, lib.today().slice(0, 4)),
      leaves: all(`${leaveList} WHERE l.user_id = ? ORDER BY l.from_date DESC`, user.id),
    });
  });
  const decidesAll = (req) => ['admin', 'hr'].includes(req.user.role);
  api.get('/leaves/all', (req, res) => {
    const ids = decidesAll(req) ? null : team(req.user.id).map((m) => m.id);
    if (ids && !ids.length) fail('You are not allowed to do this.', 403);
    const where = ids ? `WHERE l.user_id IN (${ids.map(() => '?')})` : '';
    res.json(all(`${leaveList} ${where} ORDER BY l.status = 'pending' DESC, l.from_date DESC LIMIT 200`, ...(ids || [])));
  });
  api.post('/leaves', (req, res) => {
    const { from_date: from, to_date: to } = req.body;
    if (!lib.isDate(from) || !lib.isDate(to) || to < from) fail('Choose valid dates.');
    if (from.slice(0, 4) !== to.slice(0, 4)) fail('Apply separately for each year.');
    const type = balances(req.user.id, from.slice(0, 4)).find((b) => b.id === Number(req.body.type_id));
    if (!type) fail('Choose a leave type.');
    const cal = lib.calendar(db);
    const days = lib.datesBetween(from, to).filter(cal.isWorkingDay).length;
    if (!days) fail('These dates are all holidays.');
    if (get(
      "SELECT 1 FROM leaves WHERE user_id = ? AND status IN ('pending','approved') AND from_date <= ? AND to_date >= ?",
      req.user.id, to, from,
    )) fail('You already have a leave request for these dates.');
    if (days > type.left - type.pending) fail(`Not enough ${type.name} leave left.`);
    if (type.max_per_request && days > type.max_per_request) {
      fail(`${type.name} leave: at most ${type.max_per_request} day(s) in one request.`);
    }
    if (type.notice_days) {
      const earliest = new Date(Date.parse(lib.today()) + type.notice_days * 864e5).toISOString().slice(0, 10);
      if (from < earliest) fail(`${type.name} leave must be applied ${type.notice_days} day(s) early.`);
    }
    run(
      'INSERT INTO leaves (user_id, type_id, from_date, to_date, days, reason) VALUES (?, ?, ?, ?, ?, ?)',
      req.user.id, type.id, from, to, days, optional(req.body.reason, 500),
    );
    const wing = get('SELECT coordinator_id FROM wings WHERE id = ?', req.user.wing_id);
    if (wing?.coordinator_id) {
      run('INSERT INTO notices (title, body, date, user_id) VALUES (?, ?, ?, ?)', 'Leave request',
        `${req.user.name} asked for ${type.name} leave from ${from} to ${to}.`, lib.today(), wing.coordinator_id);
    }
    res.status(201).json({ ok: true });
  });
  api.post('/leaves/:id/cancel', (req, res) => {
    const done = run(
      "UPDATE leaves SET status = 'cancelled' WHERE id = ? AND user_id = ? AND status = 'pending'",
      Number(req.params.id), req.user.id,
    );
    if (!done.changes) fail('Only your own pending request can be cancelled.');
    res.json({ ok: true });
  });
  api.post('/leaves/:id/decide', (req, res) => {
    if (!decidesAll(req) && !team(req.user.id).length) fail('You are not allowed to do this.', 403);
    const status = ['approved', 'rejected'].includes(req.body.status) ? req.body.status : fail('Approve or reject.');
    const leave = get('SELECT * FROM leaves WHERE id = ?', Number(req.params.id)) || fail('Request not found.', 404);
    if (!decidesAll(req) && !inTeam(req, leave.user_id)) fail('This teacher is not in your wing.', 403);
    if (leave.status !== 'pending') fail('This request was already decided.');
    if (leave.user_id === req.user.id && req.user.role !== 'admin') fail('You cannot decide your own leave.', 403);
    run('UPDATE leaves SET status = ?, decided_by = ? WHERE id = ?', status, req.user.id, leave.id);
    run('INSERT INTO notices (title, body, date, user_id) VALUES (?, ?, ?, ?)', `Leave ${status}`,
      `Your leave from ${leave.from_date} to ${leave.to_date} was ${status}.`, lib.today(), leave.user_id);
    res.json({ ok: true });
  });

  // ---------- timetable ----------
  api.get('/timetable', (req, res) => {
    const user = target(req, 'admin', 'hr');
    res.json(all('SELECT * FROM timetable WHERE user_id = ? ORDER BY day, period', user.id));
  });
  api.post('/timetable', allow('admin', 'hr'), (req, res) => {
    const user = findUser(req.body.user_id);
    const day = Number(req.body.day);
    const period = Number(req.body.period);
    if (!Number.isInteger(day) || day < 0 || day > 6) fail('Choose a day.');
    if (!Number.isInteger(period) || period < 1 || period > 12) fail('Period must be 1 to 12.');
    const subject = text(req.body.subject, 'Subject', 60);
    const className = text(req.body.class_name, 'Class', 30);
    try {
      run(
        'INSERT INTO timetable (user_id, day, period, subject, class_name, room) VALUES (?, ?, ?, ?, ?, ?)',
        user.id, day, period, subject, className, optional(req.body.room, 30),
      );
    } catch (e) {
      if (/UNIQUE/.test(e.message)) fail('Clash: this teacher or class is already busy in that period.');
      throw e;
    }
    res.status(201).json({ ok: true });
  });
  api.post('/timetable/:id/delete', allow('admin', 'hr'), (req, res) => {
    run('DELETE FROM timetable WHERE id = ?', Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------- salary (admin and accounts only, apart from your own payslips) ----------
  api.get('/payslips', (req, res) => {
    const user = target(req, 'admin', 'accounts');
    res.json({
      structure: get('SELECT basic, allowances, deductions FROM salaries WHERE user_id = ?', user.id) || null,
      payslips: all('SELECT * FROM payslips WHERE user_id = ? ORDER BY month DESC', user.id),
    });
  });
  api.post('/salary', allow('admin', 'accounts'), (req, res) => {
    const user = findUser(req.body.user_id);
    run(
      `INSERT INTO salaries VALUES (?, ?, ?, ?) ON CONFLICT (user_id)
       DO UPDATE SET basic = excluded.basic, allowances = excluded.allowances, deductions = excluded.deductions`,
      user.id, money(req.body.basic, 'Basic'), money(req.body.allowances, 'Allowances'), money(req.body.deductions, 'Deductions'),
    );
    res.json({ ok: true });
  });
  // Unpaid leave costs basic / 30 per day. Absent days are shown but not deducted automatically.
  api.post('/payslips/generate', allow('admin', 'accounts'), (req, res) => {
    const { month } = req.body;
    if (!lib.isMonth(month)) fail('Choose a month.');
    if (month > lib.today().slice(0, 7)) fail('That month has not started yet.');
    const cal = lib.calendar(db);
    const inMonth = new Set(lib.monthDates(month));
    const staff = all('SELECT u.*, s.basic, s.allowances, s.deductions FROM users u JOIN salaries s ON s.user_id = u.id WHERE u.active = 1');
    let generated = 0;
    for (const u of staff) {
      if (u.joining_date.slice(0, 7) > month) continue;
      const unpaid = all(
        `SELECT l.from_date, l.to_date FROM leaves l JOIN leave_types t ON t.id = l.type_id
         WHERE l.user_id = ? AND l.status = 'approved' AND t.paid = 0`, u.id,
      ).flatMap((l) => lib.datesBetween(l.from_date, l.to_date))
        .filter((d) => inMonth.has(d) && cal.isWorkingDay(d)).length;
      const leaveDeduction = Math.round((u.basic / 30) * unpaid);
      const net = Math.max(0, u.basic + u.allowances - u.deductions - leaveDeduction);
      run(
        `INSERT OR REPLACE INTO payslips
         (user_id, month, basic, allowances, deductions, unpaid_days, absent_days, leave_deduction, net)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        u.id, month, u.basic, u.allowances, u.deductions, unpaid,
        lib.attendanceFor(db, u, month).summary.absent, leaveDeduction, net,
      );
      generated++;
    }
    res.json({ generated });
  });

  // ---------- notices, holidays, settings ----------
  api.get('/notices', (req, res) =>
    res.json({
      notices: all('SELECT * FROM notices WHERE user_id IS NULL ORDER BY id DESC LIMIT 50'),
      holidays: all('SELECT * FROM holidays WHERE date >= ? ORDER BY date', `${lib.today().slice(0, 4)}-01-01`),
    }),
  );
  api.get('/notifications', (req, res) => res.json(inbox(req.user.id)));
  api.post('/notifications/read', (req, res) => {
    for (const n of inbox(req.user.id).filter((x) => !x.seen)) {
      run('INSERT OR IGNORE INTO notice_reads VALUES (?, ?)', req.user.id, n.id);
    }
    res.json({ ok: true });
  });
  api.post('/notices', allow('admin', 'hr'), (req, res) => {
    const to = req.body.user_id ? findUser(req.body.user_id).id : null;
    run('INSERT INTO notices (title, body, date, user_id) VALUES (?, ?, ?, ?)',
      text(req.body.title, 'Title', 150), text(req.body.body, 'Message', 2000), lib.today(), to);
    res.status(201).json({ ok: true });
  });
  api.post('/notices/:id/delete', allow('admin', 'hr'), (req, res) => {
    run('DELETE FROM notice_reads WHERE notice_id = ?', Number(req.params.id));
    run('DELETE FROM notices WHERE id = ?', Number(req.params.id));
    res.json({ ok: true });
  });
  api.post('/holidays', allow('admin', 'hr'), (req, res) => {
    if (!lib.isDate(req.body.date)) fail('Choose a date.');
    run('INSERT OR REPLACE INTO holidays VALUES (?, ?)', req.body.date, text(req.body.name, 'Name', 100));
    res.status(201).json({ ok: true });
  });
  api.post('/holidays/:date/delete', allow('admin', 'hr'), (req, res) => {
    run('DELETE FROM holidays WHERE date = ?', req.params.date);
    res.json({ ok: true });
  });

  // ---------- leave policy ----------
  api.get('/leave-types', (req, res) => res.json(all('SELECT * FROM leave_types ORDER BY id')));
  api.post('/leave-types', allow('admin'), (req, res) => {
    const count = (value, label) => {
      const n = Number(value || 0);
      if (!Number.isInteger(n) || n < 0 || n > 365) fail(`${label} must be 0 to 365.`);
      return n;
    };
    const values = [
      text(req.body.name, 'Name', 40), count(req.body.days_per_year, 'Days per year'), req.body.paid ? 1 : 0,
      count(req.body.max_per_request, 'Days in one request'), count(req.body.notice_days, 'Days of notice'),
    ];
    unique(() => (req.body.id
      ? run('UPDATE leave_types SET name = ?, days_per_year = ?, paid = ?, max_per_request = ?, notice_days = ? WHERE id = ?', ...values, Number(req.body.id))
      : run('INSERT INTO leave_types (name, days_per_year, paid, max_per_request, notice_days) VALUES (?, ?, ?, ?, ?)', ...values)),
    'A leave type with this name already exists.');
    res.json({ ok: true });
  });
  api.post('/leave-types/:id/delete', allow('admin'), (req, res) => {
    const id = Number(req.params.id);
    if (get('SELECT 1 FROM leaves WHERE type_id = ?', id)) fail('This type has leave requests, so it cannot be deleted. Set its days to 0 instead.');
    run('DELETE FROM leave_types WHERE id = ?', id);
    res.json({ ok: true });
  });

  api.post('/settings', allow('admin'), (req, res) => {
    const { school_name, start_time, end_time, grace_minutes, weekly_off } = req.body;
    if (!lib.isTime(start_time) || !lib.isTime(end_time)) fail('Times must look like 08:00.');
    if (!/^([0-5]?\d)$/.test(String(grace_minutes))) fail('Grace minutes must be 0 to 59.');
    if (!/^([0-6](,[0-6])*)?$/.test(String(weekly_off))) fail('Weekly off: numbers 0 (Sunday) to 6, separated by commas.');
    const values = { school_name: text(school_name, 'School name', 100), start_time, end_time, grace_minutes, weekly_off };
    for (const [k, v] of Object.entries(values)) run('UPDATE settings SET value = ? WHERE key = ?', String(v), k);
    res.json({ ok: true });
  });

  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong.' : err.message });
  });
  return app;
}

module.exports = { createApp };
