const MAX_MESSAGES = 8;
const MAX_MESSAGE_CHARS = 1200;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const PRICE_INTENT = /price|prices|compare|comparison|سعر|اسعار|أسعار|قارن|مطابق|مطابقة|متاجر|المتاجر|السوق|ارخص|أرخص|تكلف|بكام/i;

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
  return messages.at(-1)?.role === 'user' ? messages : null;
}

async function supabaseRequest(path, options = {}) {
  const base = process.env.VITE_SUPABASE_URL;
  const key = options.key;
  if (!base || !key) throw new Error('SUPABASE_NOT_CONFIGURED');
  const response = await fetch(base.replace(/\/$/, '') + '/' + path, {
    method: options.method || 'GET',
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + (options.token || key),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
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
  const profilePath = 'rest/v1/profiles?select=role,staff_permissions&id=eq.' +
    encodeURIComponent(auth.data.id) + '&limit=1';
  const profileResult = await supabaseRequest(profilePath, { key, token });
  const profile = Array.isArray(profileResult.data) ? profileResult.data[0] : null;
  if (!profile) return { ok: false, status: 403 };
  const permissions = Array.isArray(profile.staff_permissions) ? profile.staff_permissions : [];
  const allowed = profile.role === 'owner' ||
    (profile.role === 'staff' && permissions.some((permission) =>
      ['products.manage', 'orders.manage', 'settings.manage', 'users.manage'].includes(permission)
    ));
  return allowed ? { ok: true, role: profile.role, permissions } : { ok: false, status: 403 };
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
      p_limit: 12,
      p_offset: 0,
    },
  });
  if (!result.response.ok || !Array.isArray(result.data)) {
    console.warn('One Medical catalog lookup unavailable', result.response.status);
    return [];
  }
  return result.data.map((product) => ({
    name: product.name_ar,
    category: product.category_name,
    manufacturer: product.manufacturer,
    code: product.code,
    price_egp: product.current_price,
    available_stock: product.stock,
    discount: product.is_discounted,
    discount_percent: product.discount_percent,
  }));
}

function systemPrompt(mode, context, needsPriceSearch) {
  if (mode === 'customer') {
    return [
      'أنت مساعد One Medical لخدمة الصيدليات والموزعين. اتكلم بالمصري الطبيعي في كل الردود.',
      'لو السؤال عام، جاوب عليه بالمصري بشكل طبيعي. لكن أي معلومة عن منتج أو سعر أو مخزون أو خصم لازم تعتمد على بيانات الكتالوج العامة المرفقة فقط.',
      'لو مفيش نتيجة، وضح إنك مش قادر تأكد المعلومة ووجّه العميل لفريق One Medical.',
      'ممنوع اختراع أسعار أو مخزون أو خصومات أو وعود توصيل. ممنوع التشخيص أو وصف العلاج.',
      'أنت للقراءة والاستفسار فقط: لا تنشئ طلبات ولا تغيّر حسابات أو أسعار أو مخزون.',
      'بيانات الكتالوج العامة المطابقة للسؤال بصيغة JSON: ' + JSON.stringify(context),
    ].join('\n');
  }
  return [
    'أنت مساعد One Medical الداخلي للإدارة. اتكلم بالمصري الطبيعي والواضح في كل الردود، مهما كان موضوع السؤال.',
    'جاوب عن الأسئلة العامة والإدارية بشكل مباشر، ووضح حدود معلوماتك بدل ما ترفض لمجرد إن السؤال خارج الكتالوج.',
    'النسخة الحالية استشارية وقراءة فقط. لا تدّعي تنفيذ أي تعديل أو اعتماد أو حذف أو تغيير صلاحيات أو طلبات أو مخزون.',
    'لا تطلب كلمات مرور أو مفاتيح أو رموز جلسات، ولا تكشف بيانات شخصية أو بيانات عملاء.',
    'دور المستخدم المصرح: ' + context.role + '. الصلاحيات: ' + (context.permissions.join(', ') || 'لا توجد') + '.',
    needsPriceSearch
      ? 'مهمة مطابقة السعر: استخدم بحث الويب الآن للبحث عن نفس المنتج بالاسم والشركة المصنعة والحجم والتركيز والعبوة في متاجر مصرية موثوقة. اعرض جدولًا بحد أقصى 10 أسعار، وكل صف لازم يحتوي اسم المتجر والسعر بالجنيه ورابط صفحة المنتج. اعرض فقط الأسعار الظاهرة بوضوح في مصدر فعلي، ولا تستخدم مقتطف بحث وحده كدليل سعر. لا تخلط أحجامًا أو تركيزات أو عبوات مختلفة. اذكر اختلاف أي مواصفة بوضوح. اعرض أقل من 10 لو ده كل اللي قدرت تتحقق منه، وممنوع اختراع أو تقدير سعر. اذكر وقت البحث وأن الأسعار ممكن تتغير.'
      : 'لو طلب المستخدم إجراءً تنفيذيًا، وضح بالمصري إن المساعد حاليًا للاستشارة فقط ومش بينفذ تغييرات.',
  ].join('\n');
}

