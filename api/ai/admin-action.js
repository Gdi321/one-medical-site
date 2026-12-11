import { readAdminAuditEvents, writeAdminAuditEvent } from './audit-store.js';

const DOMAIN_PERMISSION = {
  products: 'products.manage',
  orders: 'orders.manage',
  settings: 'settings.manage',
  team: 'users.manage',
};

const ACTION_DOMAIN = {
  'product.update': 'products',
  'product.create': 'products',
  'product.stock': 'products',
  'product.stock_bulk': 'products',
  'category.create': 'products',
  'category.update': 'products',
  'order.status': 'orders',
  'settings.update': 'settings',
  'team.permissions': 'team',
  'team.review_request': 'team',
  'team.review_all_requests': 'team',
  'team.verify_customer': 'team',
  'knowledge.save': 'knowledge',
};

const PRODUCT_FIELDS = new Set([
  'name_ar',
  'code',
  'barcode',
  'manufacturer',
  'description_ar',
  'price',
  'discount_price',
  'discount_starts_at',
  'discount_ends_at',
  'category_id',
  'is_active',
  'sort_order',
]);
const SETTING_FIELDS = new Set([
  'company_name',
  'doctor_name',
  'tagline',
  'hero_highlight',
  'hero_eyebrow',
  'hero_intro',
  'hero_products_button',
  'hero_account_button',
  'hero_proof_title',
  'hero_proof_text',
  'hero_review_title',
  'hero_review_text',
  'trust_1_title',
  'trust_1_text',
  'trust_2_title',
  'trust_2_text',
  'trust_3_title',
  'trust_3_text',
  'trust_4_title',
  'trust_4_text',
  'catalog_eyebrow',
  'catalog_heading',
  'catalog_highlight',
  'catalog_intro',
  'catalog_search_placeholder',
  'about_heading',
  'about_eyebrow',
  'about_text',
  'about_button',
  'contact_eyebrow',
  'contact_heading',
  'contact_highlight',
  'contact_text',
  'announcement',
  'phone',
  'email',
  'whatsapp_number',
  'whatsapp_welcome',
  'hero_text_side',
  'pharmacy_delivery_fee',
  'address',
  'section_order',
  'site_design',
]);
const PERMISSIONS = new Set([
  'products.manage',
  'orders.manage',
  'settings.manage',
  'users.manage',
]);
const STATUSES = new Set([
  'new',
  'reviewing',
  'waiting_contact',
  'confirmed',
  'preparing',
  'completed',
  'cancelled',
]);

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function cleanText(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(label + ' غير صحيح أو أطول من المسموح.');
  }
  return value.trim();
}
function safeId(value, label) {
  const id = String(value || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error(label + ' غير صحيح.');
  }
  return id;
}
function validateProductChanges(changes) {
  if (!isObject(changes) || !Object.keys(changes).length)
    throw new Error('حدد التعديلات المطلوبة على المنتج.');
  for (const key of Object.keys(changes))
    if (!PRODUCT_FIELDS.has(key) || key === 'stock')
      throw new Error('حقل المنتج غير مسموح: ' + key);
  const out = { ...changes };
  for (const key of ['name_ar', 'code', 'barcode', 'manufacturer', 'description_ar']) {
    if (key in out && out[key] !== null)
      out[key] = cleanText(
        out[key],
        key === 'name_ar' ? 180 : key === 'description_ar' ? 2000 : 180,
        key,
      );
  }
  if (
    'price' in out &&
    (!Number.isFinite(Number(out.price)) || Number(out.price) <= 0 || Number(out.price) > 1000000)
  )
    throw new Error('سعر المنتج يجب أن يكون أكبر من صفر وضمن النطاق المسموح.');
  if (
    'discount_price' in out &&
    out.discount_price !== null &&
    (!Number.isFinite(Number(out.discount_price)) ||
      Number(out.discount_price) <= 0 ||
      Number(out.discount_price) > 1000000)
  )
    throw new Error('سعر الخصم غير صحيح.');
  if ('is_active' in out && typeof out.is_active !== 'boolean')
    throw new Error('حالة ظهور المنتج غير صحيحة.');
  if (
    'sort_order' in out &&
    (!Number.isInteger(Number(out.sort_order)) ||
      Number(out.sort_order) < 0 ||
      Number(out.sort_order) > 1000000)
  )
    throw new Error('ترتيب المنتج غير صحيح.');
  if ('category_id' in out && out.category_id !== null)
    out.category_id = safeId(out.category_id, 'معرّف التصنيف');
  for (const key of ['discount_starts_at', 'discount_ends_at']) {
    if (key in out && out[key] !== null && !Number.isFinite(Date.parse(out[key])))
      throw new Error('تاريخ الخصم غير صحيح.');
  }
  if (
    'price' in out &&
    'discount_price' in out &&
    out.discount_price !== null &&
    Number(out.discount_price) >= Number(out.price)
  ) {
    throw new Error('سعر الخصم يجب أن يكون أقل من السعر الأساسي.');
  }
  return out;
}

