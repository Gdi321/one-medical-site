import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/uploads/delete.js';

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

function requestMock(body, bucket = 'product-assets') {
  return {
    method: 'POST',
    url: '/api/uploads/delete',
    headers: { authorization: 'Bearer user-session' },
    body: { bucket, path: body },
  };
}

function mockEnv() {
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.SUPABASE_SECRET_KEY = 'server-only-test-secret';
}

test('authorized product manager deletes an image using the server secret key', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'staff-1' }) };
    if (String(url).includes('/rest/v1/profiles?'))
      return {
        ok: true,
        status: 200,
        json: async () => [
          { id: 'staff-1', role: 'staff', staff_permissions: ['products.manage'] },
        ],
      };
    if (String(url).endsWith('/storage/v1/object/product-assets'))
      return { ok: true, status: 200, json: async () => ({}) };
    throw new Error('Unexpected request: ' + String(url));
  };
  try {
    const response = responseMock();
    await handler(requestMock('abc123.webp'), response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { deleted: true });
    const storage = calls.find((call) => call.url.includes('/storage/v1/object/'));
    assert.equal(storage.options.method, 'DELETE');
    assert.equal(storage.options.headers.apikey, 'server-only-test-secret');
    assert.equal(storage.options.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(storage.options.body), { prefixes: ['abc123.webp'] });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('staff without the required permission cannot delete product images', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'staff-2' }) };
    if (String(url).includes('/rest/v1/profiles?'))
      return {
        ok: true,
        status: 200,
        json: async () => [
          { id: 'staff-2', role: 'staff', staff_permissions: ['settings.manage'] },
        ],
      };
    throw new Error('Storage must not be called for a denied request.');
  };
  try {
    const response = responseMock();
    await handler(requestMock('abc123.webp'), response);
    assert.equal(response.statusCode, 403);
    assert.equal(
      calls.some((url) => url.includes('/storage/v1/object/')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('users can only delete their own avatar paths', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'customer-1' }) };
    if (String(url).includes('/rest/v1/profiles?'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ id: 'customer-1', role: 'customer', staff_permissions: [] }],
      };
    throw new Error('Storage must not be called for another user avatar.');
  };
  try {
    const response = responseMock();
    await handler(requestMock('customer-2/avatar.webp', 'profile-avatars'), response);
    assert.equal(response.statusCode, 403);
    assert.equal(
      calls.some((url) => url.includes('/storage/v1/object/')),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('invalid object paths and unsupported buckets are rejected', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-1' }) };
    throw new Error('Profile lookup must not happen for invalid paths.');
  };
  try {
    const traversal = responseMock();
    await handler(requestMock('../private.webp'), traversal);
    assert.equal(traversal.statusCode, 400);
    const bucket = responseMock();
    await handler(requestMock('valid.webp', 'unapproved-bucket'), bucket);
    assert.equal(bucket.statusCode, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
