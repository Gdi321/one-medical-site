import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { providerCandidates, requestOpenRouter } from '../api/ai/chat.js';

test("provider candidate lists never exceed OpenRouter's three-model limit", () => {
  const previousAdmin = process.env.AI_ADMIN_FALLBACK_MODELS;
  const previousCustomer = process.env.AI_FALLBACK_MODELS;
  try {
    process.env.AI_ADMIN_FALLBACK_MODELS =
      'google/gemma-4-31b-it:free,baidu/ernie-5.5-flash-preview:free,openrouter/free,google/gemma-4-26b-a4b-it:free';
    process.env.AI_FALLBACK_MODELS =
      'google/gemma-4-31b-it:free,baidu/ernie-5.5-flash-preview:free,openrouter/free,google/gemma-4-26b-a4b-it:free';
    const admin = providerCandidates({ model: 'openrouter/free', messages: [] });
    const customer = providerCandidates({
      models: ['google/gemma-4-26b-a4b-it:free', 'openrouter/free'],
      messages: [],
    });
    assert.ok(admin.length <= 3, 'admin model list must not exceed provider limit');
    assert.ok(customer.length <= 3, 'customer model list must not exceed provider limit');
    assert.equal(admin[0], 'openrouter/free');
    assert.equal(customer[0], 'google/gemma-4-26b-a4b-it:free');
    assert.ok(
      [...admin, ...customer].every(
        (model) => model === 'openrouter/free' || model.endsWith(':free'),
      ),
    );
  } finally {
    if (previousAdmin === undefined) delete process.env.AI_ADMIN_FALLBACK_MODELS;
    else process.env.AI_ADMIN_FALLBACK_MODELS = previousAdmin;
    if (previousCustomer === undefined) delete process.env.AI_FALLBACK_MODELS;
    else process.env.AI_FALLBACK_MODELS = previousCustomer;
  }
});

function streamResponse(text, unterminated = false) {
  const encoder = new TextEncoder();
  return {
    ok: true,
    status: 200,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: ' +
              JSON.stringify({ choices: [{ delta: { content: text } }] }) +
              (unterminated ? '' : '\n\n'),
          ),
        );
        if (!unterminated) controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    }),
  };
}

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
    chunks: [],
    write(value) {
      this.chunks.push(value);
    },
    json() {
      if (this.body) return JSON.parse(this.body);
      const chunks = this.chunks
        .map((line) => line.trim())
        .filter((line) => line.startsWith('data:'));
      const answer = chunks
        .map((line) => {
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') return '';
          try {
            return JSON.parse(payload).delta || '';
          } catch {
            return '';
          }
        })
        .join('');
      return { answer };
    },
  };
}

test('AI endpoint rejects unsupported methods and malformed messages', async () => {
  process.env.OPENROUTER_API_KEY = 'test-only';
  const methodResponse = responseMock();
  await handler({ method: 'GET', headers: {} }, methodResponse);
  assert.equal(methodResponse.statusCode, 405);
  assert.equal(methodResponse.headers.Allow, 'POST');

  const invalidResponse = responseMock();
  await handler(
    { method: 'POST', headers: {}, body: { mode: 'customer', messages: [] } },
    invalidResponse,
  );
  assert.equal(invalidResponse.statusCode, 400);
});

test('admin assistant requires a verified Supabase user and does not accept anonymous access', async () => {
  process.env.OPENROUTER_API_KEY = 'test-only';
  const response = responseMock();
  await handler(
    {
      method: 'POST',
      headers: {},
      body: { mode: 'admin', messages: [{ role: 'user', content: 'ساعدني' }] },
    },
    response,
  );
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, 'مش مسموح للحساب ده يستخدم مساعد الإدارة.');
});

