import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../server/templates.js';

test('Templates require every placeholder once and never reinterpret substituted values', () => {
  for (const body of ['Code', '{code}{code}', '{to}', '{{code}}', '{code} {phone}'])
    assert.throws(() => render('sms_login', body, { code: '000000' }), { code: 'invalid_template' });
  assert.equal(
    render('shop_verification', '{name} {phone} {amount}', {
      name: '{phone}',
      phone: '…321',
      amount: '400.00',
    }),
    '{phone} …321 400.00',
  );
  assert.throws(() => render('ready_voucher', 'Ready', {}), { code: 'unknown_template' });
});
