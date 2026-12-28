import { chromium, expect } from '@playwright/test';
import { randomUUID, randomBytes, randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { mkdir } from 'node:fs/promises';
import { openDatabase } from '../server/db.js';
import { browserApp } from './browser-app.js';
import { rows } from '../server/sql.js';
import { encrypt, totp } from '../server/mfa.js';
import { runTestWorker } from '../server/deliveries.js';

const db = openDatabase();
process.env.TRUSTED_PROXY_CIDRS = '127.0.0.0/8';
const server = browserApp(db).listen(0, '127.0.0.1');
await new Promise<void>((r) => server.once('listening', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  extraHTTPHeaders: { 'X-Forwarded-For': `198.19.${randomInt(1, 255)}.${randomInt(1, 255)}` },
});
page.setDefaultTimeout(10000);
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
await mkdir('docs/screenshots', { recursive: true });
async function message(to: string, template: string) {
  await runTestWorker(db);
  const [item] = await rows(
    db,
    "SELECT payload FROM message_inbox WHERE JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to'))=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template'))=? ORDER BY created_at DESC LIMIT 1",
    [to, template],
  );
  if (!item) throw new Error('Expected local Test message');
  return item.payload;
}
async function login(contact: string, mfaSecret?: string) {
  if (mfaSecret) {
    await page.goto(`${base}/staff`);
    await page.getByText('Use a verification code').click();
  }
  await page.getByLabel('Sign-in method').selectOption(contact.includes('@') ? 'email' : 'phone');
  await page
    .getByLabel(contact.includes('@') ? 'Email address' : 'Verified Mobile number', { exact: true })
    .fill(contact);
  await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).waitFor();
  const item = await message(contact, 'login_otp');
  await page.getByLabel('Verification code', { exact: true }).fill(item.code);
  if (mfaSecret)
    await page
      .getByLabel('Authenticator code (administrators only)')
      .fill(totp(mfaSecret, Math.floor(Date.now() / 30000)));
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
  const customerId = randomUUID(),
    customerEmail = `mobile-${customerId}@example.test`,
    phone = `+88017${String(randomInt(10000000, 99999999))}`;
  await db.execute('INSERT INTO users (id,email,name) VALUES (?,?,?)', [
    customerId,
    customerEmail,
    'Mobile Customer',
  ]);
  await page.goto(base);
  await login(customerEmail);
  await page.getByRole('heading', { name: 'Hello, Mobile.' }).waitFor();
  await page.getByRole('link', { name: 'Profile', exact: true }).click();
  await page.getByText('Phone sign-in settings', { exact: true }).click();
  await page.getByLabel('Bangladesh mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send phone verification code' }).click();
  await page.getByLabel('Phone verification code', { exact: true }).waitFor();
  await page
    .getByLabel('Phone verification code', { exact: true })
    .fill((await message(phone, 'verify_phone')).code);
  await page.getByRole('button', { name: 'Verify phone', exact: true }).click();
  await page.getByText('Phone verified. You can now sign in with this number.').waitFor();
  await page.screenshot({ path: 'docs/screenshots/verified-phone-390.png', fullPage: true });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await login(phone);
  await page.getByRole('heading', { name: 'Hello, Mobile.' }).waitFor();
  await page.getByRole('button', { name: 'Sign out' }).click();
  const adminId = randomUUID(),
    adminEmail = `admin-ui-${adminId}@example.test`,
    secret = randomBytes(20).toString('hex');
  await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
    adminId,
    adminEmail,
    'Admin Test',
  ]);
  await db.execute('INSERT INTO admin_mfa (user_id,secret_encrypted) VALUES (?,?)', [
    adminId,
    encrypt(secret),
  ]);
  await login(adminEmail, secret);
  await page.getByRole('heading', { name: 'Voucher activity' }).waitFor();
  await openAdmin('Partners');
  await page.getByRole('link', { name: 'Team access' }).click();
  await page.getByRole('button', { name: 'Invite team member' }).click();
  await page.getByRole('heading', { name: 'Invite a partner team member' }).waitFor();
  const invitedEmail = `partner-ui-${randomUUID()}@example.test`;
  await page.getByLabel('Partner member name').fill('Invited Partner');
  await page.getByLabel('Invitation email').fill(invitedEmail);
  await page.getByRole('group', { name: 'Assigned branches' }).getByRole('checkbox').first().check();
  await page.getByRole('button', { name: 'Invite member', exact: true }).click();
  await page.getByText(`Invitation queued for ${invitedEmail}`).waitFor();
  const invitation = await message(invitedEmail, 'partner_invitation');
  await openAdmin('Campaigns');
  await page.getByRole('button', { name: 'Create campaign', exact: true }).click();
  await page.getByLabel('Campaign name').fill(`Mobile campaign ${randomUUID()}`);
  await page.getByLabel('Voucher offer').fill('BDT 750 food voucher');
  await page.getByLabel('Terms', { exact: true }).fill('Single-use food voucher. Unused balance forfeited.');
  await page.getByLabel('Voucher value (BDT)').fill('750.00');
  await page.getByRole('group', { name: 'Participating branches' }).getByRole('checkbox').first().check();
  const [saved] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/admin/campaigns') && r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Save campaign' }).click(),
  ]);
  expect(saved.status()).toBe(201);
  await page.getByRole('heading', { name: 'Edit campaign', exact: true }).waitFor();
  await page.getByLabel('Voucher offer').fill('Updated BDT 750 food voucher');
  const [update] = await Promise.all([
    page.waitForResponse(
      (r) => /\/api\/admin\/campaigns\/[a-f0-9-]+$/.test(r.url()) && r.request().method() === 'POST',
    ),
    page.getByRole('button', { name: 'Save campaign' }).click(),
  ]);
  expect(update.status()).toBe(200);
  await page
    .getByText('Campaign saved. Previously issued vouchers retain their original terms and value.')
    .waitFor();
  await page.screenshot({ path: 'docs/screenshots/campaign-editor-390.png', fullPage: true });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.goto(base + new URL(invitation.url).pathname);
  await page.getByLabel('Email address', { exact: true }).fill(invitedEmail);
  await page.getByRole('button', { name: 'Send verification code', exact: true }).click();
  await page.getByLabel('Verification code', { exact: true }).waitFor();
  await page
    .getByLabel('Verification code', { exact: true })
    .fill((await message(invitedEmail, 'login_otp')).code);
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  await page.getByRole('heading', { name: 'Pending redemptions' }).waitFor();
  for (const width of [320, 375, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error(`Invited partner overflow at ${width}`);
    await page.screenshot({ path: `docs/screenshots/invited-partner-${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
  console.log(
    'Chromium passed phone binding/login, admin invitation, recipient acceptance, campaign create/update and five partner viewport widths.',
  );
} catch (error) {
  await page.screenshot({ path: 'docs/screenshots/phase3-failure.png', fullPage: true });
  console.error(
    await page.locator('input:invalid,textarea:invalid,select:invalid').evaluateAll((elements) =>
      elements.map((element) => ({
        label: element.closest('label')?.textContent,
        type: element.getAttribute('type'),
      })),
    ),
  );
  console.error(await page.getByRole('alert').allTextContents());
  throw error;
} finally {
  await browser.close();
  await new Promise<void>((r) => server.close(() => r()));
  await db.end();
}
