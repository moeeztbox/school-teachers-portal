const root = document.getElementById('root');
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
let me = null;
let settings = {};
let tab = 'Dashboard';
let flash = null;
let unread = 0;
let team = []; // teachers in the wing this person coordinates
let profileOpen = false;
let passwordOpen = false;

// Light, dark, or auto. Auto is dark from 6 pm to 6 am in Karachi.
const savedTheme = () => { try { return localStorage.getItem('theme') || 'light'; } catch { return 'light'; } };
let theme = savedTheme();
function applyTheme() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Karachi' }).format(new Date()));
  document.documentElement.dataset.theme = theme === 'auto' ? (hour >= 18 || hour < 6 ? 'dark' : 'light') : theme;
}
applyTheme();
setInterval(applyTheme, 60000);

// Build elements without innerHTML, so typed text can never run as code.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

async function api(path, body) {
  const res = await fetch(`/api${path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return handle(res);
}
async function put(path, body) {
  return handle(await fetch(`/api${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
}
async function handle(res) {
  const data = await res.json();
  if (res.status === 401 && me) { me = null; render(); }
  if (!res.ok) throw new Error(data.error);
  return data;
}

// Covers the screen while something is happening, which also stops double clicks.
const spinner = (label) => h('div', { class: 'overlay', role: 'status' },
  h('div', {}, h('span', { class: 'spinner' }), label));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Grey placeholder shapes shown while a page is being fetched.
const skeleton = () => h('div', { class: 'skeleton', role: 'status', 'aria-label': 'Loading' },
  h('div', { class: 'stats' }, [1, 2, 3, 4].map(() => h('div', { class: 'bone tile' }))),
  h('div', { class: 'card' }, h('div', { class: 'bone title' }), [1, 2, 3, 4, 5].map(() => h('div', { class: 'bone line' }))));

// Run an action, show its result, then redraw the page.
// "least" keeps the spinner up long enough to be seen.
async function act(fn, done, label = 'Please wait…', least = 0) {
  const busy = spinner(label);
  document.body.append(busy);
  const shown = pause(least);
  try {
    const result = await fn();
    const message = typeof done === 'function' ? done(result) : done;
    flash = message ? { text: message } : null;
  } catch (e) {
    flash = { text: e.message, error: true };
  }
  await shown;
  try {
    await render();
  } finally {
    busy.remove();
  }
}

const card = (title, ...body) => h('div', { class: 'card' }, h('h2', {}, title), ...body);
// Simple line icons for the menu and shortcut buttons.
const ICONS = {
  Dashboard: 'M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6',
  Attendance: 'M5 4h14v17H5zM9 2v4M15 2v4M8.5 13.5l2.5 2.5 4.5-5',
  Leaves: 'M5 19C5 9 12 4 20 4c0 9-5 15-13 14M5 21c2-6 6-9 10-11',
  Timetable: 'M12 3a9 9 0 100 18 9 9 0 000-18M12 7v5l4 2',
  Salary: 'M3 6h18v12H3zM12 9a3 3 0 100 6 3 3 0 000-6',
  Notices: 'M4 10v4h3l9 5V5l-9 5zM19 9a4 4 0 010 6',
  Staff: 'M9 4a4 4 0 100 8 4 4 0 000-8M2 21c0-4 3-6 7-6s7 2 7 6M17 5a3.5 3.5 0 010 7M18 15c3 .5 4 3 4 6',
  Settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5a2 2 0 100 4 2 2 0 000-4M10 15a2 2 0 100 4 2 2 0 000-4',
  Organization: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
  Close: 'M6 6l12 12M18 6L6 18',
  Password: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4',
  Light: 'M12 8a4 4 0 100 8 4 4 0 000-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.500 17.500L19 19M19 5l-1.5 1.5M6.500 17.500L5 19',
  Dark: 'M20 14A8 8 0 1110 4a6.500 6.500 0 0010 10z',
  Auto: 'M3 5h18v12H3zM9 21h6M12 17v4',
  Profile: 'M12 3a5 5 0 100 10 5 5 0 000-10M4 21c0-4 4-6 8-6s8 2 8 6',
  Notifications: 'M6 16V10a6 6 0 0112 0v6l2 2H4zM10 21h4',
  Back: 'M19 12H5M11 6l-6 6 6 6',
};
function icon(name) {
  const make = (el) => document.createElementNS('http://www.w3.org/2000/svg', el);
  const svg = make('svg');
  const path = make('path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
const visited = []; // screens to return to with the back arrow
const show = (name) => { tab = name; selected = null; render(); };
const goTo = (name) => { profileOpen = false; if (name !== tab) visited.push(tab); show(name); };
const goBack = () => show(visited.pop() || 'Dashboard');
const roleName = (role) => ({ admin: 'Owner', hr: 'HR', accounts: 'Accounts', teacher: 'Teacher' })[role];

// ---------- dashboard graphs (plain SVG; hovering a shape shows its value) ----------
function s(name, attrs = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
const tip = (text) => s('title', {}, text);
const KINDS = [['ontime', 'On time'], ['late', 'Late'], ['absent', 'Absent'], ['leave', 'On leave']];
const counts = (sum) => ({ ontime: sum.present - sum.late, late: sum.late, absent: sum.absent, leave: sum.leave });
const monthName = (m, style = 'short') => new Date(`${m}-01T00:00`).toLocaleDateString('en-GB', { month: style });
const lastMonths = (n) => Array.from({ length: n }, (_, i) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() - (n - 1 - i), 1).toLocaleDateString('en-CA').slice(0, 7);
});
const legend = (items) => h('ul', { class: 'legend' }, items.map(([key, text]) => h('li', {}, h('i', { class: `dot ${key}` }), text)));

// Ring showing how this month's days split up.
function donut(sum) {
  const c = counts(sum);
  const total = KINDS.reduce((n, [k]) => n + c[k], 0);
  const R = 70;
  const round = 2 * Math.PI * R;
  let start = 0;
  const arcs = KINDS.filter(([k]) => c[k]).map(([k, name]) => {
    const size = (c[k] / total) * round;
    const arc = s('circle', { class: `ring ${k}`, cx: 90, cy: 90, r: R, 'stroke-dasharray': `${Math.max(size - 2, 1)} ${round}`, 'stroke-dashoffset': -start }, tip(`${name}: ${c[k]} day(s)`));
    start += size;
    return arc;
  });
  const rate = total ? `${Math.round((sum.present / total) * 100)}%` : '—';
  return h('div', { class: 'donut' },
    s('svg', { viewBox: '0 0 180 180', role: 'img', 'aria-label': `Present ${rate}` },
      s('circle', { class: 'ring track', cx: 90, cy: 90, r: R }),
      s('g', { transform: 'rotate(-90 90 90)' }, arcs),
      s('text', { class: 'big', x: 90, y: 92 }, rate),
      s('text', { class: 'axis', x: 90, y: 114 }, total ? 'present' : 'no days yet')),
    legend(KINDS.map(([k, name]) => [k, `${name}: ${c[k]}`])));
}

// Upright bars with a scale. Each bar is a stack of [style, value, name] parts.
const short = (n) => new Intl.NumberFormat('en', { notation: 'compact' }).format(n);
function columns(bars, format = String) {
  const max = Math.max(1, ...bars.map((b) => b.total));
  // Gridlines at round numbers: 1, 2 or 5 times a power of ten.
  const power = 10 ** Math.floor(Math.log10(max / 4));
  const gap = Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((n) => n >= max / 4));
  const top = Math.ceil(max / gap) * gap;
  const y = (value) => 180 - (value / top) * 150;
  const step = 356 / bars.length;
  const width = Math.min(40, step * 0.55);
  return s('svg', { viewBox: '0 0 400 210', class: 'columns', role: 'img', 'aria-label': bars.map((b) => `${b.label} ${format(b.total)}`).join(', ') },
    Array.from({ length: Math.round(top / gap) + 1 }, (_, i) => i * gap).map((v) => s('g', {},
      s('line', { class: 'gridline', x1: 44, x2: 400, y1: y(v), y2: y(v) }),
      s('text', { class: 'scale', x: 38, y: y(v) + 4 }, short(v)))),
    bars.map((b, i) => {
      const x = 44 + step * i + (step - width) / 2;
      let base = 0;
      const stack = b.parts.filter((p) => p[1]).map(([style, value, name]) => {
        base += value;
        return s('rect', { class: style, x, y: y(base), width, height: Math.max((value / top) * 150 - 1, 1) }, tip(`${b.label} · ${name}: ${format(value)}`));
      });
      return s('g', {}, stack,
        s('text', { class: 'value', x: x + width / 2, y: y(base) - 6 }, b.total >= 1000 ? short(b.total) : format(b.total)),
        s('text', { class: 'axis', x: x + width / 2, y: 200 }, b.label));
    }));
}

// Flat bars showing how much of each leave type is used.
const meters = (balances) => h('div', { class: 'meters' }, balances.map((b) => h('div', {},
  h('p', {}, h('b', {}, b.name), h('span', {}, `${b.used} used · ${b.left} left of ${b.total}`)),
  s('svg', { viewBox: '0 0 100 6', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    s('rect', { class: 'track', width: 100, height: 6, rx: 3 }),
    b.used > 0 && s('rect', { class: 'fill', width: Math.min(100, (b.used / b.total) * 100), height: 6, rx: 3 })))));

const tag = (value) => (value ? h('span', { class: `tag ${value}` }, value) : '');
const table = (heads, rows, empty = 'Nothing here yet.') =>
  rows.length
    ? h('table', {}, h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c ?? '—'))))))
    : h('p', {}, empty);