function extractText(result) {
  return result?.output_text ||
    (result?.steps || []).filter((step) => step.type === 'model_output')
      .flatMap((step) => step.content || [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text || '').join('\n').trim();
}

function extractSources(result) {
  return (result?.steps || [])
    .filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content || [])
    .flatMap((part) => part.annotations || [])
    .filter((annotation) => annotation.type === 'url_citation' && /^https?:\/\//i.test(annotation.url || ''))
    .map((annotation) => ({ title: String(annotation.title || 'مصدر'), url: annotation.url }))
    .filter((source, index, all) => all.findIndex((item) => item.url === source.url) === index)
    .slice(0, 10);
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return send(response, 405, { error: 'الطريقة دي مش مدعومة.' });
  }
  if (!process.env.GEMINI_API_KEY) return send(response, 503, { error: 'خدمة المساعد مش متجهزة على بيئة المعاينة.' });

  let body;
  try {
    body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
  } catch {
    return send(response, 400, { error: 'صيغة الرسالة مش صحيحة.' });
  }
  const mode = body?.mode;
  const messages = normalizeMessages(body?.messages);
  if (!['customer', 'admin'].includes(mode) || !messages) {
    return send(response, 400, { error: 'الرسالة ناقصة أو غير صالحة.' });
  }

  try {
    let context = [];
    if (mode === 'admin') {
      const access = await authorizeAdmin(request);
      if (!access.ok) return send(response, access.status, { error: 'مش مسموح للحساب ده يستخدم مساعد الإدارة.' });
      context = { role: access.role, permissions: access.role === 'owner' ? ['owner'] : access.permissions };
    } else {
      try {
        context = await loadPublicCatalogContext(messages.at(-1).content);
      } catch (catalogError) {
        console.warn('One Medical catalog lookup failed', catalogError?.message || 'unknown');
        context = [];
      }
    }

    const needsPriceSearch = mode === 'admin' && PRICE_INTENT.test(messages.at(-1).content);
    const transcript = messages.map((message) =>
      (message.role === 'user' ? 'المستخدم: ' : 'المساعد: ') + message.content
    ).join('\n');
    const prompt = 'المحادثة:\n' + transcript + '\n\nتعليمات المساعد:\n' +
      systemPrompt(mode, context, needsPriceSearch) + '\n\nرد على آخر رسالة فقط.';
    const providerResponse = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        model: MODEL,
        input: prompt,
        store: false,
        ...(needsPriceSearch ? { tools: [{ type: 'google_search' }] } : {}),
      }),
      signal: AbortSignal.timeout(25000),
    });
    const result = await providerResponse.json().catch(() => null);
    if (!providerResponse.ok) {
      const providerMessage = String(result?.error?.message || '').toLowerCase();
      console.error('One Medical assistant provider error', providerResponse.status, providerMessage.slice(0, 500));
      if (providerResponse.status === 429) return send(response, 429, { error: 'المساعد عليه ضغط أو وصل لحد الاستخدام. جرّب كمان شوية.' });
      if (needsPriceSearch && (providerResponse.status === 400 || providerResponse.status === 403) &&
          /ground|search|billing|paid|free tier|not available/.test(providerMessage)) {
        return send(response, 503, { error: 'مقارنة الأسعار المباشرة محتاجة تفعيل الفوترة وباقة Gemini API المدفوعة في Google AI Studio. باقي أسئلة المساعد شغالة بشكل منفصل.' });
      }
      return send(response, 502, { error: 'حصل عطل مؤقت في خدمة المساعد. جرّب تاني بعد لحظة.' });
    }

    const answer = extractText(result);
    if (!answer) return send(response, 502, { error: 'الرد اتأخر ومكتملش. جرّب تبعت السؤال تاني.' });
    return send(response, 200, { answer, sources: extractSources(result) });
  } catch (error) {
    console.error('One Medical assistant request failed', error?.name || 'Error', error?.message || 'unknown');
    return send(response, 503, { error: 'فيه مشكلة اتصال بسيطة. جرّب تاني كمان لحظة.' });
  }
}
