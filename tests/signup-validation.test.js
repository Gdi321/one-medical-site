import test from 'node:test';
import assert from 'node:assert/strict';

const validEmail = (value) => /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(value || '').trim().toLowerCase());
const validEgyptianPhone = (value) => /^\\d{11}$/.test(String(value || '').replace(/\\D/g, ''));

test('signup accepts valid email addresses and rejects malformed values', () => {
  assert.equal(validEmail('customer@example.com'), true);
  assert.equal(validEmail('  customer+shop@example.co  '), true);
  assert.equal(validEmail('customer.example.com'), false);
  assert.equal(validEmail('customer@'), false);
});

test('signup accepts exactly 11 Egyptian phone digits after normalization', () => {
  assert.equal(validEgyptianPhone('01012345678'), true);
  assert.equal(validEgyptianPhone('+20 1012345678'), true);
  assert.equal(validEgyptianPhone('0101234567'), false);
  assert.equal(validEgyptianPhone('010123456789'), false);
});
