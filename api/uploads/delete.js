import { getUserId } from '../ai/rate-limit.js';

const ALLOWED_BUCKETS = new Set(['product-assets', 'company-assets', 'profile-avatars']);

function send(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(payload));
}

async function loadProfile(base, anonKey, token, userId) {
  const query = new URLSearchParams({
    select: 'id,role,staff_permissions',
    id: 'eq.' + userId,
    limit: '1',
  });
  const response = await fetch(base.replace(/\\/$/, '') + '/rest/v1/profiles?' + query.toString(), {
    headers: { apikey: anonKey, Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(6000),
  });
  const rows = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(rows) || !rows[0]) {
    const error = new Error('تعذر التحقق من صلاحيات الحساب.');
    error.status = 403;
    throw error;
  }
  return rows[0];
}

function canDeleteFromBucket(profile, bucket, path, userId) {
  if (bucket === 'profile-avatars') return path.startsWith(userId + '/');
  if (profile.role === 'owner') return true;
  if (profile.role !== 'staff' || !Array.isArray(profile.staff_permissions)) return false;
  const permission = bucket === 'product-assets' ? 'products.manage' : 'settings.manage';
  return profile.staff_permissions.includes(permission);
}

function validObjectPath(path) {
  return (
    typeof path === 'string' &&
    path.length > 0 &&
    path.length <= 512 &&
    !path.startsWith('/') &&
    !path.includes('\\\\') &&
    !/[\\u0000-\\u001f\\u007f]/.test(path) &&
    path.split('/').every((part) => part && part !== '.' && part !== '..')
  );
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return send(response, 405, { error: 'الطريقة دي مش مدعومة.' });
  }

  const base = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!base || !anonKey || !secretKey)
    return send(response, 503, { error: 'خدمة حذف الصور غير مهيأة مؤقتًا.' });

  const token = String(request.headers?.authorization || '').match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!token) return send(response, 401, { error: 'سجّل الدخول قبل حذف الصور.' });

  const userId = await getUserId(request, base, anonKey);
  if (!userId) return send(response, 401, { error: 'جلسة الحساب غير صالحة.' });

  let body;
  try {
    body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
  } catch {
    return send(response, 400, { error: 'بيانات حذف الصورة غير صحيحة.' });
  }

  const bucket = String(body?.bucket || '');
  const path = body?.path;
  if (!ALLOWED_BUCKETS.has(bucket) || !validObjectPath(path))
    return send(response, 400, { error: 'مسار الصورة أو وجهتها غير صالحة.' });

  try {
    const profile = await loadProfile(base, anonKey, token, userId);
    if (!canDeleteFromBucket(profile, bucket, path, userId))
      return send(response, 403, { error: 'لا تملك صلاحية حذف هذه الصورة.' });

    const storage = await fetch(base.replace(/\\/$/, '') + '/storage/v1/object/' + bucket, {
      method: 'DELETE',
      headers: {
        apikey: secretKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prefixes: [path] }),
      signal: AbortSignal.timeout(10000),
    });
    if (!storage.ok) {
      console.error('One Medical image storage rejected a server-side deletion', storage.status);
      return send(response, 503, { error: 'تعذر حذف الصورة حاليًا.' });
    }
    return send(response, 200, { deleted: true });
  } catch (error) {
    if (error?.status) return send(response, error.status, { error: error.message });
    console.error('One Medical image deletion failed', error?.message || 'unknown');
    return send(response, 503, { error: 'تعذر حذف الصورة حاليًا.' });
  }
}