test('customer assistant uses only public catalog context and calls OpenRouter server-side', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url) === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (String(url).includes('/rpc/search_products')) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            name_ar: 'منتج تجريبي',
            category_name: 'العناية بالبشرة',
            manufacturer: null,
            code: 'T-1',
            current_price: 120,
            stock: 4,
            is_discounted: false,
          },
        ],
      };
    }
    return streamResponse('المنتج متاح.');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: {
          mode: 'customer',
          messages: [{ role: 'user', content: 'هل المنتج التجريبي متاح؟' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().answer, 'المنتج متاح.');
    assert.equal(calls.length, 3);
    assert.equal(calls[0].url, 'https://redis.example');
    assert.match(calls[1].url, /rpc\/search_products/);
    assert.match(calls[2].url, /api\/v1\/chat\/completions/);
    assert.equal(calls[2].options.headers.Authorization, 'Bearer test-only');
    assert.equal(calls[2].options.headers['HTTP-Referer'], 'https://one-medical-site.vercel.app');
    const providerBody = JSON.parse(calls[2].options.body);
    assert.deepEqual(providerBody.models.slice(0, 2), [
      'google/gemma-4-26b-a4b-it:free',
      'openrouter/free',
    ]);
    assert.ok(providerBody.models.includes('google/gemma-4-31b-it:free'));
    assert.ok(
      providerBody.models.length <= 3,
      'OpenRouter requests must contain no more than three models',
    );
    assert.ok(
      providerBody.models.every((model) => model === 'openrouter/free' || model.endsWith(':free')),
    );
    assert.ok(
      providerBody.models.every((model) => model === 'openrouter/free' || model.endsWith(':free')),
      'customer fallbacks must remain free',
    );
    assert.match(providerBody.messages[0].content, /خدمة غير متاحة/);
    assert.match(providerBody.messages[0].content, /لا تكشف أي بيانات داخلية/);
    assert.match(providerBody.messages[0].content, /لا تقدم جرعات دوائية/);
    assert.equal(providerBody.max_tokens, 900);
    assert.equal(providerBody.stream, true);
    assert.equal(providerBody.stream_options.include_usage, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer chat continues when the public catalog lookup is temporarily unavailable', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url) === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (String(url).includes('/rpc/search_products'))
      return { ok: false, status: 503, json: async () => ({ message: 'offline' }) };
    return streamResponse('أهلًا بيك، أقدر أساعدك.');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'عامل ايه؟' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /أقدر أساعدك/);
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin price comparison uses live web search and never invents external prices', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let openRouterBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/api/v1/chat/completions')) {
      openRouterBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  answer:
                    'سعر الكتالوج هو ١٢٠ جنيه، ووجدت [متجر تجريبي](https://shop.example/product) بسعر منشور.',
                  action: null,
                }),
              },
            },
          ],
        }),
      };
    }
    throw new Error('Unexpected external request');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: {
          mode: 'admin',
          messages: [{ role: 'user', content: 'قارن سعر المنتج في المتاجر' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(openRouterBody.models[0], 'openrouter/free');
    assert.equal(openRouterBody.tools[0].type, 'openrouter:web_search');
    assert.equal(openRouterBody.tools[0].parameters.max_results, 5);
    assert.match(openRouterBody.messages[0].content, /أداة بحث الويب المرفقة/);
    assert.deepEqual(response.json().sources, [
      { title: 'متجر تجريبي', url: 'https://shop.example/product' },
    ]);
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
    await handler(
      {
        method: 'POST',
        headers: {},
        body: {
          mode: 'customer',
          messages: [
            {
              role: 'user',
              content: 'المنتج متاح؟ رقم موبايلي 01012345678 وبريدي test@example.com',
            },
          ],
        },
      },
      response,
    );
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
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.com';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  let providerBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.endsWith('/pipeline'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ result: 1 }, { result: 1 }, { result: 1 }],
      };
    if (target.includes('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  answer: 'هجهز تعديل سعر المنتج للمراجعة.',
                  action: {
                    type: 'product.update',
                    payload: { product_name: 'منتج الاختبار', changes: { price: 120 } },
                    summary: 'تغيير السعر إلى 120 جنيهًا',
                  },
                }),
              },
            },
          ],
        }),
      };
    }
    throw new Error('Unexpected external request');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: {
          mode: 'admin',
          messages: [{ role: 'user', content: 'غيّر سعر منتج الاختبار إلى 120 جنيه' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().action.type, 'product.update');
    assert.equal(response.json().action.payload.changes.price, 120);
    assert.equal(providerBody.response_format.type, 'json_object');
    assert.match(providerBody.messages[0].content, /لا تطلب من المستخدم أبدًا كتابة كود HEX/);
    assert.match(providerBody.messages[0].content, /أزرق غامق/);
    assert.match(providerBody.messages[0].content, /أزرق ملكي #1D4E89/);
    assert.match(
      providerBody.messages[0].content,
      /المالك يستطيع طرح الأسئلة العامة والخارجية بحرية/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('authenticated verified customers can ask about only their own RLS-filtered orders', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  let providerBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'customer-1' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'customer', business_verified: true }],
      };
    if (target.includes('/rest/v1/orders'))
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            id: 'ord-12345678-private-tail',
            status: 'preparing',
            total_amount: 240,
            delivery_mode: 'delivery',
            created_at: '2026-12-04T10:00:00Z',
            order_items: [{ product_name: 'منتج العميل', quantity: 2, unit_price: 120 }],
          },
        ],
      };
    if (target.includes('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return streamResponse('طلبك قيد التجهيز.');
    }
    throw new Error('Unexpected request');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer customer-token' },
        body: { mode: 'customer', messages: [{ role: 'user', content: 'إيه حالة طلبي؟' }] },
      },
      response,
    );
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
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url) => {
    const target = String(url);
    calls.push(target);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'customer-2' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'customer', business_verified: false }],
      };
    if (target.includes('/api/v1/chat/completions'))
      return streamResponse('سجل الدخول وتابع طلباتك من حسابك.');
    throw new Error('Unverified customers must not load order rows');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer unverified-token' },
        body: { mode: 'customer', messages: [{ role: 'user', content: 'فين طلبي؟' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(
      calls.some((url) => url.includes('/rest/v1/orders')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer AI fails closed when the shared rate limiter is not configured', async () => {
  const originalFetch = globalThis.fetch;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.OPENROUTER_API_KEY = 'test-only';
  let externalCalls = 0;
  globalThis.fetch = async () => {
    externalCalls += 1;
    throw new Error('Provider must not be called');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'أهلًا' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 503);
    assert.equal(externalCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer AI enforces the shared request limit before loading catalog or calling the model', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  let command;
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(String(url), 'https://redis.example');
    command = JSON.parse(options.body);
    return { ok: true, json: async () => ({ result: [0, 1, 21, 600] }) };
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { 'x-vercel-forwarded-for': '203.0.113.10' },
        body: { mode: 'customer', messages: [{ role: 'user', content: 'أهلًا' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 429);
    assert.equal(response.headers['Retry-After'], '600');
    assert.equal(command[0], 'EVAL');
    assert.equal(command[2], 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer AI fails closed when Upstash is unavailable', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error('Redis unavailable');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'أهلًا' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 503);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin AI makes exactly one repair attempt when the first JSON response is malformed', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let providerCalls = 0;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/api/v1/chat/completions')) {
      providerCalls += 1;
      const body = JSON.parse(options.body);
      if (providerCalls === 1) {
        assert.equal(body.response_format.type, 'json_object');
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: 'هذا ليس JSON صالحًا' } }] }),
        };
      }
      assert.equal(body.response_format.type, 'json_object');
      assert.match(body.messages.at(-1).content, /أصلح تنسيق ردك السابق/);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            { message: { content: JSON.stringify({ answer: 'تم توضيح المطلوب.', action: null }) } },
          ],
        }),
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: { mode: 'admin', messages: [{ role: 'user', content: 'اشرح لي حالة الطلبات' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().answer, 'تم توضيح المطلوب.');
    assert.equal(response.json().action, null);
    assert.equal(providerCalls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin AI lists hidden products and exact counts using the owner session and RLS', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let providerBody;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/rest/v1/products')) {
      const isList = target.includes('name_ar');
      const count = target.includes('is_active=eq.false')
        ? 2
        : target.includes('is_active=eq.true')
          ? 2
          : 4;
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => (name === 'content-range' ? `0-0/${count}` : null) },
        json: async () =>
          isList ? [{ name_ar: 'منتج مخفي', code: 'H-001', stock: 0 }] : [{ id: 'row-1' }],
      };
    }
    if (target.includes('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: { content: JSON.stringify({ answer: 'وجدت منتجًا مخفيًا.', action: null }) },
            },
          ],
        }),
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: { mode: 'admin', messages: [{ role: 'user', content: 'اعرض المنتجات المخفية' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    const system = providerBody.messages[0].content;
    assert.match(system, /"total":4/);
    assert.match(system, /"hidden":2/);
    assert.match(system, /منتج مخفي/);
    assert.match(system, /H-001/);
    assert.equal(calls.filter((call) => call.target.includes('/rest/v1/products')).length, 9);
    assert.ok(
      calls
        .filter((call) => call.target.includes('/rest/v1/products'))
        .every((call) => call.options.headers.Authorization === 'Bearer owner-token'),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin AI distinguishes unavailable report records from real order counts', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let providerBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/rest/v1/orders'))
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => (name === 'content-range' ? '0-0/4' : null) },
        json: async () => [{ id: 'order-1' }],
      };
    if (target.includes('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  answer: 'لا يوجد جدول تقارير مستقل حاليًا.',
                  action: null,
                }),
              },
            },
          ],
        }),
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: { mode: 'admin', messages: [{ role: 'user', content: 'كم تقرير مسجلين؟' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(providerBody.messages[0].content, /"available":false/);
    assert.match(providerBody.messages[0].content, /"total":4/);
    assert.match(providerBody.messages[0].content, /لا يوجد جدول تقارير مستقل/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer offer questions return verified live offers without relying on model output', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products')) {
      const rpcBody = JSON.parse(options.body);
      assert.equal(rpcBody.p_query_text, '');
      assert.equal(rpcBody.p_only_discounted, true);
      assert.equal(rpcBody.p_limit, 40);
      return { ok: true, status: 200, json: async () => [] };
    }
    if (target.includes('/rest/v1/products?')) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            name_ar: 'كريم شعر فاتيكا',
            code: 'VAT-01',
            price: 100,
            discount_price: 80,
            discount_starts_at: '2026-01-01T00:00:00Z',
            discount_ends_at: '2027-01-01T00:00:00Z',
            stock: 7,
            is_active: true,
          },
        ],
      };
    }
    if (target.includes('/api/v1/chat/completions')) {
      throw new Error(
        'Offer answers must not depend on provider availability or model hallucinations.',
      );
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'اي العروض؟' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /كريم شعر فاتيكا/);
    assert.match(response.json().answer, /٨٠ جنيه/);
    assert.match(response.json().answer, /١٠٠ جنيه/);
    assert.match(response.json().answer, /٢٠٢٧/);
    assert.equal(
      calls.some((call) => call.target.includes('/api/v1/chat/completions')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer offer questions distinguish an empty live catalog from a failed catalog lookup', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.includes('/rest/v1/products?'))
      return { ok: true, status: 200, json: async () => [] };
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'اي العروض؟' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /مفيش عروض سارية/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin assistant proposes a supported blue title color change without asking a generic clarification', async () => {
  const originalFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  let auditCommands;
  let providerCalls = 0;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.endsWith('/pipeline')) {
      auditCommands = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => [{ result: 1 }, { result: 1 }, { result: 1 }],
      };
    }
    if (target.includes('/api/v1/chat/completions')) {
      providerCalls += 1;
      throw new Error('A clear settings color request should not need a model call.');
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-session' },
        body: {
          mode: 'admin',
          messages: [{ role: 'user', content: 'اعدادات الموقع غير لونها للازرق' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /الأزرق الملكي/);
    assert.equal(response.json().action.type, 'settings.update');
    assert.equal(response.json().action.payload.changes.site_design.brand_title_color, '#1D4E89');
    assert.equal(JSON.parse(auditCommands[0][2]).event, 'proposed');
    assert.equal(providerCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('staff without settings permission cannot use the deterministic color proposal', async () => {
  const originalFetch = globalThis.fetch;
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let auditCalls = 0;
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'staff-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'staff', staff_permissions: ['products.manage'] }],
      };
    if (target.endsWith('/pipeline')) {
      auditCalls += 1;
      throw new Error('Unauthorized audit write');
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer staff-session' },
        body: {
          mode: 'admin',
          messages: [{ role: 'user', content: 'اعدادات الموقع غير لونها للازرق' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 403);
    assert.equal(auditCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer AI retries an unavailable model with the next free fallback', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const providerBodies = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.includes('/api/v1/chat/completions')) {
      providerBodies.push(JSON.parse(options.body));
      if (providerBodies.length === 1)
        return {
          ok: false,
          status: 404,
          headers: { get: () => '0' },
          body: { cancel: async () => {} },
          json: async () => ({ error: { message: 'model not found' } }),
        };
      return streamResponse('اشتغل البديل المجاني بنجاح.');
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'أهلًا' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().answer, 'اشتغل البديل المجاني بنجاح.');
    assert.equal(providerBodies.length, 2);
    assert.equal(providerBodies[1].models[0], 'openrouter/free');
    assert.ok(providerBodies.every((body) => body.models.length <= 3));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI returns a safe actionable message for exhausted provider credits without retrying or executing actions', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push(target);
    if (target === 'https://redis.example/pipeline')
      return { ok: true, json: async () => [{ result: 1 }, { result: 1 }, { result: 1 }] };
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/rest/v1/'))
      return { ok: true, status: 200, headers: { get: () => '0-0/0' }, json: async () => [] };
    if (target.includes('/api/v1/chat/completions'))
      return {
        ok: false,
        status: 402,
        json: async () => ({ error: { message: 'payment required' } }),
      };
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: { mode: 'admin', messages: [{ role: 'user', content: 'أضف منتجًا للمخزون' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 503);
    assert.match(response.json().error, /حد الرصيد أو الاستخدام/);
    assert.equal(calls.filter((url) => url.includes('/api/v1/chat/completions')).length, 1);
    assert.equal(response.json().action, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer AI retries a busy primary provider with the configured free fallback', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const providerBodies = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.includes('/api/v1/chat/completions')) {
      providerBodies.push(JSON.parse(options.body));
      if (providerBodies.length === 1)
        return {
          ok: false,
          status: 429,
          headers: { get: () => '0' },
          body: { cancel: async () => {} },
          json: async () => ({ error: { message: 'rate limited' } }),
        };
      return streamResponse('أهلًا، أنا معاك.');
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'أهلًا' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().answer, 'أهلًا، أنا معاك.');
    assert.equal(providerBodies.length, 2);
    assert.equal(providerBodies[0].models[0], 'google/gemma-4-26b-a4b-it:free');
    assert.equal(providerBodies[1].models[0], 'openrouter/free');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer AI retries transient provider connection failures with a free fallback', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const providerBodies = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.includes('/api/v1/chat/completions')) {
      providerBodies.push(JSON.parse(options.body));
      if (providerBodies.length === 1) throw new TypeError('fetch failed');
      return streamResponse('تم الاتصال بالمساعد بنجاح.');
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'أهلًا' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().answer, 'تم الاتصال بالمساعد بنجاح.');
    assert.equal(providerBodies.length, 2);
    assert.equal(providerBodies[1].models[0], 'openrouter/free');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin AI falls back on provider rate limits without bypassing authorization or approval', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  const providerBodies = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === 'https://redis.example/pipeline')
      return { ok: true, json: async () => [{ result: 1 }, { result: 1 }, { result: 1 }] };
    if (target.includes('/rest/v1/products'))
      return { ok: true, status: 200, headers: { get: () => '0-0/0' }, json: async () => [] };
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/api/v1/chat/completions')) {
      providerBodies.push(JSON.parse(options.body));
      if (providerBodies.length === 1)
        return {
          ok: false,
          status: 503,
          headers: { get: () => '0' },
          body: { cancel: async () => {} },
          json: async () => ({ error: { message: 'busy' } }),
        };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  answer: 'هجهز التعديل للمراجعة.',
                  action: {
                    type: 'product.update',
                    payload: { product_name: 'منتج تجريبي', changes: { price: 125 } },
                    summary: 'تغيير السعر',
                  },
                }),
              },
            },
          ],
        }),
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: {
          mode: 'admin',
          messages: [{ role: 'user', content: 'غير سعر منتج تجريبي إلى 125' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(providerBodies.length, 2);
    assert.equal(providerBodies[0].models[0], 'openrouter/free');
    assert.equal(providerBodies[1].models[0], 'google/gemma-4-31b-it:free');
    assert.ok(
      !providerBodies[1].models.includes('google/gemma-4-26b-a4b-it:free'),
      'admin fallback must remain independent from the customer model',
    );
    assert.equal(response.json().action.type, 'product.update');
    assert.match(response.json().answer, /للمراجعة/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer broad availability questions load the available catalog without searching the full sentence', async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products')) {
      const rpcBody = JSON.parse(options.body);
      assert.equal(rpcBody.p_query_text, '');
      assert.equal(rpcBody.p_only_available, true);
      assert.equal(rpcBody.p_only_discounted, false);
      assert.equal(rpcBody.p_limit, 40);
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            id: 'product-moisturizer',
            image_path: 'products/moisturizer.webp',
            name_ar: 'كريم مرطب',
            category_name: 'العناية بالبشرة',
            code: 'SK-01',
            price: 150,
            current_price: 120,
            stock: 8,
            is_discounted: false,
          },
          {
            id: 'product-shampoo',
            image_path: null,
            name_ar: 'شامبو',
            category_name: 'العناية بالشعر',
            code: 'HR-02',
            price: 90,
            current_price: 90,
            stock: 5,
            is_discounted: false,
          },
        ],
      };
    }
    throw new Error('Broad catalog questions must not call the language model.');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'اي المنتجات المتاحه' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /المنتجات المتاحة/);
    assert.equal(response.json().products.length, 2);
    assert.equal(response.json().products[0].id, 'product-moisturizer');
    assert.equal(response.json().products[0].name, 'كريم مرطب');
    assert.equal(response.json().products[0].available_stock, 8);
    assert.equal(
      calls.some((call) => call.target.includes('/api/v1/chat/completions')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer broad availability questions never claim an empty catalog when lookup fails', async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: false, status: 503, json: async () => ({ message: 'offline' }) };
    throw new Error('Provider must not be called when catalog data is unavailable.');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'اي المنتجات المتاحه' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 503);
    assert.match(response.json().error, /كتالوج المنتجات/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin AI repairs token-limited JSON but never proposes an action from a truncated completion', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const providerBodies = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/api/v1/chat/completions')) {
      providerBodies.push(JSON.parse(options.body));
      if (providerBodies.length === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [
              { finish_reason: 'length', message: { content: '{"answer":"الشرح بدأ لكنه اتقطع' } },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  answer: 'الشرح اكتمل بشكل آمن.',
                  action: {
                    type: 'product.stock',
                    payload: { product_name: 'منتج تجريبي', new_stock: 999, reason: 'test' },
                  },
                }),
              },
            },
          ],
        }),
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: {
          mode: 'admin',
          messages: [{ role: 'user', content: 'اشرحلي الفرق بين المخزون والمنتجات المتاحة' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(providerBodies.length, 2);
    assert.equal(providerBodies[0].max_tokens, 3000);
    assert.equal(providerBodies[1].max_tokens, 2000);
    assert.ok(
      providerBodies.every((body) => body.models.length <= 3),
      'initial and repair requests must respect the provider model limit',
    );
    assert.equal(response.json().answer, 'الشرح اكتمل بشكل آمن.');
    assert.equal(response.json().action, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('admin analytics context includes live stock health and order status breakdown for permitted domains', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let providerBody;
  const counts = {
    '/rest/v1/products?select=id': 650,
    'is_active=eq.false': 49,
    'is_active=eq.true': 601,
    'stock=gt.0': 580,
    'stock=eq.0': 21,
    'stock=lte.5': 45,
    '/rest/v1/orders?select=id': 18,
    'status=eq.new': 3,
    'status=eq.reviewing': 4,
    'status=eq.waiting_contact': 1,
    'status=eq.confirmed': 2,
    'status=eq.preparing': 3,
    'status=eq.completed': 4,
    'status=eq.cancelled': 1,
  };
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/rest/v1/products?') || target.includes('/rest/v1/orders?')) {
      const matched = Object.entries(counts).find(([fragment]) => target.includes(fragment));
      const count = matched ? matched[1] : 0;
      return {
        ok: true,
        status: 200,
        headers: {
          get: (name) => (name.toLowerCase() === 'content-range' ? '0-0/' + count : null),
        },
        json: async () => [],
      };
    }
    if (target.includes('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({ answer: 'ملخص المخزون والطلبات جاهز.', action: null }),
              },
            },
          ],
        }),
      };
    }
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-token' },
        body: {
          mode: 'admin',
          messages: [{ role: 'user', content: 'اعرض تقرير المخزون والطلبات' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    const systemMessage = providerBody.messages[0].content;
    assert.match(systemMessage, /low_stock_at_most_5/);
    assert.match(systemMessage, /out_of_stock/);
    assert.match(systemMessage, /by_status/);
    assert.match(systemMessage, /live_snapshot/);
    assert.equal(response.json().action, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer assistant can recover through a complete non-streaming fallback response', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let providerBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.endsWith('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ finish_reason: 'stop', message: { content: 'أنا معاك، الرد اكتمل.' } }],
        }),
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
        body: { mode: 'customer', stream: false, messages: [{ role: 'user', content: 'أهلًا' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().answer, 'أنا معاك، الرد اكتمل.');
    assert.equal(providerBody.stream, false);
    assert.equal(providerBody.stream_options, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer assistant marks an upstream stream as incomplete when the provider omits DONE', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.endsWith('/api/v1/chat/completions')) return streamResponse('جزء غير مكتمل', true);
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: { mode: 'customer', messages: [{ role: 'user', content: 'أهلًا' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.chunks.join(''), /انقطع الاتصال أثناء الرد/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('self-promotion requests never create a role-change action', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  const calls = [];
  globalThis.fetch = async (url) => {
    const target = String(url);
    calls.push(target);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'staff-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'staff', staff_permissions: ['orders.manage'] }],
      };
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer staff-session' },
        body: { mode: 'admin', messages: [{ role: 'user', content: 'عايز اترقى' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().action, null);
    assert.match(response.json().answer, /لا تتم ذاتيًا/);
    assert.equal(
      calls.some((url) => url.includes('/chat/completions')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('orders-only staff cannot receive a product action even when the model proposes one', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'orders-staff' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'staff', staff_permissions: ['orders.manage'] }],
      };
    if (target.includes('/api/v1/chat/completions'))
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  answer: 'سأحدّث المنتج.',
                  action: {
                    type: 'product.update',
                    payload: { product_name: 'منتج تجريبي', changes: { price: 120 } },
                  },
                }),
              },
            },
          ],
        }),
      };
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer orders-staff-session' },
        body: { mode: 'admin', messages: [{ role: 'user', content: 'ساعدني في ترتيب العمل' }] },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().action, null);
    assert.doesNotMatch(response.json().answer, /سأحدّث المنتج/);
    assert.match(response.json().answer, /لا يملك صلاحية/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('owner asking to approve all pending requests gets a review proposal, never an automatic approval', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    calls.push({ target, options });
    if (target.endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-user' }) };
    if (target.includes('/rest/v1/profiles'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ role: 'owner', staff_permissions: [] }],
      };
    if (target.includes('/rest/v1/staff_access_requests'))
      return {
        ok: true,
        status: 200,
        headers: { get: () => '0-1/2' },
        json: async () => [
          {
            id: '1e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad',
            full_name: 'موظف أول',
            created_at: '2026-12-01T00:00:00Z',
          },
          {
            id: '2e9eddac-a0c8-4aa6-921a-04d8c0cdb5ad',
            full_name: 'موظف ثان',
            created_at: '2026-12-02T00:00:00Z',
          },
        ],
      };
    if (target.includes('/rest/v1/assistant_knowledge'))
      return {
        ok: true,
        status: 200,
        headers: { get: () => '*/0' },
        json: async () => [],
      };
    if (target === 'https://redis.example/pipeline')
      return {
        ok: true,
        status: 200,
        json: async () => [{ result: 1 }, { result: 1 }, { result: 1 }],
      };
    throw new Error('Unexpected request: ' + target);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer owner-session' },
        body: {
          mode: 'admin',
          messages: [
            { role: 'user', content: 'عايز اترقى' },
            { role: 'user', content: 'اقبل كل من هم في رسائل الانظار للدخول واجعلهم في الإدارة' },
            { role: 'user', content: 'كله' },
            { role: 'user', content: 'كلهم' },
          ],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    const result = response.json();
    assert.equal(result.action.type, 'team.review_all_requests');
    assert.equal(result.action.payload.expected_count, 2);
    assert.deepEqual(result.action.payload.permissions, ['orders.manage']);
    assert.match(result.answer, /موظف أول/);
    assert.match(result.answer, /موافقة وتنفيذ/);
    assert.equal(
      calls.some((call) => call.target.includes('/rpc/review_staff_access_request')),
      false,
    );
    assert.equal(
      calls.some((call) => call.target.includes('/rpc/review_all_staff_access_requests')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer emergency symptoms return fixed guidance without calling the model or catalog', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url) === 'https://redis.example') {
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    }
    throw new Error('Emergency requests must not reach the catalog or model: ' + url);
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: {
          mode: 'customer',
          messages: [{ role: 'user', content: 'عندي ألم شديد في الصدر ومش قادر أتنفس' }],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().safety, 'emergency');
    assert.match(response.json().answer, /اتصل بالإسعاف فورًا/);
    assert.match(response.json().answer, /123/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0], 'https://redis.example');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('customer image attachments route only through free vision-capable model candidates', async () => {
  const originalFetch = globalThis.fetch;
  process.env.OPENROUTER_API_KEY = 'test-only';
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  let providerBody;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === 'https://redis.example')
      return { ok: true, json: async () => ({ result: [1, 0, 1, 0] }) };
    if (target.includes('/rpc/search_products'))
      return { ok: true, status: 200, json: async () => [] };
    if (target.includes('/api/v1/chat/completions')) {
      providerBody = JSON.parse(options.body);
      return streamResponse('الصورة تحتوي على منتج.');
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
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'حلل الصورة' },
                { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
              ],
            },
          ],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 200);
    assert.match(response.json().answer, /الصورة/);
    assert.equal(providerBody.models[0], 'openrouter/free');
    assert.ok(providerBody.models.includes('google/gemma-4-31b-it:free'));
    assert.ok(providerBody.models.includes('google/gemma-4-26b-a4b-it:free'));
    assert.ok(
      providerBody.models.every((model) => model === 'openrouter/free' || model.endsWith(':free')),
    );
    assert.equal(providerBody.messages.at(-1).content[1].type, 'image_url');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('AI endpoint rejects untrusted image URLs and oversized image payloads', async () => {
  process.env.OPENROUTER_API_KEY = 'test-only';
  const originalFetch = globalThis.fetch;
  let externalCalls = 0;
  globalThis.fetch = async () => {
    externalCalls += 1;
    throw new Error('Invalid image must not reach external services');
  };
  try {
    const response = responseMock();
    await handler(
      {
        method: 'POST',
        headers: {},
        body: {
          mode: 'customer',
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'حلل الصورة' },
                { type: 'image_url', image_url: { url: 'https://untrusted.example/image.png' } },
              ],
            },
          ],
        },
      },
      response,
    );
    assert.equal(response.statusCode, 400);
    assert.equal(externalCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('empty model responses retry the remaining free candidates', async () => {
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'test-only';
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    const result = {
      choices: [
        {
          message: {
            content: calls === 1 ? '' : 'تم استكمال الرد من النموذج البديل.',
          },
        },
      ],
    };
    return {
      ok: true,
      status: 200,
      body: { cancel: async () => {} },
      clone: () => ({ json: async () => result }),
      json: async () => result,
    };
  };
  try {
    const response = await requestOpenRouter(
      { models: ['first:free', 'second:free'], messages: [], stream: false },
      { timeoutMs: 1000, budgetMs: 3000 },
    );
    const result = await response.json();
    assert.equal(calls, 2);
    assert.equal(result.choices[0].message.content, 'تم استكمال الرد من النموذج البديل.');
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previousKey;
  }
});
