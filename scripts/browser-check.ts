import { chromium } from '@playwright/test';
import { browserApp } from './browser-app.js';
import type { AddressInfo } from 'node:net';
import { randomInt, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { openDatabase } from '../server/db.js';
import { rows } from '../server/sql.js';
import { issue } from '../server/issuance.js';
import { signInvoice } from '../server/domain/signature.js';
import { encrypt, totp } from '../server/mfa.js';
import { randomBytes } from 'node:crypto';
import { runTestWorker } from '../server/deliveries.js';
import { execFileSync } from 'node:child_process';
async function processDeliveries() {
  if (!process.env.DRILL_ARTISAN) return runTestWorker(db);
  if (!process.env.TEST_DATABASE_SOCKET?.startsWith('/tmp/coffee-drill-'))
    throw new Error('Disposable DB required');
  execFileSync('php', [process.env.DRILL_ARTISAN, 'campaign:deliver'], { timeout: 30000 });
}
const db = openDatabase();
process.env.TRUSTED_PROXY_CIDRS = '127.0.0.0/8';
const server = browserApp(db).listen(0, '127.0.0.1');
await new Promise<void>((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  extraHTTPHeaders: { 'X-Forwarded-For': `198.19.${randomInt(1, 255)}.${randomInt(1, 255)}` },
});
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
const shots = process.env.DRILL_SCREENSHOTS ?? 'docs/screenshots';
await mkdir(shots, { recursive: true });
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
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base);
    await page.getByRole('heading', { name: 'Find your vouchers' }).waitFor();
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error(`Horizontal overflow at ${width}`);
    await page.screenshot({ path: `${shots}/login-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const email = `browser-${randomUUID()}@example.test`;
  const invoiceNumber = `BROWSER-${randomUUID()}`;
  await issue(db, {
    email,
    invoiceNumber,
    phone: '01700000000',
    customerName: 'Browser Demo',
    validatedCode: signInvoice(invoiceNumber, email, process.env.TEST_SIGNING_SECRET!),
  });
  await page.getByLabel('Email address', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await page.getByLabel('Verification code').waitFor();
  await processDeliveries();
  const [message] = await rows(
    db,
    "SELECT payload FROM message_inbox WHERE JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to'))=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template'))='login_otp' ORDER BY created_at DESC LIMIT 1",
    [email],
  );
  if (await page.getByLabel('Authenticator code (administrators only)').count())
    throw new Error('Customer received staff MFA field');
  await page.getByLabel('Verification code').fill(message.payload.code);
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  await page.getByRole('heading', { name: 'Hello, Browser.' }).waitFor();
  await page.screenshot({ path: `${shots}/customer-390.png`, fullPage: true });
  await page.getByRole('link', { name: 'Profile', exact: true }).click();
  await page.reload();
  await page.getByRole('link', { name: 'Profile', exact: true }).waitFor();
  await page.getByText('01700000000 (unverified)', { exact: true }).waitFor();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error(`Customer dashboard overflow at ${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('link', { name: 'Vouchers', exact: true }).click();
  await page.getByRole('button', { name: 'Redeem', exact: true }).click();
  await page.getByLabel('Search café, area or branch').fill('Banani Garden');
  const result = page.locator('.branchMatches button').filter({ hasText: 'Garden Coffee' });
  const branch = await result.getAttribute('data-branch');
  await result.click();
  await page.locator('.chosenOutlet').filter({ hasText: 'Banani' }).waitFor();
  await page.getByLabel('Total Payable Amount (BDT)').fill('400');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Review with cashier' }).click();
  await page.getByRole('heading', { name: 'Cashier confirmation' }).waitFor();
  await page
    .locator('.approvalRef code')
    .filter({ hasText: /HC-[A-Z0-9]{4,}/ })
    .waitFor();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error(`Approval layout overflow at ${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${shots}/confirmation-390.png`, fullPage: true });
  await page.getByLabel('Cashier branch PIN').fill('246810');
  await page.getByRole('button', { name: 'Confirm single-use redemption' }).click();
  await page.getByRole('heading', { name: 'Redemption receipt' }).waitFor();
  await page.screenshot({ path: `${shots}/success-390.png`, fullPage: true });
  await processDeliveries();
  const [reminder] = await rows(
    db,
    "SELECT payload FROM message_inbox WHERE JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to'))=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template'))='redemption_success'",
    [email],
  );
  const receiptUrl = new URL(reminder.payload.url);
  await page.goto(base + receiptUrl.pathname + receiptUrl.search);
  const [visit] = await rows(db, 'SELECT reference FROM redemptions WHERE id=?', [
    receiptUrl.searchParams.get('receipt'),
  ]);
  await page.getByText(visit.reference, { exact: true }).waitFor();
  await page.getByLabel('Upload receipt', { exact: false }).setInputFiles(`${shots}/success-390.png`);
  await page.getByAltText('Receipt preview').waitFor();
  await page.route('**/api/redemptions/*/receipts', (route) => route.abort(), { times: 1 });
  await page.getByRole('button', { name: 'Submit receipt' }).click();
  await page.getByRole('button', { name: 'Retry upload' }).waitFor();
  await page.getByRole('button', { name: 'Retry upload' }).click();
  await page.getByText('Receipt submitted for review.').waitFor();
  await page.getByRole('button', { name: 'Back to dashboard' }).click();
  await page.getByRole('button', { name: 'Redeemed', exact: true }).waitFor();
  await page.getByRole('link', { name: 'Redemptions', exact: true }).click();
  await page.getByRole('button', { name: /View redemption HC-[A-Z0-9]{4,}/ }).click();
  await page.getByText(visit.reference, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Sign out' }).click();
  const partnerId = randomUUID(),
    partnerEmail = `${partnerId}@example.test`;
  await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'partner')", [
    partnerId,
    partnerEmail,
    'Partner Demo',
  ]);
  await db.execute('INSERT INTO memberships (user_id,outlet_id) VALUES (?,?)', [partnerId, branch]);
  const adminId = randomUUID(),
    adminEmail = `admin-${adminId}@example.test`,
    mfaSecret = randomBytes(20).toString('hex');
  await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
    adminId,
    adminEmail,
    'Admin Demo',
  ]);
  await db.execute('INSERT INTO admin_mfa (user_id,secret_encrypted) VALUES (?,?)', [
    adminId,
    encrypt(mfaSecret),
  ]);
  async function login(address: string, mfa?: string) {
    if (mfa) {
      await page.goto(`${base}/staff`);
      await page.getByText('Use a verification code').click();
    } else await page.goto(`${base}/partner${receiptUrl.search}`);
    await page.getByLabel('Email address', { exact: true }).fill(address);
    await page.getByRole('button', { name: 'Send verification code' }).click();
    await page.getByLabel('Verification code', { exact: true }).waitFor();
    await processDeliveries();
    const [item] = await rows(
      db,
      "SELECT payload FROM message_inbox WHERE JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to'))=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template'))='login_otp' ORDER BY created_at DESC LIMIT 1",
      [address],
    );
    await page.getByLabel('Verification code', { exact: true }).fill(item.payload.code);
    if (mfa) await page.getByLabel('Authenticator code (administrators only)').fill(mfa);
    await page.getByRole('button', { name: 'Verify & continue' }).click();
  }
  await login(adminEmail, totp(mfaSecret, Math.floor(Date.now() / 30000)));
  await page.getByRole('heading', { name: 'Voucher activity' }).waitFor();
  await page.screenshot({ path: `${shots}/admin-390.png`, fullPage: true });
  await openAdmin('Payouts');
  await page.getByRole('button', { name: 'New payout' }).click();
  await page.getByText(/0 selected · Bills BDT 0.00/).waitFor();
  await page.keyboard.press('Escape');
  await openAdmin('Receipts');
  await page.getByLabel('Search receipts').fill(visit.reference);
  await page.locator('.recordBox .cellAction button').click();
  await page.getByRole('link', { name: 'View private receipt' }).first().waitFor();
  await page.getByLabel('Decision reason').fill('Test receipt matches');
  const receiptCard = page.getByRole('dialog').filter({ hasText: visit.reference });
  await receiptCard.getByRole('button', { name: 'Approve receipt', exact: true }).click();
  await receiptCard
    .getByRole('button', { name: 'Approve receipt', exact: true })
    .waitFor({ state: 'detached' });
  await openAdmin('Payouts');
  await page.getByRole('button', { name: 'New payout' }).click();
  await page.getByLabel(visit.reference, { exact: false }).check();
  await page.getByText(/1 selected .*Partner payable BDT 400.00/).waitFor();
  const reservation = page.waitForResponse(
    (r) => r.url().endsWith('/api/admin/payouts') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Reserve selected rows' }).click();
  const batchId = (await (await reservation).json()).id;
  const card = page.getByRole('dialog').filter({ hasText: batchId });
  await card.getByRole('button', { name: 'Approve batch' }).waitFor();
  await page.getByLabel('Decision reason').fill('Test amount confirmed');
  await card.getByRole('button', { name: 'Approve batch' }).click();
  await card.getByLabel('Test transfer method').fill('Local manual');
  await card.getByLabel('Test transfer reference').fill(randomUUID());
  await card
    .getByLabel('Transfer date (Bangladesh)')
    .fill(new Date(Date.now() + 21600000).toISOString().slice(0, 10));
  await card.getByLabel('Private transfer proof').setInputFiles(`${shots}/success-390.png`);
  await card.getByRole('checkbox').check();
  await page.getByLabel('Decision reason').fill('Test evidence confirmed');
  await card.getByRole('button', { name: 'Record simulated payment' }).click();
  await card.getByRole('link', { name: 'View private transfer proof' }).waitFor();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await openAdmin('Settings');
  await page.getByLabel('SMTP password').waitFor();
  if (
    (await page.getByLabel('SMTP password').inputValue()) ||
    (await page.getByLabel('SMS API key').inputValue())
  )
    throw new Error('Credential disclosed');
  // Only write fictional credentials inside a freshly initialized drill schema.
  if (
    process.env.DRILL_SCREENSHOTS &&
    process.env.TEST_DATABASE_SOCKET?.startsWith('/tmp/coffee-drill-') &&
    !(await rows(db, 'SELECT channel FROM delivery_settings')).length
  ) {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.getByLabel('SMTP host').fill('mail.example.test');
    await page.getByLabel('Mailbox username', { exact: true }).fill('demo');
    await page.getByLabel('Sender email').fill('sender@example.test');
    await page.getByLabel('SMS provider').fill('Fictional gateway');
    await page.getByLabel('Sender ID').fill('Coffee');
    for (const [channel, label] of [
      ['email', 'SMTP password'],
      ['SMS', 'SMS API key'],
    ]) {
      const credential = page.getByLabel(label);
      await credential.fill(randomUUID());
      await page.getByRole('button', { name: `Save ${channel} settings` }).click();
      await page.getByText(`Local ${channel} checks`, { exact: true }).click();
      await page.getByRole('button', { name: `Check saved ${channel} locally` }).click();
      await page.getByText(`Saved ${channel} credential opened.`, { exact: false }).waitFor();
      await page.getByRole('button', { name: `Queue sample ${channel}` }).click();
      await page.getByText(`Sample ${channel} queued for the Test Inbox.`, { exact: false }).waitFor();
      if (await credential.inputValue()) throw new Error('Credential retained');
    }
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error('Settings overflow');
  }
  await page.getByRole('button', { name: 'SMS templates' }).click();
  await page.getByLabel('Message template').selectOption({ label: 'Shop verification' });
  await page.getByLabel('Message text').fill('Missing placeholders');
  await page.getByRole('button', { name: 'Preview with sample data' }).click();
  await page.getByText('Use each required placeholder exactly once.').waitFor();
  await page.getByLabel('Message text').fill('{name} ({phone}) · BDT {amount}');
  await page.getByRole('button', { name: 'Preview with sample data' }).click();
  await page.getByText('Demo Customer (01700000000) · BDT 400.00 POS voucher HC-7K4M.').waitFor();
  await page.setViewportSize({ width: 320, height: 844 });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw new Error('Template form overflow');
  await openAdmin('Deliveries');
  await page.getByLabel('Delivery status').selectOption({ value: 'delivered' });
  await page.getByRole('button', { name: 'View details' }).first().click();
  await page.getByRole('button', { name: 'View attempts' }).first().click();
  await page.getByRole('button', { name: 'Hide attempts' }).waitFor();
  await page.keyboard.press('Escape');
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error(`Deliveries overflow at ${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await login(partnerEmail);
  await page.getByText(visit.reference, { exact: true }).waitFor();
  await page.getByText('Receipt approved.', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Back to dashboard' }).click();
  await page.getByRole('heading', { name: 'Pending redemptions' }).waitFor();
  await page.locator('.queueToolbar small').waitFor();
  await page.screenshot({ path: `${shots}/partner-390.png`, fullPage: true });
  await page.getByRole('link', { name: 'Statement', exact: true }).click();
  await page.getByRole('heading', { name: 'Partner statement' }).waitFor();
  const [statement] = await rows(db, 'SELECT payload FROM message_inbox WHERE delivery_key=?', [
    `statement:${batchId}:${partnerId}`,
  ]);
  if (statement?.payload.template !== 'payout_statement' || statement.payload.to !== partnerEmail)
    throw new Error('Missing partner statement notification');
  const search = page.getByLabel('Search statements');
  await search.fill(email);
  await page.locator('.statementTable').getByText(email, { exact: true }).first().waitFor();
  await page.getByLabel('Statement status').selectOption('payout:paid');
  await search.fill(visit.reference);
  await page.waitForResponse(
    (response) =>
      response.url().includes('/history?') && response.url().includes(encodeURIComponent(visit.reference)),
  );
  await page.getByText('1 matching visit.', { exact: true }).waitFor();
  const table = page.getByRole('table', { name: 'Partner redemptions' });
  if ((await table.getByRole('row').count()) !== 2) throw new Error('Expected one filtered statement entry');
  for (const width of [1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error(`Statement overflow at ${width}`);
    await page.screenshot({ path: `${shots}/statement-${width}.png`, fullPage: true });
  }
  await table.getByRole('button', { name: /View details for/ }).click();
  const details = page.getByRole('dialog', { name: 'Statement details' });
  await details.getByText(visit.reference, { exact: true }).waitFor();
  await details
    .getByText(/Transferred /)
    .first()
    .waitFor();
  if (await details.evaluate((el) => el.scrollWidth > el.clientWidth))
    throw new Error('Statement popup overflow');
  await page.screenshot({ path: `${shots}/statement-popup.png` });
  await details.getByRole('button', { name: 'Close dialog' }).click();
  await table.waitFor();
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw new Error('Partner screen horizontal overflow');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(
    'Chromium: five responsive login widths, customer OTP, 400/500 redemption private receipt upload, admin MFA and partner dashboard passed.',
  );
} finally {
  await browser.close();
  await new Promise<void>((r) => server.close(() => r()));
  await db.end();
}