const stat = (label, value) => h('div', { class: 'stat' }, h('b', {}, String(value)), label);
const button = (label, onclick) => h('button', { class: 'small', type: 'button', onclick }, label);
const field = (label, name, attrs = {}) => h('label', {}, label, h('input', { name, required: true, ...attrs }));
const select = (label, name, options, value, attrs = {}) => {
  const el = h('select', { name, ...attrs }, options.map(([v, t]) => h('option', { value: v }, t)));
  if (value != null) el.value = value;
  return h('label', {}, label, el);
};
const form = (submitLabel, fields, onsubmit) =>
  h('form', { onsubmit: (e) => { e.preventDefault(); onsubmit(Object.fromEntries(new FormData(e.target)), e.target); } },
    fields, h('button', {}, submitLabel));
const now = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
const money = (n) => Number(n).toLocaleString();

const is = (...roles) => roles.includes(me.role);
let month = now().slice(0, 7);
let selected = null; // staff member being viewed by admin / HR / accounts
let weekDay = new Date().getDay() || 1; // timetable day shown; Sunday opens Monday

async function staffPicker(...roles) {
  const wingOnly = !is(...roles) && roles.includes('hr') && team.length > 0;
  if (!is(...roles) && !wingOnly) return { id: me.id, node: null };
  const users = wingOnly ? [me, ...team] : (await api('/users')).filter((u) => u.active);
  // Timetables are about teachers, so open on the first one.
  const first = (tab === 'Timetable' && users.find((u) => u.role === 'teacher')?.id) || me.id;
  const id = users.some((u) => u.id === selected) ? selected : first;
  const node = select('Staff member', 'staff', users.map((u) => [u.id, `${u.name} (${u.employee_code})`]), id, {
    onchange: (e) => { selected = Number(e.target.value); render(); },
  });
  return { id, node };
}
const themeButtons = () => h('div', { class: 'themes', role: 'group', 'aria-label': 'Theme' }, ['Light', 'Dark', 'Auto'].map((label) => {
  const name = label.toLowerCase();
  return h('button', { type: 'button', class: theme === name ? 'on' : '', 'aria-pressed': String(theme === name), onclick: () => {
    theme = name;
    try { localStorage.setItem('theme', name); } catch { /* private browsing */ }
    applyTheme();
    render();
  } }, icon(label), label);
}));
const autoHint = () => h('p', { class: 'hint' }, 'Auto follows Karachi time: dark from 6 pm to 6 am.');
const themeCard = () => card('Appearance', themeButtons(), autoHint());

