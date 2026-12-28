import { writeFile, readFile } from 'node:fs/promises';
import { openDatabase } from '../server/db.js';
import { rows } from '../server/sql.js';
import assert from 'node:assert/strict';
const db = openDatabase();
try {
  const state = {
    vouchers: await rows(db, 'SELECT id,state FROM vouchers ORDER BY id'),
    redemptions: await rows(
      db,
      'SELECT id,reference,bill_poisha,discount_poisha FROM redemptions ORDER BY id',
    ),
    fixtures: await rows(db, 'SELECT kind,id FROM fixture_records ORDER BY kind,id'),
  };
  if (process.argv[2] === 'snapshot') {
    await writeFile('private/persistence-check.json', JSON.stringify(state), { mode: 0o600 });
    console.log('Persistence snapshot saved.');
  } else {
    assert.deepEqual(state, JSON.parse(await readFile('private/persistence-check.json', 'utf8')));
    console.log('Database restart preserved all vouchers, redemptions and fixture records.');
  }
} finally {
  await db.end();
}
