import test from 'node:test';
import assert from 'node:assert/strict';
import { branchCode, distanceKm } from '../web/src/BranchPicker.js';
test('QR parsing only accepts this application origin and branch route', () => {
  assert.equal(branchCode('https://example.test/r/DEMO-1-1', 'https://example.test'), 'DEMO-1-1');
  assert.equal(branchCode('/r/0042', 'https://example.test'), '0042');
  assert.equal(branchCode('/r/BR-1234', 'https://example.test'), 'BR-1234');
  for (const value of [
    'https://evil.test/r/DEMO-1-1',
    'javascript:alert(1)',
    '/dashboard',
    '/r/DEMO-1-1?redirect=elsewhere',
    '/r/DEMO-1-1#bad',
    '/r/%2Fbad',
  ])
    assert.equal(branchCode(value, 'https://example.test'), null);
});
test('Nearby distance uses branch coordinates without changing a selection', () => {
  assert.equal(distanceKm({ latitude: 23, longitude: 90 }, { latitude: 23, longitude: 90 }), 0);
  const km = distanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 });
  assert.ok(km > 111 && km < 112);
});
