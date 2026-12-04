import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyAdminDomains, canUseAdminDomains, allowedAdminDomains } from '../api/ai/permissions.js';

test('owner can access every admin domain', () => {
  const owner = { role: 'owner', permissions: [] };
  assert.deepEqual(allowedAdminDomains(owner), ['products', 'orders', 'settings', 'team']);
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
});
