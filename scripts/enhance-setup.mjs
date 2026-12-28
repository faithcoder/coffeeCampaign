import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const storage = join(homedir(), 'cafe-test-data');
const key = () => randomBytes(32).toString('hex');
const config = `NODE_ENV=production
APP_MODE=test
LOCAL_DEMO_ADMIN=false
APP_URL=https://campaign.eyhost.top
HOST=0.0.0.0
PORT=3001
TRUSTED_PROXY_CIDRS=
TEST_DATABASE_URL=mysql://replace_user:replace_password@127.0.0.1:3306/replace_database
TEST_DATABASE_SOCKET=
TEST_STORAGE_ROOT="${storage}"
TEST_SIGNING_SECRET=${key()}
TEST_ENCRYPTION_KEY=${key()}
TEST_VOUCHER_EMAIL_OWNER=app
`;
try {
  await writeFile('.env', config, { mode: 0o600, flag: 'wx' });
  await mkdir(storage, { recursive: true, mode: 0o700 });
  console.log(
    'Created a private Test configuration. Set MySQL credentials and trusted proxy addresses in .env.',
  );
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error('Existing .env preserved. Check the settings in docs/enhance.md.');
  process.exitCode = 1;
}
