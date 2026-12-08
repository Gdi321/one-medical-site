import { createHash } from 'node:crypto';

const WINDOW_LIMIT = 20;
const WINDOW_SECONDS = 600;
const DAILY_IP_LIMIT = 100;
const DAILY_USER_LIMIT = 60;

const RATE_LIMIT_SCRIPT = `
local limits = {tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), tonumber(ARGV[4])}
local windows = {tonumber(ARGV[5]), tonumber(ARGV[6]), tonumber(ARGV[7]), tonumber(ARGV[8])}
local counts = {}
for i, key in ipairs(KEYS) do
  local count = redis.call('INCR', key)
  if count == 1 then redis.call('EXPIRE', key, windows[i]) end
  counts[i] = count
end
for i, count in ipairs(counts) do
  if count > limits[i] then
    local ttl = redis.call('TTL', KEYS[i])
    return {0, i, count, ttl}
  end
end
return {1, 0, math.max(unpack(counts)), 0}
`;

function digest(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

export function getClientIp(request) {
  const forwarded =
    request.headers?.['x-vercel-forwarded-for'] ||
    request.headers?.['x-forwarded-for'] ||
    request.headers?.['x-real-ip'] ||
    '';
  return String(forwarded).split(',')[0].trim().slice(0, 100) || 'unknown';
}

export async function getUserId(request, supabaseUrl, anonKey) {
  const token = String(request.headers?.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token || !supabaseUrl || !anonKey) return null;
  try {
    const response = await fetch(supabaseUrl.replace(/\/$/, '') + '/auth/v1/user', {
      headers: { apikey: anonKey, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const user = await response.json();
    return user?.id || null;
  } catch {
    return null;
  }
}

export async function enforceAiRateLimit(request) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    const error = new Error('AI_RATE_LIMIT_NOT_CONFIGURED');
    error.status = 503;
    throw error;
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  const userId = await getUserId(request, supabaseUrl, anonKey);
  const salt = process.env.AI_RATE_LIMIT_SALT || process.env.OPENROUTER_API_KEY;
  const ipHash = digest(salt + ':' + getClientIp(request));
  const identityHash = digest(salt + ':' + (userId ? 'user:' + userId : 'guest-ip:' + ipHash));
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const keys = [
    'one-medical:ai:ip:10m:' + ipHash,
    'one-medical:ai:ip:day:' + day + ':' + ipHash,
    'one-medical:ai:identity:10m:' + identityHash,
    'one-medical:ai:identity:day:' + day + ':' + identityHash,
  ];
  const command = [
    'EVAL',
    RATE_LIMIT_SCRIPT,
    keys.length,
    ...keys,
    WINDOW_LIMIT,
    DAILY_IP_LIMIT,
    WINDOW_LIMIT,
    DAILY_USER_LIMIT,
    WINDOW_SECONDS,
    86400,
    WINDOW_SECONDS,
    86400,
  ];
  const response = await fetch(url.replace(/\/$/, ''), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(4000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error || !Array.isArray(data?.result)) {
    const error = new Error('AI_RATE_LIMIT_UNAVAILABLE');
    error.status = 503;
    throw error;
  }
  const [allowed, bucket, count, retryAfter] = data.result;
  if (Number(allowed) !== 1) {
    const error = new Error('AI_RATE_LIMITED');
    error.status = 429;
    error.retryAfter = Math.max(1, Number(retryAfter) || 60);
    error.bucket = Number(bucket);
    throw error;
  }
  return { userId, dailyRequestLimit: userId ? DAILY_USER_LIMIT : DAILY_IP_LIMIT };
}

const ORDER_RATE_LIMIT_SCRIPT = `
local counts = {}
local limits = {}
local windows = {}
for i, key in ipairs(KEYS) do
  limits[i] = tonumber(ARGV[i])
  windows[i] = tonumber(ARGV[#KEYS + i])
  local count = redis.call('INCR', key)
  if count == 1 then redis.call('EXPIRE', key, windows[i]) end
  counts[i] = count
end
for i, count in ipairs(counts) do
  if count > limits[i] then
    local ttl = redis.call('TTL', KEYS[i])
    return {0, i, count, ttl}
  end
end
return {1, 0, math.max(unpack(counts)), 0}
`;

export async function enforceOrderRateLimit(request, phoneDigits, userId = null) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    const error = new Error('ORDER_RATE_LIMIT_NOT_CONFIGURED');
    error.status = 503;
    throw error;
  }
  const ip = getClientIp(request);
  if (!ip || ip === 'unknown') {
    const error = new Error('ORDER_CLIENT_IP_UNAVAILABLE');
    error.status = 503;
    throw error;
  }
  const salt = process.env.AI_RATE_LIMIT_SALT || token;
  const ipHash = digest(salt + ':order-ip:' + ip);
  const phoneHash = digest(salt + ':order-phone:' + phoneDigits);
  const identityHash = digest(
    salt + ':' + (userId ? 'order-user:' + userId : 'order-guest:' + phoneHash),
  );
  const day = new Date().toISOString().slice(0, 10);
  const keys = [
    'one-medical:orders:ip:10m:' + ipHash,
    'one-medical:orders:ip:day:' + day + ':' + ipHash,
    'one-medical:orders:phone:10m:' + phoneHash,
    'one-medical:orders:phone:day:' + day + ':' + phoneHash,
    'one-medical:orders:identity:10m:' + identityHash,
    'one-medical:orders:identity:day:' + day + ':' + identityHash,
  ];
  const limits = userId ? [20, 100, 6, 20, 6, 60] : [4, 20, 4, 20, 4, 20];
  const windows = [600, 86400, 600, 86400, 600, 86400];
  const command = ['EVAL', ORDER_RATE_LIMIT_SCRIPT, keys.length, ...keys, ...limits, ...windows];
  const response = await fetch(url.replace(/\/$/, ''), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(4000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error || !Array.isArray(data?.result)) {
    const error = new Error('ORDER_RATE_LIMIT_UNAVAILABLE');
    error.status = 503;
    throw error;
  }
  const [allowed, bucket, count, retryAfter] = data.result;
  if (Number(allowed) !== 1) {
    const error = new Error('ORDER_RATE_LIMITED');
    error.status = 429;
    error.retryAfter = Math.max(1, Number(retryAfter) || 60);
    error.bucket = Number(bucket);
    throw error;
  }
  return { userId, dailyLimit: userId ? 60 : 20 };
}
