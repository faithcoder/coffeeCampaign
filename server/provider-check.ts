import { enqueue } from './deliveries.js';
import { z } from 'zod';
import { decrypt } from './mfa.js';
import { audit } from './security.js';
import { HttpError, rows, type Database } from './sql.js';
import { sampleLogin } from './templates.js';

const common = { revision: z.number().int().min(0), secret: z.string().max(1024).default('') };
export const settings = z.discriminatedUnion('channel', [
  z
    .object({
      ...common,
      channel: z.literal('email'),
      host: z.hostname(),
      port: z.number().int().min(1).max(65535),
      senderName: z
        .string()
        .trim()
        .max(100)
        .regex(/^[^\r\n]*$/)
        .optional(),
      tls: z.enum(['TLS', 'STARTTLS']),
      sender: z.email().max(254),
      username: z.string().trim().min(1).max(254),
    })
    .strict(),
  z
    .object({
      ...common,
      channel: z.literal('sms'),
      provider: z.string().trim().min(1).max(100),
      endpoint: z
        .string()
        .max(400)
        .refine((value) => {
          if (!value) return true;
          try {
            const u = new URL(value);
            return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash;
          } catch {
            return false;
          }
        })
        .optional(),
      sender: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9 ._-]{1,32}$/),
    })
    .strict(),
]);

// Only fictional destinations. Never include credentials, session data or provider URLs.
export function sampleEnvelope(channel: 'email' | 'sms', sender: string, message: string) {
  if (channel === 'email')
    return {
      channel,
      mail: { from: sender, to: 'preview@example.test', subject: 'Test sign-in', text: message },
    };
  return { channel, sms: { sender, to: '+12025550123', message } };
}

const check = z.object({ channel: z.enum(['email', 'sms']), revision: z.number().int().positive() }).strict();
export async function checkSettings(db: Database, actor: string, input: unknown, sampleId?: string) {
  const { channel, revision } = check.parse(input);
  const [saved] = await rows(
    db,
    'SELECT revision,configuration,encrypted_secret FROM delivery_settings WHERE channel=? LOCK IN SHARE MODE',
    [channel],
  );
  if (!saved || saved.revision !== revision)
    throw new HttpError(409, 'stale_settings', 'Settings changed. Reload before checking.');
  const config = settings.parse({ ...saved.configuration, channel, revision });
  let readable = false;
  try {
    readable = Boolean(decrypt(saved.encrypted_secret));
  } catch {
    /* Keep key and ciphertext errors private. */
  }
  if (!readable)
    throw new HttpError(
      422,
      'credential_unreadable',
      'Cannot open the saved Test credential. Check the encryption key.',
    );
  const { message, templateRevision } = await sampleLogin(db, channel);
  const envelope = sampleEnvelope(channel, config.sender, message);
  const length = Array.from(envelope.channel === 'email' ? envelope.mail.text : envelope.sms.message).length;
  const result = { channel, revision, templateRevision, length };
  if (sampleId) {
    const to = envelope.channel === 'email' ? envelope.mail.to : envelope.sms.to;
    await enqueue(db, `preview:${actor}:${channel}:${sampleId}`, channel, {
      to,
      template: 'test_sample',
      message,
      templateRevision,
    });
  }
  await audit(db, actor, sampleId ? 'delivery.sample' : 'delivery.checked', channel, result);
  return result;
}
