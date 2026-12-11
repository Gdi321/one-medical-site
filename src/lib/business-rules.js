export function isActiveDiscount(product, now = Date.now()) {
  if (!product || product.discount_price == null) return false;
  const price = Number(product.price);
  const deal = Number(product.discount_price);
  if (!Number.isFinite(price) || !Number.isFinite(deal) || deal <= 0 || deal >= price) return false;
  const starts = product.discount_starts_at
    ? Date.parse(product.discount_starts_at)
    : Number.NEGATIVE_INFINITY;
  const ends = product.discount_ends_at
    ? Date.parse(product.discount_ends_at)
    : Number.POSITIVE_INFINITY;
  return (
    (Number.isFinite(starts) || starts === Number.NEGATIVE_INFINITY) &&
    (Number.isFinite(ends) || ends === Number.POSITIVE_INFINITY) &&
    starts <= now &&
    ends >= now
  );
}

export function priceFor(product, now = Date.now()) {
  return isActiveDiscount(product, now)
    ? Number(product.discount_price)
    : Number(product.price || 0);
}

export function pharmacyDeliveryFee(organizationType, configuredFee) {
  const fee = Number(configuredFee);
  if (organizationType !== 'pharmacy' || !Number.isFinite(fee) || fee < 0) return 0;
  return Math.round(fee * 100) / 100;
}

export function deliveryMode(organizationType) {
  return organizationType === 'pharmacy' ? 'delivery' : 'pickup';
}
