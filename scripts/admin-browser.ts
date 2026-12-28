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
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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
  const email = `${randomUUID()}@example.test`,
    password = randomUUID();
  await addStaff(db, { email, password }, admin.id);
  await page.goto(`${base}/staff`);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const queues = page.getByRole('heading', { name: 'Work queues' });
  await queues.waitFor();
  for (const hours of ['168', '720', '24']) {
    const response = page.waitForResponse((r) => r.url().endsWith(`dashboard?hours=${hours}`));
    await page.getByLabel('Dashboard date range').selectOption(hours);
    assert.equal((await response).status(), 200);
    await queues.waitFor();
  }
  const nav = page.getByRole('navigation', { name: 'Administration' });
  await nav.getByRole('button', { name: /Requests/ }).click();
  await page.getByLabel('Search requests').fill('SYNC-REVIEW-');
  await expect(page.getByLabel(/Select invoice SYNC-REVIEW-/)).toHaveCount(2);
  const requests = page.getByRole('table', { name: 'Requests' });
  await expect(requests.locator('thead th').first()).toHaveText('Invoice number');
  await expect(requests).not.toContainText('C-0912');
  await expect(requests.getByText('+8801700000000')).toHaveCount(2);
  await requests.getByText('SYNC-REVIEW-101', { exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('C-0912', { exact: true })).toHaveCount(1);
  await expect(dialog.getByRole('button', { name: 'Approve', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Reject', exact: true })).toBeEnabled();
  await expect(dialog.locator('input')).toHaveCount(0);
  await expect(dialog).not.toContainText('Payment');
  await page.setViewportSize({ width: 320, height: 760 });
  assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByLabel('Select invoice SYNC-REVIEW-101').check();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel(/Select pending on this page/).check();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Approve selected (2)' }).click();
  const confirm = page.getByRole('button', { name: 'Confirm approval (2)' });
  await expect(dialog.locator('input')).toHaveCount(0);
  await expect(confirm).toBeEnabled();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await confirm.click();
  await expect(
    page.getByText('2 requests approved. Vouchers issued. Queued email for 2 and SMS for 2.'),
  ).toBeVisible();
  await expect(page.getByLabel(/Select invoice SYNC-REVIEW-/)).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByLabel('Filter by status').selectOption('issued');
  await requests.getByText('SYNC-REVIEW-101', { exact: true }).click();
  await dialog.getByRole('link', { name: /HC-/ }).click();
  await expect(dialog.getByText('SYNC-REVIEW-101', { exact: true })).toBeVisible();
  await dialog.getByRole('link', { name: 'View customer' }).click();
  await expect(dialog.locator('.customerHistory a').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.getByRole('button', { name: /Add customer|Issue another voucher/ })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Vouchers' }).click();
  const recipient = `${randomUUID()}@example.test`;
  for (const repeat of [false, true]) {
    await page.getByRole('button', { name: 'Issue voucher', exact: true }).click();
    if (repeat) {
      await dialog.getByRole('button', { name: 'Issue another voucher' }).click();
      await dialog.getByLabel('Find a customer').fill(recipient);
      await dialog.getByText(recipient, { exact: true }).click();
      await expect(dialog.getByLabel('Mobile number')).toHaveValue('+8801712345012');
    } else {
      await dialog.getByLabel('Email', { exact: true }).fill(recipient);
      await dialog.getByLabel('Mobile number').fill('01712345012');
      await dialog.getByLabel('Customer name (optional)').fill('Directory customer');
    }
    await dialog.getByLabel('Use a custom invoice').check();
    await dialog.getByLabel('Custom invoice number').fill(randomUUID());
    await dialog.getByLabel('Internal reason').fill('Drill exception');
    await dialog.locator('select').selectOption({ index: 1 });
    await dialog.getByLabel(/I approve this exception/).check();
    await page.setViewportSize({ width: 360, height: 760 });
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await dialog.getByRole('button', { name: 'Issue voucher and notify customer' }).click();
    await expect(dialog.getByText(/· Queued/)).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await page.setViewportSize({ width: 1440, height: 960 });
  }
  const [manual] = await rows(
    db,
    'SELECT COUNT(DISTINCT u.id) AS people,COUNT(DISTINCT v.code) AS codes FROM users u JOIN vouchers v ON v.user_id=u.id WHERE u.email=?',
    [recipient],
  );
  assert.equal(Number(manual.people), 1);
  assert.equal(Number(manual.codes), 2);
  await nav.getByRole('button', { name: 'Partners', exact: true }).click();
  await page.getByRole('link', { name: 'Branches', exact: true }).click();
  await page.getByLabel('Search branches').fill('Browser Café Updated');
  await page.getByRole('table', { name: 'Branches' }).getByRole('button').first().click();
  await expect(dialog.getByLabel('Branch name', { exact: true })).toHaveValue('Browser Café Updated');
  await expect(dialog.getByText(/Verified contact:/)).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Partner mobile sign-in' })).toBeVisible();
  await expect(dialog).toContainText('Choose a team member');
  const account = dialog.getByRole('combobox', { name: 'Partner account' });
  await account.selectOption({ index: 1 });
  page.once('dialog', async (prompt) => prompt.accept());
  await dialog.getByRole('button', { name: 'Link verified number for sign-in' }).click();
  await expect(dialog.getByText(/Mobile sign-in enabled for/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await nav.getByRole('button', { name: 'Settings' }).click();
  const roles = page.getByRole('group', { name: 'Account type' });
  await roles.getByRole('button', { name: 'Customers' }).click();
  await page.getByLabel('Search customers').fill(recipient);
  await expect(page.locator('.memberRecord').getByText(recipient, { exact: true })).toBeVisible();
  await expect(page.locator('.memberRecord button')).toHaveCount(0);
  await roles.getByRole('button', { name: 'Administrators' }).click();
  const directory = page.getByLabel('Search administrators');
  await directory.fill(email);
  await expect(page.locator('.memberRecord')).toHaveCount(1);
  await directory.fill(recipient);
  await page.getByRole('button', { name: 'Check account type' }).click();
  await expect(page.getByText(/Customer account. Sign in by code/)).toBeVisible();
  await directory.clear();
  const activeAdmins = await rows(
    db,
    "SELECT id FROM users WHERE role='admin' AND email NOT LIKE 'removed:%'",
  );
  await expect(page.locator('.memberRecord')).toHaveCount(activeAdmins.length);
  await page.getByRole('button', { name: 'Add user', exact: true }).click();
  const added = `${randomUUID()}@example.test`;
  await page.getByLabel('Email', { exact: true }).fill(added);
  await page.getByLabel('Initial password').fill(randomUUID());
  await page.getByRole('button', { name: 'Add administrator' }).click();
  const row = page
    .locator('div.history')
    .filter({ has: page.getByText(added, { exact: true }) })
    .last();
  await row.getByRole('button', { name: 'Remove', exact: true }).click();
  await row.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(page.getByText(`Removed ${added}.`, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Email & SMS' }).click();
  await page.getByRole('button', { name: 'Email templates' }).click();
  await page.getByLabel('Message template').selectOption({ label: 'Voucher ready' });
  await page.getByRole('button', { name: 'Add template' }).click();
  await page.getByLabel('Template name').fill('Weekend reminder');
  await page.getByLabel('Subject', { exact: true }).fill('Weekend voucher');
  await page.getByRole('button', { name: 'Save template' }).click();
  await expect(page.getByText(/Template saved/)).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Use for future messages' }).click();
  await expect(page.getByText(/Active template updated/)).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Email templates' }).click();
  await page.getByLabel('Message template').selectOption({ label: 'Voucher ready' });
  await expect(page.getByLabel('Subject', { exact: true })).toHaveValue('Weekend voucher');
  await page.getByRole('button', { name: 'SMS templates' }).click();
  await page.getByLabel('Message template').selectOption({ label: 'Shop verification' });
  await page.getByLabel('Message text').fill('{posCode} {name} {phone} BDT {amount}');
  await page.getByRole('button', { name: 'Preview with sample data' }).click();
  await expect(page.getByText('HC-7K4M Demo Customer 01700000000 BDT 400.00')).toBeVisible();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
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
      `Audit overflow ${width}`,
    );
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
  server.close();
  await db.end();
}