const passwordCard = () => card('Change password', form('Change password', [
  field('Current password', 'current', { type: 'password', autocomplete: 'current-password' }),
  field('New password (8 or more)', 'next', { type: 'password', minlength: 8, autocomplete: 'new-password' }),
  field('New password again', 'confirm', { type: 'password', minlength: 8, autocomplete: 'new-password' }),
], (v) => act(async () => {
  if (v.next !== v.confirm) throw new Error('The two new passwords do not match.');
  await api('/password', v);
}, 'Password changed.')));

const monthPicker = () =>
  h('label', {}, 'Month', h('input', { type: 'month', value: month, onchange: (e) => { month = e.target.value || month; render(); } }));

const pages = {
  async Dashboard() {
    const months = lastMonths(6);
    const [history, leave, news, lessons, pay] = await Promise.all([
      Promise.all(months.map((m) => api(`/attendance?month=${m}`))),
      api('/leaves'), api('/notices'), api('/timetable'), api('/payslips'),
    ]);
    const att = history.at(-1);
    const todayRow = att.days.find((d) => d.date === now()) || {};
    const classes = lessons.filter((l) => l.day === new Date().getDay());
    const trend = months.map((m, i) => {
      const c = counts(history[i].summary);
      return { label: monthName(m), total: KINDS.reduce((n, [k]) => n + c[k], 0), parts: KINDS.map(([k, name]) => [k, c[k], name]) };
    });
    const salaries = pay.payslips.slice(0, 6).reverse().map((p) => ({ label: monthName(p.month), total: p.net, parts: [['fill', p.net, 'Net pay']] }));
    const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return [
      h('section', { class: 'hero' },
        h('p', {}, today),
        h('h2', {}, `Assalam-o-Alaikum, ${me.name}`),
        h('p', {}, 'Knowledge is Power · We Build Minds')),
      h('div', { class: 'shortcuts' },
        [['Attendance', 'My attendance'], ['Leaves', 'Apply for leave'], ['Timetable', 'My timetable'], ['Salary', 'My payslips']]
          .map(([page, label]) => h('button', { type: 'button', onclick: () => goTo(page) }, icon(page), label))),
      h('div', { class: 'stats' },
        stat('Came today', todayRow.in || '—'), stat('Present this month', att.summary.present),
        stat('Late this month', att.summary.late), stat('Absent this month', att.summary.absent),
        stat('Paid leaves left', leave.balances.filter((b) => b.paid).reduce((n, b) => n + b.left, 0))),
      team.length > 0 && card('My wing', table(['Teacher', 'Code', 'Wing', 'Classes'],
        team.map((m) => [m.name, m.employee_code, m.wing, m.classes]))),
      h('div', { class: 'grid' },
        card(`Attendance in ${monthName(months.at(-1), 'long')}`, donut(att.summary)),
        card('Last 6 months (days)', columns(trend), legend(KINDS)),
        card('Leave this year', meters(leave.balances)),
        card('Net pay', salaries.length ? columns(salaries, money) : h('p', {}, 'No payslips yet.')),
        card("Today's classes", table(['Period', 'Subject', 'Class', 'Room'],
          classes.map((l) => [l.period, l.subject, l.class_name, l.room]), 'No classes today.')),
        card('Notices', table(['Date', 'Title', 'Message'], news.notices.slice(0, 5).map((n) => [n.date, n.title, n.body])))),
    ];
  },

  async Attendance() {
    const who = await staffPicker('admin', 'hr', 'accounts');
    const att = await api(`/attendance?month=${month}&user=${who.id}`);
    return [
      card('Attendance', h('form', {}, who.node, monthPicker())),
      h('div', { class: 'stats' }, stat('Present', att.summary.present), stat('Late', att.summary.late),
        stat('Absent', att.summary.absent), stat('On leave', att.summary.leave)),
      card('Daily record', table(['Date', 'Day', 'Came', 'Left', 'Status', 'Note'],
        att.days.map((d) => [d.date, DAYS[new Date(`${d.date}T00:00`).getDay()], d.in, d.out, tag(d.status), d.note || ' ']))),
      is('admin', 'hr') && card('Correct or add a time', form('Add', [
        field('Date', 'date', { type: 'date', max: now() }), field('Time', 'time', { type: 'time' }),
      ], (v) => act(() => api('/attendance/punch', { ...v, user_id: who.id }), 'Time added.'))),
      is('admin', 'hr') && card('Upload device file (CSV)',
        h('p', {}, 'Columns: employee_code, datetime. In Excel choose "Save As → CSV". Dates like 05/03/2026 are read as day/month/year.'),
        form('Upload', [field('CSV file', 'file', { type: 'file', accept: '.csv,.txt' })], async (v) =>
          act(async () => api('/attendance/import', { csv: await v.file.text() }), (r) =>
            [`Added ${r.added}, already there ${r.duplicates}, problems ${r.errors.length}.`, ...r.errors.slice(0, 10)].join('\n')))),
    ];
  },

  async Leaves() {
    const mine = await api('/leaves');
    const decider = is('admin', 'hr') || team.length > 0;
    const everyone = decider ? await api('/leaves/all') : [];
    const decide = (id, status) => act(() => api(`/leaves/${id}/decide`, { status }), `Request ${status}.`);
    return [
      h('div', { class: 'stats' }, mine.balances.map((b) => stat(`${b.name} left (used ${b.used} of ${b.total})`, b.left))),
      card('Apply for leave', form('Apply', [
        select('Type', 'type_id', mine.balances.map((b) => [b.id, b.name])),
        field('From', 'from_date', { type: 'date' }), field('To', 'to_date', { type: 'date' }),
        field('Reason', 'reason', { required: false }),
      ], (v) => act(() => api('/leaves', v), 'Request sent.'))),
      card('My requests', table(['Type', 'From', 'To', 'Days', 'Status', ''], mine.leaves.map((l) => [
        l.type, l.from_date, l.to_date, l.days, tag(l.status),
        l.status === 'pending' ? button('Cancel', () => act(() => api(`/leaves/${l.id}/cancel`, {}), 'Cancelled.')) : ' ',
      ]))),
      decider && card(is('admin', 'hr') ? 'Staff requests' : 'Requests from my wing', table(['Staff', 'Type', 'From', 'To', 'Days', 'Reason', 'Status', ''],
        everyone.map((l) => [l.staff, l.type, l.from_date, l.to_date, l.days, l.reason || ' ', tag(l.status),
          l.status === 'pending' ? [button('Approve', () => decide(l.id, 'approved')), button('Reject', () => decide(l.id, 'rejected'))] : ' ']))),
    ];
  },

  async Timetable() {
    const who = await staffPicker('admin', 'hr');
    const lessons = await api(`/timetable?user=${who.id}`);
    const periods = Math.max(6, ...lessons.map((l) => l.period));
    const rows = Array.from({ length: periods }, (_, i) => {
      const l = lessons.find((x) => x.day === weekDay && x.period === i + 1);
      if (!l) return [i + 1, h('span', { class: 'free' }, 'Free period'), ' ', ' ', ' '];
      return [l.period, l.subject, l.class_name, l.room || ' ',
        is('admin', 'hr') ? button('Remove', () => act(() => api(`/timetable/${l.id}/delete`, {}), 'Removed.')) : ' '];
    });
    return [
      who.node && card('Timetable', h('form', {}, who.node)),
      h('div', { class: 'days', role: 'group', 'aria-label': 'Day of the week' }, [1, 2, 3, 4, 5, 6].map((d) =>
        h('button', { type: 'button', class: d === weekDay ? 'on' : '', 'aria-pressed': String(d === weekDay), onclick: () => { weekDay = d; render(); } }, DAYS[d]))),
      card(`${DAYS[weekDay]} timetable`, table(['Period', 'Subject', 'Class', 'Room', ...(is('admin', 'hr') ? [''] : [])],
        is('admin', 'hr') ? rows : rows.map((r) => r.slice(0, 4)))),
      is('admin', 'hr') && card('Add a period', form('Add', [
        select('Day', 'day', DAYS.map((d, i) => [i, d]).slice(1), weekDay), field('Period', 'period', { type: 'number', min: 1, max: 12 }),
        field('Subject', 'subject'), field('Class', 'class_name'), field('Room', 'room', { required: false }),
      ], (v) => act(() => { weekDay = Number(v.day); return api('/timetable', { ...v, user_id: who.id }); }, 'Added.'))),
    ];
  },

  async Salary() {
    const who = await staffPicker('admin', 'accounts');
    const data = await api(`/payslips?user=${who.id}`);
    const s = data.structure || { basic: 0, allowances: 0, deductions: 0 };
    return [
      who.node && card('Salary', h('form', {}, who.node)),
      card('Payslips', table(['Month', 'Basic', 'Allowances', 'Deductions', 'Unpaid leave', 'Absent days', 'Net pay'],
        data.payslips.map((p) => [p.month, money(p.basic), money(p.allowances), money(p.deductions),
          `${p.unpaid_days} day(s): ${money(p.leave_deduction)}`, p.absent_days, h('b', {}, money(p.net))]), 'No payslips yet.'),
        h('p', {}, button('Print / save as PDF', () => window.print()))),
      is('admin', 'accounts') && card('Monthly salary of this staff member', form('Save', [
        field('Basic', 'basic', { type: 'number', min: 0, value: s.basic }),
        field('Allowances', 'allowances', { type: 'number', min: 0, value: s.allowances }),
        field('Deductions', 'deductions', { type: 'number', min: 0, value: s.deductions }),
      ], (v) => act(() => api('/salary', { ...v, user_id: who.id }), 'Saved.'))),
      is('admin', 'accounts') && card('Generate payslips for everyone', form('Generate', [
        field('Month', 'month', { type: 'month', value: month, max: now().slice(0, 7) }),
      ], (v) => act(() => api('/payslips/generate', v), (r) => `Generated ${r.generated} payslip(s).`))),
    ];
  },

  async Notices() {
    const data = await api('/notices');
    const people = is('admin', 'hr') ? await api('/users') : [];
    return [
      card('Notices', table(['Date', 'Title', 'Message', ''], data.notices.map((n) => [n.date, n.title, n.body,
        is('admin', 'hr') ? button('Delete', () => act(() => api(`/notices/${n.id}/delete`, {}), 'Deleted.')) : ' ']))),
      card('Holidays', table(['Date', 'Name'], data.holidays.map((d) => [d.date, d.name]))),
      is('admin', 'hr') && card('Send a notice', form('Send', [
        select('To', 'user_id', [['', 'All staff'], ...people.filter((u) => u.active && u.id !== me.id).map((u) => [u.id, u.name])]),
        field('Title', 'title'), field('Message', 'body'),
      ], (v) => act(() => api('/notices', v), 'Sent.'))),
      is('hr') && card('Add a holiday', form('Add', [field('Date', 'date', { type: 'date' }), field('Name', 'name')],
        (v) => act(() => api('/holidays', v), 'Added.'))),
    ];
  },

  async Staff() {
    const users = await api('/users');
    const editable = (u) => me.role === 'admin' || (me.role === 'hr' && u.role === 'teacher');
    const roles = (me.role === 'admin' ? ['teacher', 'hr', 'accounts', 'admin'] : ['teacher']).map((r) => [r, r]);
    const showPassword = (r) => `Temporary password: ${r.temporaryPassword}\nGive it to the staff member now. It is shown only once.`;
    const fields = (u = {}) => [
      field('Employee code (ID on the device)', 'employee_code', { value: u.employee_code }),
      field('Name', 'name', { value: u.name }), field('Email', 'email', { type: 'email', value: u.email }),
      select('Role', 'role', roles, u.role || 'teacher'),
      field('Designation', 'designation', { required: false, value: u.designation }),
      field('Phone', 'phone', { required: false, value: u.phone }),
      field('Joining date', 'joining_date', { type: 'date', value: u.joining_date || now() }),
    ];
    const passwordField = () => field('Password (empty = make one for me)', 'password', { required: false, minlength: 8, autocomplete: 'off' });
    const resetPassword = (u) => {
      editBox.replaceChildren(card(`Set a new password for ${u.name}`,
        h('p', {}, 'Give it to them yourself. They must change it when they next sign in.'),
        form('Set password', [passwordField()], (v) => act(() => api(`/users/${u.id}/reset-password`, v), showPassword))));
      editBox.scrollIntoView();
    };
    const editBox = h('div');
    const edit = (u) => {
      editBox.replaceChildren(card(`Edit ${u.name}`, form('Save changes', fields(u),
        (v) => act(() => put(`/users/${u.id}`, v), 'Saved.'))));
      editBox.scrollIntoView();
    };
    return [
      card('Staff', table(['Code', 'Name', 'Email', 'Role', 'Status', ''], users.map((u) => [
        u.employee_code, u.name, u.email, u.role, tag(u.active ? 'active' : 'inactive'),
        editable(u) ? [
          button('Edit', () => edit(u)),
          u.id !== me.id && button(u.active ? 'Remove' : 'Restore', () => {
            if (!u.active || confirm(`Remove ${u.name}? They will not be able to sign in.`)) {
              act(() => api(`/users/${u.id}/active`, { active: !u.active }), u.active ? 'Removed.' : 'Restored.');
            }
          }),
          u.id !== me.id && button('Reset password', () => resetPassword(u)),
        ] : ' ',
      ]))),
      is('admin', 'hr') && editBox,
      is('admin', 'hr') && card('Add a staff member', form('Add', [...fields(), passwordField()], (v) => act(() => api('/users', v), showPassword))),
    ];
  },

  async Organization() {
    const { people, wings } = await api('/organization');
    const admin = is('admin');
    const at = (position) => people.filter((p) => p.position === position);
    const byId = (id) => people.find((p) => p.id === id);
    const person = (p, title) => h('div', { class: 'node' }, h('b', {}, p ? p.name : 'Not assigned'), h('small', {}, title));
    const heads = (position, title) => (at(position).length ? at(position).map((p) => person(p, title)) : person(null, title));
    const wingBranch = (w) => h('li', {},
      h('div', { class: 'wing' }, h('b', {}, w.name), h('span', {}, w.classes)),
      person(byId(w.coordinator_id), 'Coordinator'),
      h('ul', {}, people.filter((p) => p.wing_id === w.id).map((p) => h('li', {}, person(p, 'Teacher')))));
    const loose = [
      ...at('coordinator').filter((p) => !wings.some((w) => w.coordinator_id === p.id)).map((p) => [p.name, 'Coordinator without a wing']),
      ...at('teacher').filter((p) => !p.wing_id).map((p) => [p.name, 'Teacher without a wing']),
    ];

    const wingForm = (w = {}) => {
      const teachers = at('teacher').map((p) => {
        const other = p.wing_id && p.wing_id !== w.id && wings.find((x) => x.id === p.wing_id);
        return h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'teacher', value: p.id, checked: !!w.id && p.wing_id === w.id }),
          other ? `${p.name} (now in ${other.name})` : p.name);
      });
      return form(w.id ? 'Save wing' : 'Add wing', [
        field('Wing name', 'name', { value: w.name, placeholder: 'Wing 1' }),
        field('Classes', 'classes', { value: w.classes, placeholder: 'Class 1 to 5' }),
        select('Coordinator', 'coordinator_id', [['', 'Not assigned'], ...at('coordinator').map((p) => [p.id, p.name])], w.coordinator_id || ''),
        h('fieldset', {}, h('legend', {}, 'Teachers in this wing'), teachers.length ? teachers : h('p', { class: 'hint' }, 'No teachers yet.')),
        w.id && button('Delete wing', () => {
          if (confirm(`Delete ${w.name}? Its teachers stay in the staff list.`)) act(() => api(`/wings/${w.id}/delete`, {}), 'Deleted.');
        }),
      ], (v, el) => act(() => api('/wings', {
        ...v, id: w.id, teacher_ids: [...el.querySelectorAll('input[name=teacher]:checked')].map((c) => Number(c.value)),
      }), 'Saved.'));
    };
    const POSITIONS = [['', 'No position'], ['principal', 'Principal'], ['vice_principal', 'Vice Principal'], ['coordinator', 'Coordinator'], ['teacher', 'Teacher']];

    return [
      card('School structure', h('div', { class: 'level' }, heads('principal', 'Principal')),
        h('div', { class: 'level' }, heads('vice_principal', 'Vice Principal')),
        wings.length ? h('ul', { class: 'wings' }, wings.map(wingBranch)) : h('p', { class: 'hint' }, 'No wings yet.'),
        loose.length > 0 && h('div', {}, h('h3', {}, 'Not placed in a wing'), table(['Name', 'Position'], loose))),
      admin && card('Positions', h('p', { class: 'hint' }, 'Add new people on the Staff page, then give them a position here.'),
        h('div', { class: 'positions' }, people.map((p) => select(p.name, 'position', POSITIONS, p.position, {
          onchange: (e) => act(() => api(`/users/${p.id}/position`, { position: e.target.value }), 'Position saved.'),
        })))),
      admin && card('Wings', h('div', { class: 'rows' }, wings.map(wingForm), wingForm())),
    ];
  },

  async Settings() {
    const [types, news] = await Promise.all([api('/leave-types'), api('/notices')]);
    const typeForm = (t = {}) => form(t.id ? 'Save' : 'Add leave type', [
      field('Name', 'name', { value: t.name }),
      field('Days per year', 'days_per_year', { type: 'number', min: 0, max: 365, value: t.days_per_year }),
      field('Most days at once (0 = any)', 'max_per_request', { type: 'number', min: 0, max: 365, value: t.max_per_request || 0 }),
      field('Apply days early (0 = any)', 'notice_days', { type: 'number', min: 0, max: 365, value: t.notice_days || 0 }),
      select('Pay', 'paid', [['1', 'Paid'], ['', 'Unpaid']], t.paid === 0 ? '' : '1'),
      t.id && button('Delete', () => {
        if (confirm(`Delete the leave type ${t.name}?`)) act(() => api(`/leave-types/${t.id}/delete`, {}), 'Deleted.');
      }),
    ], (v) => act(() => api('/leave-types', { ...v, id: t.id }), 'Saved.'));
    return [
      card('School settings', form('Save', [
        field('School name', 'school_name', { value: settings.school_name }),
        field('Start time', 'start_time', { type: 'time', value: settings.start_time }),
        field('End time', 'end_time', { type: 'time', value: settings.end_time }),
        field('Late after (grace minutes)', 'grace_minutes', { type: 'number', min: 0, max: 59, value: settings.grace_minutes }),
        field('Weekly off (0 = Sunday)', 'weekly_off', { required: false, value: settings.weekly_off }),
      ], (v) => act(() => api('/settings', v), 'Saved.'))),
      card('Leave policy', h('div', { class: 'rows' }, types.map(typeForm), typeForm())),
      card('Holidays', table(['Date', 'Name', ''], news.holidays.map((d) => [d.date, d.name,
        button('Delete', () => act(() => api(`/holidays/${d.date}/delete`, {}), 'Deleted.'))]))),
      card('Add a holiday', form('Add', [field('Date', 'date', { type: 'date' }), field('Name', 'name')],
        (v) => act(() => api('/holidays', v), 'Added.'))),
      themeCard(),
    ];
  },

  async Notifications() {
    const items = await api('/notifications');
    if (items.some((n) => !n.seen)) await api('/notifications/read', {});
    unread = 0;
    return [card('All notifications', items.length
      ? h('ul', { class: 'notes' }, items.map((n) => h('li', { class: n.seen ? '' : 'new' },
        h('div', {}, h('b', {}, n.title), tag(n.user_id ? 'personal' : 'everyone'), !n.seen && tag('new')),
        h('p', {}, n.body), h('small', {}, n.date))))
      : h('p', {}, 'No notifications yet.'))];
  },

  async Profile() {
    return [passwordCard(), card('Account', signOut())];
  },
};

