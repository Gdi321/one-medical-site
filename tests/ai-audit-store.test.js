import test from 'node:test';
import assert from 'node:assert/strict';
import { writeAdminAuditEvent, readAdminAuditEvents } from '../api/ai/audit-store.js';

test('writes minimal, hashed admin action events to a 90-day Redis audit stream', async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.com';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  let commands;
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(String(url), 'https://redis.example.com/pipeline');
    commands = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      json: async () => [{ result: 1 }, { result: 'OK' }, { result: 1 }],
    };
  };
  try {
    const action = {
      type: 'product.update',
      payload: { product_name: 'private product name', changes: { price: 120 } },
    };
    const record = await writeAdminAuditEvent({
      actorId: 'owner-123',
      actorRole: 'owner',
      event: 'proposed',
      action: { ...action, summary: 'proposal' },
    });
    const approved = await writeAdminAuditEvent({
      actorId: 'owner-123',
      actorRole: 'owner',
      event: 'approved',
      action,
    });
    assert.equal(record.event, 'proposed');
    assert.equal(record.actor_id, 'owner-123');
    assert.equal(record.action_type, 'product.update');
    assert.match(record.action_hash, /^[a-f0-9]{64}$/);
    assert.equal(approved.action_hash, record.action_hash);
    assert.deepEqual(
      commands.map((command) => command[0]),
      ['LPUSH', 'LTRIM', 'EXPIRE'],
    );
    const stored = JSON.parse(commands[0][2]);
    assert.equal(stored.action_hash, approved.action_hash);
    assert.equal('payload' in stored, false);
    assert.equal(JSON.stringify(commands).includes('private product name'), false);
    assert.equal(commands[2][2], String(90 * 24 * 60 * 60));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('reads only the requested bounded number of recent audit events', async () => {
  const originalFetch = globalThis.fetch;
  process.env.UPSTASH_REDIS_REST_URL = 'https://redis.example.com';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'redis-test-token';
  let commands;
  globalThis.fetch = async (url, options = {}) => {
    commands = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      json: async () => [{ result: [JSON.stringify({ event: 'executed' })] }],
    };
  };
  try {
    const events = await readAdminAuditEvents(1000);
    assert.equal(events.length, 1);
    assert.equal(events[0].event, 'executed');
    assert.deepEqual(commands[0], ['LRANGE', 'one-medical:admin-ai:audit:v1', '0', '99']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fails closed when the shared audit store is not configured', async () => {
  const oldUrl = process.env.UPSTASH_REDIS_REST_URL;
  const oldToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  try {
    await assert.rejects(
      () =>
        writeAdminAuditEvent({
          actorId: 'owner',
          actorRole: 'owner',
          event: 'proposed',
          action: { type: 'product.update' },
        }),
      /ADMIN_AUDIT_NOT_CONFIGURED/,
    );
  } finally {
    if (oldUrl) process.env.UPSTASH_REDIS_REST_URL = oldUrl;
    if (oldToken) process.env.UPSTASH_REDIS_REST_TOKEN = oldToken;
  }
});