export function getAdminActionDomain(actionType) {
  return ACTION_DOMAIN[actionType] || null;
}

export function validateAdminAction(action) {
  if (!isObject(action) || typeof action.type !== 'string' || !isObject(action.payload)) {
    throw new Error('اقتراح الإجراء غير مكتمل.');
  }
  if (!Object.hasOwn(ACTION_DOMAIN, action.type)) throw new Error('نوع الإجراء غير مدعوم.');
  const payload = action.payload;
  switch (action.type) {
    case 'product.update':
      return {
        type: action.type,
        payload: {
          product_name: payload.product_name
            ? cleanText(payload.product_name, 180, 'اسم المنتج')
            : null,
          product_code: payload.product_code
            ? cleanText(payload.product_code, 100, 'كود المنتج')
            : null,
          category_name: payload.category_name
            ? cleanText(payload.category_name, 120, 'اسم التصنيف')
            : null,
          changes: validateProductChanges(payload.changes),
        },
      };
    case 'product.create': {
      const changes = validateProductChanges(payload.changes);
      if (!changes.name_ar || !('price' in changes))
        throw new Error('إضافة منتج تتطلب الاسم والسعر.');
      if (changes.stock !== undefined)
        throw new Error('أضف المخزون من خلال إجراء منفصل بعد إنشاء المنتج.');
      if (changes.is_active === true)
        throw new Error('المنتج الجديد يجب أن يظل مخفيًا حتى مراجعته.');
      return { type: action.type, payload: { changes: { ...changes, is_active: false } } };
    }
    case 'category.create': {
      if (!isObject(payload.changes)) throw new Error('بيانات التصنيف غير مكتملة.');
      const changes = {};
      changes.name_ar = cleanText(payload.changes.name_ar, 120, 'اسم التصنيف');
      if (payload.changes.description_ar !== undefined)
        changes.description_ar = cleanText(payload.changes.description_ar, 1000, 'وصف التصنيف');
      if (payload.changes.sort_order !== undefined) {
        if (
          !Number.isInteger(Number(payload.changes.sort_order)) ||
          Number(payload.changes.sort_order) < 0
        )
          throw new Error('ترتيب التصنيف غير صحيح.');
        changes.sort_order = Number(payload.changes.sort_order);
      }
      changes.is_active =
        payload.changes.is_active === undefined ? true : payload.changes.is_active;
      if (typeof changes.is_active !== 'boolean') throw new Error('حالة التصنيف غير صحيحة.');
      return { type: action.type, payload: { changes } };
    }
    case 'category.update': {
      if (!payload.category_id && !payload.category_name)
        throw new Error('حدد التصنيف بالاسم أو المعرّف.');
      if (!isObject(payload.changes) || !Object.keys(payload.changes).length)
        throw new Error('حدد تعديلات التصنيف.');
      const changes = {};
      for (const [key, value] of Object.entries(payload.changes)) {
        if (key === 'name_ar') changes.name_ar = cleanText(value, 120, 'اسم التصنيف');
        else if (key === 'description_ar')
          changes.description_ar = cleanText(value, 1000, 'وصف التصنيف');
        else if (key === 'is_active' && typeof value === 'boolean') changes.is_active = value;
        else if (key === 'sort_order' && Number.isInteger(Number(value)) && Number(value) >= 0)
          changes.sort_order = Number(value);
        else throw new Error('حقل التصنيف غير مسموح: ' + key);
      }
      return {
        type: action.type,
        payload: {
          category_id: payload.category_id ? safeId(payload.category_id, 'معرّف التصنيف') : null,
          category_name: payload.category_name
            ? cleanText(payload.category_name, 120, 'اسم التصنيف')
            : null,
          changes,
        },
      };
    }
    case 'product.stock':
      if (
        !Number.isInteger(Number(payload.new_stock)) ||
        Number(payload.new_stock) < 0 ||
        Number(payload.new_stock) > 10000000
      )
        throw new Error('كمية المخزون غير صحيحة.');
      return {
        type: action.type,
        payload: {
          product_name: payload.product_name
            ? cleanText(payload.product_name, 180, 'اسم المنتج')
            : null,
          product_code: payload.product_code
            ? cleanText(payload.product_code, 100, 'كود المنتج')
            : null,
          new_stock: Number(payload.new_stock),
          reason: cleanText(payload.reason || 'تعديل من مساعد الإدارة', 100, 'سبب تعديل المخزون'),
        },
      };
    case 'product.stock_bulk':
      if (payload.scope !== 'all') throw new Error('النطاق الجماعي يجب أن يكون كل المنتجات.');
      if (
        !Number.isInteger(Number(payload.delta)) ||
        Number(payload.delta) < 1 ||
        Number(payload.delta) > 100000
      )
        throw new Error('زيادة المخزون الجماعية غير صحيحة.');
      if (
        !Number.isInteger(Number(payload.expected_count)) ||
        Number(payload.expected_count) < 1 ||
        Number(payload.expected_count) > 1000
      )
        throw new Error('عدد المنتجات المتوقع غير صحيح أو يتجاوز حد الأمان.');
      return {
        type: action.type,
        payload: {
          scope: 'all',
          delta: Number(payload.delta),
          expected_count: Number(payload.expected_count),
          reason: cleanText(
            payload.reason || 'زيادة جماعية من مساعد الإدارة',
            100,
            'سبب تعديل المخزون',
          ),
        },
      };
    case 'order.status':
      if (!STATUSES.has(payload.status)) throw new Error('حالة الطلب المطلوبة غير مدعومة.');
      return {
        type: action.type,
        payload: {
          order_id: payload.order_id ? safeId(payload.order_id, 'رقم الطلب') : null,
          organization_name: payload.organization_name
            ? cleanText(payload.organization_name, 120, 'اسم المنشأة')
            : null,
          status: payload.status,
          note: payload.note ? cleanText(payload.note, 1000, 'ملاحظة الطلب') : null,
        },
      };
    case 'settings.update': {
      if (!isObject(payload.changes) || !Object.keys(payload.changes).length)
        throw new Error('حدد إعدادًا واحدًا على الأقل لتعديله.');
      const changes = {};
      for (const [key, value] of Object.entries(payload.changes)) {
        if (!SETTING_FIELDS.has(key)) throw new Error('إعداد غير مسموح: ' + key);
        if (key === 'section_order') {
          const allowed = new Set(['hero', 'trust', 'catalog', 'about', 'contact']);
          if (
            !Array.isArray(value) ||
            value.length !== 5 ||
            new Set(value).size !== 5 ||
            value.some((item) => !allowed.has(item))
          )
            throw new Error('ترتيب أقسام الموقع غير صحيح.');
          changes[key] = value;
        } else if (key === 'site_design') {
          if (!isObject(value) || Object.keys(value).length > 6)
            throw new Error('إعدادات تصميم الموقع غير صحيحة.');
          const design = {};
          for (const [section, spec] of Object.entries(value)) {
            if (section === 'brand_title_color') {
              if (!/^#[0-9a-f]{6}$/i.test(String(spec)))
                throw new Error('لون عنوان الموقع غير صحيح.');
              design[section] = spec;
              continue;
            }
            if (
              !['hero', 'trust', 'catalog', 'about', 'contact'].includes(section) ||
              !isObject(spec)
            )
              throw new Error('قسم التصميم غير صحيح.');
            const item = {};
            for (const [field, fieldValue] of Object.entries(spec)) {
              if (field === 'visible' && typeof fieldValue === 'boolean') item[field] = fieldValue;
              else if (
                ['background', 'text'].includes(field) &&
                /^#[0-9a-f]{6}$/i.test(String(fieldValue))
              )
                item[field] = fieldValue;
              else if (
                field === 'font_scale' &&
                Number.isFinite(Number(fieldValue)) &&
                Number(fieldValue) >= 85 &&
                Number(fieldValue) <= 125
              )
                item[field] = Number(fieldValue);
              else if (field === 'align' && ['right', 'center', 'left'].includes(fieldValue))
                item[field] = fieldValue;
              else throw new Error('قيمة تصميم غير مسموحة.');
            }
            design[section] = item;
          }
          changes[key] = design;
        } else if (key === 'hero_text_side') {
          if (!['right', 'left'].includes(value))
            throw new Error('موضع نص المقدمة يجب أن يكون يمينًا أو يسارًا.');
          changes[key] = value;
        } else if (key === 'pharmacy_delivery_fee') {
          if (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 50000)
            throw new Error('رسوم التوصيل غير صحيحة.');
          changes[key] = Number(value);
        } else {
          const max =
            key === 'about_text' || key === 'contact_text' || key === 'hero_intro'
              ? 2000
              : key === 'address'
                ? 300
                : 500;
          if (typeof value !== 'string' || value.length > max)
            throw new Error('قيمة الإعداد ' + key + ' غير صحيحة.');
          const clean = value.trim();
          if (key === 'email' && clean && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(clean))
            throw new Error('البريد الإلكتروني غير صحيح.');
          if (key === 'phone' && clean && !/^[+0-9 ()-]{6,25}$/.test(clean))
            throw new Error('رقم الهاتف غير صحيح.');
          if (key === 'whatsapp_number' && clean && !/^[+0-9 ()-]{8,25}$/.test(clean))
            throw new Error('رقم واتساب غير صحيح.');
          changes[key] = clean;
        }
      }
      return { type: action.type, payload: { changes } };
    }
    case 'team.permissions':
      if (!payload.user_id && !payload.full_name)
        throw new Error('حدد الحساب المستهدف بالمعرّف أو الاسم الكامل.');
      return {
        type: action.type,
        payload: {
          user_id: payload.user_id ? safeId(payload.user_id, 'معرّف الحساب') : null,
          full_name: payload.full_name ? cleanText(payload.full_name, 120, 'اسم الموظف') : null,
          role: ['staff', 'customer'].includes(payload.role)
            ? payload.role
            : (() => {
                throw new Error('الدور يجب أن يكون موظفًا أو عميلًا.');
              })(),
          permissions:
            Array.isArray(payload.permissions) &&
            payload.permissions.every((p) => PERMISSIONS.has(p))
              ? [...new Set(payload.permissions)]
              : (() => {
                  throw new Error('الصلاحيات المطلوبة غير صحيحة.');
                })(),
        },
      };
    case 'team.review_all_requests': {
      if (
        !Number.isInteger(Number(payload.expected_count)) ||
        Number(payload.expected_count) < 1 ||
        Number(payload.expected_count) > 500
      ) {
        throw new Error('عدد طلبات الانضمام المتوقع غير صحيح أو يتجاوز حد الأمان.');
      }
      const permissions = Array.isArray(payload.permissions)
        ? [...new Set(payload.permissions)]
        : ['orders.manage'];
      if (permissions.length !== 1 || permissions[0] !== 'orders.manage') {
        throw new Error(
          'الاعتماد الجماعي يقتصر على صلاحية إدارة الطلبات فقط؛ امنح الصلاحيات الأخرى بشكل منفصل بعد المراجعة.',
        );
      }
      return {
        type: action.type,
        payload: { expected_count: Number(payload.expected_count), permissions },
      };
    }
    case 'knowledge.save': {
      const domain = ['general', 'products', 'orders', 'settings', 'team'].includes(payload.domain)
        ? payload.domain
        : null;
      if (!domain) throw new Error('حدد مجال القاعدة الإدارية.');
      const title = cleanText(payload.title, 120, 'عنوان القاعدة');
      const content = cleanText(payload.content, 3000, 'محتوى القاعدة');
      const sensitive = [
        /[A-Z0-9._%+-]+@[A-Z0-9.-]+[.][A-Z]{2,}/i,
        /(?:[+] ?20[ -]?)?0?1[0125]([ -]?[0-9]){8}/,
        /[0-9]{14}/,
        /[0-9][0-9 -]{11,}[0-9]/,
        /(?:bearer +|api[_ -]?key *[:=]|token *[:=]|password *[:=]|كلمة المرور *[:=])[^ ]+/i,
        /(?:عنواني|عنوان البيت|عنوان المنزل|رقم قومي|بطاقة الرقم القومي|جواز السفر|حساب بنكي|بطاقة بنكية|بيانات العميل|بيانات المريض|my address|home address|national id|passport|bank account|credit card)/i,
        /(?:اسمي|اسمه|اسمها|my name is) +[\p{L}][\p{L} '-]{1,40}/iu,
        /(?:بيانات مريض|ملف طبي لشخص|نتيجة تحليل لشخص|تشخيص مريض محدد|عنوان منزل شخص)/i,
      ];
      if (sensitive.some((pattern) => pattern.test(title + '\n' + content))) {
        throw new Error('لا يمكن حفظ بيانات شخصية أو أسرار أو كلمات مرور في الذاكرة الإدارية.');
      }
      return { type: action.type, payload: { domain, title, content } };
    }
    case 'team.review_request':
      return {
        type: action.type,
        payload: {
          request_id: safeId(payload.request_id, 'رقم طلب الانضمام'),
          approved:
            typeof payload.approved === 'boolean'
              ? payload.approved
              : (() => {
                  throw new Error('حالة الموافقة غير صحيحة.');
                })(),
          permissions:
            Array.isArray(payload.permissions) &&
            payload.permissions.every((p) => PERMISSIONS.has(p))
              ? [...new Set(payload.permissions)].length
                ? [...new Set(payload.permissions)]
                : payload.approved
                  ? ['orders.manage']
                  : []
              : [],
        },
      };
    case 'team.verify_customer':
      return {
        type: action.type,
        payload: {
          user_id: payload.user_id ? safeId(payload.user_id, 'معرّف الحساب') : null,
          full_name: payload.full_name ? cleanText(payload.full_name, 120, 'اسم العميل') : null,
          verified:
            typeof payload.verified === 'boolean'
              ? payload.verified
              : (() => {
                  throw new Error('حالة اعتماد المنشأة غير صحيحة.');
                })(),
        },
      };
    default:
      throw new Error('نوع الإجراء غير مدعوم.');
  }
}

const RETRYABLE_SUPABASE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

async function supabaseRequest(base, key, token, path, method = 'GET', body = null) {
  const retrySafe = method === 'GET' || method === 'PATCH';
  const attempts = retrySafe ? 3 : 1;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(base.replace(/\/$/, '') + '/' + path, {
        method,
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + token,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(method === 'PATCH' || method === 'POST' ? { Prefer: 'return=representation' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json().catch(() => null);
      if (response.ok) return data;
      const message = String(
        data?.message || data?.error_description || data?.hint || 'تعذر تنفيذ الإجراء.',
      );
      const error = new Error(message.slice(0, 300));
      error.status = response.status;
      lastError = error;
      if (
        !retrySafe ||
        !RETRYABLE_SUPABASE_STATUSES.has(response.status) ||
        attempt === attempts - 1
      )
        throw error;
      const retryAfter = Number(response.headers?.get?.('retry-after') || 0) * 1000;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(Math.max(retryAfter, 250 * (attempt + 1)), 1200)),
      );
    } catch (error) {
      lastError = error;
      const retryableNetworkError = ['TimeoutError', 'AbortError', 'TypeError'].includes(
        error?.name,
      );
      if (retrySafe && retryableNetworkError) error.retryable = true;
      if (!retrySafe || !retryableNetworkError || attempt === attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  throw lastError || new Error('تعذر تنفيذ الإجراء.');
}

async function findSingle(base, key, token, table, field, value, select) {
  const filter = field + '=eq.' + encodeURIComponent(value);
  const rows = await supabaseRequest(
    base,
    key,
    token,
    'rest/v1/' + table + '?select=' + encodeURIComponent(select) + '&' + filter + '&limit=2',
  );
  if (!Array.isArray(rows) || rows.length !== 1)
    throw new Error(
      rows?.length > 1
        ? 'وجدت أكثر من نتيجة مطابقة. استخدم الكود أو المعرّف لتحديد العنصر بدقة.'
        : 'لم أجد عنصرًا مطابقًا بالاسم المحدد.',
    );
  return rows[0];
}

async function executeAction(base, key, token, action, actorId) {
  const p = action.payload;
  if (action.type === 'product.update' || action.type === 'product.stock') {
    const row = p.product_code
      ? await findSingle(
          base,
          key,
          token,
          'products',
          'code',
          p.product_code,
          'id,name_ar,code,price,stock,is_active',
        )
      : p.product_name
        ? await findSingle(
            base,
            key,
            token,
            'products',
            'name_ar',
            p.product_name,
            'id,name_ar,code,price,stock,is_active',
          )
        : (() => {
            throw new Error('حدد اسم المنتج أو كوده بدقة.');
          })();
    if (action.type === 'product.stock') {
      const result = await supabaseRequest(
        base,
        key,
        token,
        'rest/v1/rpc/admin_adjust_inventory',
        'POST',
        {
          p_product_id: row.id,
          p_new_stock: p.new_stock,
          p_reason: p.reason,
        },
      );
      return { summary: 'تم تحديث مخزون ' + row.name_ar + ' إلى ' + p.new_stock + '.', result };
    }
    const changes = { ...p.changes };
    const effectivePrice = Number(changes.price ?? row.price);
    if (
      changes.discount_price !== undefined &&
      changes.discount_price !== null &&
      Number(changes.discount_price) >= effectivePrice
    ) {
      throw new Error('سعر الخصم يجب أن يكون أقل من السعر الأساسي الحالي.');
    }
    if (
      changes.discount_starts_at &&
      changes.discount_ends_at &&
      Date.parse(changes.discount_starts_at) >= Date.parse(changes.discount_ends_at)
    ) {
      throw new Error('بداية العرض يجب أن تسبق نهايته.');
    }
    if (p.category_name) {
      const category = await findSingle(
        base,
        key,
        token,
        'categories',
        'name_ar',
        p.category_name,
        'id,name_ar',
      );
      changes.category_id = category.id;
    }
    const updated = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/products?id=eq.' + row.id,
      'PATCH',
      changes,
    );
    if (!Array.isArray(updated) || updated.length !== 1)
      throw new Error('لم أستطع التحقق من حفظ تعديل المنتج.');
    if (changes.is_active === true && updated[0].is_active !== true)
      throw new Error('لم أستطع تأكيد نشر المنتج وظهوره بعد التحديث.');
    const summary =
      changes.is_active === true
        ? 'تم نشر المنتج ' + updated[0].name_ar + ' والتحقق من أن حالته أصبحت ظاهرة.'
        : 'تم حفظ تعديل المنتج ' + updated[0].name_ar + '.';
    return { summary, result: updated[0] };
  }
  if (action.type === 'product.stock_bulk') {
    const response = await fetch(
      base.replace(/\/$/, '') + '/rest/v1/products?select=id,name_ar,stock&order=id.asc',
      {
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + token,
          Prefer: 'count=exact',
          Range: '0-999',
        },
        signal: AbortSignal.timeout(12000),
      },
    );
    const rows = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(rows))
      throw new Error('تعذر قراءة قائمة المنتجات لتحديث المخزون الجماعي.');
    const range = response.headers?.get?.('content-range') || '';
    const total = Number(range.split('/').at(-1));
    if (!Number.isFinite(total) || total !== p.expected_count || total !== rows.length)
      throw new Error(
        'عدد المنتجات تغيّر أو لا يطابق العدد المعروض للموافقة؛ لم يتم تحديث أي مخزون. راجع العدد واطلب العملية من جديد.',
      );
    let nextIndex = 0,
      completed = 0;
    const failures = [];
    const worker = async () => {
      while (nextIndex < rows.length) {
        const row = rows[nextIndex++];
        try {
          const current = Number(row.stock ?? 0);
          if (!Number.isInteger(current) || current < 0 || current + p.delta > 10000000)
            throw new Error('قيمة المخزون خارج النطاق.');
          await supabaseRequest(base, key, token, 'rest/v1/rpc/admin_adjust_inventory', 'POST', {
            p_product_id: row.id,
            p_new_stock: current + p.delta,
            p_reason: p.reason,
          });
          completed += 1;
        } catch (error) {
          failures.push(String(error?.message || 'فشل التحديث').slice(0, 120));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(10, rows.length) }, () => worker()));
    if (failures.length)
      throw new Error(
        'تم تحديث ' +
          completed +
          ' من ' +
          rows.length +
          ' منتجًا، وتعذر تحديث ' +
          failures.length +
          '. راجع سجل المخزون وأعد معالجة المنتجات التي فشلت فقط.',
      );
    return {
      summary:
        'تمت زيادة المخزون بمقدار ' + p.delta + ' وحدات لكل منتج في ' + completed + ' منتجًا.',
      result: { updated: completed },
    };
  }
  if (action.type === 'product.create') {
    const created = await supabaseRequest(base, key, token, 'rest/v1/products', 'POST', p.changes);
    if (!Array.isArray(created) || created.length !== 1)
      throw new Error('لم أستطع التحقق من إضافة المنتج.');
    return {
      summary: 'تمت إضافة المنتج ' + created[0].name_ar + ' كمنتج مخفي للمراجعة.',
      result: created[0],
    };
  }
  if (action.type === 'category.create') {
    const created = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/categories',
      'POST',
      p.changes,
    );
    if (!Array.isArray(created) || created.length !== 1)
      throw new Error('لم أستطع التحقق من إضافة التصنيف.');
    return { summary: 'تمت إضافة التصنيف ' + created[0].name_ar + '.', result: created[0] };
  }
  if (action.type === 'category.update') {
    const row = p.category_id
      ? await findSingle(
          base,
          key,
          token,
          'categories',
          'id',
          p.category_id,
          'id,name_ar,is_active',
        )
      : await findSingle(
          base,
          key,
          token,
          'categories',
          'name_ar',
          p.category_name,
          'id,name_ar,is_active',
        );
    const updated = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/categories?id=eq.' + row.id,
      'PATCH',
      p.changes,
    );
    if (!Array.isArray(updated) || updated.length !== 1)
      throw new Error('لم أستطع التحقق من حفظ التصنيف.');
    return { summary: 'تم حفظ تعديل التصنيف ' + updated[0].name_ar + '.', result: updated[0] };
  }
  if (action.type === 'order.status') {
    const row = p.order_id
      ? await findSingle(
          base,
          key,
          token,
          'orders',
          'id',
          p.order_id,
          'id,organization_name,status',
        )
      : p.organization_name
        ? await findSingle(
            base,
            key,
            token,
            'orders',
            'organization_name',
            p.organization_name,
            'id,organization_name,status',
          )
        : (() => {
            throw new Error('حدد رقم الطلب أو اسم المنشأة بدقة.');
          })();
    const result = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/rpc/admin_update_order_status',
      'POST',
      {
        p_order_id: row.id,
        p_new_status: p.status,
        p_internal_note: p.note,
      },
    );
    return {
      summary: 'تم تحديث حالة طلب ' + row.organization_name + ' إلى ' + p.status + '.',
      result,
    };
  }
  if (action.type === 'settings.update') {
    const changes = { ...p.changes };
    if (changes.site_design) {
      const current = await supabaseRequest(
        base,
        key,
        token,
        'rest/v1/company_settings?select=site_design&id=eq.1&limit=1',
      );
      if (!Array.isArray(current) || current.length !== 1)
        throw new Error('تعذر قراءة إعدادات التصميم الحالية.');
      const existingDesign = isObject(current[0].site_design) ? current[0].site_design : {};
      const nextDesign = { ...existingDesign, ...changes.site_design };
      for (const section of ['hero', 'trust', 'catalog', 'about', 'contact']) {
        if (isObject(existingDesign[section]) && isObject(changes.site_design[section])) {
          nextDesign[section] = { ...existingDesign[section], ...changes.site_design[section] };
        }
      }
      changes.site_design = nextDesign;
    }
    const updated = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/company_settings?id=eq.1',
      'PATCH',
      changes,
    );
    if (!Array.isArray(updated) || updated.length !== 1)
      throw new Error('لم أستطع التحقق من حفظ إعدادات الموقع.');
    return { summary: 'تم حفظ إعدادات الموقع المطلوبة.', result: updated[0] };
  }
  if (action.type === 'team.permissions') {
    const row = p.user_id
      ? await findSingle(base, key, token, 'profiles', 'id', p.user_id, 'id,full_name,role')
      : await findSingle(
          base,
          key,
          token,
          'profiles',
          'full_name',
          p.full_name,
          'id,full_name,role',
        );
    await supabaseRequest(base, key, token, 'rest/v1/rpc/set_staff_permissions', 'POST', {
      p_target_user_id: row.id,
      p_role: p.role,
      p_permissions: p.permissions,
    });
    const updated = await findSingle(
      base,
      key,
      token,
      'profiles',
      'id',
      row.id,
      'id,full_name,role,staff_permissions',
    );
    return { summary: 'تم تحديث دور وصلاحيات ' + updated.full_name + '.', result: updated };
  }
  if (action.type === 'team.review_all_requests') {
    const result = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/rpc/review_all_staff_access_requests',
      'POST',
      {
        p_expected_count: p.expected_count,
        p_permissions: p.permissions,
      },
    );
    const approved = Number(result?.approved_count ?? result?.count ?? p.expected_count);
    if (!Number.isInteger(approved) || approved !== p.expected_count)
      throw new Error(
        'لم أستطع التحقق من اعتماد كل الطلبات؛ راجع قائمة طلبات الفريق قبل إعادة المحاولة.',
      );
    return {
      summary:
        'تم اعتماد ' +
        approved +
        ' طلب انضمام كموظفين بصلاحية إدارة الطلبات فقط. لم تُمنح صلاحيات المنتجات أو الإعدادات أو الفريق.',
      result,
    };
  }
  if (action.type === 'knowledge.save') {
    if (!actorId) throw new Error('تعذر التحقق من مالك الذاكرة الإدارية.');
    const filter =
      'domain=eq.' + encodeURIComponent(p.domain) + '&title=eq.' + encodeURIComponent(p.title);
    const existing = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/assistant_knowledge?select=id&' + filter + '&limit=2',
    );
    if (!Array.isArray(existing) || existing.length > 1)
      throw new Error('تعذر التحقق من سجل الذاكرة الحالي.');
    const values = {
      domain: p.domain,
      title: p.title,
      content: p.content,
      is_active: true,
      created_by: actorId,
      approved_by: actorId,
      approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const saved = existing.length
      ? await supabaseRequest(
          base,
          key,
          token,
          'rest/v1/assistant_knowledge?id=eq.' + existing[0].id,
          'PATCH',
          values,
        )
      : await supabaseRequest(base, key, token, 'rest/v1/assistant_knowledge', 'POST', values);
    if (!Array.isArray(saved) || saved.length !== 1 || saved[0].is_active !== true)
      throw new Error('لم أستطع التحقق من حفظ القاعدة المعتمدة.');
    return {
      summary: 'تم حفظ القاعدة الإدارية واعتمادها في ذاكرة One Medical.',
      result: { id: saved[0].id, domain: saved[0].domain, title: saved[0].title },
    };
  }
  if (action.type === 'team.review_request') {
    const result = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/rpc/review_staff_access_request',
      'POST',
      {
        p_request_id: p.request_id,
        p_approved: p.approved,
        p_permissions: p.permissions,
      },
    );
    return {
      summary: p.approved
        ? 'تم اعتماد طلب الانضمام وفق الصلاحيات المحددة.'
        : 'تم رفض طلب الانضمام.',
      result,
    };
  }
  if (action.type === 'team.verify_customer') {
    const row = p.user_id
      ? await findSingle(base, key, token, 'profiles', 'id', p.user_id, 'id,full_name')
      : await findSingle(base, key, token, 'profiles', 'full_name', p.full_name, 'id,full_name');
    const result = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/rpc/set_customer_business_verification',
      'POST',
      {
        p_target_user_id: row.id,
        p_verified: p.verified,
      },
    );
    return {
      summary: p.verified
        ? 'تم اعتماد المنشأة للعميل ' + row.full_name + '.'
        : 'تم إلغاء اعتماد المنشأة للعميل ' + row.full_name + '.',
      result,
    };
  }
  throw new Error('نوع الإجراء غير مدعوم.');
}

