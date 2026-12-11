import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deliveryMode,
  isActiveDiscount,
  pharmacyDeliveryFee,
  priceFor,
} from '../src/lib/business-rules.js';

test('only pharmacies receive the configured delivery fee', () => {
  assert.equal(pharmacyDeliveryFee('pharmacy', 45.5), 45.5);
  assert.equal(pharmacyDeliveryFee('distributor', 45.5), 0);
  assert.equal(pharmacyDeliveryFee('clinic', 45.5), 0);
  assert.equal(deliveryMode('pharmacy'), 'delivery');
  assert.equal(deliveryMode('distributor'), 'pickup');
  assert.equal(deliveryMode('unknown'), 'pickup');
});

test('invalid delivery fees fail closed to zero', () => {
  assert.equal(pharmacyDeliveryFee('pharmacy', -1), 0);
  assert.equal(pharmacyDeliveryFee('pharmacy', 'not-a-number'), 0);
  assert.equal(pharmacyDeliveryFee('pharmacy', Infinity), 0);
});

test('discount is active only inside its time window and below list price', () => {
  const product = {
    price: 100,
    discount_price: 75,
    discount_starts_at: '2026-01-01T00:00:00Z',
    discount_ends_at: '2026-12-31T23:59:59Z',
  };
  const inside = Date.parse('2026-06-01T00:00:00Z');
  assert.equal(isActiveDiscount(product, inside), true);
  assert.equal(priceFor(product, inside), 75);
  assert.equal(isActiveDiscount(product, Date.parse('2027-01-01T00:00:00Z')), false);
  assert.equal(isActiveDiscount({ ...product, discount_price: 100 }, inside), false);
});

test('malformed discounts fail closed to regular price', () => {
  const malformed = { price: 100, discount_price: 50, discount_starts_at: 'invalid-date' };
  assert.equal(isActiveDiscount(malformed), false);
  assert.equal(priceFor(malformed), 100);
});
