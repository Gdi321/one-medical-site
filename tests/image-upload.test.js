import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import handler, { inspectImageBuffer } from '../api/uploads/image.js';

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

function requestMock(buffer, bucket = 'product-assets') {
  const request = {
    method: 'POST',
    url: '/api/uploads/image?bucket=' + bucket,
    headers: {
      authorization: 'Bearer customer-session',
      'content-length': String(buffer.length),
    },
  };
  request[Symbol.asyncIterator] = async function* () {
    yield buffer;
  };
  return request;
}

function mockEnv() {
  process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY = 'public-test-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-only-test-service-role';
}

async function pngFixture() {
  const canvas = createCanvas(2, 2);
  const context = canvas.getContext('2d');
  context.fillStyle = '#315f8e';
  context.fillRect(0, 0, 2, 2);
  return canvas.encode('png');
}

test('image inspection uses the encoded signature and actual dimensions, not browser MIME', async () => {
  const image = await pngFixture();
  assert.deepEqual(inspectImageBuffer(image), {
    mimeType: 'image/png',
    width: 2,
    height: 2,
  });
  assert.throws(() => inspectImageBuffer(Buffer.from('image/png')), /صيغة الصورة/);
});

test('image inspection rejects images above the pixel limit before decoding', async () => {
  const image = Buffer.from(await pngFixture());
  image.writeUInt32BE(6001, 16);
  assert.throws(() => inspectImageBuffer(image), /أبعاد الصورة/);
});

test('a valid image is decoded, re-encoded to WebP and stored with the server key', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'owner-1' }) };
    if (String(url).includes('/rest/v1/profiles?'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ id: 'owner-1', role: 'owner', staff_permissions: [] }],
      };
    if (String(url).includes('/storage/v1/object/product-assets/'))
      return { ok: true, status: 200, json: async () => ({ Key: 'product-assets/item.webp' }) };
    throw new Error('Unexpected request: ' + String(url));
  };
  try {
    const response = responseMock();
    await handler(requestMock(await pngFixture()), response);
    assert.equal(response.statusCode, 201);
    assert.match(response.json().path, /\.webp$/);
    assert.equal(response.json().content_type, 'image/webp');
    const storage = calls.find((call) => call.url.includes('/storage/v1/object/'));
    assert.equal(storage.options.headers.Authorization, 'Bearer server-only-test-service-role');
    assert.equal(storage.options.headers.apikey, 'server-only-test-service-role');
    assert.equal(storage.options.headers['Content-Type'], 'image/webp');
    assert.equal(storage.options.body.toString('ascii', 0, 4), 'RIFF');
    assert.equal(storage.options.body.toString('ascii', 8, 12), 'WEBP');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a staff member without the relevant permission cannot upload product images', async () => {
  const originalFetch = globalThis.fetch;
  mockEnv();
  let storageCalled = false;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/auth/v1/user'))
      return { ok: true, status: 200, json: async () => ({ id: 'staff-1' }) };
    if (String(url).includes('/rest/v1/profiles?'))
      return {
        ok: true,
        status: 200,
        json: async () => [{ id: 'staff-1', role: 'staff', staff_permissions: ['orders.manage'] }],
      };
    if (String(url).includes('/storage/v1/object/')) storageCalled = true;
    throw new Error('Unexpected request: ' + String(url));
  };
  try {
    const response = responseMock();
    await handler(requestMock(await pngFixture()), response);
    assert.equal(response.statusCode, 403);
    assert.equal(storageCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
