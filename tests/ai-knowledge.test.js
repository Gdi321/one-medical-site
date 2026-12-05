import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCatalogCountQuestion,
  isRegistrationQuestion,
  isCategoryBrowseQuestion,
  resolveRequestedCategory,
  extractAdminProductLookupTerm,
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
          assert.equal(predicate(prefix + phrase + suffix), true, 'intent should be recognized: ' + prefix + phrase + suffix);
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
  assert.equal(extractAdminProductLookupTerm('اعرض بيانات المنتج كود ABC-123'), 'abc 123');
  assert.equal(extractAdminProductLookupTerm('ممكن اعرف مخزون شامبو اطفال'), 'شامبو اطفال');
  assert.equal(extractAdminProductLookupTerm('اعرض تقرير المخزون والطلبات'), 'المخزون والطلبات');
});

test('admin product lookup returns empty for generic product questions', () => {
  assert.equal(extractAdminProductLookupTerm('اي المنتجات المتاحة'), '');
  assert.equal(extractAdminProductLookupTerm('عدد المنتجات كام'), '');
  assert.equal(extractAdminProductLookupTerm(''), '');
});
