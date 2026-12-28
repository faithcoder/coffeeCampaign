import { randomUUID } from 'node:crypto';
import { openDatabase } from '../server/db.js';
import { rows, transaction } from '../server/sql.js';
import { hashPin } from '../server/security.js';
import { issue } from '../server/issuance.js';
import { signInvoice } from '../server/domain/signature.js';
const pool = openDatabase();
try {
  await transaction(pool, async (db) => {
    for (const [email, name, role] of [
      ['ayesha@example.test', 'Ayesha Demo', 'customer'],
      ['partner@example.test', 'Garden Coffee Partner', 'partner'],
      ['admin@example.test', 'Demo Administrator', 'admin'],
    ])
      await db.execute('INSERT IGNORE INTO users (id,email,name,role) VALUES (?,?,?,?)', [
        randomUUID(),
        email,
        name,
        role,
      ]);
    const [existing] = await rows(db, "SELECT id FROM campaigns WHERE name='A little treat'");
    if (existing) return;
    const campaign = randomUUID();
    await db.execute(
      "INSERT INTO campaigns (id,name,offer,terms,terms_version,face_poisha,state,starts_at,ends_at,auto_slot) VALUES (?,'A little treat','৳500 coffee & food voucher','Single use. Unused value is forfeited. Receipt approval is required for partner payout.','v1',50000,'active',UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 365 DAY),1)",
      [campaign],
    );
    const [partnerUser] = await rows(db, "SELECT id FROM users WHERE email='partner@example.test'");
    for (const [index, name] of ['Garden Coffee', 'River Kitchen'].entries()) {
      const partner = randomUUID();
      await db.execute('INSERT INTO partners (id,name) VALUES (?,?)', [partner, name]);
      for (const [branch, area] of ['Dhanmondi', 'Banani'].entries()) {
        const outlet = randomUUID();
        await db.execute(
          'INSERT INTO outlets (id,partner_id,code,name,address,phone,phone_verified,pin_hash) VALUES (?,?,?,?,?,?,TRUE,?)',
          [
            outlet,
            partner,
            `DEMO-${index + 1}-${branch + 1}`,
            area,
            `Fictional ${area} branch`,
            '01700000000',
            hashPin('246810'),
          ],
        );
        await db.execute('INSERT INTO campaign_outlets (campaign_id,outlet_id) VALUES (?,?)', [
          campaign,
          outlet,
        ]);
        if (index === 0)
          await db.execute('INSERT INTO memberships (user_id,outlet_id) VALUES (?,?)', [
            partnerUser.id,
            outlet,
          ]);
      }
    }
  });
  for (const invoiceNumber of ['DEMO-101', 'DEMO-102'])
    await issue(pool, {
      invoiceNumber,
      email: 'ayesha@example.test',
      phone: '01700000000',
      customerName: 'Ayesha Demo',
      validatedCode: signInvoice(invoiceNumber, 'ayesha@example.test', process.env.TEST_SIGNING_SECRET!),
    });
  await pool.execute(
    "INSERT IGNORE INTO invoice_requests (id,invoice_number,signed_email,email_key,phone_unverified,customer_name,reason) VALUES (?,'DEMO-103','pending@example.test','pending@example.test','01700000000','Pending Demo','manual_review')",
    [randomUUID()],
  );
  console.log(
    'Relational Test fixtures ready: ayesha@example.test and partner@example.test. Test branch PIN: 246810. Admin login remains disabled pending MFA.',
  );
} finally {
  await pool.end();
}
