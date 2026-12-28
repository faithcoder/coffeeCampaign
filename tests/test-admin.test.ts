import test from 'node:test';
import assert from 'node:assert/strict';
import { testAdminOtpOnly, demoEmail } from '../server/local-admin.js';

test('MFA defaults on outside explicit test opt-out', () => {
  for (const APP_MODE of [undefined, 'test', 'live', 'production']) {
    for (const TEST_ADMIN_MFA_REQUIRED of [undefined, '', 'true', '0', 'FALSE', 'false']) {
      const env = { APP_MODE, TEST_ADMIN_MFA_REQUIRED };
      assert.equal(
        testAdminOtpOnly(demoEmail, env),
        APP_MODE === 'test' && TEST_ADMIN_MFA_REQUIRED === 'false',
      );
      assert.equal(testAdminOtpOnly('other@example.test', env), false);
    }
  }
});
