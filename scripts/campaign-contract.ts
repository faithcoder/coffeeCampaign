import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { openDatabase } from '../server/db.js';
import { hash } from '../server/security.js';
import { signInvoice } from '../server/domain/signature.js';
import { rows } from '../server/sql.js';

const first = Number(process.env.DRILL_AUTH_PORT);
const reviewPort = Number(process.env.DRILL_REVIEW_PORT);
const second = Number(process.env.DRILL_SECOND_PORT);
assert(
  first &&
    second &&
    reviewPort &&
    first !== second &&
    process.env.TEST_DATABASE_SOCKET?.startsWith('/tmp/coffee-drill-'),
);
const db = openDatabase();
type Actor = { token: string; csrf: string; id: string; email: string };
const intake = '/integrations/upmind/vouchers';

async function actor(role: string, staff = false): Promise<Actor> {
  const id = randomUUID(),
    email = `${id}@example.test`,
    token = staff ? `staff-${id}` : id,
    csrf = randomUUID();
  await db.execute('INSERT INTO users(id,email,name,role) VALUES (?,?,?,?)', [id, email, 'Demo User', role]);
  await db.execute(
    'INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES (?,?,?,UTC_TIMESTAMP()+INTERVAL 1 HOUR)',
    [hash(token), id, csrf],
  );
  return { token, csrf, id, email };
}

