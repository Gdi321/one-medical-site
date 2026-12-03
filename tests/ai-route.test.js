import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/ai/chat.js';

function responseMock() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name] = value; },
    end(value) { this.body = value; },
    json() { return JSON.parse(this.body); },
  };
}

test('AI endpoint rejects unsupported methods and malformed messages', async () => {\n  process.env.GEMINI_API_KEY = 'test-only';
  const methodResponse = responseMock();
  await handler({ method: 'GET', headers: {} }, methodResponse);
  assert.equal(methodResponse.statusCode, 405);
  assert.equal(methodResponse.headers.Allow, 'POST');

  const invalidResponse = responseMock();
  await handler({ method: 'POST', headers: {}, body: { mode: 'customer', messages: [] } }, invalidResponse);
  assert.equal(invalidResponse.statusCode, 400);
});

test('admin assistant requires a verified Supabase user and does not accept anonymous access', async () => {
  process.env.GEMINI_API_KEY = 'test-only';
  const response = responseMock();
  await handler({
    method: 'POST',
    headers: {},
    body: { mode: 'admin', messages: [{ role: 'user', content: 'ساعدني' }] },
  }, response);
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, 'غير مصرح باستخدام مساعد الإدارة.');
});

test('customer assistant uses only public catalog context and calls Gemini server-side', async () => {
  const originalFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes('/rpc/search_products')) {
      return { ok: true, status: 200, json: async () => [{
        name_ar: 'منتج تجريبي', category_name: 'العناية بالبشرة', manufacturer: null,
        code: 'T-1', current_price: 120, stock: 4, is_discounted: false,
      }] };
    }
    return { ok: true, status: 200, json: async () => ({
      steps: [{ type: 'model_output', content: [{ type: 'text', text: 'المنتج متاح.' }] }],
    }) };
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: {},
      body: { mode: 'customer', messages: [{ role: 'user', content: 'هل المنتج التجريبي متاح؟' }] },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().answer, 'المنتج متاح.');
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /rpc\/search_products/);
    assert.match(calls[1].url, /v1beta\/interactions/);
    assert.equal(calls[1].options.headers['x-goog-api-key'], 'test-only');
    assert.equal(JSON.parse(calls[1].options.body).store, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
