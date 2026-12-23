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

module.exports = { SESSION_MS, hashPassword, verifyPassword, sha256, createSession, readToken, userForToken };
