import { openDatabase } from './db.js';
import { createApp } from './app.js';
import { readConfig } from './config.js';
const config = readConfig();
if (!process.env.TRUSTED_PROXY_CIDRS)
  console.warn('Proxy trust is not configured; forwarded client headers are ignored.');
const database = openDatabase();
const server = createApp(database).listen(config.port, config.host, () =>
  console.log(`Test application listening at http://${config.host}:${config.port}`),
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () =>
    server.close(() => {
      void database.end();
    }),
  );

import { runTestWorker } from './deliveries.js';
import { queueReminders } from './reminders.js';
let running = false,
  nextReminder = 0;
const timer = setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await runTestWorker(database);
    if (Date.now() >= nextReminder) {
      nextReminder = Date.now() + 60000;
      await queueReminders(database);
    }
  } catch {
    console.error('Delivery worker error. Check database migrations and configuration.');
  } finally {
    running = false;
  }
}, 5000);
timer.unref();
server.once('close', () => clearInterval(timer));