// TEMPORARY: shows the demo sign-in details to anyone who opens the page.
// Remove before real use (this function, its call in loginPage, and ".login-help" in styles.css).
const loginHelp = () =>
  h('details', { class: 'login-help' },
    h('summary', { title: 'Show sign-in details', 'aria-label': 'Show sign-in details' }, 'i'),
    [['Owner (admin)', 'admin@demo.school'], ['Coordinator (Wing 1)', 'coordinator@demo.school'], ['Teacher', 'teacher1@demo.school']].map(([name, email]) =>
      h('p', {}, h('b', {}, name), h('br'), `Email: ${email}`, h('br'), 'Password: Demo@1234')));

function loginPage() {
  return h('main', { class: 'login' },
    h('section', { class: 'login-photo' },
      h('img', { src: '/img/school.jpg', alt: 'National Public High School building' }),
      h('div', {}, h('h2', {}, 'National Public High School'), h('p', {}, 'Knowledge is Power · We Build Minds'))),
    h('section', { class: 'login-panel' },
      h('img', { class: 'login-logo', src: '/img/logo.jpg', alt: 'National Public High School logo' }),
      h('h1', {}, 'Teacher Portal'),
      h('p', {}, 'Sign in to continue'),
      message(),
      form('Sign in', [
        field('Email', 'email', { type: 'email', autocomplete: 'username' }),
        field('Password', 'password', { type: 'password', autocomplete: 'current-password' }),
      ], (v) => act(async () => { await api('/login', v); tab = 'Dashboard'; }, undefined, 'Signing in…', 500)),
      loginHelp()));
}
const message = () => flash && h('div', { class: `message ${flash.error ? 'error' : ''}`, role: 'status' }, flash.text);

