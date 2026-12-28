import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto';
import ipaddr from 'ipaddr.js';
import { rows, HttpError, type Database } from './sql.js';
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function otpHash(id: string, code: string) {
  const secret = process.env.TEST_SIGNING_SECRET;
  if (!secret) throw new Error('Test secret missing');
  return createHmac('sha256', secret).update(`${id}:${code}`).digest('hex');
}
export function hashPin(pin: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pin, salt, 64).toString('hex')}`;
}
export function verifyPin(pin: string, encoded: string) {
  const [salt, digest] = encoded.split(':');
  if (!salt || !digest || !/^[a-f0-9]{128}$/.test(digest)) return false;
  return timingSafeEqual(scryptSync(pin, salt, 64), Buffer.from(digest, 'hex'));
}
export function clientIp(peer: string, forwarded: string | undefined, trusted: string[]) {
  const normalize = (ip: string) => ipaddr.process(ip).toString();
  try {
    let current = normalize(peer);
    const ranges = trusted.map((c) => ipaddr.parseCIDR(c));
    const isTrusted = (ip: string) =>
      ranges.some(([network, bits]) => {
        const address = ipaddr.parse(ip);
        return address.kind() === network.kind() && address.match(network, bits);
      });
    const chain = forwarded?.split(',').map((x) => x.trim()) ?? [];
    for (let i = chain.length - 1; i >= 0 && isTrusted(current); i--) {
      if (!ipaddr.isValid(chain[i])) return normalize(peer);
      current = normalize(chain[i]);
    }
    return current;
  } catch {
    return ipaddr.isValid(peer) ? normalize(peer) : 'unknown';
  }
}
export async function limit(db: Database, key: string, max: number, seconds: number) {
  const bucket = hash(key);
  await db.execute(
    'INSERT INTO rate_limits (bucket,hits,resets_at) VALUES (?,1,DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND)) ON DUPLICATE KEY UPDATE hits=IF(resets_at<=UTC_TIMESTAMP(3),1,hits+1), resets_at=IF(resets_at<=UTC_TIMESTAMP(3),VALUES(resets_at),resets_at)',
    [bucket, seconds],
  );
  const [record] = await rows(db, 'SELECT hits FROM rate_limits WHERE bucket=?', [bucket]);
  if (record.hits > max) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again later.');
}
export async function audit(
  db: Database,
  actor: string | null,
  action: string,
  entity: string,
  detail: unknown = {},
) {
  await db.execute('INSERT INTO audit_events (id,actor_id,action,entity_id,detail) VALUES (?,?,?,?,?)', [
    randomUUID(),
    actor,
    action,
    entity,
    JSON.stringify(detail),
  ]);
}
