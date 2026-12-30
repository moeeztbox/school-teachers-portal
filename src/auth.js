const crypto = require('node:crypto');

const SESSION_MS = 12 * 60 * 60 * 1000;

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const actual = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(actual, Buffer.from(hash, 'hex'));
}

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(sha256(token), userId, Date.now() + SESSION_MS);
  return token;
}

// DEMO HOSTING ONLY (Vercel): several copies run at once, each with its own temporary database, so a
// session saved in one is unknown to the others. With a shared secret, the sign-in is carried in a
// signed token that every copy can check, and nothing needs to be stored.
const sign = (body, secret) => crypto.createHmac('sha256', secret).update(body).digest('hex');

function signSession(email, secret) {
  const body = Buffer.from(JSON.stringify([email, Date.now() + SESSION_MS])).toString('hex');
  return `${body}_${sign(body, secret)}`;
}

function userForSigned(db, token, secret) {
  const [body, mac] = String(token || '').split('_');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body, secret));
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), expected)) return null;
  const [email, expires] = JSON.parse(Buffer.from(body, 'hex').toString());
  if (expires < Date.now()) return null;
  return db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(email) || null;
}

// The website sends a cookie; a future mobile app can send "Authorization: Bearer <token>".
function readToken(req) {
  const bearer = /^Bearer (\w+)$/.exec(req.headers.authorization || '');
  if (bearer) return bearer[1];
  const cookie = /(?:^|;\s*)session=(\w+)/.exec(req.headers.cookie || '');
  return cookie ? cookie[1] : null;
}

function userForToken(db, token) {
  if (!token) return null;
  return db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
    )
    .get(sha256(token), Date.now()) || null;
}

module.exports = { SESSION_MS, hashPassword, verifyPassword, sha256, createSession, readToken, userForToken, signSession, userForSigned };
