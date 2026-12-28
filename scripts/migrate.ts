import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { openDatabase } from '../server/db.js';
const pool = openDatabase();
const connection = await pool.getConnection();
try {
  const [locks] = await connection.query<RowDataPacket[]>(
    "SELECT GET_LOCK('campaign_migrations', 10) AS acquired",
  );
  if (locks[0].acquired !== 1) throw new Error('Migration lock unavailable');
  await connection.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(255) PRIMARY KEY, checksum CHAR(64) NOT NULL, applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)) ENGINE=InnoDB',
  );
  for (const name of (await readdir('migrations')).filter((x) => x.endsWith('.sql')).sort()) {
    const sql = await readFile(`migrations/${name}`, 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const [existing] = await connection.execute<RowDataPacket[]>(
      'SELECT checksum FROM schema_migrations WHERE name=?',
      [name],
    );
    if (existing.length) {
      if (existing[0].checksum !== checksum) throw new Error(`Applied migration changed: ${name}`);
      continue;
    }
    // One DDL statement per file. MySQL DDL auto-commits; migrations must be restart-safe.
    await connection.query(sql);
    await connection.execute('INSERT INTO schema_migrations (name,checksum) VALUES (?,?)', [name, checksum]);
    console.log(`Applied ${name}`);
  }
} finally {
  await connection.query("SELECT RELEASE_LOCK('campaign_migrations')");
  connection.release();
  await pool.end();
}
