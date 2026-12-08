import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCatalogCountQuestion,
  isRegistrationQuestion,
  isCategoryBrowseQuestion,
  resolveRequestedCategory,
  extractAdminProductLookupTerm,
  summarizeAdminOfferHealth,
  rankAdminKnowledge,
  providerCandidates,
} from '../api/ai/chat.js';

const politePrefixes = ['', 'لو سمحت ', 'من فضلك ', 'ممكن ', 'بعد اذنك '];
const politeSuffixes = ['', ' لو سمحت', ' من فضلك', ' بعد اذنك', ' يا ريت'];

const countPhrases = [
  'عندكم كام صنف',
  'عندكم كام منتج',
  'كام صنف عندكم',
  'كم عدد المنتجات',
  'عدد الاصناف كام',
  'ايه عدد المنتجات',
  'عايز اعرف عدد المنتجات',
  'ممكن اعرف كام منتج',
  'اجمالي الاصناف كام',
  'كم منتج موجود',
];
const registrationPhrases = [
  'ازاي اسجل صيدلية جديدة',
  'كيف اسجل صيدلية',
  'طريقة التسجيل كموزع',
  'عايز اعمل حساب صيدلية',
  'محتاج افتح حساب جديد',
  'تسجيل صيدلية جديدة',
  'تسجيل موزع جديد',
  'ازاي افتح حساب',
  'عايز اسجل موزع',
  'طريقة انشاء حساب جديد',
];
const categoryPhrases = [
  'هات منتجات العناية بالبشرة',
  'وريني اصناف العناية',
  'عايز منتجات التجميل والعطور',
  'اعرض منتجات المستلزمات الطبية',
  'منتجات العناية بالبشرة',
  'ابحث عن مستلزمات طبية',
  'فيه منتجات عطور',
  'هات اصناف التجميل',
  'عايز اشوف منتجات العناية',
  'اعرضلي المستلزمات',
];

for (const [group, phrases, predicate] of [
  ['catalog count', countPhrases, isCatalogCountQuestion],
  ['registration', registrationPhrases, isRegistrationQuestion],
  ['category browse', categoryPhrases, isCategoryBrowseQuestion],
]) {
  for (const phrase of phrases) {
    for (const prefix of politePrefixes) {
      for (const suffix of politeSuffixes) {
        test(group + ': ' + (prefix + phrase + suffix).slice(0, 100), () => {
          assert.equal(
            predicate(prefix + phrase + suffix),
            true,
            'intent should be recognized: ' + prefix + phrase + suffix,
          );
        });
      }
    }
  }
}

test('category resolution maps Egyptian skincare wording to the live category', () => {
  const categories = [
    { id: 'c1', name_ar: 'التجميل والعطور' },
    { id: 'c2', name_ar: 'العناية' },
    { id: 'c3', name_ar: 'المستلزمات الطبية' },
  ];
  assert.equal(resolveRequestedCategory('هات منتجات العناية بالبشرة', categories)?.id, 'c2');
  assert.equal(resolveRequestedCategory('وريني منتجات التجميل والعطور', categories)?.id, 'c1');
  assert.equal(resolveRequestedCategory('اعرض المستلزمات الطبية', categories)?.id, 'c3');
});

test('admin product lookup extracts a specific product term from natural Arabic questions', () => {
  assert.equal(extractAdminProductLookupTerm('سعر منتج كريم بانثينول كام'), 'كريم بانثينول');
  assert.equal(extractAdminProductLookupTerm('اعرض بيانات المنتج كود ABC123'), 'abc123');
  assert.equal(extractAdminProductLookupTerm('ممكن اعرف مخزون شامبو اطفال'), 'شامبو اطفال');
  assert.equal(extractAdminProductLookupTerm('اعرض تقرير المخزون والطلبات'), '');
});

test('admin offer analytics separates active, scheduled, expired, and invalid offers', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const summary = summarizeAdminOfferHealth(
    [
      { price: 100, discount_price: 80 },
      { price: 200, discount_price: 150, discount_starts_at: '2026-12-06T00:00:00Z' },
      { price: 100, discount_price: 90, discount_ends_at: '2026-12-04T00:00:00Z' },
      { price: 100, discount_price: 100 },
      { price: 100, discount_price: 70, discount_starts_at: 'not-a-date' },
    ],
    now,
  );
  assert.equal(summary.sample_size, 5);
  assert.equal(summary.currently_active, 1);
  assert.equal(summary.scheduled, 1);
  assert.equal(summary.expired, 1);
  assert.equal(summary.invalid_price, 1);
  assert.equal(summary.invalid_dates, 1);
  assert.equal(summary.average_discount_percent, 18.3);
  assert.match(summary.scope_note, /العينة/);
});