async function send(path: string, user?: Actor, body?: object | string, port = first) {
  const headers = new Headers({ 'X-Forwarded-For': '192.0.2.39' });
  if (user) {
    headers.set('Cookie', `campaign_test_session=${user.token}`);
    headers.set('X-CSRF-Token', user.csrf);
  }
  if (!(body instanceof FormData)) headers.set('Content-Type', 'application/json');
  return fetch(`http://127.0.0.1:${port}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body instanceof FormData || typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function expectHttp(status: number, path: string, user?: Actor, body?: object | string) {
  const response = await send(path, user, body);
  assert.equal(response.status, status, [path, response.status].join(' '));
  return response;
}

function signed(email: string, invoiceNumber: string = randomUUID()) {
  return {
    email,
    invoiceNumber,
    phone: '01700-000000',
    customerName: 'Campaign Fixture',
    validatedCode: signInvoice(invoiceNumber, email, process.env.TEST_SIGNING_SECRET!),
  };
}

try {
  const admin = await actor('admin', true),
    otpAdmin = await actor('admin');
  const partner = await actor('partner'),
    customer = await actor('customer');
  const [seed] = await rows(db, 'SELECT id FROM campaigns WHERE auto_slot=1');
  const [branch] = await rows(db, 'SELECT id FROM outlets WHERE active=1 LIMIT 1');
  const campaigns = '/admin/campaigns';
  const form = {
    name: 'Eligibility fixture',
    offer: 'Original coupon',
    terms: 'Single use',
    facePoisha: 50000,
    validityDays: 30,
    state: 'active',
    automatic: false,
    percentBps: 2500,
    outletIds: [branch.id],
    startsAt: new Date(Date.now() - 60000).toISOString(),
    endsAt: new Date(Date.now() + 86400000).toISOString(),
  };
  await expectHttp(401, campaigns, undefined, form);
  await expectHttp(403, campaigns, partner, form);
  await expectHttp(403, '/admin/list/campaigns', customer);
  await expectHttp(403, campaigns, { ...admin, csrf: 'invalid' }, form);
  await expectHttp(409, campaigns, admin, { ...form, automatic: true });
  await expectHttp(422, campaigns, admin, { ...form, automatic: true, minimumUsdCents: 2000 });
  await expectHttp(422, campaigns, admin, { ...form, outletIds: [randomUUID()] });
  await expectHttp(422, campaigns, admin, { ...form, endsAt: form.startsAt });
  const { id } = await (await expectHttp(201, campaigns, admin, form)).json();
  const edit = [campaigns, id].join('/');
  const revised = { ...form, revision: 1 };
  const edits = await Promise.all([send(edit, admin, revised), send(edit, admin, revised, second)]);
  assert.deepEqual(edits.map((r) => r.status).sort(), [200, 409]);
  const listing = await (await expectHttp(200, '/admin/list/campaigns?page=1&q=Eligibility', admin)).json();
  assert.equal(listing.items[0].id, id);

  const payload = signed(customer.email.toUpperCase());
  await expectHttp(400, intake, undefined, '{');
  await expectHttp(400, intake, undefined, {});
  await expectHttp(401, intake, undefined, { ...payload, email: customer.email });
  await expectHttp(422, intake, undefined, { ...payload, phone: '+123456789' });
  await db.execute('UPDATE campaigns SET auto_slot=NULL WHERE id=?', [seed.id]);
  await expectHttp(200, edit, admin, { ...form, revision: 2, automatic: true });
  const replies = await Promise.all([
    send(intake, undefined, payload),
    send(intake, undefined, payload, second),
  ]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 201]);
  const results = await Promise.all(replies.map((r) => r.json()));
  assert.deepEqual(results[0].voucher, results[1].voucher);
  assert.equal(results[0].voucher.offer, form.offer);
  await expectHttp(409, intake, undefined, signed(partner.email, payload.invoiceNumber));
  const [voucher] = await rows(
    db,
    'SELECT v.*,i.signed_email,i.eligibility FROM vouchers v JOIN invoice_requests i ON i.id=v.request_id WHERE i.invoice_number=?',
    [payload.invoiceNumber],
  );
  assert.equal(voucher.signed_email, payload.email);
  assert.equal(voucher.eligibility, 'upstream_attested');
  assert.match(voucher.code, /^HC-[0-9]{4}$/);
  const [mail] = await rows(db, 'SELECT payload FROM delivery_outbox WHERE delivery_key=?', [
    `voucher-ready:${voucher.id}`,
  ]);
  assert.ok(mail.payload.message.includes(voucher.code));
  assert.equal(mail.payload.transport, undefined);
  await expectHttp(200, edit, admin, {
    ...form,
    revision: 3,
    automatic: true,
    offer: 'Changed',
    terms: 'Updated',
    facePoisha: 75000,
  });
  const [owned] = await (await expectHttp(200, '/vouchers', customer)).json();
  assert.equal(owned.terms, form.terms);
  assert.equal(owned.face_poisha, form.facePoisha);
  assert.equal(owned.percent_bps, 2500);
  assert.equal(owned.pos_code, voucher.code);
  assert.deepEqual(
    owned.outlets.map((o: { id: string }) => o.id),
    [branch.id],
  );
  assert.deepEqual(await (await expectHttp(200, '/vouchers', partner)).json(), []);
  const banner = new FormData();
  const png = await sharp({ create: { width: 400, height: 180, channels: 3, background: '#008833' } })
    .png()
    .toBuffer();
  banner.set('banner', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'coupon.png');
  banner.set('revision', '4');
  await expectHttp(200, `${edit}/banner`, admin, banner);
  await expectHttp(409, `${edit}/banner`, admin, banner);
  const imagePath = ['/vouchers', voucher.id, 'banner'].join('/');
  await expectHttp(404, imagePath, partner);
  assert.equal((await expectHttp(200, imagePath, customer)).headers.get('content-type'), 'image/jpeg');

  await expectHttp(200, `${edit}/state`, admin, { state: 'paused' });
  const review = signed(customer.email),
    reject = signed(customer.email);
  await expectHttp(202, intake, undefined, review);
  await expectHttp(202, intake, undefined, reject);
  const decision = async (number: string) => {
    const [invoice] = await rows(db, 'SELECT id FROM invoice_requests WHERE invoice_number=?', [number]);
    return ['/admin/requests', invoice.id, 'decision'].join('/');
  };
  const approvePath = await decision(review.invoiceNumber);
  const approve = { decision: 'approve', reason: 'Reviewed by staff' };
  await expectHttp(409, approvePath, admin, approve);
  await expectHttp(200, `${edit}/state`, admin, { state: 'active' });
  await expectHttp(202, intake, undefined, review);
  await expectHttp(403, approvePath, partner, approve);
  await expectHttp(200, approvePath, admin, approve);
  await expectHttp(409, approvePath, admin, approve);
  assert.equal((await (await expectHttp(200, intake, undefined, review)).json()).status, 'already_issued');
  await expectHttp(200, await decision(reject.invoiceNumber), admin, { ...approve, decision: 'reject' });
  assert.equal((await (await expectHttp(200, intake, undefined, reject)).json()).status, 'rejected');
  const waiting = signed(customer.email);
  const held = await send(intake, undefined, waiting, reviewPort);
  assert.equal(held.status, 202);
  assert.equal((await held.json()).reason, 'staff_review');
  const approved = await send(await decision(waiting.invoiceNumber), admin, approve, reviewPort);
  assert.equal(approved.status, 200);
  const [ready] = await rows(
    db,
    `SELECT count(*) AS n FROM delivery_outbox
     WHERE JSON_UNQUOTE(JSON_EXTRACT(payload,'$.invoiceNumber'))=?`,
    [waiting.invoiceNumber],
  );
  assert.equal(ready.n, 0);
  const manual = signed(customer.email);
  assert.equal((await send(intake, undefined, manual, reviewPort)).status, 202);
  const check = { invoiceNumber: manual.invoiceNumber, email: manual.email };
  await expectHttp(409, '/admin/customers/check-invoice', admin, { ...check, email: partner.email });
  await expectHttp(200, '/admin/customers/check-invoice', admin, check);
  const confirmed = { ...check, phone: '01712345678', campaignId: id, confirmed: true, sendSms: false };
  await expectHttp(201, '/admin/customers', admin, confirmed);
  await expectHttp(409, '/admin/customers', admin, confirmed);
  const grant = { email: customer.email, campaignId: id, reference: randomUUID(), reason: 'Manual test' };
  const issued = await (await expectHttp(200, '/admin/vouchers', admin, grant)).json();
  assert.equal((await (await expectHttp(200, '/admin/vouchers', admin, grant)).json()).id, issued.id);
  const action = `/admin/vouchers/${issued.id}/action`;
  await expectHttp(403, action, customer, { action: 'expire', reason: 'Must reject' });
  await expectHttp(200, action, admin, { action: 'expire', reason: 'Expiry rehearsal' });
  await expectHttp(409, action, admin, { action: 'revoke', reason: 'Previously expired' });
  const custom = {
    invoiceNumber: randomUUID(),
    email: customer.email,
    phone: '01712345678',
    customInvoice: true,
    confirmed: true,
    campaignId: id,
    exceptionReason: 'Test exception',
  };
  await expectHttp(403, '/admin/customers', otpAdmin, custom);
  await expectHttp(201, '/admin/customers', admin, custom);
  await db.execute(
    'UPDATE sessions SET authenticated_at=UTC_TIMESTAMP()-INTERVAL 16 MINUTE WHERE user_id=?',
    [admin.id],
  );
  await expectHttp(403, '/admin/vouchers', admin, grant);
  await db.execute("UPDATE campaigns SET auto_slot=NULL,state='ended' WHERE id=?", [id]);
  await db.execute('UPDATE campaigns SET auto_slot=1 WHERE id=?', [seed.id]);
} finally {
  await db.end();
}
