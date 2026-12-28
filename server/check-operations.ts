import { openDatabase } from './db.js';
import { checkOperations } from './operations.js';

async function main() {
  const pool = openDatabase();
  try {
    const result = await checkOperations(pool);
    console.log(JSON.stringify(result));
    if (result.alerts.length) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
main().catch(() => {
  console.error('Unable to check Test configuration or database.');
  process.exitCode = 2;
});
