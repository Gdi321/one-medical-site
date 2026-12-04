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

test('AI endpoint rejects unsupported methods and malformed messages', async () => {
  process.env.OPENROUTER_API_KEY = 'test-only';
  const methodResponse = responseMock();
  await handler({ method: 'GET', headers: {} }, methodResponse);
  assert.equal(methodResponse.statusCode, 405);
  assert.equal(methodResponse.headers.Allow, 'POST');

  const invalidResponse = responseMock();
  await handler({ method: 'POST', headers: {}, body: { mode: 'customer', messages: [] } }, invalidResponse);
  assert.equal(invalidResponse.statusCode, 400);
});

test('admin assistant requires a verified Supabase user and does not accept anonymous access', async () => {
  process.env.OPENROUTER_API_KEY = 'test-only';
  const response = responseMock();
  await handler({
    method: 'POST',
    headers: {},
    body: { mode: 'admin', messages: [{ role: 'user', content: 'ساعدني' }] },
  }, response);
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, 'مش مسموح للحساب ده يستخدم مساعد الإدارة.');
});

test('customer assistant uses only public catalog context and calls OpenRouter server-side', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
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
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'المنتج متاح.' } }] }) };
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
    assert.match(calls[1].url, /api\/v1\/chat\/completions/);
    assert.equal(calls[1].options.headers.Authorization, 'Bearer test-only');
    const providerBody = JSON.parse(calls[1].options.body);
    assert.equal(providerBody.model, 'openrouter/free');
    assert.match(providerBody.messages[0].content, /خدمة غير متاحة/);
    assert.match(providerBody.messages[0].content, /لا تكشف أي بيانات داخلية/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('customer chat continues when the public catalog lookup is temporarily unavailable', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/rpc/search_products')) return { ok: false, status: 503, json: async () => ({ message: 'offline' }) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'أهلًا بيك، أقدر أساعدك.' } }] }) };
  };
  try {
    const response = responseMock();
    await handler({ method: 'POST', headers: {}, body: { mode: 'customer', messages: [{ role: 'user', content: 'عامل ايه؟' }] } }, response);
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /أقدر أساعدك/);
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin price comparison does not invent external store prices in free mode', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let openRouterBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'owner', staff_permissions: [] }] };
    if (target.includes('/api/v1/chat/completions')) {
      openRouterBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'سعر الكتالوج هو ١٢٠ جنيه، ومش هخمن أسعار المتاجر.' } }] }) };
    }
    throw new Error('Unexpected external request');
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer owner-token' },
      body: { mode: 'admin', messages: [{ role: 'user', content: 'قارن سعر المنتج في المتاجر' }] },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(openRouterBody.model, 'openrouter/free');
    assert.match(openRouterBody.messages[0].content, /لا تتحقق من أسعار المنافسين لحظيًا/);
    assert.deepEqual(response.json().sources, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('AI endpoint blocks obvious personal and secret data before any external request', async () => {
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const originalFetch = globalThis.fetch;
  let externalCalls = 0;
  globalThis.fetch = async () => {
    externalCalls += 1;
    throw new Error('External services must not receive personal data');
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: {},
      body: { mode: 'customer', messages: [{ role: 'user', content: 'المنتج متاح؟ رقم موبايلي 01012345678 وبريدي test@example.com' }] },
    }, response);
    assert.equal(response.statusCode, 422);
    assert.equal(externalCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('admin assistant returns a validated action proposal but does not execute it', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let providerBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'owner', staff_permissions: [] }] };
    if (target.includes('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({
        answer: 'هجهز تعديل سعر المنتج للمراجعة.',
        action: { type: 'product.update', payload: { product_name: 'منتج الاختبار', changes: { price: 120 } }, summary: 'تغيير السعر إلى 120 جنيهًا' },
      }) } }] }) };
    }
    throw new Error('Unexpected external request');
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer owner-token' },
      body: { mode: 'admin', messages: [{ role: 'user', content: 'غيّر سعر منتج الاختبار إلى 120 جنيه' }] },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().action.type, 'product.update');
    assert.equal(response.json().action.payload.changes.price, 120);
    assert.equal(providerBody.response_format.type, 'json_object');
    assert.match(providerBody.messages[0].content, /لا تطلب من المستخدم أبدًا كتابة كود HEX/);
    assert.match(providerBody.messages[0].content, /أزرق فاتح #7CC8F2/);
    assert.match(providerBody.messages[0].content, /المالك يستطيع طرح الأسئلة العامة والخارجية بحرية/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('authenticated verified customers can ask about only their own RLS-filtered orders', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  let providerBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target.includes('/rpc/search_products')) return { ok: true, status: 200, json: async () => [] };
    if (target.endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'customer-1' }) };
    if (target.includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'customer', business_verified: true }] };
    if (target.includes('/rest/v1/orders')) return { ok: true, status: 200, json: async () => [{
      id: 'ord-12345678-private-tail', status: 'preparing', total_amount: 240,
      delivery_mode: 'delivery', created_at: '2026-12-04T10:00:00Z',
      order_items: [{ product_name: 'منتج العميل', quantity: 2, unit_price: 120 }],
    }] };
    if (target.includes('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'طلبك قيد التجهيز.' } }] }) };
    }
    throw new Error('Unexpected request');
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer customer-token' },
      body: { mode: 'customer', messages: [{ role: 'user', content: 'إيه حالة طلبي؟' }] },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /قيد التجهيز/);
    const orderRequest = calls.find((call) => call.target.includes('/rest/v1/orders'));
    assert.match(orderRequest.target, /customer_id=eq.customer-1/);
    assert.equal(orderRequest.options.headers.Authorization, 'Bearer customer-token');
    const system = providerBody.messages[0].content;
    assert.match(system, /customer_orders/);
    assert.match(system, /بيانات طلبات هذا العميل المصرح بها فقط/);
    assert.match(system, /ord-1234/);
    assert.doesNotMatch(system, /private-tail/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('unverified customer profiles never load private order context', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.includes('/rpc/search_products')) return { ok: true, status: 200, json: async () => [] };
    if (target.endsWith('/auth/v1/user')) return { ok: true, status: 200, json: async () => ({ id: 'customer-2' }) };
    if (target.includes('/rest/v1/profiles')) return { ok: true, status: 200, json: async () => [{ role: 'customer', business_verified: false }] };
    if (target.includes('/api/v1/chat/completions')) return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'سجل الدخول وتابع طلباتك من حسابك.' } }] }) };
    throw new Error('Unverified customers must not load order rows');
  };
  try {
    const response = responseMock();
    await handler({
      method: 'POST',
      headers: { authorization: 'Bearer unverified-token' },
      body: { mode: 'customer', messages: [{ role: 'user', content: 'فين طلبي؟' }] },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(calls.some((url) => url.includes('/rest/v1/orders')), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
