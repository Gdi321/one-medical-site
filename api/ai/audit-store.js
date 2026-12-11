import { createHash, randomUUID } from 'node:crypto';

const AUDIT_KEY = 'one-medical:admin-ai:audit:v1';
const AUDIT_RETENTION_SECONDS = 90 * 24 * 60 * 60;

async function runPipeline(commands) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('ADMIN_AUDIT_NOT_CONFIGURED');
  const response = await fetch(url.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(5000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(result) || result.some((item) => item?.error))
    throw new Error('ADMIN_AUDIT_UNAVAILABLE');
  return result;
}

export async function writeAdminAuditEvent({ actorId, actorRole, event, action }) {
  if (
    !actorId ||
    !['owner', 'staff'].includes(actorRole) ||
    !['proposed', 'approved', 'cancelled', 'executed', 'failed'].includes(event) ||
    !action?.type
  )
    throw new Error('ADMIN_AUDIT_EVENT_INVALID');
  const record = {
    id: randomUUID(),
    created_at: new Date().toISOString(),
    actor_id: String(actorId),
    actor_role: actorRole,
    event,
    action_type: String(action.type).slice(0, 80),
    action_hash: createHash('sha256')
      .update(JSON.stringify({ type: action.type, payload: action.payload ?? null }))
      .digest('hex'),
  };
  await runPipeline([
    ['LPUSH', AUDIT_KEY, JSON.stringify(record)],
    ['LTRIM', AUDIT_KEY, '0', '4999'],
    ['EXPIRE', AUDIT_KEY, String(AUDIT_RETENTION_SECONDS)],
  ]);
  return record;
}

export async function readAdminAuditEvents(limit = 100) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 100));
  const result = await runPipeline([['LRANGE', AUDIT_KEY, '0', String(safeLimit - 1)]]);
  const rows = result[0]?.result;
  if (!Array.isArray(rows)) throw new Error('ADMIN_AUDIT_RESPONSE_INVALID');
  return rows
    .map((row) => {
      try {
        return JSON.parse(row);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}
