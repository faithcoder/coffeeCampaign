import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
export type Database = Pool | PoolConnection;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Legacy queries select different columns and convert MariaDB JSON fields dynamically.
export type SqlRow = Record<string, any>;
export async function rows<T = SqlRow>(
  db: Database,
  sql: string,
  args: import('mysql2').ExecuteValues[] = [],
): Promise<T[]> {
  const [result, fields] = await db.execute<RowDataPacket[]>(sql, args);
  // MariaDB exposes JSON as text. Preserve the object shape returned by MySQL.
  for (const field of fields ?? []) {
    if (!['payload', 'detail', 'configuration'].includes(field.orgName)) continue;
    for (const row of result)
      if (typeof row[field.name] === 'string') row[field.name] = JSON.parse(row[field.name]);
  }
  return result as T[];
}
export async function transaction<T>(
  pool: Pool,
  fn: (db: PoolConnection) => Promise<T>,
  isolation?: 'read committed',
): Promise<T> {
  const db = await pool.getConnection();
  try {
    if (isolation) await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await db.beginTransaction();
    const result = await fn(db);
    await db.commit();
    return result;
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: string[],
  ) {
    super(message);
  }
}
