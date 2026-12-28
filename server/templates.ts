import { enqueue } from './deliveries.js';
import { Router } from 'express';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { audit, limit } from './security.js';
import { rows, transaction, HttpError, type Database } from './sql.js';

type Channel = 'email' | 'sms';
type Fields = Record<string, string>;
const example = {
  code: '000000',
  name: 'Demo Customer',
  phone: '01700000000',
  posCode: 'HC-7K4M',
  amount: '400.00',
  url: 'https://example.test/dashboard',
};
const definitions = [
  {
    name: 'email_login',
    label: 'Email sign-in',
    channel: 'email',
    body: 'Your verification code is {code}. It expires in five minutes.',
  },
  { name: 'sms_login', label: 'SMS sign-in', channel: 'sms', body: 'Your Hosting.com OTP is {code}' },
  {
    name: 'verify_phone',
    label: 'Phone verification',
    channel: 'sms',
    body: 'Your Hosting.com OTP is {code}',
  },
  {
    name: 'verify_shop_phone',
    label: 'Branch phone verification',
    channel: 'sms',
    body: 'Your Hosting.com OTP is {code}',
  },
  {
    name: 'shop_verification',
    label: 'Shop verification',
    channel: 'sms',
    body: '{name}, {phone}. Requested discount BDT {amount}.',
  },
  {
    name: 'voucher_expiry',
    label: 'Voucher expiry reminder',
    channel: 'email',
    body: 'Your voucher expires within 24 hours. Check the expiry time and participating branches. {url}',
  },
  {
    name: 'redemption_success',
    label: 'Successful redemption',
    channel: 'email',
    body: 'Your voucher was redeemed for BDT {amount}. Upload your receipt or review the visit. {url}',
  },
  {
    name: 'receipt_reminder',
    label: 'Receipt reminder',
    channel: 'email',
    body: 'Sign in to upload your receipt or check its review status. {url}',
  },
  {
    name: 'payout_statement',
    label: 'Partner statement',
    channel: 'email',
    body: 'Sign in to review your latest settlement. {url}',
  },
  {
    name: 'partner_invitation',
    label: 'Partner invitation',
    channel: 'email',
    body: 'Verify your invited email to accept the branch assignment. This invitation expires in 48 hours. {url}',
  },
] as const;
const tokens = (body: string) => body.match(/\{[a-z]+\}/g) ?? [];
function definition(name: string) {
  const spec = definitions.find((d) => d.name === name);
  if (!spec) throw new HttpError(404, 'unknown_template', 'Unknown message template.');
  return spec;
}
export function render(name: string, body: string, fields: Fields) {
  const expected = tokens(definition(name).body).sort();
  if (
    !body.trim() ||
    body.length > 1000 ||
    /[{}]/.test(body.replace(/\{[a-z]+\}/g, '')) ||
    tokens(body).sort().join() !== expected.join() ||
    expected.some((t) => !fields[t.slice(1, -1)])
  )
    throw new HttpError(422, 'invalid_template', 'Use each required placeholder exactly once.');
  const text = body.replace(/\{([a-z]+)\}/g, (_, key: string) => fields[key]);
  return name === 'shop_verification' && fields.posCode ? `${text} POS voucher ${fields.posCode}.` : text;
}

export async function sampleLogin(db: Database, channel: Channel) {
  const name = `${channel}_login`;
  const [saved] = await rows(db, 'SELECT body,revision FROM delivery_templates WHERE name=?', [name]);
  return {
    message: render(name, saved?.body ?? definition(name).body, example),
    templateRevision: saved?.revision ?? 0,
  };
}

export async function enqueueMessage(db: Database, key: string, channel: Channel, payload: Fields) {
  const name = payload.template === 'login_otp' ? `${channel}_login` : payload.template;
  const spec = definition(name);
  if (channel !== spec.channel) throw new Error('Invalid template channel');
  const [saved] = await rows(db, 'SELECT body,revision FROM delivery_templates WHERE name=?', [name]);
  const message =
    channel === 'sms' && payload.code
      ? `Your Hosting.com OTP is ${payload.code}`
      : render(name, saved?.body ?? spec.body, payload);
  // Only the rendered text needs customer details. Keep the existing inbox contract.
  const rest = { ...payload };
  delete rest.name;
  delete rest.phone;
  delete rest.amount;
  await enqueue(db, key, channel, { ...rest, message, templateRevision: saved?.revision ?? 0 });
}

const edit = z
  .object({ body: z.string().trim().min(1).max(1000), revision: z.number().int().nonnegative() })
  .strict();
export async function saveTemplate(db: Database, actor: string, name: string, input: unknown) {
  const { body, revision } = edit.parse(input);
  const preview = render(name, body, example);
  await db.execute(
    'INSERT INTO delivery_templates(name,body) VALUES (?,?) ON DUPLICATE KEY UPDATE name=name',
    [name, body],
  );
  const [current] = await rows(db, 'SELECT revision FROM delivery_templates WHERE name=? FOR UPDATE', [name]);
  if (current.revision !== revision)
    throw new HttpError(409, 'stale_template', 'This template changed. Reload before editing it again.');
  await db.execute('UPDATE delivery_templates SET body=?,revision=revision+1 WHERE name=?', [body, name]);
  await audit(db, actor, 'template.updated', name, { revision: revision + 1 });
  return { body, revision: revision + 1, preview };
}

export function templateRouter(pool: Pool) {
  const router = Router();
  router.get('/templates', async (_req, res) => {
    const saved = await rows(pool, 'SELECT name,body,revision FROM delivery_templates');
    res.json(
      definitions.map((spec) => {
        const current = saved.find((row) => row.name === spec.name);
        const body = current?.body ?? spec.body;
        return {
          ...spec,
          body,
          revision: current?.revision ?? 0,
          required: tokens(spec.body),
          original: spec.body,
          preview: render(spec.name, body, example),
        };
      }),
    );
  });
  router.post('/templates/:name/preview', async (req, res) => {
    const { body } = z.object({ body: z.string().trim() }).strict().parse(req.body);
    res.json({ preview: render(String(req.params.name), body, example) });
  });
  router.post('/templates/:name', async (req, res) => {
    const actor = res.locals.user;
    if (Date.now() - new Date(actor.authenticated_at).getTime() > 900000)
      throw new HttpError(403, 'reauthenticate', 'Sign in again before changing templates.');
    await limit(pool, `templates:${actor.id}`, 30, 3600);
    res.json(await transaction(pool, (db) => saveTemplate(db, actor.id, String(req.params.name), req.body)));
  });
  return router;
}
