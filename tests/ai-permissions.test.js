import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAdminDomains,
  canUseAdminDomains,
  allowedAdminDomains,
} from '../api/ai/permissions.js';

test('owner can access every admin domain', () => {
  const owner = { role: 'owner', permissions: [] };
  assert.deepEqual(allowedAdminDomains(owner), [
    'products',
    'orders',
    'settings',
    'team',
    'knowledge',
  ]);
  assert.equal(canUseAdminDomains(owner, ['products', 'orders', 'settings', 'team']), true);
});

test('staff access is limited to the explicitly assigned domain', () => {
  const productsStaff = { role: 'staff', permissions: ['products.manage'] };
  assert.deepEqual(allowedAdminDomains(productsStaff), ['products']);
  assert.equal(canUseAdminDomains(productsStaff, ['products']), true);
  assert.equal(canUseAdminDomains(productsStaff, ['orders']), false);
  assert.equal(canUseAdminDomains(productsStaff, ['settings']), false);
  assert.equal(canUseAdminDomains(productsStaff, ['team']), false);
});

test('mixed-domain requests require every matching permission', () => {
  const staff = { role: 'staff', permissions: ['products.manage'] };
  const domains = classifyAdminDomains('عدّل المنتج وغيّر حالة الطلب');
  assert.deepEqual(domains.sort(), ['orders', 'products']);
  assert.equal(canUseAdminDomains(staff, domains), false);
});

test('team and account approval are owner-only even if a staff token lists users.manage', () => {
  const staff = { role: 'staff', permissions: ['users.manage'] };
  assert.equal(canUseAdminDomains(staff, ['team']), false);
  assert.deepEqual(allowedAdminDomains(staff), []);
});

test('assistant classifies settings, products, orders, and team intents', () => {
  assert.deepEqual(classifyAdminDomains('غيّر لون عنوان الشركة للأزرق'), ['settings']);
  assert.deepEqual(classifyAdminDomains('عدّل سعر المنتج والمخزون'), ['products']);
  assert.deepEqual(classifyAdminDomains('حدّث حالة الطلب'), ['orders']);
  assert.deepEqual(classifyAdminDomains('اعتمد حساب الموظف وحدّث صلاحياته'), ['team']);
  assert.deepEqual(classifyAdminDomains('اقبل كل من هم في رسائل الانظار للدخول'), ['team']);
  assert.deepEqual(classifyAdminDomains('عايز اترقى'), ['team']);
  assert.deepEqual(classifyAdminDomains('احفظ القاعدة دي للمستقبل'), ['knowledge']);
});

test('structured intent parser recognizes colloquial Arabic and English requests', async () => {
  const { parseAdminIntent } = await import('../api/ai/permissions.js');
  assert.deepEqual(parseAdminIntent('ظبطلي مخزون المنتج وزوّد الكمية').domains, ['products']);
  assert.deepEqual(parseAdminIntent('غيّر حالة الأوردر للتجهيز').domains, ['orders']);
  assert.deepEqual(parseAdminIntent('change the website logo').domains, ['settings']);
  assert.deepEqual(parseAdminIntent('اعتمد حساب الموظف').domains, ['team']);
});

test('ambiguous mutation requests ask for clarification instead of silently passing as domain-free', async () => {
  const { parseAdminIntent } = await import('../api/ai/permissions.js');
  const intent = parseAdminIntent('عدّل ده');
  assert.equal(intent.actionRequested, true);
  assert.equal(intent.needsClarification, true);
  assert.equal(parseAdminIntent('ظبطلي ده').needsClarification, true);
  assert.deepEqual(intent.domains, []);
  assert.equal(parseAdminIntent('اشرحلي طريقة عمل الموقع').needsClarification, false);
});

test('cross-domain requests retain every detected permission domain', async () => {
  const { parseAdminIntent } = await import('../api/ai/permissions.js');
  assert.deepEqual(parseAdminIntent('عدّل المنتج وغيّر حالة الطلب').domains.sort(), [
    'orders',
    'products',
  ]);
});

test('hidden product and report-count queries are classified under the correct admin domains', () => {
  assert.deepEqual(classifyAdminDomains('اعرض المنتجات المخفية وانشر منتج'), ['products']);
  assert.deepEqual(classifyAdminDomains('كم تقرير مسجلين؟'), []);
  assert.deepEqual(classifyAdminDomains('تقرير الطلبات'), ['orders']);
});

test('orders-only staff cannot access product, team, settings, or knowledge domains', () => {
  const ordersStaff = { role: 'staff', permissions: ['orders.manage'] };
  assert.deepEqual(allowedAdminDomains(ordersStaff), ['orders']);
  assert.equal(canUseAdminDomains(ordersStaff, ['orders']), true);
  for (const domain of ['products', 'team', 'settings', 'knowledge']) {
    assert.equal(
      canUseAdminDomains(ordersStaff, [domain]),
      false,
      domain + ' must stay outside orders-only scope',
    );
  }
});

test('self-promotion and misspelled pending-join requests are classified as owner-only team intents', async () => {
  const { parseAdminIntent } = await import('../api/ai/permissions.js');
  const promotion = parseAdminIntent('عايز اترقى');
  assert.deepEqual(promotion.domains, ['team']);
  const pending = parseAdminIntent('اقبل كل من هم في رسائل الانظار للدخول');
  assert.deepEqual(pending.domains, ['team']);
  assert.equal(pending.actionRequested, true);
  assert.equal(
    canUseAdminDomains({ role: 'staff', permissions: ['orders.manage'] }, pending.domains),
    false,
  );
});

test('only the owner can use the knowledge domain', () => {
  assert.equal(canUseAdminDomains({ role: 'owner', permissions: [] }, ['knowledge']), true);
  assert.equal(
    canUseAdminDomains({ role: 'staff', permissions: ['orders.manage'] }, ['knowledge']),
    false,
  );
});
