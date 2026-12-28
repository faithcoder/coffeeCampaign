import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDatabase } from '../server/db.js';
import { rows } from '../server/sql.js';
import { saveCampaign } from '../server/campaigns.js';
test('Campaign revisions prevent lost edits and preserve issued snapshots; automatic selection stays unique', async () => {
  const db = openDatabase();
  try {
    const actor = randomUUID(),
      email = `campaign-${actor}@example.test`;
    await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
      actor,
      email,
      'Campaign Test Admin',
    ]);
    const outlets = await rows(db, 'SELECT id FROM outlets WHERE active=TRUE LIMIT 2');
    const body = {
      name: 'Campaign editor test',
      offer: 'Original offer',
      terms: 'Original issued terms',
      facePoisha: 50000,
      validityDays: 30,
      state: 'draft',
      automatic: false,
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 86400000).toISOString(),
      outletIds: [outlets[0].id],
    };
    const campaign = await saveCampaign(db, actor, body);
    const requestId = randomUUID(),
      voucherId = randomUUID();
    await db.execute(
      "INSERT INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,state) VALUES (?,?,?,?,?,?,'issued')",
      [requestId, `EDIT-${randomUUID()}`, email, email, '01700000000', 'Snapshot Customer'],
    );
    await db.execute(
      'INSERT INTO vouchers (id,request_id,user_id,campaign_id,code,offer,terms,terms_version,face_poisha,expires_at) VALUES (?,?,?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 30 DAY))',
      [
        voucherId,
        requestId,
        actor,
        campaign.id,
        randomUUID(),
        'Original offer',
        'Original issued terms',
        'original-v1',
        50000,
      ],
    );
    await db.execute('INSERT INTO voucher_outlets (voucher_id,outlet_id) VALUES (?,?)', [
      voucherId,
      outlets[0].id,
    ]);
    const updates = await Promise.allSettled(
      [1, 2].map((n) =>
        saveCampaign(
          db,
          actor,
          {
            ...body,
            revision: 1,
            offer: `New offer ${n}`,
            terms: 'Changed campaign terms',
            facePoisha: 90000,
            outletIds: [outlets[1].id],
          },
          campaign.id,
        ),
      ),
    );
    assert.equal(updates.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(
      (updates.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.code,
      'revision_conflict',
    );
    const [voucher] = await rows(db, 'SELECT * FROM vouchers WHERE id=?', [voucherId]);
    assert.equal(voucher.offer, 'Original offer');
    assert.equal(voucher.terms, 'Original issued terms');
    assert.equal(Number(voucher.face_poisha), 50000);
    assert.equal(
      (await rows(db, 'SELECT outlet_id FROM voucher_outlets WHERE voucher_id=?', [voucherId]))[0].outlet_id,
      outlets[0].id,
    );
    await assert.rejects(() => saveCampaign(db, actor, { ...body, automatic: true }), {
      code: 'automatic_campaign_exists',
    });
    assert.equal((await rows(db, 'SELECT id FROM campaigns WHERE auto_slot=1')).length, 1);
    await assert.rejects(
      () => saveCampaign(db, actor, { ...body, endsAt: new Date(Date.now() - 1000).toISOString() }),
      { code: 'invalid_dates' },
    );
    await assert.rejects(() => saveCampaign(db, actor, { ...body, outletIds: [randomUUID()] }), {
      code: 'invalid_outlet',
    });
  } finally {
    await db.end();
  }
});