const tabsFor = () => ['Dashboard', 'Attendance', 'Leaves', 'Timetable', 'Salary', 'Notices',
  is('admin', 'hr', 'accounts') && 'Staff', is('admin', 'hr') && 'Organization', is('admin') && 'Settings', 'Notifications'].filter(Boolean);

const signOut = () => h('button', { type: 'button', class: 'signout', onclick: () => act(async () => { await api('/logout', {}); me = null; }, undefined, 'Signing out…', 600) }, 'Sign out');

// The profile panel that slides in from the right.
function closeProfile() {
  profileOpen = false;
  document.querySelector('.drawer-back')?.remove();
}
function openProfile() {
  profileOpen = true;
  passwordOpen = false;
  root.append(drawer());
  document.querySelector('.drawer .close').focus();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && profileOpen) closeProfile(); });

const section = (title, ...body) => h('section', {}, h('h3', {}, title), ...body);
const link = (name, label, onclick, extra) => h('button', { type: 'button', class: 'link', onclick }, icon(name), label, extra);

function drawer() {
  const admin = is('admin');
  const password = h('div', { class: passwordOpen ? '' : 'hidden' }, passwordCard());
  const details = [['Designation', me.designation], ['Phone', me.phone],
    ...(admin ? [] : [['Employee code', me.employee_code], ['Joining date', me.joining_date]])];
  return h('div', { class: 'drawer-back', onclick: (e) => { if (e.target === e.currentTarget) closeProfile(); } },
    h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Profile' },
      h('div', { class: 'drawer-head' }, h('h2', {}, 'Profile'),
        h('button', { type: 'button', class: 'close', 'aria-label': 'Close profile', onclick: closeProfile }, icon('Close'))),
      h('div', { class: 'drawer-body' },
        message(),
        h('div', { class: 'who' }, face(me, 'initial'),
          h('div', {}, h('b', {}, me.name), h('span', {}, me.email), h('span', { class: 'tag' }, roleName(me.role)))),
        admin && section('Profile picture', form('Save picture', [
          field('Image link (https://)', 'photo_url', { type: 'url', required: false, value: me.photo_url, placeholder: 'https://…' }),
        ], (v) => act(() => api('/photo', v), 'Picture saved.'))),
        section('Appearance', themeButtons(), autoHint()),
        section('My details', h('dl', { class: 'details' }, details.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v || '—'))))),
        section('School', h('p', { class: 'box' }, settings.school_name)),
        section('Privacy and security', link('Password', 'Change password', () => {
          passwordOpen = !passwordOpen;
          password.classList.toggle('hidden', !passwordOpen);
        }), password),
        !admin && section('My activity', link('Attendance', 'My attendance', () => goTo('Attendance')),
          link('Leaves', 'My leaves', () => goTo('Leaves')))),
      h('div', { class: 'drawer-foot' }, signOut())));
}

