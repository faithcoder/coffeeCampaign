import { randomBytes } from 'node:crypto';
import { openDatabase } from '../server/db.js';
import { addStaff, owner } from '../server/staff.js';
if (!process.stdout.isTTY) throw Error('Use a private interactive SSH terminal.');
const pool = openDatabase();
try {
  const password = randomBytes(24).toString('base64url');
  await addStaff(pool, { email: owner, password });
  console.log(`Save in your password manager. Shown once.\n${owner}\n${password}`);
} finally {
  await pool.end();
}
