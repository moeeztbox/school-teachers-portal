const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth');
const { parseStamp } = require('../src/lib');

async function setup(t) {
  const db = openDb(':memory:');
  const add = db.prepare(
    `INSERT INTO users (employee_code, name, email, role, joining_date, password_hash, must_change_password)
     VALUES (?, ?, ?, ?, '2025-01-01', ?, 0)`,
  );
  const hash = hashPassword('Password1!');
  for (const [code, role] of [['1', 'admin'], ['2', 'hr'], ['3', 'accounts'], ['4', 'teacher'], ['5', 'teacher']]) {
    add.run(code, `User ${code}`, `u${code}@s.test`, role, hash);
  }
  const server = createApp(db).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const call = async (token, path, body, method) => {
    const res = await fetch(base + path, {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };
  const login = async (email, password = 'Password1!') => (await call(null, '/login', { email, password })).data.token;
  return { db, call, login };
}

test('login is required and locks after repeated wrong passwords', async (t) => {
  const { call } = await setup(t);
  assert.equal((await call(null, '/me')).status, 401);
  for (let i = 0; i < 5; i++) {
    assert.equal((await call(null, '/login', { email: 'u4@s.test', password: 'wrong' })).status, 401);
  }
  assert.equal((await call(null, '/login', { email: 'u4@s.test', password: 'Password1!' })).status, 429);
});

test('new staff must change the temporary password; removal ends access', async (t) => {
  const { call, login } = await setup(t);
  const hr = await login('u2@s.test');
  const person = { employee_code: '9', name: 'New', email: 'new@s.test', role: 'teacher', joining_date: '2026-01-01' };
  const { temporaryPassword } = (await call(hr, '/users', person)).data;
  const token = await login('new@s.test', temporaryPassword);
  assert.equal((await call(token, '/leaves')).status, 403);
  assert.equal((await call(token, '/password', { current: temporaryPassword, next: 'MyOwnPass9' })).status, 200);
  assert.equal((await call(token, '/leaves')).status, 200);
  assert.equal((await call(hr, '/users/6/active', { active: false })).status, 200);
  assert.equal((await call(token, '/leaves')).status, 401);
});

test('roles cannot reach what they should not', async (t) => {
  const { call, login } = await setup(t);
  const [hr, teacher] = [await login('u2@s.test'), await login('u4@s.test')];
  assert.equal((await call(teacher, '/users')).status, 403);
  assert.equal((await call(teacher, '/attendance?user=5')).status, 403);
  assert.equal((await call(teacher, '/payslips?user=5')).status, 403);
  assert.equal((await call(hr, '/payslips?user=4')).status, 403);
  assert.equal((await call(hr, '/users/1/reset-password', {})).status, 403);
  const admin = { employee_code: '8', name: 'X', email: 'x@s.test', role: 'admin', joining_date: '2026-01-01' };
  assert.equal((await call(hr, '/users', admin)).status, 403);
  assert.equal((await call(hr, '/users/4', { ...admin, email: 'y@s.test' }, 'PUT')).status, 403);
});

test('device file import marks late arrival and skips duplicates', async (t) => {
  const { call, login } = await setup(t);
  const hr = await login('u2@s.test');
  const csv = 'AC-No.,Time\n4,05/01/2026 08:30\n4,05/01/2026 2:05 PM\n99,05/01/2026 08:00';
  const first = (await call(hr, '/attendance/import', { csv })).data;
  assert.deepEqual([first.added, first.errors.length], [2, 1]);
  assert.equal((await call(hr, '/attendance/import', { csv })).data.duplicates, 2);
  const day = (await call(hr, '/attendance?user=4&month=2026-01')).data.days[4];
  assert.deepEqual([day.in, day.out, day.status], ['08:30', '14:05', 'late']);
});

test('leave approval changes the balance and unpaid leave reduces salary', async (t) => {
  const { call, login } = await setup(t);
  const [hr, acc, teacher] = [await login('u2@s.test'), await login('u3@s.test'), await login('u4@s.test')];
  const types = (await call(teacher, '/leaves')).data.balances;
  const unpaid = types.find((x) => !x.paid);
  // Monday 5 to Tuesday 6 January 2026
  const request = { type_id: unpaid.id, from_date: '2026-01-05', to_date: '2026-01-06' };
  assert.equal((await call(teacher, '/leaves', request)).status, 201);
  assert.equal((await call(teacher, '/leaves', request)).status, 400);
  assert.equal((await call(teacher, '/leaves/1/decide', { status: 'approved' })).status, 403);
  assert.equal((await call(hr, '/leaves/1/decide', { status: 'approved' })).status, 200);
  await call(acc, '/salary', { user_id: 4, basic: 30000, allowances: 2000, deductions: 500 });
  await call(acc, '/payslips/generate', { month: '2026-01' });
  const slip = (await call(teacher, '/payslips')).data.payslips[0];
  assert.deepEqual([slip.unpaid_days, slip.leave_deduction, slip.net], [2, 2000, 29500]);
});

test('timetable refuses clashes', async (t) => {
  const { call, login } = await setup(t);
  const hr = await login('u2@s.test');
  const period = { user_id: 4, day: 1, period: 1, subject: 'Math', class_name: '8A' };
  assert.equal((await call(hr, '/timetable', period)).status, 201);
  assert.equal((await call(hr, '/timetable', { ...period, user_id: 5 })).status, 400);
});

test('notifications reach only the right people; admin sets a new password', async (t) => {
  const { call, login } = await setup(t);
  const [admin, four, five] = [await login('u1@s.test'), await login('u4@s.test'), await login('u5@s.test')];
  await call(admin, '/notices', { title: 'All', body: 'For everyone' });
  await call(admin, '/notices', { title: 'One', body: 'Only you', user_id: 4 });
  assert.equal((await call(four, '/notifications')).data.length, 2);
  assert.equal((await call(five, '/notifications')).data.length, 1);
  assert.equal((await call(four, '/notices')).data.notices.length, 1);
  await call(four, '/notifications/read', {});
  assert.equal((await call(four, '/me')).data.unread, 0);
  assert.equal((await call(four, '/users/5/reset-password', {})).status, 403);
  assert.equal((await call(admin, '/users/4/reset-password', { password: 'Given1234' })).status, 200);
  const again = await login('u4@s.test', 'Given1234');
  assert.equal((await call(again, '/leaves')).status, 403);
  const wrong = { current: 'Given1234', next: 'MyOwnPass9', confirm: 'MyOwnPass8' };
  assert.equal((await call(again, '/password', wrong)).status, 400);
});

test('only the admin changes leave policy, and its limits apply', async (t) => {
  const { call, login } = await setup(t);
  const [admin, teacher] = [await login('u1@s.test'), await login('u4@s.test')];
  const casual = { id: 1, name: 'Casual', days_per_year: 10, paid: true, max_per_request: 1 };
  assert.equal((await call(teacher, '/leave-types', casual)).status, 403);
  assert.equal((await call(admin, '/leave-types', casual)).status, 200);
  const two = { type_id: 1, from_date: '2026-01-05', to_date: '2026-01-06' };
  assert.equal((await call(teacher, '/leaves', two)).status, 400);
});

test('only the admin sets positions, wings and the photo link', async (t) => {
  const { call, login } = await setup(t);
  const [admin, hr, teacher] = [await login('u1@s.test'), await login('u2@s.test'), await login('u4@s.test')];
  assert.equal((await call(teacher, '/organization')).status, 403);
  assert.equal((await call(hr, '/wings', { name: 'W', classes: '1' })).status, 403);
  assert.equal((await call(admin, '/users/5/position', { position: 'coordinator' })).status, 200);
  const wing = { name: 'Wing 1', classes: 'Class 1 to 5', coordinator_id: 5, teacher_ids: [4] };
  assert.equal((await call(admin, '/wings', wing)).status, 200);
  assert.equal((await call(admin, '/wings', { ...wing, name: 'Wing 2', coordinator_id: 4 })).status, 400);
  let org = (await call(admin, '/organization')).data;
  assert.deepEqual([org.wings.length, org.wings[0].coordinator_id, org.people.find((p) => p.id === 4).wing_id], [1, 5, 1]);
  await call(admin, '/users/5/position', { position: 'teacher' });
  org = (await call(admin, '/organization')).data;
  assert.equal(org.wings[0].coordinator_id, null);
  assert.equal((await call(admin, '/photo', { photo_url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await call(admin, '/photo', { photo_url: 'https://example.com/a.jpg' })).status, 200);
  assert.equal((await call(teacher, '/photo', { photo_url: '' })).status, 403);
});

test('a coordinator sees and decides only for their own wing', async (t) => {
  const { db, call, login } = await setup(t);
  const [admin, teacher, coordinator] = [await login('u1@s.test'), await login('u4@s.test'), await login('u5@s.test')];
  assert.equal((await call(coordinator, '/leaves/all')).status, 403);
  await call(admin, '/users/5/position', { position: 'coordinator' });
  await call(admin, '/wings', { name: 'Wing 1', classes: '1-5', coordinator_id: 5, teacher_ids: [4] });
  const type = db.prepare("SELECT id FROM leave_types WHERE name = 'Casual'").get().id;
  const day = '2030-03-04';
  await call(teacher, '/leaves', { type_id: type, from_date: day, to_date: day });
  await call(admin, '/leaves', { type_id: type, from_date: day, to_date: day });
  const list = (await call(coordinator, '/leaves/all')).data;
  assert.deepEqual(list.map((l) => l.user_id), [4]);
  assert.equal((await call(coordinator, '/me')).data.unread, 1);
  assert.equal((await call(coordinator, '/attendance?user=4')).status, 200);
  assert.equal((await call(coordinator, '/timetable?user=4')).status, 200);
  assert.equal((await call(coordinator, '/attendance?user=2')).status, 403);
  assert.equal((await call(coordinator, '/payslips?user=4')).status, 403);
  const own = db.prepare('SELECT id FROM leaves WHERE user_id = 1').get().id;
  assert.equal((await call(coordinator, `/leaves/${own}/decide`, { status: 'approved' })).status, 403);
  assert.equal((await call(coordinator, `/leaves/${list[0].id}/decide`, { status: 'approved' })).status, 200);
});

test('with a shared secret, a sign-in works on every copy of the portal', async (t) => {
  const copy = async (sessionSecret) => {
    const db = openDb(':memory:');
    db.prepare(`INSERT INTO users (employee_code, name, email, role, joining_date, password_hash, must_change_password)
      VALUES ('1', 'A', 'a@s.test', 'admin', '2025-01-01', ?, 0)`).run(hashPassword('Password1!'));
    const server = createApp(db, { sessionSecret }).listen(0);
    t.after(() => server.close());
    return `http://127.0.0.1:${server.address().port}/api`;
  };
  const signIn = async (base) => (await (await fetch(`${base}/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'a@s.test', password: 'Password1!' }),
  })).json()).token;
  const me = async (base, token) => (await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${token}` } })).status;

  const [one, two, other] = [await copy('k'), await copy('k'), await copy('different')];
  const token = await signIn(one);
  assert.equal(await me(two, token), 200);
  assert.equal(await me(other, token), 401);
  assert.equal(await me(two, `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`), 401);

  const [plainOne, plainTwo] = [await copy(), await copy()];
  assert.equal(await me(plainTwo, await signIn(plainOne)), 401); // why the live demo lost sign-ins
});

test('dates that do not exist are rejected', () => {
  assert.equal(parseStamp('31/02/2026 08:00'), null);
});
