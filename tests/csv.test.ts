import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell } from '../server/history.js';
test('CSV escapes quotes and neutralizes formula-triggering text', () => {
  assert.equal(csvCell('Café "River"'), '"Café ""River"""');
  for (const value of ['=HYPERLINK("bad")', '+123', '-42', '@SUM(1)', '  =SUM(1)', '\tcommand'])
    assert.ok(csvCell(value).startsWith('"\''));
  assert.equal(csvCell('400.00'), '"400.00"');
});
