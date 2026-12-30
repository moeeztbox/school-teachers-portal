// Entry point on Vercel only. On your own computer use `npm start` (src/server.js).
//
// DEMO SETUP: Vercel has no permanent disk, so the database lives in a temporary folder.
// It is filled with demo data each time Vercel starts a new copy, and changes made on the
// live site are lost. Move to a hosted database before using real data.
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');

process.env.TZ = 'Asia/Karachi'; // Vercel runs on UTC; dates should follow the school's day
process.env.DB_FILE = process.env.DB_FILE || path.join(os.tmpdir(), 'portal.db');

const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

const db = openDb();
if (!db.prepare('SELECT 1 FROM users').get()) require('../scripts/seed');

// Every copy must sign with the same key. Set SESSION_SECRET in Vercel to choose your own.
const sessionSecret = process.env.SESSION_SECRET || crypto.createHash('sha256')
  .update(`portal-demo|${process.env.VERCEL_PROJECT_ID}|${process.env.VERCEL_DEPLOYMENT_ID}`).digest('hex');

const app = createApp(db, { sessionSecret });
app.set('trust proxy', 1); // so the wrong-password lock sees the visitor's address, not Vercel's
module.exports = app;
