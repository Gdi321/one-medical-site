import { enforceOrderRateLimit, getClientIp, getUserId } from '../ai/rate-limit.js';

function send(response, status, payload) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store, max-age=0');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(payload));
}

async function verifyTurnstile(token, secret, ip) {
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip && ip !== 'unknown') body.set('remoteip', ip);
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(5000),
  });
  const result = await response.json().catch(() => null);
  return response.ok && result?.success === true;
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return send(response, 405, { error: 'الطريقة دي مش مدعومة.' });
  }
  const base = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !anonKey || !serviceRoleKey)
    return send(response, 503, { error: 'خدمة الطلبات غير مهيأة مؤقتًا.' });
  let body;
  try {
    body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
  } catch {
    return send(response, 400, { error: 'بيانات الطلب غير صحيحة.' });
  }
  const submittedOrder = body?.order;
  if (
    !submittedOrder ||
    typeof submittedOrder !== 'object' ||
    Array.isArray(submittedOrder) ||
    !Array.isArray(submittedOrder.lines) ||
    submittedOrder.lines.length < 1 ||
    submittedOrder.lines.length > 40
  ) {
    return send(response, 400, { error: 'الطلب غير مكتمل أو عدد المنتجات غير صالح.' });
  }
  if (String(submittedOrder.company_website || '').trim())
    return send(response, 200, { accepted: true, id: null, total_amount: 0 });
  const phoneDigits = String(submittedOrder.phone || '')
    .replace(/\D/g, '')
    .slice(0, 20);
  if (phoneDigits.length < 8)
    return send(response, 400, { error: 'اكتب رقم هاتف صحيحًا لإرسال الطلب.' });

  const bearerToken =
    String(request.headers?.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  let userId = null;
  if (bearerToken) {
    userId = await getUserId(request, base, anonKey);
    if (!userId)
      return send(response, 401, { error: 'جلسة الحساب غير صالحة. سجّل الدخول مرة أخرى.' });
  }

  try {
    await enforceOrderRateLimit(request, phoneDigits, userId);
  } catch (limitError) {
    if (limitError.status === 429) {
      response.setHeader('Retry-After', String(limitError.retryAfter || 60));
      return send(response, 429, {
        error:
          'تم إرسال عدد كبير من الطلبات من هذا الاتصال أو الرقم. انتظر قليلًا ثم حاول مرة أخرى.',
      });
    }
    console.error('One Medical order rate limiter unavailable', limitError?.message || 'unknown');
    return send(response, 503, {
      error: 'حماية الطلبات غير متاحة مؤقتًا. لم يتم تسجيل الطلب؛ حاول لاحقًا.',
    });
  }

  const siteKey = process.env.VITE_TURNSTILE_SITE_KEY?.trim() || '';
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim() || '';
  if (Boolean(siteKey) !== Boolean(secret))
    return send(response, 503, { error: 'إعداد اختبار حماية الطلبات غير مكتمل.' });
  if (secret) {
    try {
      const verified = await verifyTurnstile(body?.turnstile_token, secret, getClientIp(request));
      if (!verified) return send(response, 403, { error: 'أكمل اختبار الحماية قبل إرسال الطلب.' });
    } catch {
      return send(response, 503, { error: 'تعذر التحقق من حماية الطلبات مؤقتًا.' });
    }
  }

  const order = { ...submittedOrder };
  delete order.company_website;
  delete order.turnstile_token;
  const headers = {
    apikey: serviceRoleKey,
    Authorization: 'Bearer ' + serviceRoleKey,
    'Content-Type': 'application/json',
  };
  try {
    const rpc = await fetch(
      base.replace(/\/$/, '') + '/rest/v1/rpc/submit_customer_order_from_server',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ p_order: order, p_customer_id: userId }),
        signal: AbortSignal.timeout(12000),
      },
    );
    const result = await rpc.json().catch(() => null);
    if (!rpc.ok || result?.error) {
      console.warn('One Medical order RPC rejected request', rpc.status);
      return send(response, rpc.status >= 500 ? 503 : 400, {
        error: 'تعذر تسجيل الطلب بالبيانات الحالية. راجع رقم الهاتف والمنتجات وحاول مرة أخرى.',
      });
    }
    return send(response, 200, result);
  } catch {
    return send(response, 503, { error: 'تعذر الاتصال بخدمة تسجيل الطلبات مؤقتًا.' });
  }
}
