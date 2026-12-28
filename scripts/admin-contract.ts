import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { actor, db, expectHttp, reviewPort, second, send } from './laravel-fixtures.js';
import { addStaff, authenticateStaff, owner } from '../server/staff.js';
import { rows } from '../server/sql.js';
import { overview } from '../server/overview.js';

const users = '/admin/users';
const dashboard = '/admin/dashboard';
const audit = '/admin/list/audit';
const password = randomUUID();
const newEmail = () => `${randomUUID()}@example.test`;
async function login(email: string, password: string, superLogin = false) {
  const res = await expectHttp(200, '/auth/password', undefined, { email, password, superLogin });
  const token = res.headers.get('set-cookie')!.split(';')[0].split('=')[1];
  const { csrf } = await res.json();
  const [user] = await rows(db, 'SELECT id FROM users WHERE email=?', [email]);
  return { id: String(user.id), email, token, csrf };
}
try {
  const staff = await actor('admin', true),
    another = await actor('admin', true),
    otp = await actor('admin');
  const customer = await actor('customer'),
    partner = await actor('partner');
  assert.equal((await send(dashboard, staff, undefined, reviewPort)).status, 503);
  await expectHttp(401, dashboard);
  for (const role of [customer, partner, staff, otp]) await expectHttp(403, '/admin/client-ip', role);
  for (const role of [customer, partner]) {
    for (const path of [
      dashboard,
      users,
      audit,
      '/admin/overview',
      '/admin/list/customers',
      '/admin/list/redemptions',
    ]) {
      await expectHttp(403, path, role);
    }
  }
  const lookup = `${users}/lookup`;
  await expectHttp(403, lookup, otp, { email: partner.email });
  await expectHttp(403, lookup, partner, { email: customer.email });
  await expectHttp(403, lookup, { ...staff, csrf: randomUUID() }, { email: customer.email });
  for (const [address, role] of [
    [customer.email, 'customer'],
    [partner.email, 'partner'],
    [staff.email, 'admin'],
    [newEmail(), 'none'],
  ]) {
    const result = await expectHttp(200, lookup, staff, { email: address.toUpperCase() });
    assert.deepEqual(await result.json(), { role });
  }
  await expectHttp(403, users, otp);
  await expectHttp(403, users, otp, { email: newEmail(), password });
  await expectHttp(403, users, { ...staff, csrf: randomUUID() }, { email: newEmail(), password });
  await expectHttp(422, users, staff, { email: newEmail(), password, role: 'admin' });
  await expectHttp(422, users, staff, { email: newEmail(), password: 'short' });
  for (const email of [owner, 'admin@example.test']) await expectHttp(403, users, staff, { email, password });
  await expectHttp(409, users, staff, { email: customer.email, password });
  await expectHttp(422, `${dashboard}?hours=48`, staff);
  for (const hours of [24, 168, 720]) {
    const actual = await (await expectHttp(200, `${dashboard}?hours=${hours}`, otp)).json();
    const expected = await overview(db, hours);
    assert.deepEqual(actual.summary, expected.summary);
    assert.deepEqual(actual.tasks, expected.tasks);
    assert.equal(Date.parse(actual.until) - Date.parse(actual.since), hours * 3600000);
    assert.deepEqual(
      actual.recent.map((r: { id: string }) => r.id),
      expected.recent.map((r) => r.id),
    );
    assert.equal(
      actual.statuses.reduce((sum: number, r: { n: number }) => sum + Number(r.n), 0),
      Number(actual.summary.redeemed),
    );
    for (const field of ['issued', 'redeemed', 'customers', 'discount']) {
      assert.equal(
        actual.buckets.reduce((sum: number, r: Record<string, number>) => sum + Number(r[field]), 0),
        Number(actual.summary[field]),
      );
    }
  }
  const summary = await (await expectHttp(200, '/admin/overview', otp)).json();
  assert(Number(summary.redemptions.payable) > 0);
  const namePath = `/admin/customers/${customer.id}/name`;
  const change = { name: 'New Display', previous: 'Demo User', reason: 'Customer request' };
  await expectHttp(409, `/admin/customers/${partner.id}/name`, staff, change);
  const renames = await Promise.all([send(namePath, staff, change), send(namePath, another, change, second)]);
  assert.deepEqual(renames.map((r) => r.status).sort(), [200, 409]);
  const group = await (
    await expectHttp(200, `/admin/list/customers?page=1&q=${customer.email}`, staff)
  ).json();
  assert.equal(group.total, 1);
  assert.equal(group.items[0].name, change.name);
  const [rename] = (await (await expectHttp(200, `${audit}?page=1&q=${customer.id}`, otp)).json()).items;
  assert.equal(rename.detail.reason, change.reason);
  const email = newEmail();
  const creates = await Promise.all([
    send(users, staff, { email, password }),
    send(users, another, { email, password }, second),
  ]);
  assert.deepEqual(creates.map((r) => r.status).sort(), [201, 409]);
  const target = await login(email, password);
  assert.equal((await authenticateStaff(db, email, password)).id, target.id);
  const manage = `${users}/${target.id}/manage`,
    reset = `${users}/${target.id}/password`;
  const renameAccount = { action: 'email', previous: email, email: newEmail() };
  await expectHttp(403, manage, target, renameAccount);
  await expectHttp(422, manage, staff, { ...renameAccount, email: owner });
  await expectHttp(409, manage, staff, { ...renameAccount, email: partner.email });
  await expectHttp(409, manage, staff, { ...renameAccount, previous: newEmail() });
  await db.execute(
    "INSERT INTO contacts(id,user_id,kind,value,verified_at) VALUES(?,?,'email',?,UTC_TIMESTAMP())",
    [randomUUID(), target.id, email],
  );
  await expectHttp(200, manage, staff, renameAccount);
  await expectHttp(401, users, target);
  const edited = await login(renameAccount.email, password);
  const nextPassword = randomUUID();
  const challenge = randomUUID();
  await db.execute(
    'INSERT INTO otp_challenges(id,email,digest,expires_at) VALUES(?,?,?,UTC_TIMESTAMP()+INTERVAL 5 MINUTE)',
    [challenge, edited.email, '0'.repeat(64)],
  );
  await expectHttp(200, reset, staff, { password: nextPassword });
  await expectHttp(401, users, edited);
  assert((await rows(db, 'SELECT consumed_at FROM otp_challenges WHERE id=?', [challenge]))[0].consumed_at);
  await expectHttp(401, '/auth/password', undefined, { email: edited.email, password, superLogin: false });
  const active = await login(edited.email, nextPassword);
  const remove = { action: 'remove', previous: edited.email, confirmed: true };
  await expectHttp(422, manage, staff, { ...remove, confirmed: false });
  await expectHttp(200, manage, staff, remove);
  await expectHttp(401, users, active);
  await expectHttp(403, reset, staff, { password });
  const events = await (await expectHttp(200, `${audit}?page=1&q=${target.id}`, staff)).json();
  assert.equal(events.items.filter((row: { action: string }) => row.action === 'admin.removed').length, 1);
  assert(!JSON.stringify(events).includes(nextPassword));
  assert.equal((await rows(db, 'SELECT id FROM users WHERE id=?', [target.id])).length, 1);
  await addStaff(db, { email: owner, password });
  const master = await login(owner, password, true);
  const [liveVoucher] = await rows(
    db,
    "SELECT u.id,u.email FROM users u JOIN vouchers v ON v.user_id=u.id WHERE v.state='available' AND v.expires_at>UTC_TIMESTAMP() LIMIT 1",
  );
  assert(liveVoucher);
  await expectHttp(409, `${users}/${liveVoucher.id}/remove`, master, {
    role: 'customer',
    previous: liveVoucher.email,
    confirmed: true,
  });
  await expectHttp(422, `${users}/${partner.id}/remove`, master, {
    role: 'partner',
    previous: partner.email,
    confirmed: true,
  });
  await expectHttp(409, `${users}/${partner.id}/remove`, master, {
    role: 'customer',
    previous: partner.email,
    confirmed: true,
  });
  {
    const role = 'customer';
    const candidate = await actor(role);
    const path = `${users}/${candidate.id}/remove`;
    const data = { role, previous: candidate.email, confirmed: true };
    const listPath = `/admin/list/customers?page=1&q=${encodeURIComponent(candidate.email)}`;
    assert.equal((await (await expectHttp(200, listPath, master)).json()).total, 1);
    await expectHttp(403, path, staff, data);
    await expectHttp(403, path, { ...master, csrf: randomUUID() }, data);
    await expectHttp(422, path, master, { ...data, confirmed: false });
    await expectHttp(409, path, master, { ...data, previous: newEmail() });
    await db.execute(
      "INSERT INTO contacts(id,user_id,kind,value,verified_at) VALUES(?,?,'email',?,UTC_TIMESTAMP())",
      [randomUUID(), candidate.id, candidate.email],
    );
    await expectHttp(200, path, master, data);
    await expectHttp(401, '/me', candidate);
    await expectHttp(409, path, master, data);
    assert.equal((await (await expectHttp(200, listPath, master)).json()).total, 0);
    assert.equal((await rows(db, 'SELECT id FROM contacts WHERE user_id=?', [candidate.id])).length, 0);
    assert.equal(
      (
        await rows(db, 'SELECT id FROM audit_events WHERE entity_id=? AND action=?', [
          candidate.id,
          `${role}.removed`,
        ])
      ).length,
      1,
    );
  }
  const firstPassword = { password: randomUUID(), initial: true };
  const setPassword = `${users}/${otp.id}/password`;
  await expectHttp(403, setPassword, staff, firstPassword);
  for (const account of [partner, customer])
    await expectHttp(403, `${users}/${account.id}/password`, master, firstPassword);
  await expectHttp(200, setPassword, master, firstPassword);
  await expectHttp(409, setPassword, master, firstPassword);
  assert.equal((await login(otp.email, firstPassword.password)).id, otp.id);
  await expectHttp(401, dashboard, otp);
  await expectHttp(403, `${users}/${master.id}/password`, staff, { password });
  await expectHttp(403, `${users}/${master.id}/manage`, staff, { ...remove, previous: owner });
  const list = (await (await expectHttp(200, users, staff)).json()) as {
    id: string;
    owner: boolean;
    canManage: boolean;
    canReset: boolean;
  }[];
  const ownerRow = list.find((u) => u.owner)!;
  assert(!ownerRow.canManage && !ownerRow.canReset && !list.some((u) => u.id === target.id));
  assert(!JSON.stringify(list).includes('password_hash'));
  assert(
    (
      await (
        await expectHttp(200, `${users}/${master.id}/password`, master, { password: randomUUID() })
      ).json()
    ).signedOut,
  );
  await expectHttp(401, users, master);
  await db.execute(
    'UPDATE sessions SET authenticated_at=UTC_TIMESTAMP()-INTERVAL 16 MINUTE WHERE user_id=?',
    [staff.id],
  );
  await expectHttp(403, users, staff, { email: newEmail(), password });
  const ops = spawnSync('php', [process.env.DRILL_ARTISAN!, 'campaign:operations'], {
    encoding: 'utf8',
    timeout: 15000,
  });
  assert.equal(ops.status, 1);
  assert(JSON.parse(ops.stdout).alerts.includes('failed_deliveries'));
  assert.equal(
    spawnSync('php', [process.env.DRILL_ARTISAN!, 'campaign:setup-owner', '--no-interaction']).status,
    1,
  );
} finally {
  await db.end();
}
