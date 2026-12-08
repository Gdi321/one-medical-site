import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('catalog supports paging, loading every matching product, and saved favorites', async () => {
  const [main, api] = await Promise.all([read('../src/main.js'), read('../src/lib/api.js')]);
  assert.match(main, /data-action="load-more-products"/);
  assert.match(main, /data-action="load-all-products"/);
  assert.match(main, /data-action="show-first-products"/);
  assert.match(main, /searchAllProducts\(activeSearchQuery, activeSearchOptions\)/);
  assert.match(main, /data-action="product-toggle"/);
  assert.match(main, /one-medical-favorites/);
  assert.match(main, /data-action="toggle-favorites"/);
  assert.match(api, /export async function listFavoriteProducts/);
  assert.match(api, /export async function searchAllProducts/);
  assert.match(api, /limit: pageSize, offset/);
  assert.match(api, /\.select\('id,is_active,category_id'\)\.single\(\)/);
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
  assert.match(main, /dashboard:\s*'orders\.manage'/);
  assert.match(main, /activity:\s*'orders\.manage'/);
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

test('obsolete October preview is removed while PDF import remains available', async () => {
  const main = await read('../src/main.js');
  assert.doesNotMatch(
    main,
    /أكتوبر|October|catalog-import-preview\.json|import-reset-sample|ensureImportCatalogRows/,
  );
  assert.match(main, /async function renderProductImportPanel\(\)/);
  assert.match(main, /extractProductRowsFromPdf/);
  assert.match(main, /data-action="import-save"/);
});

test('optimized WebP social image and vector favicon are configured without changing site presentation', async () => {
  const [html, api, main, seo] = await Promise.all([
    read('../index.html'),
    read('../src/lib/api.js'),
    read('../src/main.js'),
    read('../src/lib/seo.js'),
  ]);
  assert.match(html, /one-medical-social\.webp/);
  assert.match(html, /favicon\.svg/);
  assert.match(api, /one-medical-social\.webp/);
  assert.match(seo, /one-medical-social\.webp/);
});
