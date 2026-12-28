import { chromium, expect } from '@playwright/test';
import { randomUUID, randomBytes, randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { openDatabase } from '../server/db.js';
import { browserApp } from './browser-app.js';
import { rows } from '../server/sql.js';
import { encrypt, totp } from '../server/mfa.js';
import { runTestWorker } from '../server/deliveries.js';
import { issue } from '../server/issuance.js';
import { signInvoice } from '../server/domain/signature.js';
const db = openDatabase();
process.env.TRUSTED_PROXY_CIDRS = '127.0.0.0/8';
const server = browserApp(db).listen(0, '127.0.0.1');
await new Promise<void>((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  geolocation: { latitude: 23.75, longitude: 90.38 },
  permissions: ['geolocation'],
  extraHTTPHeaders: { 'X-Forwarded-For': `198.19.${randomInt(1, 255)}.${randomInt(1, 255)}` },
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
await mkdir('docs/screenshots', { recursive: true });
async function message(to: string, template: string) {
  await runTestWorker(db);
  const [result] = await rows(
    db,
    "SELECT payload FROM message_inbox WHERE JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to'))=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template'))=? ORDER BY created_at DESC LIMIT 1",
    [to, template],
  );
  if (!result) throw new Error('Expected Test message');
  return result.payload;
}
async function login(email: string, secret?: string) {
  if (secret) {
    await page.goto(`${base}/staff`);
    await page.getByText('Use a verification code').click();
  }
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).waitFor();
  await page.getByLabel('Verification code', { exact: true }).fill((await message(email, 'login_otp')).code);
  if (secret)
    await page
      .getByLabel('Authenticator code (administrators only)')
      .fill(totp(secret, Math.floor(Date.now() / 30000)));
  await page.getByRole('button', { name: 'Verify & continue' }).click();
}
async function openAdmin(section: string) {
  await page
    .getByRole('heading', { name: /Dashboard|Payouts|Receipts|Settings|Partners|Campaigns/ })
    .first()
    .waitFor();
  const toggle = page.getByRole('button', { name: 'Open menu' });
  if (await toggle.isVisible()) await toggle.click();
  await page
    .getByRole('navigation', { name: 'Administration' })
    .getByRole('button', { name: section, exact: true })
    .click();
}
try {
  const adminId = randomUUID(),
    adminEmail = `branch-admin-${adminId}@example.test`,
    secret = randomBytes(20).toString('hex');
  await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
    adminId,
    adminEmail,
    'Branch Admin',
  ]);
  await db.execute('INSERT INTO admin_mfa (user_id,secret_encrypted) VALUES (?,?)', [
    adminId,
    encrypt(secret),
  ]);
  await page.goto(base);
  await login(adminEmail, secret);
  await openAdmin('Partners');
  await page.getByRole('button', { name: 'Add partner', exact: true }).click();
  const partnerName = `Browser Branch Partner ${randomUUID()}`;
  await page.getByLabel('New partner name').fill(partnerName);
  await page.getByRole('button', { name: 'Create partner', exact: true }).click();
  await page.getByText('Partner created. Add a branch, then invite its team.').waitFor();
  await page.getByRole('link', { name: 'Branches', exact: true }).click();
  await page.getByRole('button', { name: 'Add branch', exact: true }).click();
  await expect(page.getByLabel('Partner for new branch').locator('option:checked')).toHaveText(partnerName);
  await page.getByLabel('New branch name').fill('Browser Café');
  await page.getByLabel('New branch address').fill('Fictional Dhaka branch');
  await page.getByRole('button', { name: 'Create branch', exact: true }).click();
  await page.getByText(/Branch BR-[0-9]{4} created\. Linked to [0-9]+ campaigns\./).waitFor();
  const [outlet] = await rows(
    db,
    'SELECT o.* FROM outlets o JOIN partners p ON p.id=o.partner_id WHERE p.name=?',
    [partnerName],
  );
  await page.goto(`${base}/dashboard#outlets`);
  await page.getByLabel('Search branches').fill(partnerName);
  await page.getByRole('table', { name: 'Branches' }).getByRole('button').first().click();
  await expect(page.getByRole('dialog').getByLabel('Branch name', { exact: true })).toHaveValue(
    'Browser Café',
  );
  await page.getByLabel('Close dialog').click();
  await page.getByRole('link', { name: 'Directory', exact: true }).click();
  await page.getByLabel('Search partners').fill(partnerName);
  await page.getByRole('table', { name: 'Partners' }).getByRole('button').first().click();
  const profile = page.locator('.brandProfile');
  await expect(profile.getByText('Fictional Dhaka branch', { exact: true })).toBeVisible();
  await profile.getByRole('button', { name: 'Add branch', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Branch name', { exact: true }).fill('Gulshan');
  await dialog.getByLabel('Branch address').fill('Gulshan, Dhaka');
  await dialog.getByLabel('Email', { exact: true }).fill('gulshan@example.test');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  const added = profile.locator('.recordBox').filter({ hasText: 'Gulshan, Dhaka' });
  await expect(added).toContainText('gulshan@example.test');
  await added.click();
  await dialog.getByRole('button', { name: 'Remove branch' }).click();
  await dialog.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(profile.getByText('Branch removed.')).toBeVisible();
  if (process.env.DRILL_SCREENSHOTS) {
    const fixtures = Array.from({ length: 99 }, (_, i) => [
      randomUUID(),
      outlet.partner_id,
      randomUUID(),
      `Location ${i + 1}`,
      `District ${i + 1}`,
      i < 90,
    ]);
    await db.query('INSERT INTO outlets(id,partner_id,code,name,address,active) VALUES ?', [fixtures]);
    await page.reload();
    await expect(profile.getByText('Branches (100)')).toBeVisible();
    await expect(profile.locator('.recordBox')).toHaveCount(10);
    await profile.getByLabel('Branches per page').selectOption('25');
    await profile.getByLabel('Next page').click();
    await expect(profile.locator('.pager')).toContainText('26–50 of 100');
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await profile.locator('.recordBox').first().click();
    await dialog.getByRole('button', { name: 'Edit branch' }).click();
    await dialog.getByLabel('Branch address').fill('Edited address');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(profile.getByText('Edited address')).toBeVisible();
    await expect(profile.locator('.pager')).toContainText('26–50 of 100');
    await profile.getByLabel('Branch status').selectOption('inactive');
    await expect(profile.locator('.recordBox')).toHaveCount(9);
    await profile.getByLabel('Search partner branches').fill('District 99');
    await expect(profile.locator('.recordBox')).toHaveCount(1);
  }
  await profile.getByText('Back to directory').click();
  const partnerId = randomUUID(),
    partnerEmail = `branch-member-${partnerId}@example.test`;
  await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'partner')", [
    partnerId,
    partnerEmail,
    'Branch Partner',
  ]);
  await db.execute('INSERT INTO memberships (user_id,outlet_id) VALUES (?,?)', [partnerId, outlet.id]);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByText('Use a verification code').waitFor();
  await page.goto(`${base}/partner`);
  await login(partnerEmail);
  await page.getByRole('link', { name: 'Branches', exact: true }).click();
  await page.getByRole('heading', { name: 'Branch management', exact: true }).waitFor();
  await page.getByLabel('Branch to manage').selectOption(outlet.id);
  await page.getByLabel('Branch name', { exact: true }).fill('Browser Café Updated');
  await expect(page.getByLabel('Latitude (optional)')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save branch details' }).click();
  await expect(page.getByLabel('Branch name', { exact: true })).toHaveValue('Browser Café Updated');
  await page.getByLabel('New branch PIN').fill('864209');
  const [rotated] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/pin') && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Rotate branch PIN' }).click(),
  ]);
  expect(rotated.status()).toBe(200);
  await expect(page.getByLabel('New branch PIN')).toHaveValue('');
  const phone = `+88017${String(randomInt(10000000, 99999999))}`;
  await page.getByLabel('New shop mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send shop verification code' }).click();
  await page.getByLabel('Shop verification code').waitFor();
  await page.getByLabel('Shop verification code').fill((await message(phone, 'verify_shop_phone')).code);
  await page.getByRole('button', { name: 'Verify shop contact' }).click();
  await page.getByText(`Verified contact: ${phone}`).waitFor();
  await page.getByRole('button', { name: 'Preview QR standee' }).click();
  const standee = page.getByLabel('Branch QR standee', { exact: true });
  await standee.waitFor();
  const qr = await standee.locator('img[alt^="Scan to select"]').getAttribute('src');
  const { data, info } = await sharp(Buffer.from(qr!.split(',')[1], 'base64'))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  expect(decoded?.data).toBe(new URL(`/r/${outlet.code}`, process.env.APP_URL).toString());
  await page.screenshot({ path: 'docs/screenshots/branch-management-390.png', fullPage: true });
  await page.emulateMedia({ media: 'print' });
  await standee.screenshot({ path: 'docs/screenshots/branch-standee-print.png' });
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Email address', { exact: true }).waitFor();
  const email = `branch-customer-${randomUUID()}@example.test`,
    invoiceNumber = `QR-${randomUUID()}`;
  await issue(db, {
    email,
    invoiceNumber,
    phone: '01700000000',
    customerName: 'QR Customer',
    validatedCode: signInvoice(invoiceNumber, email, process.env.TEST_SIGNING_SECRET!),
  });
  const [voucher] = await rows(
    db,
    'SELECT v.id FROM vouchers v JOIN invoice_requests r ON r.id=v.request_id WHERE r.invoice_number=?',
    [invoiceNumber],
  );
  expect(
    await rows(db, 'SELECT outlet_id FROM voucher_outlets WHERE voucher_id=? AND outlet_id=?', [
      voucher.id,
      outlet.id,
    ]),
  ).toHaveLength(1);
  await page.goto(`${base}/r/${outlet.code}`);
  await login(email);
  await page.getByRole('button', { name: 'Redeem', exact: true }).click();
  await expect(page.locator('.chosenOutlet')).toHaveAttribute('data-branch', outlet.id);
  await page.getByRole('button', { name: 'Find nearby branches' }).click();
  await page.getByText('Eligible branches sorted by distance. Your selected branch is unchanged.').waitFor();
  await expect(page.locator('.chosenOutlet')).toHaveAttribute('data-branch', outlet.id);
  await page.getByLabel('Search café, area or branch').fill('no-such-branch');
  await page.getByText('No branches match your search. Clear or change the search.').waitFor();
  await expect(page.locator('.chosenOutlet')).toHaveAttribute('data-branch', outlet.id);
  await page.getByLabel('Search café, area or branch').fill('');
  await page.evaluate(() => {
    Object.defineProperty(window, 'BarcodeDetector', {
      value: undefined,
      configurable: true,
      writable: true,
    });
  });
  await page.getByRole('button', { name: 'Scan branch QR' }).click();
  await page.getByText('Camera scanning is unavailable here.', { exact: false }).waitFor();
  await page.getByLabel('Branch code', { exact: true }).fill(outlet.code);
  await page.getByRole('button', { name: 'Use branch code', exact: true }).click();
  await expect(page.locator('.chosenOutlet')).toHaveAttribute('data-branch', outlet.id);
  await page.getByLabel('Branch code', { exact: true }).fill('NOT-ELIGIBLE');
  await page.getByRole('button', { name: 'Use branch code', exact: true }).click();
  await page.getByText('This branch is not eligible for this voucher.', { exact: false }).waitFor();
  await expect(page.locator('.chosenOutlet')).toHaveAttribute('data-branch', outlet.id);
  await page.evaluate((code) => {
    (window as Window & { __branchCode?: string; __testCameraStream?: MediaStream }).__branchCode = code;
  }, outlet.code);
  await page.evaluate(`Object.defineProperty(window,'BarcodeDetector',{configurable:true,value:class{async detect(){return [{rawValue:location.origin+'/r/'+window.__branchCode}]}}});
 navigator.mediaDevices.getUserMedia=async function(){const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const media=canvas.captureStream(1);canvas.getContext('2d').fillRect(0,0,320,240);window.__testCameraStream=media;return media;};`);
  await page.getByRole('button', { name: 'Scan branch QR' }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as Window & { __branchCode?: string; __testCameraStream?: MediaStream }).__testCameraStream
          ?.getTracks()
          .map((track: MediaStreamTrack) => track.readyState),
      ),
    )
    .toEqual(['ended']);
  await expect(page.locator('.chosenOutlet')).toHaveAttribute('data-branch', outlet.id);
  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = (_success, error) =>
      error?.({
        code: 1,
        message: 'Denied by browser test',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      });
  });
  await page.getByRole('button', { name: 'Find nearby branches' }).click();
  await page.getByText('Location was not available. Search by café, area or branch instead.').waitFor();
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `docs/screenshots/branch-picker-${width}.png`, fullPage: true });
  }
  await page.getByLabel('Total Payable Amount (BDT)').fill('400');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Review with cashier' }).click();
  const shortCode = await page.locator('.approvalRef code').innerText();
  const cashier = await browser.newPage({ viewport: { width: 375, height: 820 } });
  const cashierId = randomUUID(),
    cashierEmail = `${cashierId}@example.test`;
  await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'partner')", [
    cashierId,
    cashierEmail,
    'Counter cashier',
  ]);
  await db.execute('INSERT INTO memberships(user_id,outlet_id) VALUES (?,?)', [cashierId, outlet.id]);
  await cashier.goto(`${base}/partner`);
  const shopLogin = !!process.env.DRILL_AUTH_PORT;
  if (shopLogin) {
    await cashier.getByLabel('Sign-in method').selectOption('phone');
    await cashier.locator('input[type=tel]').fill(phone);
  } else {
    await cashier.getByLabel('Email address', { exact: true }).fill(cashierEmail);
  }
  await cashier.getByRole('button', { name: 'Send verification code' }).click();
  await cashier.getByLabel('Verification code', { exact: true }).waitFor();
  await cashier
    .getByLabel('Verification code', { exact: true })
    .fill((await message(shopLogin ? phone : cashierEmail, 'login_otp')).code);
  await cashier.getByRole('button', { name: 'Verify & continue' }).click();
  const request = cashier.locator('.queueItem').filter({ hasText: shortCode });
  await request.waitFor();
  const partnerShots = process.env.DRILL_SCREENSHOTS ?? 'docs/screenshots';
  for (const width of [1280, 768, 390, 320]) {
    await cashier.setViewportSize({ width, height: 820 });
    expect(await cashier.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await cashier.screenshot({ path: `${partnerShots}/cashier-${width}.png`, fullPage: true });
  }
  await request.getByRole('button', { name: 'Review request' }).click();
  await cashier.screenshot({ path: `${partnerShots}/cashier-review.png`, fullPage: true });
  expect(await cashier.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await request.getByRole('button', { name: /Approve BDT/ }).click();
  await expect(cashier.locator('.receiptCode')).toContainText(shortCode);
  await expect(page.locator('.receiptCode')).toContainText(shortCode, { timeout: 12000 });
  await cashier.close();
  expect(errors).toEqual([]);
  console.log(
    'Chromium passed admin branch creation, scoped management, PIN rotation, shop OTP, decoded printable QR, branch deep link, nearby/denied-location and unsupported-camera fallback, simulated scan with camera cleanup, five widths, and two-session cashier approval with matching POS receipts.',
  );
} catch (error) {
  await page.screenshot({ path: 'docs/screenshots/phase6-failure.png', fullPage: true });
  console.error(await page.getByRole('alert').allTextContents());
  throw error;
} finally {
  await browser.close();
  await new Promise<void>((r) => server.close(() => r()));
  await db.end();
}
