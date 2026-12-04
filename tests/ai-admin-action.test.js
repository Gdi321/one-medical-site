import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { validateAdminAction } from '../api/ai/admin-action.js';

test('accepts only allowlisted product updates', () => {
  const action = validateAdminAction({
    type: 'product.update',
    payload: { product_name: 'منتج تجريبي', changes: { price: 125, is_active: false } },
  });
  assert.equal(action.payload.changes.price, 125);
  assert.equal(action.payload.changes.is_active, false);
});

test('rejects arbitrary product fields and direct stock changes', () => {
  assert.throws(() => validateAdminAction({
    type: 'product.update',
    payload: { product_name: 'منتج', changes: { role: 'owner' } },
  }));
  assert.throws(() => validateAdminAction({
    type: 'product.update',
    payload: { product_name: 'منتج', changes: { stock: 99 } },
  }));
});

test('new products always remain hidden pending review', () => {
  const action = validateAdminAction({
    type: 'product.create',
    payload: { changes: { name_ar: 'منتج جديد', price: 50, is_active: false } },
  });
  assert.equal(action.payload.changes.is_active, false);
  assert.throws(() => validateAdminAction({
    type: 'product.create',
    payload: { changes: { name_ar: 'منتج جديد', price: 50, is_active: true } },
  }));
});

