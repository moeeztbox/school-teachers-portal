# School Teachers Portal: project record

The one place that says what this platform is, which rules it follows and what has been done.
**Update it with every change**, so that any person or Claude session can carry on from here.

Last updated: 2026-12-30

## What it is

A website for the **staff of one school**: attendance, leaves, timetable, salary and notices.
It is a new system. It is not for students or parents.

The school is **National Public High School** and the portal is called **Teacher Portal**.

## Design

Keep new screens in this style.

- Themes: Light (default), Dark, and Auto (dark 18:00 to 06:00 Karachi time). The choice is saved on the device. Use the colour variables in `public/styles.css` so new screens work in both.
- Sign out is red and lives at the bottom of the Profile panel only.
- The Profile panel follows the layout of the profile panel in Get Work Done (the owner's reference), in this school's colours.

- Images: `public/img/logo.jpg` (school logo) and `public/img/school.jpg` (school building), both supplied by the owner.
- Colours come from the logo: navy `#2e3192`, blue `#0b87c9`, yellow `#ffe500`, white. They are set at the top of `public/styles.css`.
- Mottos from the building: "Knowledge is Power" and "We Build Minds".
- Sign-in: building photo beside the logo and form (photo on top on phones).
- Inside: one navy left navbar with the logo and school name on top (yellow line under it), the menu, then Notifications (with unread count) and the profile button at the bottom. No top bar. On phones it becomes a block on top with a scrolling menu.
- Dashboard: greeting banner, four large shortcut buttons, numbers, then a two-column grid of graphs, classes and notices (one column on phones). Graphs must look realistic: a scale with gridlines, and demo figures that vary like real records. Graphs are plain SVG in `public/app.js`, no chart library. Attendance colours: green on time, amber late, red absent, blue leave, always with a written label.
- Pages use the full width, starting at the left next to the menu. Do not centre the content in a narrow column.
- A back arrow at the top left returns to the previous screen.
- Loading: a grey skeleton while a page is fetched, and a spinner over the screen for sign in, sign out and saving. New actions should go through `act()` in `public/app.js` to get the spinner.
- The owner wants it easy to use and good looking, on computers and phones.

## Who uses it

For now there are **three accounts only** (demo data):

| Account | Email | Role in the code |
|---|---|---|
| Owner | admin@demo.school | `admin` |
| Teacher | teacher1@demo.school | `teacher` |
| Coordinator of Wing 1 | coordinator@demo.school | `teacher`, with the coordinator position |

The demo password is in [README.md](README.md). Do not add more accounts until the owner of the project asks.

The code also supports two more roles, `hr` and `accounts`. No account uses them at the moment.

| What | Owner (`admin`) | `hr` | `accounts` | `teacher` |
|---|---|---|---|---|
| Own attendance, leaves, timetable, payslips | Yes | Yes | Yes | Yes |
| See other staff's attendance | Yes | Yes | Yes | No |
| Correct attendance, upload device file | Yes | Yes | No | No |
| Approve or reject leave | Yes | Yes | No | No |
| Edit timetables, notices, holidays | Yes | Yes | No | No |
| See the staff list | Yes | Yes | Yes | No |
| Add, edit, remove staff, reset passwords | Everyone | Teachers only | No | No |
| Set salaries, generate payslips | Yes | No | Yes | No |
| Change school settings | Yes | No | No | No |

**Temporary:** the sign-in screen has an **i** icon that shows the demo emails and password to anyone who opens it. **Remove it before the portal goes online or gets real data** (`loginHelp` in `public/app.js`, `.login-help` in `public/styles.css`). The details are typed into the code, so they do not follow a password change.

## Demo data

`scripts/seed.js` fills an empty database with made-up attendance (six months and this month, with varying times and pay), leave requests, a weekly timetable for the teacher, salaries, payslips, notices and holidays. It adds no accounts beyond the three above, and puts the teacher in Wing 1 under the coordinator. The holiday dates are samples; check them before real use.

## Pages

| Page | What is on it |
|---|---|
| Dashboard | Greeting, shortcuts, today's arrival time and this month's numbers, graphs (this month's attendance ring, last 6 months, leave used, net pay), today's classes, 5 latest notices |
| Attendance | Month view per person; add a time by hand; upload the device's CSV file |
| Leaves | Balances, apply, cancel a pending request; staff requests to approve or reject |
| Timetable | Monday to Saturday tabs; the chosen day shows every period in order, with free periods (opens on today, Sunday opens Monday); add or remove |
| Salary | Payslips with print / save as PDF; monthly salary; generate payslips |
| Notices | Notices for all staff and this year's holidays; owner and HR send a notice to everyone or one person |
| Notifications | Everything sent to all staff or to you, including leave decisions; the navbar shows the unread count |
| Profile (panel from the right) | Name, email and role; theme; my details; school; change password; Sign out at the bottom. Owner also has a profile picture link, and no employee code or joining date. Teachers also have "My activity" shortcuts |
| Staff | Staff list and accounts (hidden from teachers) |
| Organization | Chart of Principal, Vice Principal and wings with their coordinator and teachers; owner sets positions and wings (owner and HR can see it) |
| Settings | School settings, leave policy, holidays, theme (owner only) |

## Rules

### Attendance
- The first time of the day is "came", the last is "left".
- School starts 08:00. Arriving more than 10 minutes after that is **late**. "Present" counts late days too.
- Weekly off is Sunday. Holidays and weekly off are not counted as absent.
- A past working day with no time and no approved leave is **absent**.
- A time cannot be added for a future date.
- Only the owner can correct their own attendance.
- Device file columns: `employee_code, datetime` (or `employee_code, date, time`). Dates like 05/03/2026 are day/month/year. Repeated records are skipped.
- The portal never stores fingerprints.
- The end time (14:00) is saved in Settings but not used in any calculation.

### Leaves
- Starting policy per year: Casual 10, Sick 8, Annual 14 (paid), Unpaid 30 (not paid). The owner can change these, add types, and set "most days in one request" and "apply days early" (0 = no limit) in Settings. A type with requests cannot be deleted.
- Approving or rejecting a request notifies that person.
- Only working days are counted.
- One request cannot cross into a new year, or overlap a pending or approved request.
- Pending requests are held against the balance.
- A person can cancel only their own pending request.
- Only the owner can approve their own leave.

### Timetable
- Periods 1 to 12. A teacher, or a class, cannot be in two places in the same period.

### Salary
- Net pay = basic + allowances - deductions - unpaid leave, and never below 0.
- Unpaid leave costs basic / 30 per day.
- Absent days are shown on the payslip but **not** deducted.
- Payslips are made only for active staff who have a salary set and had joined by that month.
- Generating a month again replaces its payslips.

### Accounts and security
- The owner (or HR, for teachers) can type a password when adding or resetting an account, or leave it empty to generate one. A forgotten password is handled this way: the teacher asks the owner.
- A new or reset account gets a temporary password, shown once. It must be changed before anything else works.
- Passwords need 8 or more characters and are stored hashed.
- 5 wrong passwords lock that email, from that address, for 10 minutes.
- A sign-in lasts 12 hours.
- On Vercel only, the sign-in is a signed token instead of a saved session, because several copies of the site run at once. The key comes from `SESSION_SECRET`, or from Vercel's own project and deployment ids. Signing out or changing a password there does not end other sign-ins early.
- "Remove" turns an account off. Its old records are kept.
- The owner cannot change their own role or turn off their own account.

## Organization

- Order: Principal, then Vice Principal, then coordinators, then teachers. The Vice Principal heads the coordinators.
- A wing has a name, its classes (for example "Class 1 to 5"), one coordinator and its teachers. A teacher is in one wing only.
- Position (principal, vice principal, coordinator, teacher) is separate from the sign-in role. Only the coordinator position gives extra access.
- A coordinator (the person set as a wing's coordinator) can, for the teachers in that wing: see attendance and timetable, see leave requests and approve or reject them, and is notified when one applies. The Dashboard shows a "My wing" list. They cannot see salaries, correct attendance, edit timetables or send notices. The Vice Principal and Principal positions give no extra access yet.
- Only one principal. Changing a person's position removes them from the wing they led or belonged to.
- A profile picture is an https link to an image (owner only).

## How it is built

- Node.js 22.13 or newer, Express 5, SQLite (built into Node). Plain HTML, CSS and JavaScript, no build step.
- On a computer the database is `data/portal.db`. On Vercel it is temporary.
- The database is **not** on GitHub, so each computer or session has its own data.

| File | Purpose |
|---|---|
| `src/server.js` | Starts the site on port 3000 |
| `src/app.js` | All API routes and permissions |
| `src/auth.js` | Passwords and sign-in sessions |
| `src/db.js` | Database tables and default settings |
| `src/lib.js` | Dates, attendance rules, device file import |
| `public/` | The website |
| `api/index.js`, `vercel.json` | Runs the portal on Vercel |
| `scripts/seed.js` | Demo data for an empty database |
| `scripts/create-admin.js` | First owner account for real use |
| `scripts/sync-to-my-computer.bat` | Fetches GitHub changes to the Windows folder every 5 minutes |
| `test/api.test.js` | Tests (`npm test`) |

How to run it, and what to do before real use, is in [README.md](README.md).

## Reference

The owner shared https://getworkdone.duckdns.org:8444/admin/settings as an example of settings an organization may need. Reviewed 2026-12-30 in the owner's Chrome. Its profile panel has been followed. Its profile also has email notification switches and signed-in devices, which this portal does not have. Its settings page has organization name and timezone, start time, a leave policy editor (notice and supporting documents, working week, holidays, change dates) and an HR system connection; only the parts listed above exist here.

## Not built yet

- Direct connection to the attendance device
- Sending email
- Android and iOS apps
- Students and parents

## Working rules for Claude sessions

The project owner works with two sessions: a **cloud session** and a **local session** on their Windows computer. This file is how each one knows what the other did.

1. **Before any work:** pull the latest `main` from GitHub and read this file.
2. **Do only what the owner asks.** They will say what to add next.
3. **After a change:** run `npm test`, update the sections above, and add a line to the change history.
4. **Then commit and push to `main`.** The owner has asked for this. Work left on another branch or not pushed is invisible to the other session and to Vercel.
5. Never put real staff data or secret keys in this repository.

## Live site (Vercel)

- Site: https://school-teachers-portal.vercel.app
- Vercel project: `school-teachers-portal` under https://vercel.com/moeeztboxs-projects
- Every push to `main` is deployed automatically.
- `api/index.js` and `vercel.json` are only for Vercel. Locally the portal still runs with `npm start`.
- **The live site is a demo.** Vercel has no permanent disk, so anything entered there is lost when Vercel restarts it, and because several copies run at once, something added on the live site may show on one screen and not on the next. A hosted database is needed before real use.
- The **i** icon is on the live site too, so anyone with the link can sign in as owner.

## Change history

Newest first. Write the date, where the work was done, and what changed.

| Date | Where | Change |
|---|---|---|
| 2026-12-30 | Windows computer | Added a demo coordinator account for Wing 1 |
| 2026-12-30 | Windows computer | Fixed sign-in on the live site; coordinators can see their wing and decide its leave requests |
| 2026-12-30 | Windows computer | Organization page with positions and wings; shorter profile panel; owner can add a picture link |
| 2026-12-30 | Windows computer | Profile became a panel like the reference site |
| 2026-12-30 | Windows computer | Logo, notifications and profile moved into the left navbar; Sign out moved into Profile |
| 2026-12-30 | Windows computer | Profile page, password typed twice, themes, red sign out, notifications, admin-set passwords, leave policy and holiday settings |
| 2026-12-30 | Windows computer | Graphs got scales and gridlines and cover six months; demo figures vary |
| 2026-12-30 | Windows computer | Renamed Home to Dashboard and added graphs |
| 2026-12-30 | Windows computer | Added loading skeletons and spinners |
| 2026-12-30 | Windows computer | Added fuller demo data and Monday to Saturday timetable tabs |
| 2026-12-30 | Windows computer | Pages now use the full width; added a back arrow |
| 2026-12-30 | Windows computer | New design with the school logo, building photo and logo colours; school name set to National Public High School |
| 2026-12-23 | Windows computer | Deployed to https://school-teachers-portal.vercel.app |
| 2026-12-23 | Windows computer | Set up for Vercel (demo data); agreed the two-session workflow |
| 2026-12-23 | Windows computer | Added a temporary **i** icon on the sign-in screen that shows the demo sign-in details |
| 2026-12-23 | Windows computer | Added this file and `CLAUDE.md` |
| 2026-12-23 | Windows computer | Kept only the owner and teacher demo accounts; removed the HR, accounts and second teacher accounts |
| 2026-12-23 | Windows computer | Ran the portal locally; added `.claude/launch.json` |
| 2026-12-23 | GitHub (Claude) | Added the Windows script that keeps a local folder in sync |
| 2026-12-23 | GitHub (Claude) | First version of the portal |
