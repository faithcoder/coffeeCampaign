import test from 'node:test';
import assert from 'node:assert/strict';
import { clientIp } from '../server/security.js';
test('Untrusted direct peers cannot spoof forwarding headers', () =>
  assert.equal(clientIp('198.51.100.1', '1.2.3.4', ['127.0.0.0/8']), '198.51.100.1'));
test('Walks verified chain right to left, stopping at first untrusted hop', () => {
  assert.equal(
    clientIp('127.0.0.1', '1.2.3.4, 198.51.100.2, 10.0.0.1', ['127.0.0.0/8', '10.0.0.0/8']),
    '198.51.100.2',
  );
  assert.equal(clientIp('::ffff:127.0.0.1', '2001:db8::1', ['127.0.0.0/8']), '2001:db8::1');
});
test('Malformed chains and missing trust configuration fall back conservatively', () => {
  assert.equal(clientIp('127.0.0.1', 'malformed', ['127.0.0.0/8']), '127.0.0.1');
  assert.equal(clientIp('127.0.0.1', '1.2.3.4', []), '127.0.0.1');
});
