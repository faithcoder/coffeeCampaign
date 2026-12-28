import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { Pool, RowDataPacket } from 'mysql2/promise';

async function readManifest() {
  const names = (await readdir('migrations')).filter((name) => name.endsWith('.sql')).sort();
  if (names.length < 50 || names.some((name, i) => !name.startsWith(`${String(i + 1).padStart(3, '0')}_`))) {
    throw new Error('Incomplete release migrations');
  }
  return Promise.all(
    names.map(async (name) => ({
      name,
      checksum: createHash('sha256')
        .update(await readFile(`migrations/${name}`))
        .digest('hex'),
    })),
  );
}

// Release files are immutable for the process lifetime. Check the database on every probe.
export function readiness(pool: Pool) {
  let manifest: Awaited<ReturnType<typeof readManifest>> | undefined;
  return async () => {
    manifest ??= await readManifest();
    const [applied] = await pool.query<RowDataPacket[]>('SELECT name,checksum FROM schema_migrations');
    const checksums = new Map(applied.map((row) => [row.name, row.checksum]));
    return manifest.every((file) => checksums.get(file.name) === file.checksum);
  };
}
