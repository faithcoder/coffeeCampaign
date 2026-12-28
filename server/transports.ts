import nodemailer from 'nodemailer';
import { z } from 'zod';
import { decrypt } from './mfa.js';
import { rows, HttpError, type Database } from './sql.js';

export const gateway = 'https://bulksmsbd.net/api/';
type Channel = 'email' | 'sms';
export function normalize(channel: Channel, raw: string) {
  const value = raw.trim().toLowerCase();
  if (channel === 'email') return z.email().safeParse(value).success && !value.endsWith('.test') ? value : '';
  const number = value
    .replace(/[ -]/g, '')
    .replace(/^\+880/, '880')
    .replace(/^01/, '8801');
  return /^8801[3-9]\d{8}$/.test(number) ? number : '';
}
export function enabled(channel: Channel) {
  return (
    process.env.APP_MODE === 'test' && process.env[`${channel.toUpperCase()}_DELIVERY_MODE`] === 'allowlist'
  );
}
export function broadDelivery(channel: Channel) {
  const list = process.env[`TEST_${channel.toUpperCase()}_ALLOWLIST`]?.trim();
  return enabled(channel) && list === (channel === 'email' ? '*' : '8801*');
}
export function allowed(channel: Channel, to: string) {
  const dest = normalize(channel, to);
  if (!dest || !enabled(channel)) return false;
  return (
    broadDelivery(channel) ||
    !!process.env[`TEST_${channel.toUpperCase()}_ALLOWLIST`]
      ?.split(',')
      .some((x) => normalize(channel, x) === dest)
  );
}
function fail(message: string): never {
  throw new HttpError(422, 'provider_error', message);
}
const errors: Record<number, string> = {
  1001: 'Invalid number',
  1002: 'Invalid or disabled sender',
  1003: 'Missing fields',
  1005: 'Internal error',
  1006: 'Balance expired',
  1007: 'Insufficient credit',
  1011: 'Unknown account',
  1012: 'Bengali required for masking',
  1013: 'No sender gateway',
  1014: 'Unknown sender type',
  1015: 'No valid gateway',
  1016: 'No active price',
  1017: 'Missing price',
  1018: 'Account disabled',
  1019: 'Pricing disabled',
  1020: 'Parent account missing',
  1021: 'Parent price unavailable',
  1031: 'Account unverified',
  1032: 'Server IP not whitelisted',
};
export async function bulk(secret: string, sender: string, to?: string, message?: string) {
  const body = new URLSearchParams({ api_key: secret });
  if (to) {
    const number = normalize('sms', to);
    if (!number || !message) fail('Check the Bangladesh number and message.');
    Object.entries({ number, senderid: sender, type: 'text', message }).forEach(([key, value]) =>
      body.set(key, value),
    );
  }
  const response = await fetch(gateway + (to ? 'smsapi' : 'getBalanceApi'), {
    method: 'POST',
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) fail(`BulkSMSBD HTTP ${response.status}`);
  const result = (await response.json()) as Record<string, unknown>;
  const code = Number(result?.response_code ?? result?.status_code ?? result?.code ?? result);
  if (to && code === 202) return 'SMS submitted';
  if (
    !to &&
    (!Number.isFinite(code) || code === 202 || code === 200) &&
    /^\d+(\.\d+)?$/.test(String(result?.balance))
  )
    return `Balance ${result.balance}`;
  fail(errors[code] ? `BulkSMSBD ${code} · ${errors[code]}` : 'Unexpected BulkSMSBD response');
}
export function subject(p: { subject?: string; template?: string }) {
  return p.subject || `Hosting.com · ${String(p.template ?? 'Campaign').replaceAll('_', ' ')}`;
}
export async function provider(
  db: Database,
  channel: Channel,
  p?: { to: string; message?: string; subject?: string; template?: string },
) {
  if (!enabled(channel) || (p && !allowed(channel, p.to)))
    fail('External delivery is disabled or recipient not approved.');
  const [saved] = await rows(
    db,
    'SELECT configuration,encrypted_secret FROM delivery_settings WHERE channel=?',
    [channel],
  );
  if (!saved?.encrypted_secret) fail('Save provider settings first.');
  const c = saved.configuration;
  try {
    let secret: string;
    try {
      secret = decrypt(saved.encrypted_secret);
    } catch {
      fail('Cannot read this credential. Restore the original TEST_ENCRYPTION_KEY in the worker.');
    }

    if (channel === 'sms') {
      if (c.provider.toLowerCase() !== 'bulksmsbd' || (c.endpoint && c.endpoint !== `${gateway}smsapi`))
        fail('Use BulkSMSBD and its HTTPS endpoint.');
      return await bulk(secret, c.sender, p?.to, p?.message);
    }
    if (
      c.host !== process.env.TEST_SMTP_HOST ||
      !((c.port === 587 && c.tls === 'STARTTLS') || (c.port === 465 && c.tls === 'TLS'))
    )
      fail('Check approved SMTP host, port and encryption.');
    const transport = nodemailer.createTransport({
      host: c.host,
      port: c.port,
      secure: c.port === 465,
      requireTLS: true,
      auth: { user: c.username, pass: secret },
      connectionTimeout: 6000,
      greetingTimeout: 5000,
      socketTimeout: 8000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    if (!p) {
      await transport.verify();
      return 'SMTP authentication succeeded.';
    }
    await transport.sendMail({
      from: { name: c.senderName || 'Hosting.com', address: c.sender },
      to: { name: '', address: normalize('email', p.to) },
      subject: subject(p),
      text: p.message,
    });
    return 'Email submitted';
  } catch (error) {
    const e = error as Error & { code?: string; cause?: { code?: string } };
    if (e instanceof HttpError) throw e;
    const name = channel === 'sms' ? 'BulkSMSBD' : 'SMTP';
    const code = e.cause?.code ?? e.code ?? '';
    if (['ENOTFOUND', 'EAI_AGAIN', 'EDNS'].includes(code))
      fail(`${name} DNS lookup failed. Check the server hostname and DNS.`);
    if (['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'].includes(code) || e.name === 'TimeoutError')
      fail(`${name} timed out. Check outbound network access.`);
    if (code === 'ECONNREFUSED') fail(`${name} connection refused. Check outbound port access.`);
    if (
      [
        'ETLS',
        'CERT_HAS_EXPIRED',
        'ERR_TLS_CERT_ALTNAME_INVALID',
        'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      ].includes(code)
    )
      fail(`${name} TLS verification failed. Check the hostname and certificate.`);
    fail(
      channel === 'sms'
        ? 'BulkSMSBD unavailable. Check HTTPS connectivity.'
        : e.code === 'EAUTH'
          ? 'SMTP authentication rejected. Check mailbox credentials.'
          : 'SMTP error. Check server, TLS, sender and network.',
    );
  }
}
