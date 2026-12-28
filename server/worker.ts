import { queueReminders } from './reminders.js';
import { openDatabase } from './db.js';
import { runTestWorker } from './deliveries.js';
const db = openDatabase();
try {
  await queueReminders(db);
  console.log(`Processed ${await runTestWorker(db)} Test jobs.`);
} finally {
  await db.end();
}