test('limits order statuses to the database workflow', () => {
  assert.equal(validateAdminAction({
    type: 'order.status', payload: { order_id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad', status: 'preparing' },
  }).payload.status, 'preparing');
  assert.throws(() => validateAdminAction({
    type: 'order.status', payload: { order_id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad', status: 'refunded' },
  }));
});

test('settings design accepts brand color and rejects invalid values', () => {
  const action = validateAdminAction({
    type: 'settings.update',
    payload: { changes: { site_design: { brand_title_color: '#55b8f2' } } },
  });
  assert.equal(action.payload.changes.site_design.brand_title_color, '#55b8f2');
  assert.throws(() => validateAdminAction({
    type: 'settings.update',
    payload: { changes: { site_design: { brand_title_color: 'blue' } } },
  }));
});

test('team changes are strictly typed and only allow known permissions', () => {
  assert.throws(() => validateAdminAction({
    type: 'team.permissions',
    payload: { full_name: 'موظف', role: 'owner', permissions: [] },
  }));
  assert.throws(() => validateAdminAction({
    type: 'team.review_request',
    payload: { request_id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad', approved: 'yes', permissions: [] },
  }));
});


function responseMock() {
  return {
    statusCode: 200, headers: {}, body: '',
    setHeader(name, value) { this.headers[name] = value; },
    end(value) { this.body = value; },
    json() { return JSON.parse(this.body); },
  };
}

test('owner action rechecks session and verifies product update through caller JWT', async () => {
  const originalFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.com';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/pipeline')) return { ok: true, status: 200, json: async () => [{ result: 1 }, { result: 1 }, { result: 1 }] };
    if (String(url).endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (String(url).includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'owner', staff_permissions: [] }] };
    if (String(url).includes('/rest/v1/products?select=')) return { ok: true, status: 200, json: async () => [{ id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad', name_ar: 'منتج الاختبار', price: 90 }] };
    if (String(url).includes('/rest/v1/products?id=eq.')) return { ok: true, status: 200, json: async () => [{ id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad', name_ar: 'منتج الاختبار', price: 120 }] };
    throw new Error('Unexpected request: ' + String(url));
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer owner-session' },
      body: { action: { type: 'product.update', payload: { product_name: 'منتج الاختبار', changes: { price: 120 } } } },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().ok, true);
    const supabaseCalls = calls.filter((call) => call.url.includes('example.supabase.co'));
    assert.ok(supabaseCalls.length >= 4);
    assert.ok(supabaseCalls.every((call) => call.options.headers.Authorization === 'Bearer owner-session'));
    assert.ok(supabaseCalls.every((call) => call.options.headers.apikey === 'public-test-key'));
    assert.equal(calls.filter((call) => call.url.endsWith('/pipeline')).length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('cancelled admin AI actions are audited without attempting a database mutation', async () => {
  const originalFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.com';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  let auditCommands;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (String(url).includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'owner', staff_permissions: [] }] };
    if (String(url).endsWith('/pipeline')) {
      auditCommands = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => [{ result: 1 }, { result: 1 }, { result: 1 }] };
    }
    throw new Error('A cancelled action must not mutate Supabase.');
  };
  try {
    const response = responseMock();
    await handler({ method: 'POST', headers: { authorization: 'Bearer owner-session' }, body: { event: 'cancelled', action: { type: 'product.update', payload: { product_name: 'منتج', changes: { price: 120 } } } } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(auditCommands[0][0], 'LPUSH');
    assert.equal(JSON.parse(auditCommands[0][2]).event, 'cancelled');
  } finally { globalThis.fetch = originalFetch; }
});

test('owner can read the recent admin AI audit stream', async () => {
  const originalFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.com';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (String(url).includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'owner' }] };
    if (String(url).endsWith('/pipeline')) return { ok: true, status: 200, json: async () => [{ result: [JSON.stringify({ event: 'executed', action_type: 'product.update' })] }] };
    throw new Error('Unexpected request: ' + String(url));
  };
  try {
    const response = responseMock();
    await handler({ method: 'GET', headers: { authorization: 'Bearer owner-session' } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().events[0].event, 'executed');
  } finally { globalThis.fetch = originalFetch; }
});

test('staff cannot execute an action outside their assigned section', async () => {
  const originalFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'staff-user' }) };
    if (String(url).includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'staff', staff_permissions: ['products.manage'] }] };
    throw new Error('No mutation should be attempted.');
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer staff-session' },
      body: { action: { type: 'order.status', payload: { order_id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad', status: 'reviewing' } } },
    }, response);
    assert.equal(response.statusCode, 403);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('team management stays owner-only even if staff data contains users.manage', async () => {
  const originalFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'staff-user' }) };
    if (String(url).includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'staff', staff_permissions: ['users.manage'] }] };
    throw new Error('No mutation should be attempted.');
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer staff-session' },
      body: { action: { type: 'team.permissions', payload: { full_name: 'موظف', role: 'staff', permissions: ['products.manage'] } } },
    }, response);
    assert.equal(response.statusCode, 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('category creation and updates accept only known category fields', () => {
  const created = validateAdminAction({
    type: 'category.create',
    payload: { changes: { name_ar: 'تصنيف تجريبي', sort_order: 3 } },
  });
  assert.equal(created.payload.changes.is_active, true);
  assert.throws(() => validateAdminAction({
    type: 'category.update',
    payload: { category_name: 'تصنيف', changes: { role: 'owner' } },
  }));
});


test('product discount must stay below its regular price', () => {
  assert.throws(() => validateAdminAction({
    type: 'product.update',
    payload: { product_name: 'منتج', changes: { price: 100, discount_price: 110 } },
  }));
});


test('approved hidden-product publication verifies the returned active state', async () => {
  const originalFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.com';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target.endsWith('/pipeline')) return { ok: true, status: 200, json: async () => [{ result: 1 }, { result: 1 }, { result: 1 }] };
    if (target.endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'owner', staff_permissions: [] }] };
    if (target.includes('/rest/v1/products?select=')) return {
      ok: true, status: 200,
      json: async () => [{ id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad', name_ar: 'منتج مخفي', code: 'H-001', price: 90, is_active: false }],
    };
    if (target.includes('/rest/v1/products?id=eq.')) return {
      ok: true, status: 200,
      json: async () => [{ id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad', name_ar: 'منتج مخفي', code: 'H-001', price: 90, is_active: true }],
    };
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer owner-session' },
      body: { action: { type: 'product.update', payload: { product_code: 'H-001', changes: { is_active: true } } } },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().ok, true);
    assert.match(response.json().summary, /التحقق من أن حالته أصبحت ظاهرة/);
    const patch = calls.find((call) => call.target.includes('/rest/v1/products?id=eq.'));
    assert.equal(JSON.parse(patch.options.body).is_active, true);
    assert.equal(patch.options.headers.Authorization, 'Bearer owner-session');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
