import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { chromium, expect } from '@playwright/test';
import { browserApp } from './browser-app.js';
import { openDatabase } from '../server/db.js';
import { addStaff } from '../server/staff.js';
import { rows } from '../server/sql.js';

assert(process.env.DRILL_AUTH_PORT && process.env.TEST_DATABASE_SOCKET?.startsWith('/tmp/coffee-drill-'));
const db = openDatabase();
const server = browserApp(db).listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(10000);
  const failures: string[] = [];
  page.on('pageerror', (e) => failures.push(e.message));
  page.on('response', (r) => {
    if (r.url().includes('/api/admin/') && r.status() >= 400) failures.push(r.url());
  });
  const [admin] = await rows(db, "SELECT id FROM users WHERE role='admin' LIMIT 1");
  const email = randomUUID() + '@example.test',
    password = randomUUID();
  await addStaff(db, { email, password }, admin.id);
  await page.goto(base + '/staff');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const queues = page.getByRole('heading', { name: 'Work queues' });
  await queues.waitFor();
  for (const hours of ['168', '720', '24']) {
    const response = page.waitForResponse((r) => r.url().endsWith('dashboard?hours=' + hours));
    await page.getByLabel('Dashboard date range').selectOption(hours);
    assert.equal((await response).status(), 200);
    await queues.waitFor();
  }
  const nav = page.getByRole('navigation', { name: 'Administration' });
  await nav.getByRole('button', { name: 'Settings' }).click();
  const added = randomUUID() + '@example.test';
  await page.getByLabel('Email', { exact: true }).fill(added);
  await page.getByLabel('Initial password').fill(randomUUID());
  await page.getByRole('button', { name: 'Add administrator' }).click();
  const row = page
    .locator('div.history')
    .filter({ has: page.getByText(added, { exact: true }) })
    .last();
  await row.getByRole('button', { name: 'Remove', exact: true }).click();
  await row.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(page.getByText('Removed ' + added + '.', { exact: true })).toBeVisible();
  await nav.getByRole('button', { name: 'Audit' }).click();
  await page.getByLabel('Search audit').fill('admin.removed');
  await page.getByRole('button', { name: 'View details' }).first().click();
  await expect(page.getByRole('dialog')).toContainText(added);
  await page.keyboard.press('Escape');
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByLabel('Search audit')).toBeVisible();
    assert(
      !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)),
      'Audit overflow ' + width,
    );
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
  server.close();
  await db.end();
}
