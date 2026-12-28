import { chromium, expect } from '@playwright/test';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import type { AddressInfo } from 'node:net';
const db = openDatabase(),
  server = createApp(db).listen(0, '127.0.0.1');
await new Promise<void>((resolve) => server.once('listening', resolve));
const port = String((server.address() as AddressInfo).port),
  base = `http://127.0.0.1:${port}`;
Object.assign(process.env, {
  APP_MODE: 'test',
  NODE_ENV: 'development',
  LOCAL_DEMO_ADMIN: 'true',
  HOST: '127.0.0.1',
  PORT: port,
  APP_URL: base,
  TRUSTED_PROXY_CIDRS: '',
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  let challenges = 0;
  page.on('request', (req) => {
    if (req.url().endsWith('/auth/request')) challenges++;
  });
  await page.goto(`${base}/dashboard`);
  for (const typed of [false, true]) {
    await page.goto(`${base}/staff`);
    await page.getByText('Use a verification code').click();
    if (typed) await page.getByLabel('Email address', { exact: true }).fill('admin@example.test');
    await page.getByRole('button', { name: 'Sign in as demo admin' }).click();
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Voucher activity' })).toBeVisible();
    if (!typed) {
      for (const width of [320, 375, 390, 768, 1024, 1280, 1440]) {
        await page.setViewportSize({ width, height: 960 });
        await page.evaluate(() => document.fonts.ready);
        if ([390, 1440].includes(width))
          await page.screenshot({ path: `docs/screenshots/overview-${width}.png`, fullPage: true });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
      await page.getByLabel('Dashboard date range').selectOption('168');
      await expect(page.getByRole('heading', { name: 'Voucher activity' })).toBeVisible();
      await page.getByRole('button', { name: 'Toggle sidebar' }).click();
      await page.getByRole('button', { name: 'Customers', exact: true }).click();
      await expect(page.getByLabel('Search customers')).toBeVisible();
      await expect(page.locator('.recordBox').first()).toBeVisible();
      await page.getByLabel('Search customers').fill('ayesha@example.test');
      await expect(page.locator('.recordBox')).toHaveCount(1);
      await expect(page.locator('.recordBox')).toContainText('ayesha@example.test');
      await page.goBack();
      await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Toggle sidebar' }).click();
      for (const name of [
        'Campaigns',
        'Vouchers',
        'Inbox',
        'Reports',
        'Integrations',
        'Requests',
        'Customers',
        'Partners',
        'Redemptions',
        'Receipts',
        'Payouts',
        'Deliveries',
        'Audit',
        'Settings',
        'Overview',
      ]) {
        await page
          .getByRole('navigation', { name: 'Administration' })
          .getByRole('button', { name, exact: true })
          .click();
        if (['Campaigns', 'Requests', 'Customers', 'Partners', 'Receipts', 'Payouts', 'Audit'].includes(name))
          await expect(page.locator('.pager')).toBeVisible();
        if (name === 'Redemptions') await expect(page.locator('.pagination')).toBeVisible();
        if (name === 'Reports')
          await expect(page.getByRole('table', { name: 'Settlement report' })).toBeVisible();
        if (name === 'Integrations') await expect(page.getByText('Upmind v1', { exact: true })).toBeVisible();
        if (name === 'Inbox') await expect(page.getByRole('table', { name: 'Test messages' })).toBeVisible();
        if (
          name === 'Inbox' &&
          process.env.DRILL_SCREENSHOTS &&
          process.env.TEST_VOUCHER_EMAIL_OWNER === 'app'
        ) {
          await page.getByLabel('Search Test Inbox').fill('ready_voucher');
          await page
            .locator('.recordBox')
            .filter({ hasText: /ready voucher/i })
            .first()
            .getByRole('button')
            .click();
          const dialog = page.getByRole('dialog');
          await expect(dialog).toContainText(/Coupon code: HC-[A-Z0-9]{4,}/);
          await expect(dialog.getByRole('link')).toHaveAttribute('href', '/dashboard');
          await dialog.getByLabel('Close dialog').click();
        }
        if (name === 'Vouchers') {
          await expect(page.getByLabel('Search vouchers')).toBeVisible();
          await page.getByRole('button', { name: 'Issue voucher' }).click();
          await expect(page.getByRole('dialog').locator('select[name=campaignId]')).toBeVisible();
          await expect(page.getByRole('button', { name: 'Issue another voucher' })).toBeVisible();
          await expect(page.getByLabel('Use a custom invoice')).toBeVisible();
          await page.keyboard.press('Escape');
          await page.getByRole('button', { name: 'View details' }).first().click();
          await expect(page.getByRole('dialog', { name: 'Voucher details' })).toBeVisible();
          await page.keyboard.press('Escape');
        }
        if (name === 'Settings') await expect(page.getByLabel('SMTP password')).toBeVisible();
        if (name === 'Deliveries')
          await expect(page.getByRole('table', { name: 'Deliveries' })).toBeVisible();
        if (name === 'Redemptions') {
          await expect(page.locator('tbody tr').first()).toBeVisible();
          await page.setViewportSize({ width: 1440, height: 980 });
          await page.mouse.move(0, 0);
          await page.screenshot({ path: 'docs/screenshots/redemptions-desktop.png' });
          await page.getByRole('button', { name: 'View details' }).first().click();
          await expect(page.getByRole('dialog', { name: 'Redemption details' })).toBeVisible();
          await page.screenshot({ path: 'docs/screenshots/redemption-details.png' });
          await page.keyboard.press('Escape');
          await page.getByRole('button', { name: 'Bill', exact: true }).click();
          await expect(page.locator('th[aria-sort=descending]')).toHaveText('Bill');
          await page.getByRole('button', { name: 'Bill', exact: true }).click();
          await expect(page.locator('th[aria-sort=ascending]')).toHaveText('Bill');
          await page.getByRole('button', { name: 'Filters', exact: true }).click();
          await page.getByLabel('Minimum bill (BDT)').fill('400');
          await page.getByLabel('Maximum bill (BDT)').fill('400');
          await page.getByRole('button', { name: 'Apply filters' }).click();
          await expect(page.locator('table[aria-busy=false] tbody tr').first()).toBeVisible();
          await expect(page.locator('tbody tr').first().locator('td').nth(3)).toContainText('400');
          await page.getByRole('button', { name: 'Clear all' }).click();
          await page.setViewportSize({ width: 390, height: 844 });
          await expect(page.getByRole('button', { name: 'Summary', exact: true })).toBeEnabled();
          await page.screenshot({ path: 'docs/screenshots/redemptions-mobile.png' });
          await page.getByRole('button', { name: 'View details' }).first().click();
          await page.getByRole('button', { name: 'Close dialog' }).click();
        }
        await expect(page.locator('[role=alert]')).toHaveCount(0);
        for (const width of [320, 390, 768, 1280]) {
          await page.setViewportSize({ width, height: 850 });
          expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(
            width,
          );
        }
      }
      await page.setViewportSize({ width: 320, height: 800 });
    }
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Administrator sign-in' })).toBeVisible();
  }
  expect(challenges).toBe(0);
  process.env.LOCAL_DEMO_ADMIN = 'false';
  await page.reload();
  await page.getByText('Use a verification code').click();
  await page.getByLabel('Email address', { exact: true }).fill('admin@example.test');
  await expect(page.getByRole('button', { name: 'Send verification code' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in as demo admin' })).toHaveCount(0);
  console.log('Demo admin button, email submit, reload, sign out and disabled fallback passed.');
} finally {
  await browser.close();
  await new Promise<void>((r) => server.close(() => r()));
  await db.end();
}
