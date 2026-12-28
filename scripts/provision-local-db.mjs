import mysql from 'mysql2/promise';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
await mkdir('private', { recursive: true, mode: 0o700 });
const adminPassword = randomBytes(32).toString('hex');
const appPassword = randomBytes(32).toString('hex');
const connection = await mysql.createConnection({ host: '127.0.0.1', user: 'root' });
try {
  await connection.query('CREATE DATABASE campaign_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs');
  await connection.query("CREATE USER 'campaign_test'@'localhost' IDENTIFIED BY ?", [appPassword]);
  await connection.query("GRANT ALL PRIVILEGES ON campaign_test.* TO 'campaign_test'@'localhost'");
  // Persist recovery credentials before changing the fresh installation's root password.
  await writeFile('private/mysql-admin.json', JSON.stringify({ user: 'root', password: adminPassword }), {
    flag: 'wx',
    mode: 0o600,
  });
  await connection.query("ALTER USER 'root'@'localhost' IDENTIFIED BY ?", [adminPassword]);
  const env = await readFile('.env', 'utf8');
  await writeFile(
    '.env',
    env.replace(
      /^TEST_DATABASE_URL=.*$/m,
      `TEST_DATABASE_URL=mysql://campaign_test:${appPassword}@127.0.0.1:3306/campaign_test`,
    ),
    { mode: 0o600 },
  );
  console.log('Dedicated Test database provisioned. Random credentials stored privately; root password set.');
} finally {
  await connection.end();
}
