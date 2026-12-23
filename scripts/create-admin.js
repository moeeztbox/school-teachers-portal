// Usage: npm run create-admin -- "Full Name" admin@yourschool.com
const crypto = require('node:crypto');
const { openDb } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { today } = require('../src/lib');

const [name, email] = process.argv.slice(2);
if (!name || !email) {
  console.error('Usage: npm run create-admin -- "Full Name" admin@yourschool.com');
  process.exit(1);
}
const password = crypto.randomBytes(9).toString('base64url');
openDb()
  .prepare(
    `INSERT INTO users (employee_code, name, email, role, joining_date, password_hash)
     VALUES (?, ?, ?, 'admin', ?, ?)`,
  )
  .run(`ADM-${Date.now()}`, name, email.toLowerCase(), today(), hashPassword(password));
console.log(`Admin created.\nEmail: ${email.toLowerCase()}\nTemporary password: ${password}`);
