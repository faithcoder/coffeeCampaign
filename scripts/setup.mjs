import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
const template = await readFile('.env.example', 'utf8');
try {
  await writeFile(
    '.env',
    template
      .replace('TEST_SIGNING_SECRET=', `TEST_SIGNING_SECRET=${randomBytes(32).toString('hex')}`)
      .replace('TEST_ENCRYPTION_KEY=', `TEST_ENCRYPTION_KEY=${randomBytes(32).toString('hex')}`),
    { flag: 'wx', mode: 0o600 },
  );
  console.log('Created .env. Configure a dedicated local Test MySQL database before migration.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Existing .env preserved.');
}
await mkdir('private/test', { recursive: true, mode: 0o700 });