export const config = { maxDuration: 60 };

export default async function handler(request, response) {
  const send = (status, payload) => {
    response.statusCode = status;
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store, max-age=0');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.end(JSON.stringify(payload));
  };
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST');
    return send(405, { error: 'الطريقة دي مش مدعومة.' });
  }
  const token = String(request.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!token || !base || !key)
    return send(401, { error: 'انتهت الجلسة أو إعدادات الخدمة غير مكتملة.' });
  if (request.method === 'GET') {
    try {
      const auth = await supabaseRequest(base, key, token, 'auth/v1/user');
      if (!auth?.id) return send(401, { error: 'الجلسة غير صالحة.' });
      const profiles = await supabaseRequest(
        base,
        key,
        token,
        'rest/v1/profiles?select=role&id=eq.' + encodeURIComponent(auth.id) + '&limit=1',
      );
      if (!Array.isArray(profiles) || profiles[0]?.role !== 'owner')
        return send(403, { error: 'سجل التدقيق متاح لمالك الموقع فقط.' });
      return send(200, { events: await readAdminAuditEvents(100) });
    } catch {
      return send(503, { error: 'تعذر تحميل سجل تدقيق المساعد مؤقتًا.' });
    }
  }
  let body;
  try {
    body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
  } catch {
    return send(400, { error: 'صيغة الطلب غير صحيحة.' });
  }
  let action;
  try {
    action = validateAdminAction(body?.action);
  } catch (error) {
    return send(400, { error: error.message });
  }

  if (body?.event && body.event !== 'cancelled')
    return send(400, { error: 'نوع حدث التدقيق غير صحيح.' });

  try {
    const auth = await supabaseRequest(base, key, token, 'auth/v1/user');
    if (!auth?.id) return send(401, { error: 'الجلسة غير صالحة.' });
    const profiles = await supabaseRequest(
      base,
      key,
      token,
      'rest/v1/profiles?select=role,staff_permissions&id=eq.' +
        encodeURIComponent(auth.id) +
        '&limit=1',
    );
    const profile = Array.isArray(profiles) ? profiles[0] : null;
    if (!profile) return send(403, { error: 'الحساب غير مصرح له.' });
    const domain = ACTION_DOMAIN[action.type];
    const permitted =
      profile.role === 'owner' ||
      (domain !== 'team' &&
        domain !== 'knowledge' &&
        profile.role === 'staff' &&
        Array.isArray(profile.staff_permissions) &&
        profile.staff_permissions.includes(DOMAIN_PERMISSION[domain]));
    if (!permitted) return send(403, { error: 'لا تملك صلاحية تنفيذ هذا الإجراء.' });
    if (body.event === 'cancelled') {
      try {
        await writeAdminAuditEvent({
          actorId: auth.id,
          actorRole: profile.role,
          event: 'cancelled',
          action,
        });
        return send(200, { ok: true, summary: 'تم تسجيل إلغاء الإجراء.' });
      } catch {
        return send(503, { error: 'تعذر تسجيل إلغاء الإجراء في سجل التدقيق.' });
      }
    }
    try {
      await writeAdminAuditEvent({
        actorId: auth.id,
        actorRole: profile.role,
        event: 'approved',
        action,
      });
    } catch {
      return send(503, { error: 'تعذر تسجيل الموافقة في سجل التدقيق؛ لم يتم تنفيذ الإجراء.' });
    }
    try {
      const result = await executeAction(base, key, token, action, auth.id);
      try {
        await writeAdminAuditEvent({
          actorId: auth.id,
          actorRole: profile.role,
          event: 'executed',
          action,
        });
      } catch {
        console.error(
          'One Medical admin action completed but audit outcome could not be recorded',
          action.type,
        );
      }
      return send(200, { ok: true, summary: result.summary });
    } catch (executionError) {
      try {
        await writeAdminAuditEvent({
          actorId: auth.id,
          actorRole: profile.role,
          event: 'failed',
          action,
        });
      } catch {
        console.error(
          'One Medical admin action failure could not be recorded in audit log',
          action.type,
        );
      }
      throw executionError;
    }
  } catch (error) {
    console.error('One Medical admin action failed', action.type, error?.name || 'Error');
    if (error?.retryable || RETRYABLE_SUPABASE_STATUSES.has(Number(error?.status))) {
      response.setHeader('Retry-After', '2');
      return send(503, {
        error:
          'خدمة حفظ البيانات مشغولة مؤقتًا. لم يتم تأكيد التعديل؛ انتظر لحظات ثم تحقق من الحالة قبل إعادة المحاولة.',
      });
    }
    return send(400, { error: error.message || 'تعذر تنفيذ الإجراء.' });
  }
}
