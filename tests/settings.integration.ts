import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../server/db.js';
import { checkSettings } from '../server/provider-check.js';
import { saveSettings } from '../server/settings.js';
import { decrypt } from '../server/mfa.js';
import { rows } from '../server/sql.js';

test('Local settings encrypt secrets, preserve blank edits, reject stale updates and redact audit details', async () => {
  const pool = openDatabase(),
    db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const actor = randomUUID();
    await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
      actor,
      `${actor}@example.test`,
      'Settings test',
    ]);
    for (const fixture of [
      {
        channel: 'email',
        sender: 'demo@example.test',
        username: 'fixture',
        host: 'mail.example.test',
        port: 587,
        tls: 'STARTTLS',
      },
      { channel: 'sms', sender: 'Demo', provider: 'Local fixture' },
    ]) {
      const [old] = await rows(db, 'SELECT revision FROM delivery_settings WHERE channel=? FOR UPDATE', [
        fixture.channel,
      ]);
      const revision = old?.revision ?? 0,
        secret = randomUUID();
      const saved = await saveSettings(db, actor, { ...fixture, secret, revision });
      assert.ok(!JSON.stringify(saved).includes(secret));
      await assert.rejects(saveSettings(db, actor, { ...fixture, secret, revision }), {
        code: 'stale_settings',
      });
      await saveSettings(db, actor, { ...fixture, secret: '', revision: revision + 1 });
      const [stored] = await rows(db, 'SELECT * FROM delivery_settings WHERE channel=?', [fixture.channel]);
      assert.equal(decrypt(stored.encrypted_secret), secret);
      assert.ok(!JSON.stringify(stored).includes(secret));
      const input = { channel: fixture.channel, revision: revision + 2 };
      await assert.rejects(checkSettings(db, actor, { ...input, revision: revision + 1 }), {
        code: 'stale_settings',
      });
      await assert.rejects(checkSettings(db, actor, { ...input, to: 'other@example.test' }));
      const summary = await checkSettings(db, actor, input);
      assert.ok(summary.length > 0);
      assert.deepEqual(Object.keys(summary).sort(), ['channel', 'length', 'revision', 'templateRevision']);
      const sampleId = randomUUID();
      await checkSettings(db, actor, input, sampleId);
      await checkSettings(db, actor, input, sampleId);
      const previews = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
        `preview:${actor}:${input.channel}:${sampleId}`,
      ]);
      assert.equal(previews.length, 1);
      assert.equal(
        previews[0].payload.to,
        input.channel === 'email' ? 'preview@example.test' : '+12025550123',
      );
      assert.ok(!JSON.stringify(previews).includes(secret));
      await db.execute("UPDATE delivery_settings SET encrypted_secret='invalid' WHERE channel=?", [
        fixture.channel,
      ]);
      await assert.rejects(checkSettings(db, actor, input), { code: 'credential_unreadable' });
      const logs = await rows(db, 'SELECT detail FROM audit_events WHERE actor_id=? AND entity_id=?', [
        actor,
        fixture.channel,
      ]);
      assert.equal(logs.length, 5);
      assert.ok(!JSON.stringify(logs).includes(secret));
      await assert.rejects(
        saveSettings(db, actor, { ...fixture, revision: revision + 2, secret, destination: 'unknown' }),
      );
    }
  } finally {
    await db.rollback();
    db.release();
    await pool.end();
  }
});

test('Template revisions, deduplication and retry snapshots stay local', async () => {
  const { saveTemplate, enqueueMessage } = await import('../server/templates.js');
  const pool = openDatabase(),
    db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const actor = randomUUID(),
      key = `test:${randomUUID()}`;
    await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'admin')", [
      actor,
      `${actor}@example.test`,
      'Template test',
    ]);
    const [old] = await rows(
      db,
      "SELECT revision FROM delivery_templates WHERE name='email_login' FOR UPDATE",
    );
    const revision = old?.revision ?? 0;
    const input = { revision, body: 'Test login {code}' };
    const saved = await saveTemplate(db, actor, 'email_login', input);
    assert.equal(saved.preview, 'Test login 000000');
    await assert.rejects(saveTemplate(db, actor, 'email_login', input), { code: 'stale_template' });
    await assert.rejects(saveTemplate(db, actor, 'ready_voucher', input), { code: 'unknown_template' });
    const payload = { template: 'login_otp', to: 'demo@example.test', code: '123456' };
    await enqueueMessage(db, key, 'email', payload);
    await saveTemplate(db, actor, 'email_login', { revision: revision + 1, body: 'Changed {code}' });
    await enqueueMessage(db, key, 'email', payload);
    await enqueueMessage(db, `${key}-new`, 'email', payload);
    const jobs = await rows(
      db,
      'SELECT payload FROM delivery_outbox WHERE delivery_key IN (?,?) ORDER BY delivery_key',
      [key, `${key}-new`],
    );
    assert.deepEqual(
      jobs.map((job) => job.payload.message),
      ['Test login 123456', 'Changed 123456'],
    );
    assert.equal(jobs[0].payload.templateRevision, revision + 1);
    const logs = await rows(db, 'SELECT detail FROM audit_events WHERE actor_id=?', [actor]);
    assert.equal(logs.length, 2);
    assert.ok(!JSON.stringify(logs).includes('Test login'));
  } finally {
    await db.rollback();
    db.release();
    await pool.end();
  }
});
