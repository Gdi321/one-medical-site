import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/orders/submit.js';

function responseMock() {
  return {
    headers: {},
    body: '',
    statusCode: 200,
    setHeader(key, value) {
      this.headers[key] = value;
    },
    end(value) {
      this.body = value;
    },
    json() {
      return JSON.parse(this.body);
    },
  };
}
function validOrder(extra = {}) {
  return {
    lines: [{ product_id: 'product-1', quantity: 2 }],
    organization_name: 'صيدلية الاختبار',
    phone: '01012345678',
    address: 'القاهرة',
    ...extra,
  };
}
function mockEnv() {
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-service-role';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.com';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  delete process.env.VITE_TURNSTILE_SITE_KEY;
  delete process.env.TURNSTILE_SECRET_KEY;
}

test('guest order is rate-limited by IP and phone before server-side Supabase pricing RPC', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url) === 'https://redis.example.com')
      return { ok: true, status: 200, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (String(url).includes('/rest/v1/rpc/submit_customer_order_from_server'))
      return { ok: true, status: 200, json: async () => ({ id: 'order-123', total_amount: 240 }) };
    throw new Error('Unexpected request: ' + String(url));
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { 'x-vercel-forwarded-for': '203.0.113.10' },
        body: { order: validOrder() },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().id, 'order-123');
    const command = JSON.parse(calls[0].options.body);
    assert.equal(command[0], 'EVAL');
    assert.equal(command[2], 6);
    assert.ok(command.some((value) => String(value).includes('one-medical:orders:ip:10m:')));
    const rpc = calls.find((call) =>
      call.url.includes('/rest/v1/rpc/submit_customer_order_from_server'),
    );
    assert.equal(rpc.options.headers.Authorization, 'Bearer server-only-test-service-role');
    assert.equal(rpc.options.headers.apikey, 'server-only-test-service-role');
    assert.equal(JSON.parse(rpc.options.body).p_customer_id, null);
    assert.deepEqual(JSON.parse(rpc.options.body).p_order.lines, [
      { product_id: 'product-1', quantity: 2 },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('authenticated order sends the verified customer id through the server-only RPC', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'customer-1' }) };
    if (String(url) === 'https://redis.example.com')
      return { ok: true, status: 200, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (String(url).includes('/rest/v1/rpc/submit_customer_order_from_server'))
      return { ok: true, status: 200, json: async () => ({ id: 'order-456' }) };
    throw new Error('Unexpected request: ' + String(url));
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {
          authorization: 'Bearer customer-session',
          'x-vercel-forwarded-for': '203.0.113.11',
        },
        body: { order: validOrder() },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    const rpc = calls.find((call) =>
      call.url.includes('/rest/v1/rpc/submit_customer_order_from_server'),
    );
    assert.equal(rpc.options.headers.Authorization, 'Bearer server-only-test-service-role');
    assert.equal(rpc.options.headers.apikey, 'server-only-test-service-role');
    assert.equal(JSON.parse(rpc.options.body).p_customer_id, 'customer-1');
    assert.equal(
      calls.some((call) => call.url.includes('service_role')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('server-only Supabase key is required before any order request is processed', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    throw new Error('must not be called');
  };
  try {
    const response = responseMock();
    await handler({ method: 'POST', headers: {}, body: { order: validOrder() } }, response);
    assert.equal(response.statusCode, 503);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rate-limited guest orders are rejected before the order RPC', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  let rpcCalled = false;
  globalThis.fetch = async (url) => {
    if (String(url) === 'https://redis.example.com')
      return { ok: true, status: 200, json: async () => ({ result: [0, 1, 5, 120] }) };
    if (String(url).includes('/rest/v1/rpc/submit_customer_order_from_server')) {
      rpcCalled = true;
      return { ok: true, status: 200, json: async () => ({ id: 'wrong' }) };
    }
    throw new Error('Unexpected request: ' + String(url));
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { 'x-vercel-forwarded-for': '203.0.113.12' },
        body: { order: validOrder() },
      },
      response,
    );
    assert.equal(response.statusCode, 429);
    assert.equal(response.headers['Retry-After'], '120');
    assert.equal(rpcCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('honeypot submissions are silently discarded without touching Redis or Supabase', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    throw new Error('should not be called');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { order: validOrder({ company_website: 'bot.example' }) },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().accepted, true);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Turnstile configuration fails closed when only one key is present', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  process.env.TURNSTILE_SECRET_KEY = 'test-secret';
  let called = false;
  globalThis.fetch = async (url) => {
    if (String(url) === 'https://redis.example.com')
      return { ok: true, status: 200, json: async () => ({ result: [1, 0, 1, 0] }) };
    called = true;
    throw new Error('RPC or Turnstile should not be called');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { 'x-vercel-forwarded-for': '203.0.113.13' },
        body: { order: validOrder() },
      },
      response,
    );
    assert.equal(response.statusCode, 503);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.TURNSTILE_SECRET_KEY;
  }
});
