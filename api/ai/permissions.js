const DOMAIN_RULES = [
  {
    key: 'products',
    permission: 'products.manage',
    terms:
      /منتج|المنتجات|الكتالوج|تصنيف|التصنيفات|مخزون|المخزون|باركود|سعر المنتج|كمية|كميات|خصم|عروض المنتجات|مخفي|مخفية|غير منشور|غير ظاهرة|نشر|اظهر|أظهر|منتجاتي المخفية|product|catalog|category|inventory|stock|barcode|product price|discount|offer|hidden product|publish product/i,
  },
  {
    key: 'orders',
    permission: 'orders.manage',
    terms:
      /طلب|الطلبات|حالة الطلب|اوردر|أوردر|توصيل|شحن|فاتورة|تقرير الطلبات|تقارير الطلبات|عدد الطلبات|احصائيات الطلبات|إحصائيات الطلبات|order|delivery|shipping|invoice|order report/i,
  },
  {
    key: 'settings',
    permission: 'settings.manage',
    terms:
      /إعداد|اعداد|الإعدادات|الاعدادات|لون|ألوان|الوان|ثيم|الثيم|ازرق|أزرق|كحلي|شعار|اسم الشركة|عنوان الموقع|نص الموقع|ترتيب الأقسام|ترتيب الاقسام|تصميم الموقع|واجهة الموقع|settings|color|colour|theme|navy|blue|logo|branding|website|layout/i,
  },
  {
    key: 'team',
    permission: 'users.manage',
    ownerOnly: true,
    terms:
      /فريق|موظف|موظفين|صلاحية|صلاحيات|دور|أدوار|ادوار|اعتماد حساب|اعتماد منشأة|اعتماد منشأه|مستخدم|حساب عميل|ترقية|ترقيه|اترقى|أترقى|اترقي|رسائل الانتظار|رسائل الانظار|طلبات الانتظار|طلبات الانضمام|طلبات الدخول|الدخول للإدارة|team|staff|permission|role|upgrade|promotion|promote|pending staff|staff request|customer account/i,
  },
  {
    key: 'knowledge',
    permission: null,
    ownerOnly: true,
    terms:
      /احفظ (?:القاعده|المعلومه|التصحيح)|سجل (?:القاعده|المعلومه|التصحيح)|خزن (?:القاعده|المعلومه|التصحيح)|افتكر ان|تذكر ان|احفظها كقاعده|احفظ ده في الذاكره|احفظ ذلك في الذاكره|save (?:this )?(?:rule|correction|knowledge)|remember this rule|store this knowledge/i,
  },
];

const ACTION_PATTERN =
  /(?:^|\s)(?:عدّل|عدل|غيّر|غير|ضيف|أضف|اضف|احذف|امسح|اعمل|أنشئ|انشئ|حدّث|حدث|فعّل|فعل|اقفل|افتح|اعتمد|اقبل|إقبل|ارفض|احفظ|خزن|سجل|رتّب|رتب|اظهر|أظهر|اخفي|أخفي|خلّي|خلي|غيّرلي|ظبّط|ظبط(?:لي)?|عدل(?:لي)?|غير(?:لي)?|زود(?:لي)?|قلل(?:لي)?|ضيف(?:لي)?|انقل|change|update|edit|add|create|remove|delete|set|enable|disable|approve|reject|move|adjust|show|hide)(?:\s|$)/i;
const VAGUE_REFERENCE =
  /(?:\b(?:ده|دي|دا|هذا|هذه|ذلك|it|this|that|them)\b|(?:الحاجة دي|الموضوع ده|اللي فات))/i;

function normalizeIntentText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[؟?!،,:;()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Conservative, deterministic intent parsing used only to identify the permission
 * domains implicated by a request. It never grants permissions; execution endpoints
 * still re-check the authenticated profile and each action's permission.
 */
export function parseAdminIntent(message) {
  const text = normalizeIntentText(message);
  const domains = DOMAIN_RULES.filter((rule) => rule.terms.test(text)).map((rule) => rule.key);
  const actionRequested = ACTION_PATTERN.test(text);
  const hasVagueReference = VAGUE_REFERENCE.test(text);
  return {
    domains,
    actionRequested,
    needsClarification: actionRequested && domains.length === 0,
    hasVagueReference,
  };
}

export function classifyAdminDomains(message) {
  return parseAdminIntent(message).domains;
}

export function canUseAdminDomains(access, domains) {
  if (access?.role === 'owner') return true;
  if (access?.role !== 'staff') return false;
  const permissions = new Set(Array.isArray(access.permissions) ? access.permissions : []);
  return domains.every((domain) => {
    const rule = DOMAIN_RULES.find((item) => item.key === domain);
    return Boolean(rule && !rule.ownerOnly && rule.permission && permissions.has(rule.permission));
  });
}

export function allowedAdminDomains(access) {
  if (access?.role === 'owner') return DOMAIN_RULES.map((rule) => rule.key);
  if (access?.role !== 'staff') return [];
  return DOMAIN_RULES.filter(
    (rule) => !rule.ownerOnly && (access.permissions || []).includes(rule.permission),
  ).map((rule) => rule.key);
}
