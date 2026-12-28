import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { z } from 'zod';
import { openDatabase } from '../server/db.js';
import { rows, transaction } from '../server/sql.js';
import { encrypt, base32 } from '../server/mfa.js';
import { audit } from '../server/security.js';

// Offline operator procedure, never an HTTP endpoint. Recovery requires explicit flags.
const email = z.email().parse(process.argv[2]).toLowerCase();
const recover = process.argv.includes('--recover');
const reasonIndex = process.argv.indexOf('--reason');
const reason = recover
  ? z
      .string()
      .min(10)
      .max(500)
      .parse(reasonIndex >= 0 ? process.argv[reasonIndex + 1] : undefined)
  : 'Initial administrator MFA enrollment';
const db = openDatabase();
let artifact: string | undefined;
try {
  await transaction(db, async (connection) => {
    const [user] = await rows(connection, "SELECT id FROM users WHERE email=? AND role='admin' FOR UPDATE", [
      email,
    ]);
    if (!user) throw new Error('Provision an admin user explicitly before MFA setup.');
    const [existing] = await rows(connection, 'SELECT user_id FROM admin_mfa WHERE user_id=? FOR UPDATE', [
      user.id,
    ]);
    if (existing && !recover)
      throw new Error(
        'MFA already configured. An explicit --recover --reason operator procedure is required.',
      );
    if (!existing && recover) throw new Error('MFA is not configured. Use initial enrollment instead.');
    const secret = randomBytes(20);
    const uri = `otpauth://totp/HostingCampaign:${encodeURIComponent(email)}?secret=${base32(secret)}&issuer=HostingCampaign&algorithm=SHA1&digits=6&period=30`;
    await mkdir('private', { recursive: true, mode: 0o700 });
    artifact = `private/admin-onboarding-${randomUUID()}.txt`;
    await writeFile(artifact, `${uri}\n`, { flag: 'wx', mode: 0o600 });
    await connection.execute(
      'INSERT INTO admin_mfa (user_id,secret_encrypted,last_step) VALUES (?,?,0) ON DUPLICATE KEY UPDATE secret_encrypted=VALUES(secret_encrypted),last_step=0',
      [user.id, encrypt(secret.toString('hex'))],
    );
    await connection.execute('DELETE FROM sessions WHERE user_id=?', [user.id]);
    await connection.execute(
      'UPDATE otp_challenges SET consumed_at=UTC_TIMESTAMP(3) WHERE email=? AND consumed_at IS NULL',
      [email],
    );
    await audit(connection, null, recover ? 'admin.mfa_recovered' : 'admin.mfa_enrolled', user.id, {
      reason,
      procedure: 'local_operator',
    });
  });
  console.log(
    `Admin MFA ${recover ? 'recovered' : 'provisioned'}. Sessions and outstanding email challenges revoked. Import the private admin-onboarding file into your authenticator, then remove it.`,
  );
} catch (error) {
  if (artifact) await unlink(artifact).catch(() => {});
  throw error;
} finally {
  await db.end();
}
