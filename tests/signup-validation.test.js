import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidSignupEmail, isValidEgyptianPhone } from '../src/lib/signup-validation.js';

test('signup accepts valid email addresses and rejects malformed values', () => {
  assert.equal(isValidSignupEmail('customer@example.com'), true);
  assert.equal(isValidSignupEmail('  customer+shop@example.co  '), true);
  assert.equal(isValidSignupEmail('customer.example.com'), false);
  assert.equal(isValidSignupEmail('customer@'), false);
});

test('signup accepts exactly 11 Egyptian phone digits after normalization', () => {
  assert.equal(isValidEgyptianPhone('01012345678'), true);
  assert.equal(isValidEgyptianPhone('+20 1012345678'), false);
  assert.equal(isValidEgyptianPhone('0101234567'), false);
  assert.equal(isValidEgyptianPhone('010123456789'), false);
});
