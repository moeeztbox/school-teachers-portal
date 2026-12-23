# School Teachers Portal

A website where school staff see their attendance, leaves, timetable, salary and notices.

## Run it on Windows

1. Install **Node.js 22.13 or newer** (the LTS version from https://nodejs.org) and **Git**.
2. Open the project folder in a terminal and run these one at a time:

```
npm install
npm run seed
npm start
```

3. Open http://localhost:3000

`npm run seed` adds **made-up demo data**. Demo password for all accounts: `Demo@1234`

| Email | Role |
|---|---|
| admin@demo.school | Principal / owner (everything) |
| hr@demo.school | HR (teachers, attendance, leaves, timetable, notices) |
| accounts@demo.school | Accounts (salaries and payslips) |
| teacher1@demo.school | Teacher (own records only) |

## Using it with real staff

Do **not** use the demo data. Stop the server, delete the `data` folder, then:

```
npm run create-admin -- "Your Name" you@yourschool.com
npm start
```

Sign in with the temporary password shown, choose your own, then add staff on the **Staff** page.

## Attendance device

Until the device is connected, HR uploads its export as a CSV file on the **Attendance** page:

```
employee_code,datetime
103,2026-03-05 07:55
103,2026-03-05 14:02
```

`employee_code` must be the same as the staff member's ID on the device.
The portal never needs or stores fingerprints.

## Rules used now (please check them)

- School starts 08:00, late after 10 minutes, Sunday off (change on the **Settings** page).
- Leaves per year: Casual 10, Sick 8, Annual 14, Unpaid 30.
- Unpaid leave costs basic salary / 30 per day. Absent days are shown on the payslip but **not** deducted.

## Before putting it on the internet

- Host it with HTTPS and set `NODE_ENV=production`.
- Back up the `data` folder every day. It holds all records and is not uploaded to GitHub.

## Not built yet

Direct device connection, email sending, Android/iOS apps, students and parents.

## Tests

```
npm test
```

## Keep a folder on your computer up to date

Double-click `scripts/sync-to-my-computer.bat` once (needs Git). It copies the code into
`D:\WORK\SCHOOL TEACHERS PORTAL` and fetches changes from GitHub every 5 minutes.
To stop it, run `schtasks /delete /tn SchoolPortalSync`.
If you edit files in that folder yourself, updates may stop until the edits are committed or undone.
