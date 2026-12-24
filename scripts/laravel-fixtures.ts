import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDatabase } from '../server/db.js';
import { hash } from '../server/security.js';
import { signInvoice } from '../server/domain/signature.js';

export const first = Number(process.env.DRILL_AUTH_PORT);
export const reviewPort = Number(process.env.DRILL_REVIEW_PORT);
export const second = Number(process.env.DRILL_SECOND_PORT);
assert(
  first &&
    second &&
    reviewPort &&
    first !== second &&
    process.env.TEST_DATABASE_SOCKET?.startsWith('/tmp/coffee-drill-'),
);
export const db = openDatabase();
type Actor = { token: string; csrf: string; id: string; email: string };
export const intake = '/integrations/upmind/vouchers';

export async function actor(role: string, staff = false): Promise<Actor> {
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

export async function send(path: string, user?: Actor, body?: object | string, port = first) {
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

export async function expectHttp(status: number, path: string, user?: Actor, body?: object | string) {
  const response = await send(path, user, body);
  assert.equal(response.status, status, [path, response.status].join(' '));
  return response;
}

export function signed(email: string, invoiceNumber: string = randomUUID()) {
  return {
    email,
    invoiceNumber,
    phone: '01700-000000',
    customerName: 'Campaign Fixture',
    validatedCode: signInvoice(invoiceNumber, email, process.env.UPMIND_SIGNING_SECRET!),
  };
}
