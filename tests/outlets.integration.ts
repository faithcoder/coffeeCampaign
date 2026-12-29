import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomInt } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';
import { rows } from '../server/sql.js';
import { hash, hashPin, otpHash, verifyPin } from '../server/security.js';
import { runTestWorker } from '../server/deliveries.js';
import { createIntent, commitRedemption } from '../server/redemption.js';
test('Managed outlets enforce ownership, revision, PIN rotation, shop OTP, expiry and private receipt access', async () => {
  const db = openDatabase();
  process.env.TRUSTED_PROXY_CIDRS = '127.0.0.0/8';
  const ip = `198.19.${randomInt(1, 255)}.${randomInt(1, 255)}`;
  const server = createApp(db).listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  async function user(role: string) {
    const id = randomUUID(),
      email = `outlet-${id}@example.test`,
      token = randomUUID(),
      csrf = randomUUID();
    await db.execute('INSERT INTO users (id,email,name,role) VALUES (?,?,?,?)', [
      id,
      email,
      'Outlet Test',
      role,
    ]);
    await db.execute(
      'INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 HOUR))',
      [hash(token), id, csrf],
    );
    return {
      id,
      email,
      role,
      headers: { Cookie: `campaign_test_session=${token}`, 'X-CSRF-Token': csrf, 'X-Forwarded-For': ip },
    };
  }
  async function call(path: string, actor: Awaited<ReturnType<typeof user>>, body?: unknown) {
    const response = await fetch(`${base}/api${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { ...actor.headers, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json() };
  }
  try {
    const partner = await user('partner'),
      other = await user('partner'),
      customer = await user('customer'),
      stranger = await user('customer'),
      admin = await user('admin');
    const createdPartner = await call('/admin/partners', admin, { name: 'Outlet Management Test' });
    assert.equal(createdPartner.status, 201);
    const created = await call('/admin/partner-outlets', admin, {
      partnerId: createdPartner.data.id,
      name: 'Test Branch',
      address: 'Fictional address',
    });
    assert.equal(created.status, 201);
    const outletId = created.data.id;
    await db.execute('INSERT INTO memberships (user_id,outlet_id) VALUES (?,?)', [partner.id, outletId]);
    const list = await call('/managed-outlets', partner);
    assert.equal(list.status, 200);
    assert.equal(list.data.length, 1);
    assert.equal(list.data[0].pin_hash, undefined);
    assert.equal((await call('/managed-outlets', customer)).status, 403);
    assert.equal((await call(`/managed-outlets/${outletId}/standee`, other)).status, 404);
    const business = `/business/${createdPartner.data.id}`;
    const branch = { action: 'branch', name: 'Second outlet', address: 'Second address' };
    assert.equal((await call(business, partner, branch)).status, 403);
    const permission = { userId: partner.id, outletId, enabled: true, reason: 'Manager fixture' };
    assert.equal((await call('/admin/partner-memberships/manager', admin, permission)).status, 200);
    assert.equal((await call(business, other, branch)).status, 403);
    assert.equal((await call(business, partner, branch)).status, 200);
    const branches = (await call('/managed-outlets', partner)).data;
    assert.equal(branches.length, 2);
    assert.equal(branches.find((o: { id: string }) => o.id !== outletId).active, 0);
    assert.equal(
      (await call('/admin/partner-memberships/manager', admin, { ...permission, enabled: false })).status,
      200,
    );
    assert.equal((await call(business, partner, branch)).status, 403);
    const details = {
      opensAt: '09:00',
      closesAt: '22:00',
      name: 'Updated Branch',
      address: 'New fictional address',
      active: true,
      latitude: 23.75,
      longitude: 90.38,
      revision: 1,
    };
    assert.equal((await call(`/managed-outlets/${outletId}`, other, details)).status, 404);
    assert.equal((await call(`/managed-outlets/${outletId}`, partner, details)).status, 200);
    assert.equal((await call(`/managed-outlets/${outletId}`, partner, details)).status, 409);
    assert.equal(
      (await call(`/managed-outlets/${outletId}`, partner, { ...details, revision: 2, longitude: null }))
        .status,
      422,
    );
    await db.execute('UPDATE outlets SET pin_hash=? WHERE id=?', [hashPin('246810'), outletId]);
    assert.equal((await call(`/managed-outlets/${outletId}/pin`, partner, { pin: '975310' })).status, 200);
    const [secured] = await rows(db, 'SELECT pin_hash FROM outlets WHERE id=?', [outletId]);
    assert.equal(verifyPin('246810', secured.pin_hash), false);
    assert.equal(verifyPin('975310', secured.pin_hash), true);
    const phone = `+88017${String(randomInt(10000000, 99999999))}`;
    const request = await call(`/managed-outlets/${outletId}/phone/request`, partner, { phone });
    assert.equal(request.status, 200);
    await runTestWorker(db);
    const [message] = await rows(db, 'SELECT payload FROM message_inbox WHERE delivery_key=?', [
      `outlet-phone:${request.data.challengeId}`,
    ]);
    assert.equal(
      (await rows(db, 'SELECT phone_verified FROM outlets WHERE id=?', [outletId]))[0].phone_verified,
      0,
    );
    const challenge = { challengeId: request.data.challengeId, code: message.payload.code };
    assert.equal((await call(`/managed-outlets/${outletId}/phone/verify`, other, challenge)).status, 404);
    assert.equal(
      (await call(`/managed-outlets/${outletId}/phone/verify`, partner, { ...challenge, code: '000000' }))
        .status,
      401,
    );
    assert.equal((await call(`/managed-outlets/${outletId}/phone/verify`, partner, challenge)).status, 200);
    assert.equal((await call(`/managed-outlets/${outletId}/phone/verify`, partner, challenge)).status, 401);
    const stale = randomUUID();
    await db.execute(
      'INSERT INTO outlet_phone_challenges (id,outlet_id,user_id,phone,contact_version,digest,expires_at) VALUES (?,?,?,?,0,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE))',
      [stale, outletId, partner.id, phone, otpHash(stale, '123456')],
    );
    assert.equal(
      (
        await call(`/managed-outlets/${outletId}/phone/verify`, partner, {
          challengeId: stale,
          code: '123456',
        })
      ).status,
      401,
    );
    const standee = await call(`/managed-outlets/${outletId}/standee`, partner);
    assert.equal(standee.status, 200);
    assert.ok(standee.data.qr.startsWith('data:image/png;base64,'));
    assert.ok(standee.data.url.endsWith(`/r/${created.data.code}`));
    assert.ok(!JSON.stringify(standee.data).includes('975310'));
    const campaignId = randomUUID();
    await db.execute(
      "INSERT INTO campaigns (id,name,offer,terms,terms_version,face_poisha,state,starts_at,ends_at) VALUES (?,'Branch fixture','500 BDT','Single-use','v1',50000,'active',UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 DAY))",
      [campaignId],
    );
    async function voucher() {
      const id = randomUUID(),
        requestId = randomUUID();
      await db.execute(
        "INSERT INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,state) VALUES (?,?,?,?,?,?,'issued')",
        [requestId, `BRANCH-${randomUUID()}`, customer.email, customer.email, phone, 'Customer'],
      );
      await db.execute(
        "INSERT INTO vouchers (id,request_id,user_id,campaign_id,code,offer,terms,terms_version,face_poisha,expires_at) VALUES (?,?,?,?,?,'500 BDT','Single-use','v1',50000,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 1 DAY))",
        [id, requestId, customer.id, campaignId, randomUUID()],
      );
      await db.execute('INSERT INTO voucher_outlets (voucher_id,outlet_id) VALUES (?,?)', [id, outletId]);
      return id;
    }
    const v = await voucher(),
      intent = await createIntent(db, customer.id, v, outletId, '400', true);
    const queue = await call('/partner/pending', partner);
    const queued = queue.data.find((branch: { id: string }) => branch.id === outletId).items[0];
    assert.equal(queued.id, intent.id);
    assert.match(intent.pos_code, /^HC-[0-9A-Z]{4}$/);
    assert.equal(queued.pos_code, intent.pos_code);
    assert.deepEqual((await call('/partner/pending', other)).data, []);
    assert.equal((await call('/partner/pending', customer)).status, 403);
    const [notification] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
      `intent:${intent.id}`,
    ]);
    assert.ok(notification.payload.message.includes(intent.pos_code));
    assert.equal(notification.payload.to, phone);
    assert.ok(notification.payload.message.includes('Outlet Test'));
    assert.ok(notification.payload.message.includes(`${phone} (unverified)`));
    const preview = await call(`/intents/${intent.id}`, partner);
    assert.equal(preview.status, 200);
    assert.equal(preview.data.customer_phone, phone);
    assert.equal(Number(preview.data.phone_verified), 0);
    assert.equal(intent.customer_phone, phone);
    assert.equal((await call(`/intents/${intent.id}`, other)).status, 404);
    await assert.rejects(() => commitRedemption(db, customer, intent.id, randomUUID(), '246810'), {
      code: 'invalid_pin',
    });
    assert.equal(
      (
        await call(`/intents/${intent.id}/confirm`, customer, {
          idempotencyKey: randomUUID(),
          pin: '975310',
          outletId: randomUUID(),
        })
      ).status,
      422,
    );
    const redemption = await commitRedemption(db, partner, intent.id, randomUUID());
    assert.equal(redemption.pos_code, intent.pos_code);
    assert.equal(
      (await call('/partner/pending', partner)).data.find((branch: { id: string }) => branch.id === outletId)
        .items.length,
      0,
    );
    assert.equal(Number(redemption.discount_poisha), 40000);
    const image = await sharp({ create: { width: 120, height: 120, channels: 3, background: '#ffffff' } })
      .png()
      .toBuffer();
    const form = new FormData();
    form.append('receipt', new Blob([new Uint8Array(image)], { type: 'image/png' }), 'receipt.png');
    const uploaded = await fetch(`${base}/api/redemptions/${redemption.id}/receipts`, {
      method: 'POST',
      headers: customer.headers,
      body: form,
    });
    assert.equal(uploaded.status, 201);
    const receipt = await uploaded.json();
    assert.equal(
      (await fetch(`${base}/api/receipts/${receipt.id}`, { headers: customer.headers })).status,
      200,
    );
    assert.equal((await fetch(`${base}/api/receipts/${receipt.id}`, { headers: other.headers })).status, 404);
    assert.equal(
      (await fetch(`${base}/api/receipts/${receipt.id}`, { headers: stranger.headers })).status,
      404,
    );
    assert.equal((await fetch(`${base}/api/receipts/${receipt.id}`)).status, 401);
    const ownHistory = await call('/history?billBand=below500&receipt=submitted', customer);
    assert.equal(ownHistory.status, 200);
    assert.equal(ownHistory.data.total, 1);
    assert.equal(ownHistory.data.items[0].id, redemption.id);
    assert.equal(ownHistory.data.items[0].receipt_status, 'submitted');
    assert.equal((await call('/history?billBand=above500', customer)).data.total, 0);
    assert.equal((await call('/history?page=2', customer)).data.items.length, 0);
    assert.equal((await call('/history', stranger)).data.total, 0);
    assert.equal((await call('/history', other)).data.total, 0);
    assert.equal((await call('/history', partner)).data.total, 1);
    assert.equal((await call('/history?from=2026-12-16&to=2026-12-15', customer)).status, 422);
    assert.equal((await call('/admin/delivery-settings', partner)).status, 403);
    assert.equal((await call('/admin/delivery-settings', customer, {})).status, 403);
    const checkPath = '/admin/delivery-settings/check',
      probe = { channel: 'email', revision: 1 };
    assert.equal((await call(checkPath, partner, probe)).status, 403);
    assert.equal((await call(checkPath, customer, probe)).status, 403);
    assert.equal((await call(checkPath, admin, { ...probe, to: 'other@example.test' })).status, 422);
    const oldAdmin = await user('admin');
    await db.execute(
      'UPDATE sessions SET authenticated_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 16 MINUTE) WHERE user_id=?',
      [oldAdmin.id],
    );
    assert.equal((await call(checkPath, oldAdmin, probe)).status, 403);
    assert.equal((await call('/admin/inbox?page=1&q=', admin)).status, 403);
    assert.equal((await call('/admin/vouchers', customer, {})).status, 403);
    assert.equal(
      (await call(`/admin/vouchers/${v}/action`, admin, { action: 'expire', reason: 'Already redeemed' }))
        .status,
      409,
    );
    const configs = await call('/admin/delivery-settings', admin);
    assert.equal(configs.status, 200);
    assert.ok(configs.data.every((item: object) => !('secret' in item) && !('encrypted_secret' in item)));
    assert.equal((await call('/admin/templates', customer)).status, 403);
    assert.equal(
      (
        await call('/admin/templates/email_login/preview', admin, {
          body: '{code}',
          to: 'other@example.test',
        })
      ).status,
      422,
    );
    assert.equal(
      (await call('/admin/templates/ready_voucher/preview', admin, { body: 'Ready' })).status,
      404,
    );
    assert.equal((await call(`/history?search=${encodeURIComponent('কফি')}`, admin)).status, 200);
    const suffix = encodeURIComponent(`HC-…${redemption.reference.slice(-8)}`);
    const adminPage = await call(`/history?sort=bill&direction=asc&size=10&search=${suffix}`, admin);
    assert.equal(adminPage.status, 200);
    assert.equal(adminPage.data.pageSize, 10);
    assert.equal(adminPage.data.items[0].customer_name, 'Outlet Test');
    assert.equal(adminPage.data.items[0].receipt_id, receipt.id);
    assert.equal((await call('/history?sort=unknown', admin)).status, 422);
    assert.equal((await call('/history?size=999', admin)).status, 422);
    const partnerPage = await call(`/history?search=${suffix}`, partner);
    assert.equal(adminPage.data.items[0].customer_email, customer.email);
    assert.equal(
      (await call(`/history?search=${adminPage.data.items[0].voucher_code}`, admin)).data.total,
      1,
    );
    assert.equal(partnerPage.data.items[0].customer_name, 'Customer');
    assert.equal(partnerPage.data.items[0].customer_email, customer.email);
    assert.equal(partnerPage.data.items[0].voucher_code, undefined);
    assert.equal(partnerPage.data.items[0].receipt_id, undefined);
    const deep = `/history/${redemption.id}/receipt-link`;
    assert.equal((await call(deep, stranger)).status, 404);
    assert.equal((await call(deep, other)).status, 404);
    assert.equal((await call(deep, customer)).data.reference, redemption.reference);
    assert.equal((await call(deep, customer)).data.adjustment_poisha, undefined);
    const filtered = await call(
      `/history?minBill=400&maxBill=400.00&partner=Outlet&branch=${encodeURIComponent(ownHistory.data.items[0].outlet_name)}&campaign=${encodeURIComponent(ownHistory.data.items[0].campaign_name)}`,
      partner,
    );
    assert.equal(filtered.data.total, 1);
    assert.equal(Number(filtered.data.totals.held), 40000);
    assert.equal(Number(filtered.data.totals.forfeited), 10000);
    assert.equal((await call('/history?minBill=400.01', partner)).data.total, 0);
    assert.equal((await call('/history?minBill=500&maxBill=400', partner)).status, 422);
    assert.equal((await call('/history?minBill=1.234', partner)).status, 422);
    const csv = await fetch(`${base}/api/history/export?billBand=below500`, { headers: partner.headers });
    assert.equal(csv.status, 200);
    const csvText = await csv.text();
    assert.ok(csvText.includes(redemption.reference));
    assert.ok(csvText.includes('400.00'));
    const otherCsv = await fetch(`${base}/api/history/export`, { headers: other.headers });
    assert.ok(!(await otherCsv.text()).includes(redemption.reference));
    const statusPath = `/redemptions/${redemption.id}/receipt-status`;
    const submit = () =>
      fetch(`${base}/api/redemptions/${redemption.id}/receipts`, {
        method: 'POST',
        headers: customer.headers,
        body: form,
      });
    const review = (id: string, status: string) =>
      call(`/admin/receipts/${id}/review`, admin, { status, reason: 'Test evidence review' });
    assert.equal((await call(statusPath, stranger)).status, 404);
    assert.equal((await submit()).status, 409);
    assert.equal((await review(receipt.id, 'disputed')).status, 200);
    assert.equal((await call(statusPath, partner)).data.status, 'disputed');
    const uploads = await Promise.all([submit(), submit()]);
    assert.deepEqual(uploads.map((r) => r.status).sort(), [201, 409]);
    const replacement = await uploads.find((r) => r.status === 201)!.json();
    assert.equal((await review(receipt.id, 'approved')).status, 409);
    const decisions = await Promise.all([
      review(replacement.id, 'approved'),
      review(replacement.id, 'approved'),
    ]);
    assert.deepEqual(decisions.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await submit()).status, 409);
    assert.equal((await review(replacement.id, 'disputed')).status, 409);
    assert.equal((await call(statusPath, customer)).data.status, 'approved');
    assert.equal(
      (
        await rows(db, 'SELECT receipt_approved FROM settlement_entries WHERE redemption_id=?', [
          redemption.id,
        ])
      )[0].receipt_approved,
      1,
    );
    const expiredVoucher = await voucher(),
      expiredIntent = await createIntent(db, customer.id, expiredVoucher, outletId, '400', true);
    await db.execute(
      'UPDATE vouchers SET expires_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE id=?',
      [expiredVoucher],
    );
    await assert.rejects(() => commitRedemption(db, customer, expiredIntent.id, randomUUID(), '975310'), {
      code: 'unavailable',
    });
    await db.execute('INSERT INTO campaign_outlets(campaign_id,outlet_id) VALUES (?,?)', [
      campaignId,
      outletId,
    ]);
    await db.execute('UPDATE campaigns SET percent_bps=1250 WHERE id=?', [campaignId]);
    const grant = { email: customer.email, campaignId, reference: randomUUID(), reason: 'Test grant' };
    const issued = await Promise.all([
      call('/admin/vouchers', admin, grant),
      call('/admin/vouchers', admin, grant),
    ]);
    assert.deepEqual(
      issued.map((r) => r.status),
      [200, 200],
    );
    assert.equal(issued[0].data.id, issued[1].data.id);
    const granted = issued[0].data.id;
    const banner = new FormData();
    banner.set('banner', new Blob([new Uint8Array(image)], { type: 'image/png' }), 'featured.png');
    banner.set('revision', '1');
    assert.equal(
      (
        await fetch(`${base}/api/admin/campaigns/${campaignId}/banner`, {
          method: 'POST',
          headers: admin.headers,
          body: banner,
        })
      ).status,
      200,
    );
    assert.equal((await call('/admin/reports', customer)).status, 403);
    assert.equal((await call('/admin/reports', admin)).status, 200);
    const bannerPath = `${base}/api/vouchers/${granted}/banner`;
    assert.equal((await fetch(bannerPath, { headers: customer.headers })).status, 200);
    assert.equal((await fetch(bannerPath, { headers: stranger.headers })).status, 404);
    const pending = await createIntent(db, customer.id, granted, outletId, '400.05', true);
    assert.equal(pending.totals.partnerPayable, 5000);
    assert.match(pending.acknowledgement, /forfeited/);
    const revoke = `/admin/vouchers/${granted}/action`;
    assert.equal((await call(revoke, admin, { action: 'revoke', reason: 'Test withdrawal' })).status, 200);
    await assert.rejects(commitRedemption(db, customer, pending.id, randomUUID(), '975310'), {
      code: 'unavailable',
    });
    const another = await call('/admin/vouchers', admin, { ...grant, reference: randomUUID() });
    const visit = await createIntent(db, customer.id, another.data.id, outletId, '400', true);
    const settled = await commitRedemption(db, customer, visit.id, randomUUID(), '975310');
    assert.equal(Number(settled.discount_poisha), 5000);
    assert.equal(Number(settled.invoice_policy_flag), 0);
    assert.equal(
      (await rows(db, 'SELECT id FROM delivery_outbox WHERE delivery_key=?', [`redemption:${settled.id}`]))
        .length,
      0,
    );
    const expiring = await call('/admin/vouchers', admin, { ...grant, reference: randomUUID() });
    await db.execute('UPDATE vouchers SET expires_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 2 HOUR) WHERE id=?', [
      expiring.data.id,
    ]);
    await db.execute(
      'UPDATE redemptions SET created_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 26 HOUR) WHERE id=?',
      [settled.id],
    );
    const { queueReminders } = await import('../server/reminders.js');
    await queueReminders(db);
    await queueReminders(db);
    const notices = await rows(db, 'SELECT delivery_key FROM delivery_outbox WHERE delivery_key IN (?,?,?)', [
      `expiry:${expiring.data.id}`,
      `receipt:${settled.id}`,
      `success:${settled.id}`,
    ]);
    assert.equal(notices.length, 3);
    assert.equal(
      (
        await call(`/admin/vouchers/${expiring.data.id}/action`, admin, {
          action: 'expire',
          reason: 'Test expiry',
        })
      ).status,
      200,
    );
    const pausedVoucher = await voucher(),
      pausedIntent = await createIntent(db, customer.id, pausedVoucher, outletId, '400', true);
    const [current] = await rows(db, 'SELECT revision FROM outlets WHERE id=?', [outletId]);
    assert.equal(
      (
        await call(`/managed-outlets/${outletId}`, partner, {
          ...details,
          revision: current.revision,
          active: false,
        })
      ).status,
      200,
    );
    await assert.rejects(() => commitRedemption(db, customer, pausedIntent.id, randomUUID(), '975310'), {
      code: 'unavailable',
    });
    assert.equal(
      (
        await rows(db, 'SELECT id FROM redemptions WHERE voucher_id IN (?,?)', [
          expiredVoucher,
          pausedVoucher,
        ])
      ).length,
      0,
    );
    const brand = await call('/admin/partners', admin, {
      name: 'Directory fixture',
      admin_email: 'owner@example.test',
      branch: {
        name: 'Banani',
        address: 'Banani, Dhaka',
        admin_name: 'Branch lead',
        admin_phone: '+8801700000000',
      },
    });
    assert.equal(brand.status, 201);
    const path = `/admin/partners/${brand.data.id}`;
    const profile = (await call(path, admin)).data;
    assert.equal(profile.admin_email, 'owner@example.test');
    assert.equal(profile.branches[0].admin_phone, '+8801700000000');
    assert.equal(
      (
        await call(`${path}/directory`, admin, {
          action: 'edit',
          branchId: profile.branches[0].id,
          name: 'Gulshan',
          address: 'Gulshan, Dhaka',
        })
      ).status,
      200,
    );
    assert.equal(
      (await call(`${path}/directory`, admin, { action: 'remove', branchId: outletId })).status,
      404,
    );
    assert.equal(
      (await call(`${path}/directory`, admin, { action: 'remove', branchId: profile.branches[0].id })).status,
      200,
    );
    assert.deepEqual((await call(path, admin)).data.branches, []);
    assert.equal((await call(`${path}/directory`, admin, { action: 'remove' })).status, 200);
    assert.equal((await call(path, admin)).status, 404);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    await db.end();
  }
});
