import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/ai/chat.js';

function responseMock() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(value) {
      this.body = value || '';
    },
    json() {
      return JSON.parse(this.body);
    },
  };
}

function configureRateLimit() {
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
}

test('customer count question reads the live active-product count', async () => {
  const originalFetch = globalThis.fetch;
  configureRateLimit();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rest/v1/products?select=id')) {
      return {
        ok: true,
        headers: { get: (name) => (name.toLowerCase() === 'content-range' ? '0-0/603' : null) },
        json: async () => [{ id: 'p1' }],
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'عندكم كام صنف؟' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /603/);
    assert.match(response.json().answer, /منتج نشط/);
    assert.equal(calls.length, 2);
    assert.match(calls[1].target, /is_active=eq.true/);
    assert.equal(calls[1].options.headers.Prefer, 'count=exact');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer registration questions receive the verified onboarding steps without calling a model', async () => {
  const originalFetch = globalThis.fetch;
  configureRateLimit();
  let providerCalls = 0;
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/api/v1/chat/completions')) {
      providerCalls += 1;
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: {
          mode: 'customer',
          messages: [{ role: 'user', content: 'ازاي اسجل صيدلية جديدة؟' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /البريد الإلكتروني/);
    assert.match(response.json().answer, /11 رقم/);
    assert.match(response.json().answer, /اعتماد الشركة/);
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer category question resolves a live category id and filters products by it', async () => {
  const originalFetch = globalThis.fetch;
  configureRateLimit();
  let rpcBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rest/v1/categories')) {
      return {
        ok: true,
        json: async () => [
          { id: 'category-skincare', name_ar: 'العناية', is_active: true },
          { id: 'category-cosmetics', name_ar: 'التجميل والعطور', is_active: true },
        ],
      };
    }
    if (target.includes('/rpc/search_products')) {
      rpcBody = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => [
          {
            name_ar: 'كريم تجريبي',
            category_name: 'العناية',
            manufacturer: null,
            code: 'SK-1',
            current_price: 90,
            stock: 7,
            is_discounted: false,
          },
        ],
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: {
          mode: 'customer',
          messages: [{ role: 'user', content: 'هات منتجات العناية بالبشرة' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /كريم تجريبي/);
    assert.match(response.json().answer, /العناية/);
    assert.equal(rpcBody.p_category_id, 'category-skincare');
    assert.equal(rpcBody.p_query_text, '');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer available-count question counts only active products with positive stock', async () => {
  const originalFetch = globalThis.fetch;
  configureRateLimit();
  let countUrl = '';
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rest/v1/products?select=id')) {
      countUrl = target;
      return {
        ok: true,
        headers: { get: (name) => (name.toLowerCase() === 'content-range' ? '0-0/3' : null) },
        json: async () => [{ id: 'p1' }],
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: {
          mode: 'customer',
          messages: [{ role: 'user', content: 'كام منتج متاح بالمخزون؟' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /3/);
    assert.match(response.json().answer, /متاح بالمخزون/);
    assert.match(countUrl, /stock=gt.0/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
