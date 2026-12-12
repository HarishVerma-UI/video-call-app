// QA #18: "Top salary" sort compared rupees with dollars when a job's currency was
// saved as the symbol "₹". currencyCode reads symbols as ISO codes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currencyCode } from '../src/currency.ts';

test('currency symbols read as ISO codes', () => {
  assert.equal(currencyCode('₹'), 'INR');
  assert.equal(currencyCode(' Rs '), 'INR');
  assert.equal(currencyCode('rs.'), 'INR');
  assert.equal(currencyCode('$'), 'USD');
  assert.equal(currencyCode('€'), 'EUR');
  assert.equal(currencyCode('£'), 'GBP');
  assert.equal(currencyCode('inr'), 'INR');
  assert.equal(currencyCode('USD'), 'USD');
  assert.equal(currencyCode(''), '');
  assert.equal(currencyCode(undefined), '');
  assert.equal(currencyCode('CTC'), 'CTC'); // free text stays as typed
});
