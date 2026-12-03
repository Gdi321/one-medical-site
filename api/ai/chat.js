const MAX_MESSAGES = 8;
const MAX_MESSAGE_CHARS = 1200;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const PRICE_INTENT = /\\b(price|prices|compare|comparison)\\b|سعر|اسعار|أسعار|قارن|مطابق|مطابقة|متاجر|المتاجر|السوق|ارخص|أرخص|تكلف|بكام/i;
const MAX_CATALOG_RESULTS = 12;

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

function normalizeMessages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MESSAGES) return null;
  const messages = [];
  for (const item of value) {
    if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') return null;
    const content = item.content.trim();
    if (!content || content.length > MAX_MESSAGE_CHARS) return null;
    messages.push({ role: item.role, content });
  }
  if (messages.at(-1)?.role !== 'user') return null;
  return messages;
}

async function supabaseRequest(path, { key, token, method = 'GET', body } = {}) {
  const base = process.env.VITE_SUPABASE_URL;
  if (!base || !key) throw new Error('SUPABASE_NOT_CONFIGURED');
  const response = await fetch(`${base.replace(/\/$/, '')}/${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token || key}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json().catch(() => null);
  return { response, data };
}

async function authorizeAdmin(request) {
  const token = String(request.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!token || !key) return { ok: false, status: 401 };
  const auth = await supabaseRequest('auth/v1/user', { key, token });
  if (!auth.response.ok || !auth.data?.id) return { ok: false, status: 401 };
  const profileResult = await supabaseRequest(
    `rest/v1/profiles?select=role,staff_permissions&id=eq.${encodeURIComponent(auth.data.id)}&limit=1`,
    { key, token },
  );
  const profile = Array.isArray(profileResult.data) ? profileResult.data[0] : null;
  if (!profile) return { ok: false, status: 403 };
  const permissions = Array.isArray(profile.staff_permissions) ? profile.staff_permissions : [];
  const allowed = profile.role === 'owner' ||
    (profile.role === 'staff' && permissions.some((permission) =>
      ['products.manage', 'orders.manage', 'settings.manage', 'users.manage'].includes(permission)
    ));
  return allowed
    ? { ok: true, role: profile.role, permissions, token, key }
    : { ok: false, status: 403 };
}

async function loadPublicCatalogContext(query) {
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!key || !process.env.VITE_SUPABASE_URL) return [];
  const result = await supabaseRequest('rest/v1/rpc/search_products', {
    key,
    method: 'POST',
    body: {
      p_query_text: query.slice(0, 100),
      p_category_id: null,
      p_max_price: null,
      p_only_available: false,
      p_only_discounted: false,
      p_limit: MAX_CATALOG_RESULTS,
      p_offset: 0,
    },
  });
  if (!result.response.ok || !Array.isArray(result.data)) return [];
  return result.data.map((product) => ({
    name: product.name_ar,
    category: product.category_name,
    manufacturer: product.manufacturer,
    code: product.code,
    price_egp: product.current_price,
    available_stock: product.stock,
    discount: product.is_discounted,
  }));
}

function systemPrompt(mode, context) {
  if (mode === 'customer') {
    return [
      'أنت مساعد One Medical لخدمة الصيدليات والموزعين. اتكلم بالمصري الطبيعي في كل الردود، من غير فصحى متكلفة.',
      'أجب عن المنتجات والأسعار والتصنيفات والعروض اعتمادًا حصريًا على بيانات الكتالوج المرفقة.',
      'إذا لم توجد نتيجة أو معلومة، قل بوضوح إنك لا تستطيع تأكيدها ووجّه العميل للتواصل مع فريق One Medical.',
      'لا تخترع أسعارًا أو مخزونًا أو خصومات أو وعود توصيل. لا تقدم تشخيصًا أو وصفات طبية.',
      'أنت للقراءة والاستفسار فقط: لا تنشئ طلبات ولا تغيّر حسابات أو أسعارًا أو مخزونًا.',
      `بيانات الكتالوج العامة المطابقة للسؤال بصيغة JSON: ${JSON.stringify(context)}`,
    ].join('\n');
  }
  return [
    'أنت مساعد الإدارة الداخلي لمنصة One Medical. اتكلم بالمصري الطبيعي والواضح في كل الردود.',
    'هذا الإصدار استشاري وقراءة فقط. لا تنفذ أو تدّع تنفيذ أي تعديل أو اعتماد أو حذف أو تغيير صلاحيات أو طلبات أو مخزون.',
    'لا تطلب كلمات مرور أو مفاتيح أو رموز جلسات، ولا تكشف بيانات شخصية أو بيانات عملاء.',
    'لا تفترض أن لديك وصولًا إلى سجلات حية أو معلومات غير مرفقة في سياق المحادثة.',\n    'لو السؤال عن أي موضوع، جاوب بشكل مباشر بالمصري، ووضح حدود المعلومات بدل ما ترفض السؤال لمجرد إنه خارج الكتالوج.',
    `دور المستخدم المصرح: ${context.role}. الصلاحيات: ${context.permissions.join(', ') || 'لا توجد'}.`,
    'إذا طلب المستخدم إجراءً تنفيذيًا، اشرح بالمصري إن المساعد حاليًا للاستشارة فقط ومش بينفذ تغييرات.',\n    'عند مقارنة سعر منتج، ابحث في متاجر مصرية موثوقة عبر بحث الويب. اعرض حتى 10 أسعار فقط لو لقيت مصادر فعلية، مع اسم المتجر والسعر بالجنيه ورابط صفحة المنتج وتاريخ/حالة التحقق. لا تخترع سعرًا أو رابطًا ولا تخلط أحجام أو تركيزات أو عبوات مختلفة. اذكر بوضوح لو المنتج أو العبوة مش مطابقين تمامًا. لو أقل من 10 مصادر فيها سعر واضح، اعرض المتاح فقط. لا تعتبر إعلانًا أو مقتطف بحث سعرًا مؤكدًا من غير صفحة مصدر قابلة للفتح.',
  ].join('\n');
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return send(response, 405, { error: 'الطريقة غير مدعومة.' });
  }
  if (!process.env.GEMINI_API_KEY) return send(response, 503, { error: 'مفتاح Gemini غير مُعد على بيئة المعاينة.' });

  let body;
  try {
    body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
  } catch {
    return send(response, 400, { error: 'صيغة الطلب غير صحيحة.' });
  }
  const mode = body?.mode;
  const messages = normalizeMessages(body?.messages);
  if (!['customer', 'admin'].includes(mode) || !messages) {
    return send(response, 400, { error: 'بيانات المحادثة غير مكتملة أو غير صالحة.' });
  }

  try {
    let context = [];
    if (mode === 'admin') {
      const access = await authorizeAdmin(request);
      if (!access.ok) return send(response, access.status, { error: 'غير مصرح باستخدام مساعد الإدارة.' });
      context = { role: access.role, permissions: access.role === 'owner' ? ['owner'] : access.permissions };
    } else {
      try { context = await loadPublicCatalogContext(messages.at(-1).content); }\n      catch (catalogError) { console.warn('AI catalog lookup failed', catalogError?.message || 'unknown'); context = []; }
    }

    const transcript = messages.map((message) =>
      `${message.role === 'user' ? 'المستخدم' : 'المساعد'}: ${message.content}`
    ).join('\n');
    const prompt = `المحادثة:\n${transcript}\n\nتعليمات المساعد الملزمة:\n${systemPrompt(mode, context)}\n\nأجب عن آخر رسالة فقط.`;
    const needsPriceSearch = mode === 'admin' && PRICE_INTENT.test(messages.at(-1).content);\n    const gemini = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({ model: MODEL, input: prompt, store: false, ...(needsPriceSearch ? { tools: [{ type: 'google_search' }] } : {}) }),
      signal: AbortSignal.timeout(25000),
    });
    const result = await gemini.json().catch(() => null);
    if (!gemini.ok) {
      return send(response, gemini.status === 429 ? 429 : 502, {
        error: gemini.status === 429
          ? 'وصل المساعد إلى حد الاستخدام المؤقت. حاول بعد قليل.'
          : 'تعذر الاتصال بخدمة الذكاء الاصطناعي حاليًا.',
      });
    }
    const answer = result?.output_text ||
      (result?.steps || []).filter((step) => step.type === 'model_output')
        .flatMap((step) => step.content || [])
        .filter((part) => part.type === 'text')
        .map((part) => part.text || '').join('\n').trim();
    if (!answer) return send(response, 502, { error: 'لم يصل رد نصي صالح من Gemini.' });
    return send(response, 200, { answer });
  } catch {
    return send(response, 503, { error: 'تعذر إكمال الطلب الآن. حاول مرة أخرى لاحقًا.' });
  }
}
