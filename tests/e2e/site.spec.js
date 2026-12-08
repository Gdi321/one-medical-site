import { test, expect } from '@playwright/test';

const testProduct = {
  id: 'product-1',
  name_ar: 'كمامة طبية تجريبية',
  description_ar: 'منتج للاختبار الآلي فقط',
  code: 'E2E-001',
  price: 120,
  discount_price: 100,
  category_id: 'category-1',
  category_name: 'مستلزمات طبية',
  stock_quantity: 50,
  image_url: null,
  is_available: true,
  is_active: true,
  display_order: 1,
};

async function mockBackend(page) {
  await page.route('https://example.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith('/auth/v1/settings'))
      return route.fulfill({ status: 200, headers, body: '{}' });
    if (url.pathname.endsWith('/auth/v1/user'))
      return route.fulfill({
        status: 401,
        headers,
        body: JSON.stringify({ message: 'No test session' }),
      });
    if (url.pathname.endsWith('/rest/v1/site_public_settings'))
      return route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify({
          id: 1,
          company_name: 'One Medical',
          whatsapp_number: '201000000000',
          intro_title: 'منتجات طبية موثوقة',
          intro_text: 'كتالوج تجريبي للاختبار',
          features_text: 'خدمة سهلة وسريعة',
          about_text: 'One Medical',
          contact_text: 'تواصل معنا',
        }),
      });
    if (url.pathname.endsWith('/rest/v1/categories'))
      return route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify([
          { id: 'category-1', name_ar: 'مستلزمات طبية', description_ar: '', is_active: true },
        ]),
      });
    if (url.pathname.endsWith('/rest/v1/products'))
      return route.fulfill({ status: 200, headers, body: JSON.stringify([testProduct]) });
    if (url.pathname.endsWith('/rest/v1/rpc/search_products'))
      return route.fulfill({ status: 200, headers, body: JSON.stringify([testProduct]) });
    if (url.pathname.endsWith('/rest/v1/rpc/submit_customer_order'))
      return route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify({ id: 'e2e-order-001', total_amount: 200 }),
      });
    return route.fulfill({ status: 200, headers, body: '[]' });
  });
  await page.route('**/api/orders/submit', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 'e2e-order-001', total_amount: 200 }),
    }),
  );
}

test.beforeEach(async ({ page }) => mockBackend(page));

test('homepage loads and displays products from the mocked catalog', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('.product-card').first()).toContainText('كمامة طبية تجريبية');
  await expect(page).toHaveTitle(/One Medical/i);
});

test('guest can add a product to the cart and submit checkout details', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('#catalog .product-card').first();
  await expect(card).toBeVisible();
  await card.locator('button.add-cart').click();
  await expect(page.locator('[data-cart-count]')).toHaveText('1');
  await page.locator('[data-action="cart-open"]').click();
  const form = page.locator('#checkout-form');
  await expect(form).toBeVisible();
  await form.locator('input[name="organization_name"]').fill('صيدلية اختبار آلي');
  await form.locator('input[name="phone"]').fill('01012345678');
  await form.locator('input[name="address"]').fill('القاهرة - اختبار');
  const orderRequest = page.waitForRequest(
    (request) =>
      request.url().includes('/rpc/submit_customer_order') ||
      request.url().includes('/api/orders/submit'),
  );
  await form.locator('button[type="submit"]').click();
  const request = await orderRequest;
  expect(request.method()).toBe('POST');
  expect(request.postData() || '').toContain('01012345678');
});

test('login dialog exposes only the expected login credentials by default', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="auth-open"]').click();
  const dialog = page.locator('#auth-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#auth-identifier')).toBeVisible();
  await expect(dialog.locator('#auth-password')).toBeVisible();
  await expect(dialog.locator('.signup-field').first()).toBeHidden();
});

test('mobile, tablet, and desktop layouts do not create horizontal page overflow', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  for (const viewport of [
    { width: 390, height: 844, label: 'mobile' },
    { width: 768, height: 1024, label: 'tablet' },
    { width: 1440, height: 900, label: 'desktop' },
  ]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 0));
    const dimensions = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const offenders = [...document.querySelectorAll('body *')]
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            tag: element.tagName,
            id: element.id,
            className: String(element.className || '').slice(0, 100),
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
          };
        })
        .filter((item) => item.width > 0 && item.right > width + 1)
        .sort((a, b) => b.right - a.right)
        .slice(0, 8);
      return {
        width,
        scrollWidth: document.documentElement.scrollWidth,
        scrollX: window.scrollX,
        offenders,
      };
    });
    expect(
      dimensions.scrollWidth,
      `${viewport.label} layout overflow at scrollX=${dimensions.scrollX}: ${JSON.stringify(dimensions.offenders)}`,
    ).toBeLessThanOrEqual(dimensions.width + 1);
  }
});
