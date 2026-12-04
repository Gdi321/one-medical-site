const DOMAIN_RULES = [
  { key: 'products', permission: 'products.manage', pattern: /منتج|المنتجات|الكتالوج|تصنيف|التصنيفات|مخزون|المخزون|عرض|خصم|استيراد|باركود|سعر المنتج|product|catalog|category|inventory|stock|offer|discount|import/i },
  { key: 'orders', permission: 'orders.manage', pattern: /طلب|الطلبات|حالة الطلب|توصيل|شحن|فاتورة|order|delivery|shipping|invoice/i },
  { key: 'settings', permission: 'settings.manage', pattern: /إعداد|الإعدادات|لون|ألوان|شعار|اسم الشركة|عنوان|نص الموقع|ترتيب الأقسام|settings|color|colour|logo|branding|website/i },
  { key: 'team', permission: 'users.manage', ownerOnly: true, pattern: /فريق|موظف|موظفين|صلاحية|صلاحيات|دور|أدوار|اعتماد حساب|اعتماد منشأة|مستخدم|حساب عميل|team|staff|permission|role|approve user|customer account/i },
];

export function classifyAdminDomains(message) {
  const text = String(message || '');
  return DOMAIN_RULES.filter((rule) => rule.pattern.test(text)).map((rule) => rule.key);
}

export function canUseAdminDomains(access, domains) {
  if (access?.role === 'owner') return true;
  if (access?.role !== 'staff') return false;
  const permissions = new Set(Array.isArray(access.permissions) ? access.permissions : []);
  return domains.every((domain) => {
    const rule = DOMAIN_RULES.find((item) => item.key === domain);
    return Boolean(rule && !rule.ownerOnly && permissions.has(rule.permission));
  });
}

export function allowedAdminDomains(access) {
  if (access?.role === 'owner') return DOMAIN_RULES.map((rule) => rule.key);
  if (access?.role !== 'staff') return [];
  return DOMAIN_RULES.filter((rule) => !rule.ownerOnly && (access.permissions || []).includes(rule.permission)).map((rule) => rule.key);
}
