import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeReviewRating,
  ratingStars,
  reviewSummaryLabel,
} from '../src/lib/product-review-utils.js';
assert.equal(normalizeReviewRating(5), 5);
assert.equal(normalizeReviewRating(3.6), 4);
assert.equal(normalizeReviewRating(-1), 0);
assert.equal(normalizeReviewRating(8), 5);
assert.equal(normalizeReviewRating('invalid'), 0);
assert.equal(ratingStars(3), '★★★☆☆');
assert.equal(reviewSummaryLabel(4.25, 0), 'لا توجد تقييمات بعد');
assert.match(reviewSummaryLabel(4.25, 12), /4\.3 من 5/);
const sql = readFileSync(
  new URL('../supabase/migrations/20261206000200_product_reviews.sql', import.meta.url),
  'utf8',
);
const reliabilityMigration = readFileSync(
  new URL(
    '../supabase/migrations/20261211142723_product_reviews_public_purchase_gate.sql',
    import.meta.url,
  ),
  'utf8',
);
const reviewModule = readFileSync(
  new URL('../src/lib/product-reviews.js', import.meta.url),
  'utf8',
);
assert.match(sql, /alter table public\.product_reviews enable row level security/i);
assert.match(sql, /unique \(product_id, user_id\)/i);
assert.match(sql, /p\.role = 'customer'[\s\S]*p\.business_verified = true/i);
assert.match(sql, /user_id = \(select auth\.uid\(\)\)/i);
assert.match(sql, /security_invoker = true/i);
assert.match(sql, /grant update \(is_published\)/i);
assert.match(
  sql,
  /is_published boolean not null default false/i,
  'new customer reviews wait for moderation',
);
assert.match(
  sql,
  /product_reviews_product_manager_moderate/i,
  'product managers can moderate reviews',
);
console.log('Product review utilities and migration security checks passed.');

assert.ok(reliabilityMigration.includes('to anon, authenticated'));
assert.ok(reliabilityMigration.includes('using (is_published = true)'));
assert.ok(reliabilityMigration.includes("o.status = 'completed'"));
assert.ok(reliabilityMigration.includes('oi.product_id = product_reviews.product_id'));
assert.ok(reviewModule.includes('orders!inner(status,customer_id)'));
assert.ok(reviewModule.includes(".eq('orders.status', 'completed')"));
console.log('Public review access and completed-purchase eligibility checks passed.');