test('admin product lookup returns empty for generic product questions', () => {
  assert.equal(extractAdminProductLookupTerm('اي المنتجات المتاحة'), '');
  assert.equal(extractAdminProductLookupTerm('عدد المنتجات كام'), '');
  assert.equal(extractAdminProductLookupTerm(''), '');
});

test('admin knowledge retrieval ranks matching PDF chunks and bounds prompt size', () => {
  const rows = [
    {
      domain: 'products',
      title: 'PDF كتالوج P1',
      content: 'شامبو أطفال سعر الجملة 80 جنيه وسعر المستهلك 110 جنيه',
      updated_at: '2026-12-07T10:00:00Z',
    },
    {
      domain: 'products',
      title: 'PDF كتالوج P2',
      content: 'كريم بانثينول سعر الشراء 40 جنيه وسعر البيع حسب تعليمات المالك',
      updated_at: '2026-12-07T10:01:00Z',
    },
    {
      domain: 'orders',
      title: 'قاعدة الطلبات',
      content: 'تأكيد الطلب قبل الشحن',
      updated_at: '2026-12-07T10:02:00Z',
    },
  ];
  const ranked = rankAdminKnowledge(rows, 'سعر كريم بانثينول');
  assert.equal(ranked[0].title, 'PDF كتالوج P2');
  assert.ok(ranked.length <= 5);
  assert.ok(ranked.every((row) => row.content.length <= 2200));
});

test('admin knowledge retrieval keeps general rules available beside relevant PDF knowledge', () => {
  const rows = [
    {
      domain: 'products',
      title: 'مرجع PDF',
      content: 'منتج وسعر',
      updated_at: '2026-12-07T10:00:00Z',
    },
    {
      domain: 'general',
      title: 'قاعدة عدم التخمين',
      content: 'لا تخمّن أي سعر ناقص',
      updated_at: '2026-12-06T10:00:00Z',
    },
  ];
  const ranked = rankAdminKnowledge(rows, 'سعر المنتج');
  assert.ok(ranked.some((row) => row.domain === 'general'));
});

test('admin and customer AI routes keep separate free-model fallback pools', () => {
  const previousAdminFallbacks = process.env.AI_ADMIN_FALLBACK_MODELS;
  const previousCustomerFallbacks = process.env.AI_FALLBACK_MODELS;
  try {
    process.env.AI_ADMIN_FALLBACK_MODELS = 'google/gemma-4-31b-it:free,paid/model';
    process.env.AI_FALLBACK_MODELS = 'google/gemma-4-26b-a4b-it:free';
    const adminModels = providerCandidates({ model: 'google/gemma-4-31b-it:free' });
    const customerModels = providerCandidates({
      models: ['google/gemma-4-26b-a4b-it:free', 'openrouter/free'],
    });
    assert.ok(adminModels.every((model) => model === 'openrouter/free' || model.endsWith(':free')));
    assert.ok(!adminModels.includes('google/gemma-4-26b-a4b-it:free'));
    assert.ok(!adminModels.includes('paid/model'));
    assert.ok(customerModels.includes('google/gemma-4-26b-a4b-it:free'));
  } finally {
    if (previousAdminFallbacks === undefined) delete process.env.AI_ADMIN_FALLBACK_MODELS;
    else process.env.AI_ADMIN_FALLBACK_MODELS = previousAdminFallbacks;
    if (previousCustomerFallbacks === undefined) delete process.env.AI_FALLBACK_MODELS;
    else process.env.AI_FALLBACK_MODELS = previousCustomerFallbacks;
  }
});

test('admin knowledge retrieval omits unrelated PDF chunks instead of injecting them into prompts', () => {
  const rows = [
    {
      domain: 'products',
      title: 'PDF كتالوج أسعار الكريمات',
      content: 'كريم مرطب سعره 150 جنيه',
      updated_at: '2026-12-07T10:00:00Z',
    },
    {
      domain: 'orders',
      title: 'سياسة الطلبات',
      content: 'تأكيد الطلب قبل الشحن',
      updated_at: '2026-12-07T10:01:00Z',
    },
  ];
  const ranked = rankAdminKnowledge(rows, 'طلبات الموظفين');
  assert.ok(ranked.every((row) => row.title !== 'PDF كتالوج أسعار الكريمات'));
  assert.ok(ranked.some((row) => row.title === 'سياسة الطلبات'));
});
