import { openDatabase } from '../server/db.js';
import { fixtures } from '../server/testing/fixtures.js';
import { systemClock } from '../server/testing/clock.js';
const pool = openDatabase();
const connection = await pool.getConnection();
try {
  await connection.beginTransaction();
  for (const record of fixtures(systemClock))
    await connection.execute('INSERT IGNORE INTO fixture_records (kind,id,payload) VALUES (?,?,?)', [
      record.kind,
      record.id,
      JSON.stringify(record.payload),
    ]);
  await connection.commit();
  console.log(
    'Fictional Test fixtures stored; existing records preserved. These are development fixtures, not production domain tables.',
  );
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  connection.release();
  await pool.end();
}
