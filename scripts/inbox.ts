import { owner } from '../server/staff.js';
import { testAdminOtpOnly } from '../server/local-admin.js';
import { openDatabase } from '../server/db.js';
import { rows } from '../server/sql.js';
import { runTestWorker } from '../server/deliveries.js';
const pool = openDatabase();
try {
  await runTestWorker(pool);
  const address = process.argv[2]?.trim().toLowerCase();
  if (!address) {
    console.log(
      JSON.stringify(
        await rows(
          pool,
          'SELECT kind,payload,created_at FROM message_inbox ORDER BY created_at DESC LIMIT 10',
        ),
        null,
        2,
      ),
    );
  } else {
    const [admin] = await rows(
      pool,
      "SELECT u.id FROM users u LEFT JOIN admin_mfa m ON m.user_id=u.id WHERE u.email=? AND u.role='admin' AND m.user_id IS NULL",
      [address],
    );
    if (address === owner) console.log('Sign in at /superass with your password. No OTP is required.');
    else if (admin && !testAdminOtpOnly(address))
      console.log('Set up the administrator authenticator first. See the onboarding steps in README.md.');
    else {
      const [latest] = await rows(
        pool,
        `SELECT i.payload FROM otp_challenges c LEFT JOIN message_inbox i ON i.delivery_key=CONCAT('otp:',c.id)
    WHERE c.email=? AND c.consumed_at IS NULL AND c.attempts<5 AND c.expires_at>UTC_TIMESTAMP(3)
    ORDER BY c.created_at DESC LIMIT 1`,
        [address],
      );
      console.log(
        latest?.payload?.code
          ? `Test login verification code for ${address} = ${latest.payload.code}`
          : 'No active login code found. Request a code, then run this command again.',
      );
    }
  }
} finally {
  await pool.end();
}
