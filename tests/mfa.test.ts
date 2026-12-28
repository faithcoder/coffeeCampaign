import test from 'node:test';
import assert from 'node:assert/strict';
import { totp, verifyTotp, encrypt, decrypt } from '../server/mfa.js';
test('TOTP matches RFC 6238 SHA-1 published vectors', () => {
  const secret = Buffer.from('12345678901234567890').toString('hex');
  for (const [time, expected] of [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ] as const)
    assert.equal(totp(secret, Math.floor(time / 30), 8), expected);
});
test('TOTP replay and wrong codes fail; encrypted secrets detect tampering', () => {
  const secret = '12'.repeat(20);
  const step = 1000;
  const code = totp(secret, step);
  assert.equal(verifyTotp(secret, code, step - 1, step * 30000), step);
  assert.equal(verifyTotp(secret, code, step, step * 30000), null);
  process.env.TEST_ENCRYPTION_KEY = 'aa'.repeat(32);
  const encrypted = encrypt(secret);
  assert.equal(decrypt(encrypted), secret);
  const changedByte = encrypted.endsWith('00') ? '01' : '00';
  assert.throws(() => decrypt(`${encrypted.slice(0, -2)}${changedByte}`));
});
