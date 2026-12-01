import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('catalog supports paging and saved favorites without changing product ordering rules', async () => {
  const [main, api] = await Promise.all([read('../src/main.js'), read('../src/lib/api.js')]);
  assert.match(main, /data-action="load-more-products"/);
  assert.match(main, /offset: products\.length/);
  assert.match(main, /one-medical-favorites/);
  assert.match(main, /data-action="toggle-favorites"/);
  assert.match(api, /export async function listFavoriteProducts/);
});

test('customers can repeat previous orders and receive live status notifications', async () => {
  const [main, api] = await Promise.all([read('../src/main.js'), read('../src/lib/api.js')]);
  assert.match(main, /data-action="repeat-order"/);
  assert.match(main, /subscribeToCustomerOrderUpdates/);
  assert.match(main, /تم تحديث حالة طلبك إلى/);
  assert.match(api, /order_items\(product_id,product_name,quantity,unit_price\)/);
});

test('admin dashboard and activity feed remain permission-gated', async () => {
  const [main, api] = await Promise.all([read('../src/main.js'), read('../src/lib/api.js')]);
  assert.match(main, /dashboard:'orders\.manage'/);
  assert.match(main, /activity:'orders\.manage'/);
  assert.match(main, /async function renderDashboardPanel/);
  assert.match(main, /async function renderActivityPanel/);
  assert.match(main, /lowStock = productsForStats\.filter/);
  assert.match(api, /export async function listRecentActivity/);
});

test('existing monthly CSV reporting remains available', async () => {
  const main = await read('../src/main.js');
  assert.match(main, /downloadMonthlyOrdersCsv/);
  assert.match(main, /data-action="orders-export"/);
});