// The person's photo, or their first letter when there is none or the link does not work.
function face(person, className) {
  const box = h('span', { class: className }, person.name.slice(0, 1).toUpperCase());
  if (person.photo_url) {
    const img = h('img', { src: person.photo_url, alt: '', referrerpolicy: 'no-referrer', onerror: () => img.remove() });
    box.append(img);
  }
  return box;
}

// The left navbar around a page: school on top, menu in the middle, notifications and profile below.
const frame = (...content) => {
  const item = (name, ...inside) => h('button', { type: 'button', class: name === tab ? 'on' : '', 'aria-current': name === tab && 'page', title: name, onclick: () => goTo(name) }, ...inside);
  return [h('div', { class: 'shell' },
    h('nav', {},
      h('div', { class: 'brand' }, h('img', { src: '/img/logo.jpg', alt: '' }),
        h('div', {}, h('h1', {}, settings.school_name), h('span', {}, 'Teacher Portal'))),
      h('div', { class: 'menu' }, !me.must_change_password && tabsFor()
        .filter((t) => t !== 'Notifications')
        .map((t) => item(t, icon(t), t))),
      h('div', { class: 'account' },
        !me.must_change_password && item('Notifications', icon('Notifications'), h('span', { class: 'label' }, 'Notifications'),
          unread > 0 && h('span', { class: 'badge', 'aria-label': `${unread} new` }, String(unread))),
        !me.must_change_password && h('button', { type: 'button', title: 'Profile', 'aria-haspopup': 'dialog', onclick: openProfile },
          face(me, 'avatar'),
          h('span', { class: 'label' }, h('b', {}, me.name), h('small', {}, roleName(me.role)))))),
    h('main', {},
      (tab !== 'Dashboard' || visited.length > 0) && !me.must_change_password && h('div', { class: 'page-head' },
        h('button', { type: 'button', class: 'back', title: 'Back', 'aria-label': 'Back to the previous screen', onclick: goBack }, icon('Back')),
        tab !== 'Dashboard' && h('h2', { class: 'page-title' }, tab)),
      content.flat())), profileOpen && !me.must_change_password && drawer()].filter(Boolean);
};

let drawing = 0;
let drawn = null; // what is on screen, so a skeleton shows only when it changes
async function render() {
  const mine = ++drawing;
  const wanted = () => `${tab}|${selected}|${month}`;
  if (me && wanted() !== drawn) {
    drawn = null;
    root.replaceChildren(...frame(skeleton()));
  }
  try {
    ({ user: me, settings, unread, team } = await api('/me'));
  } catch {
    me = null;
  }
  if (mine !== drawing) return;
  if (!me) { profileOpen = false; selected = null; drawn = null; visited.length = 0; root.replaceChildren(loginPage()); flash = null; return; }

  const tabs = tabsFor();
  if (me.must_change_password) tab = 'Profile';
  else if (!tabs.includes(tab)) tab = 'Dashboard';

  let content;
  try {
    content = await pages[tab]();
  } catch (e) {
    content = [h('div', { class: 'message error' }, e.message)];
  }
  if (mine !== drawing) return;
  drawn = wanted();
  root.replaceChildren(...frame(
    message(),
    me.must_change_password ? h('div', { class: 'message' }, 'Please choose your own password to continue.') : null,
    content.filter(Boolean)));
  flash = null;
}
render();
