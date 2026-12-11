import { captureSafeLog } from './lib/posthog.js';
import './style.css';
import './ui-motion.css';
import './customer-chat.css';
import { createCustomerChat } from './customer-chat.js';
import { supabase, isConfigured } from './lib/supabase.js';
import {
  loadSettings,
  loadCategories,
  searchProducts,
  searchAllProducts,
  createOrder,
  signIn,
  signUp,
  signInWithOAuth,
  completeCustomerProfile,
  submitStaffAccessRequest,
  listStaffAccessRequests,
  reviewStaffAccessRequest,
  sendPasswordReset,
  signOut,
  getProfile,
  imageUrl,
  companyLogoUrl,
  uploadProductImage,
  uploadCompanyLogo,
  uploadProfileAvatar,
  deleteStoredImage,
  listAdminProducts,
  saveProduct,
  listOrders,
  changeOrderStatus,
  listInventoryMovements,
  adjustProductStock,
  saveSettings,
  listProfiles,
  setStaffPermissions,
  setBusinessVerification,
  replaceOrderItems,
  updateOrderDetails,
  listCustomerOrders,
  listRecentActivity,
  listFavoriteProducts,
  listAdminCategories,
  saveCategory,
  setCategoryActive,
  deleteProduct,
  importProductsBatch,
  applyBulkDiscount,
} from './lib/api.js';
import { isActiveDiscount, pharmacyDeliveryFee } from './lib/business-rules.js';
import { canAccessAdminRoute } from './lib/route-access.js';
import {
  createRealtimeRecoveryState,
  shouldResyncAfterRealtimeStatus,
} from './lib/realtime-recovery.js';
import {
  mountProductReviews,
  listAdminProductReviews,
  setProductReviewPublished,
} from './lib/product-reviews.js';
import { buildPdfKnowledgeRecords } from './lib/assistant-pdf-knowledge.js';
import {
  prepareAssistantAttachments,
  buildAssistantMessageContent,
  limitAssistantHistoryImages,
} from './lib/assistant-attachments.js';
import { esc } from './lib/html.js';
import { applySearchMetadata } from './lib/seo.js';

const BROWSER_NOTIFICATION_PREF = 'one-medical-browser-notifications';
const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() || '';
let turnstileWidgetId = null;
let turnstileScriptPromise = null;

const app = document.querySelector('#app');
const toastEl = document.querySelector('#toast');
const currency = new Intl.NumberFormat('ar-EG', {
  style: 'currency',
  currency: 'EGP',
  maximumFractionDigits: 2,
});
const fmt = (n) => currency.format(Number(n || 0));
const placeholder =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420"><rect width="600" height="420" fill="#eff6fa"/><circle cx="300" cy="185" r="70" fill="#dcecf2"/><path d="M280 150h40v70h-40zM265 165h70v40h-70z" fill="#06b6d4"/><text x="300" y="315" text-anchor="middle" font-family="Arial" font-size="22" fill="#688394">صورة المنتج</text></svg>',
  );

applySearchMetadata();

let session = null;
let authRevision = 0;
let preserveAuthDialogOnSignOut = false;
let settings = {
  company_name: 'One Medical',
  doctor_name: 'دكتور هشام الشطوري',
  tagline: 'كل احتياجات صيدليتك',
  hero_highlight: 'في مكان واحد',
  hero_eyebrow: 'عناية وجمال واحتياجات صيدلية',
  hero_products_button: 'تصفح المنتجات',
  hero_account_button: 'اطلب مباشرة برقم الهاتف',
  hero_proof_title: 'تشكيلة متنوعة',
  hero_proof_text: 'بشرة، تجميل، ومستلزمات طبية',
  hero_review_title: 'طلب واضح',
  hero_review_text: 'الفريق يراجع التفاصيل معك',
  hero_intro:
    'من العناية بالبشرة والشعر، إلى مستحضرات التجميل والمستلزمات الطبية. تصفّح المنتجات وأرسل طلبك لفريق One Medical لمراجعته وتأكيد التوافر.',
  trust_1_title: 'عناية بالبشرة والشعر',
  trust_1_text: 'منتجات يضيفها فريق الشركة',
  trust_2_title: 'تجميل وعطور',
  trust_2_text: 'أقسام متنوعة حسب الكتالوج',
  trust_3_title: 'مستلزمات الصيدليات',
  trust_3_text: 'منتجات ومستلزمات لاحتياجات الصيدليات',
  trust_4_title: 'طلب منظم',
  trust_4_text: 'مراجعة وتأكيد قبل الاعتماد',
  catalog_eyebrow: 'اختار اللي محتاجه',
  catalog_heading: 'تصفّح',
  catalog_highlight: 'الكتالوج',
  catalog_intro: 'ابحث بالاسم أو التصنيف أو الشركة المصنعة أو كود المنتج.',
  catalog_search_placeholder: 'ابحث عن منتج، تصنيف، شركة مصنعة أو كود...',
  about_heading: 'عناية، تجميل، ومستلزمات صيدلية',
  about_eyebrow: 'عن One Medical',
  about_button: 'تواصل مع فريقنا',
  contact_eyebrow: 'تواصل معنا',
  contact_heading: 'محتاج تعرف',
  contact_highlight: 'تفاصيل أكتر؟',
  about_text:
    'One Medical متجر إلكتروني لعرض منتجات ومستلزمات الصيدليات والعناية والتجميل، بإدارة دكتور هشام الشطوري، مع تفاصيل واضحة ومتابعة مباشرة لكل طلب.',
  contact_text:
    'اسأل عن منتج أو تابع طلبك؛ فريق One Medical يساعدك من خلال بيانات التواصل الرسمية.',
  announcement: 'One Medical — متجر منتجات ومستلزمات الصيدليات والعناية والتجميل',
};
let categories = [];
let products = [];
let activeOffers = [];
let cart = readCart();
let cartPreviewProducts = [];
let searchTimer = 0;
let authMode = 'login';
let assistantSubmitInstalled = false;
const assistantMessages = { admin: [], customer: [] };
const assistantAttachments = { admin: [], customer: [] };
let adminTab = 'orders';
let profile = null;
let activeAdminProducts = [];
let activeOrders = [];
let activeOrderSort = 'newest';
let activeOrdersMonth = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
}).format(new Date());
let customerOrdersChannel = null;
let favoriteProductIds = readFavoriteProductIds();
let activeSearchQuery = '';
let activeSearchOptions = {};
let showingFavorites = false;
let importCatalogRows = [];
let activeImportPage = 1;
let importPdfPageTexts = [];
let importPdfWarnings = [];
let importPdfStatus = 'الملف يُقرأ داخل المتصفح ولا يُرسل إلى الخادم.';
let importPdfProgress = 0;
let siteClickInstalled = false;
let adminClickInstalled = false;
let publicDataRefreshTimer = null;
let publicDataChannel = null;
const publicRealtimeRecovery = createRealtimeRecoveryState();
let pendingPublicDataTables = new Set();
let adminDataChannel = null;
const adminRealtimeRecovery = createRealtimeRecoveryState();
let adminDataRefreshTimer = null;
let pendingAdminDataTables = new Set();
let adminRefreshWaitingForFocus = false;

function readCart() {
  try {
    return JSON.parse(localStorage.getItem('medical-cart') || '{}');
  } catch {
    return {};
  }
}
function persistCart() {
  localStorage.setItem('medical-cart', JSON.stringify(cart));
  updateCartCount();
}
function readFavoriteProductIds() {
  try {
    const value = JSON.parse(localStorage.getItem('one-medical-favorites') || '[]');
    return new Set(Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}
function persistFavoriteProductIds() {
  localStorage.setItem('one-medical-favorites', JSON.stringify([...favoriteProductIds]));
}
function browserNotificationsEnabled() {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted' &&
    localStorage.getItem(BROWSER_NOTIFICATION_PREF) === 'true'
  );
}
function notificationToggleMarkup() {
  if (!('Notification' in window))
    return '<p class="fine-print">إشعارات المتصفح غير مدعومة على هذا الجهاز.</p>';
  const enabled = browserNotificationsEnabled();
  return `<div class="notification-preference"><button type="button" class="button button-soft full-button" data-action="notifications-toggle" aria-pressed="${enabled}">${enabled ? 'إيقاف إشعارات الطلبات' : 'تفعيل إشعارات الطلبات'}</button><small class="fine-print">تظهر التنبيهات عند وصول تحديث جديد أثناء فتح الموقع في المتصفح.</small></div>`;
}
function mountNotificationToggle() {
  const account = document.querySelector('#auth-form .signed-in');
  if (account && !account.querySelector('[data-action="notifications-toggle"]')) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = notificationToggleMarkup();
    if (wrapper.firstElementChild) account.append(wrapper.firstElementChild);
  }
}
function sendBrowserNotification(title, body, tag) {
  if (!browserNotificationsEnabled() || document.visibilityState !== 'hidden') return;
  try {
    const notification = new Notification(title, {
      body,
      tag,
      icon: '/images/one-medical-logo.jpg',
      lang: 'ar',
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    /* Optional browser notification; in-page toasts remain available. */
  }
}
async function toggleBrowserNotifications(button) {
  if (!('Notification' in window)) {
    showToast('إشعارات المتصفح غير مدعومة على هذا الجهاز.', 'error');
    return;
  }
  if (browserNotificationsEnabled()) {
    localStorage.setItem(BROWSER_NOTIFICATION_PREF, 'false');
    showToast('تم إيقاف إشعارات المتصفح.');
  } else {
    if (Notification.permission === 'denied') {
      showToast(
        'إشعارات الموقع محظورة من إعدادات المتصفح. اسمح بها أولًا ثم حاول مرة أخرى.',
        'error',
      );
      return;
    }
    const permission =
      Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') {
      localStorage.setItem(BROWSER_NOTIFICATION_PREF, 'false');
      showToast('لم يتم منح إذن الإشعارات.', 'error');
      return;
    }
    localStorage.setItem(BROWSER_NOTIFICATION_PREF, 'true');
    showToast('تم تفعيل إشعارات الطلبات أثناء فتح الموقع.');
  }
  if (button) {
    const enabled = browserNotificationsEnabled();
    button.textContent = enabled ? 'إيقاف إشعارات الطلبات' : 'تفعيل إشعارات الطلبات';
    button.setAttribute('aria-pressed', String(enabled));
  }
}
function showToast(message, tone = 'ok') {
  toastEl.textContent = message;
  toastEl.dataset.tone = tone;
  toastEl.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toastEl.classList.remove('show'), 3600);
}
function normalizedWhatsAppNumber(value) {
  let number = String(value || '').replace(/\D/g, '');
  if (number.startsWith('00')) number = number.slice(2);
  if (number.startsWith('010') && number.length === 13 && number.endsWith('20'))
    number = number.slice(0, -2);
  if (!number.startsWith('20') && /^0?1[0125]\d{8}$/.test(number))
    number = `20${number.replace(/^0/, '')}`;
  return number;
}
function whatsappUrl(message = '') {
  const number = normalizedWhatsAppNumber(settings.whatsapp_number);
  if (!number) return '';
  return `https://wa.me/${number}?text=${encodeURIComponent([settings.whatsapp_welcome || '', message].filter(Boolean).join('\n'))}`;
}
function phoneCallUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const hasInternationalPrefix = raw.startsWith('+');
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && /^0[1-9]\d{8,}$/.test(digits)) digits = `20${digits.slice(1)}`;
  return digits
    ? `tel:${hasInternationalPrefix || digits.startsWith('20') ? '+' : ''}${digits}`
    : '';
}
function companyMapUrl() {
  if (
    settings.location_latitude == null ||
    settings.location_latitude === '' ||
    settings.location_longitude == null ||
    settings.location_longitude === ''
  )
    return '';
  const lat = Number(settings.location_latitude);
  const lon = Number(settings.location_longitude);
  return Number.isFinite(lat) &&
    lat >= -90 &&
    lat <= 90 &&
    Number.isFinite(lon) &&
    lon >= -180 &&
    lon <= 180
    ? `https://www.google.com/maps?q=${lat},${lon}`
    : '';
}
function siteSectionStyle(key) {
  const allDesign = settings.site_design || {};
  const brandColor = /^#[0-9a-f]{6}$/i.test(String(allDesign.brand_title_color || ''))
    ? allDesign.brand_title_color
    : '';
  if (brandColor) document.documentElement.style.setProperty('--brand-title-color', brandColor);
  else document.documentElement.style.removeProperty('--brand-title-color');
  const design = allDesign[key];
  const hidden = design?.visible === false ? 'display:none!important;' : '';
  const hasStyle =
    design &&
    ['background', 'text', 'font_scale', 'align'].some((field) => design[field] !== undefined);
  if (!hasStyle) return hidden;
  const hex = (value) => (/^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '');
  const size = Math.min(125, Math.max(85, Number(design.font_scale) || 100));
  const align = ['right', 'center', 'left'].includes(design.align) ? design.align : 'right';
  return `${hidden}--section-bg:${hex(design.background) || 'transparent'};--section-text:${hex(design.text) || 'inherit'};--section-scale:${size}%;--section-align:${align}`;
}
function activeDiscount(p) {
  return isActiveDiscount(p);
}
function productPrice(p) {
  return activeDiscount(p) ? Number(p.discount_price) : Number(p.price);
}
function productImage(p) {
  return p.image_path ? imageUrl(p.image_path) : placeholder;
}
function brandLogoMarkup(extraClass = '') {
  return `<img class="brand-logo ${extraClass}" src="${esc(companyLogoUrl(settings.logo_path))}" alt="شعار ${esc(settings.company_name || 'One Medical')}" onerror="this.onerror=null;this.src='/images/one-medical-logo.jpg'">`;
}
function updateCartCount() {
  const count = Object.values(cart).reduce((sum, n) => sum + Number(n || 0), 0);
  document.querySelectorAll('[data-cart-count]').forEach((el) => {
    el.textContent = count;
    el.hidden = !count;
  });
}
function productCard(p) {
  const discounted = activeDiscount(p);
  const percent = discounted
    ? Math.round((1 - Number(p.discount_price) / Number(p.price)) * 100)
    : 0;
  const wa = whatsappUrl(`استفسار عن المنتج: ${p.name_ar}${p.code ? ` — الكود ${p.code}` : ''}`);
  return `<article class="product-card">
    <div class="product-media">
      ${discounted ? `<span class="discount-tag">خصم ${percent}%</span>` : ''}
      <a class="image-button" href="/product/${encodeURIComponent(p.id)}" aria-label="عرض ${esc(p.name_ar)}"><img src="${esc(productImage(p))}" alt="${esc(p.name_ar)}" loading="lazy" onerror="this.src='${placeholder}'"></a>
      <span class="stock-pill ${Number(p.stock) > 0 ? 'in-stock' : 'out-stock'}">${Number(p.stock) > 0 ? 'متوفر' : 'التوافر يتأكد عند الطلب'}</span>
    </div>
    <div class="product-info"><p class="product-meta">${esc(p.category_name || 'منتجات متنوعة')}${p.manufacturer ? ` · ${esc(p.manufacturer)}` : ''}</p>
      <h3><a href="/product/${encodeURIComponent(p.id)}">${esc(p.name_ar)}</a></h3>${p.code ? `<p class="product-code">كود المنتج: ${esc(p.code)}</p>` : ''}
      <div class="price-row"><span>السعر</span><strong>${fmt(productPrice(p))}</strong>${discounted ? `<del>${fmt(p.price)}</del>` : ''}</div>
      <div class="card-actions"><button class="button button-primary add-cart" data-action="add-cart" data-id="${esc(p.id)}">أضف للطلب <span aria-hidden="true">＋</span></button><button class="icon-button" type="button" data-action="favorite-toggle" data-id="${esc(p.id)}" aria-label="${favoriteProductIds.has(p.id) ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}" aria-pressed="${favoriteProductIds.has(p.id)}">${favoriteProductIds.has(p.id) ? '♥' : '♡'}</button>
      ${wa ? `<a class="icon-button" href="${esc(wa)}" target="_blank" rel="noopener noreferrer" aria-label="استفسر عن ${esc(p.name_ar)} عبر واتساب">${icons.whatsapp}</a>` : ''}</div>
    </div>
  </article>`;
}
function adminProductRow(p) {
  return `<tr><td><div class="table-product"><img src="${esc(productImage(p))}" alt=""><span><b>${esc(p.name_ar)}</b><small>${esc(p.code || p.manufacturer || '')}</small></span></div></td><td>${esc(p.category_name || '—')}</td><td>${fmt(p.price)}</td><td>${Number(p.stock)}</td><td>${Number(p.sort_order || 0)}</td><td>${p.is_active ? 'ظاهر' : 'مخفي'}</td><td><button class="table-action" data-action="product-toggle" data-id="${esc(p.id)}" data-active="${p.is_active ? 'true' : 'false'}">${p.is_active ? 'إخفاء' : 'إظهار'}</button><button class="table-action" data-action="product-edit" data-id="${esc(p.id)}">تعديل</button><button class="table-action delete-action" data-action="product-delete" data-id="${esc(p.id)}">حذف</button></td></tr>`;
}
const icons = {
  search:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l1 13H4L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/></svg>',
  whatsapp:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.7a8.4 8.4 0 0 1-12.4 7.4L3 20l1.1-4.8a8.4 8.4 0 1 1 16.4-3.5Z"/><path d="M8.2 7.8c.3-.6.6-.6.9-.6h.5c.2 0 .4.1.5.5l.7 1.6c.1.3.1.5-.1.7l-.5.6c-.2.2-.2.4 0 .7.4.7 1.1 1.3 1.8 1.7.3.2.5.2.7 0l.7-.8c.2-.2.4-.3.7-.2l1.6.8c.3.1.5.3.5.5 0 .3-.1 1.1-.7 1.6-.5.5-1.1.8-2 .7-.9-.1-2.2-.6-3.7-1.9-1.3-1.1-2.2-2.5-2.5-3.4-.3-.9 0-1.7.4-2.1Z"/></svg>',
  assortment:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/></svg>',
  review:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.3 4.2L19 7"/><path d="M21 12a9 9 0 1 1-5.2-8.2"/></svg>',
  skincare:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 27V13"/><path d="M16 19c-7 0-11-4.4-11-10 6.8 0 11 3.7 11 10Z"/><path d="M16 15c0-6 4-10 11-10 0 5.8-4 10-11 10Z"/><path d="M10 27h12"/></svg>',
  beauty:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="m16 3 2.8 8.2L27 14l-8.2 2.8L16 25l-2.8-8.2L5 14l8.2-2.8L16 3Z"/><path d="m25 22 1.2 3.3L29.5 26.5l-3.3 1.2L25 31l-1.2-3.3-3.3-1.2 3.3-1.2L25 22Z"/></svg>',
  medical:
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M12 4h8v8h8v8h-8v8h-8v-8H4v-8h8V4Z"/></svg>',
  trustSkin:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-8-4.6-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.4-8 11-8 11Z"/><path d="M12 17c0-3.5 2-5.7 5-6"/></svg>',
  trustBeauty:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 2.4 7.1L22 12l-7.6 2.9L12 22l-2.4-7.1L2 12l7.6-2.9L12 2Z"/></svg>',
  trustMedical:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3Z"/></svg>',
  trustOrder:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h11v16H5V5h3Z"/><path d="M9 3h6v4H9zM8.5 13l2.2 2.2 4.8-5"/></svg>',
};

const customerChat = createCustomerChat({
  esc,
  fmt,
  productImage,
  placeholder,
  whatsappUrl,
  supabase,
  isConfigured,
  icons,
});

function siteShell() {
  const name = settings.company_name || 'One Medical';
  const tagline = settings.tagline || 'كل احتياجات صيدليتك';
  const heroHighlight = settings.hero_highlight || 'في مكان واحد';
  const heroIntro =
    settings.hero_intro ||
    'من العناية بالبشرة والشعر، إلى مستحضرات التجميل والمستلزمات الطبية. تصفّح المنتجات وأرسل طلبك لفريق One Medical لمراجعته وتأكيد التوافر.';
  const trustDefaults = [
    ['عناية بالبشرة والشعر', 'منتجات يضيفها فريق الشركة'],
    ['تجميل وعطور', 'أقسام متنوعة حسب الكتالوج'],
    ['مستلزمات الصيدليات', 'منتجات ومستلزمات لاحتياجات الصيدليات'],
    ['طلب منظم', 'مراجعة وتأكيد قبل الاعتماد'],
  ];
  const trustIconKeys = ['trustSkin', 'trustBeauty', 'trustMedical', 'trustOrder'];
  const trustItems = trustDefaults
    .map(
      ([title, description], index) =>
        `<div><span class="trust-icon">${icons[trustIconKeys[index]]}</span><span class="trust-copy"><b>${esc(settings[`trust_${index + 1}_title`] || title)}</b><small>${esc(settings[`trust_${index + 1}_text`] || description)}</small></span></div>`,
    )
    .join('');
  const featureCategories = categories.slice(0, 3).length
    ? categories.slice(0, 3)
    : [
        { name_ar: 'العناية بالبشرة' },
        { name_ar: 'التجميل والعطور' },
        { name_ar: 'المستلزمات الطبية' },
      ];
  const categoryIconKeys = ['skincare', 'beauty', 'medical'];
  const featureTiles = featureCategories
    .map(
      (category, index) =>
        `<a href="${category.id ? `/category/${encodeURIComponent(category.id)}` : '#catalog'}" class="hero-category category-tone-${index + 1}"><span class="category-index">0${index + 1}</span><span class="category-art-icon">${icons[categoryIconKeys[index]]}</span><b>${esc(category.name_ar)}</b><small>${['اختيارات للبشرة والشعر', 'منتجات الجمال والعناية', 'احتياجات صيدلية يومية'][index]}</small></a>`,
    )
    .join('');
  app.innerHTML = `<div class="announcement"><span class="announcement-dot"></span> ${esc(settings.announcement || 'عناية بالبشرة والتجميل والمستلزمات الطبية من One Medical')}</div>
    <header class="site-header"><a class="brand" href="#home" aria-label="الصفحة الرئيسية">${brandLogoMarkup()}<span><b data-company-name>${esc(name)}</b><small>${esc(settings.doctor_name || 'دكتور هشام الشطوري')}</small></span></a>
      <nav class="main-nav" aria-label="التنقل الرئيسي"><a href="#home">الرئيسية</a><a href="#catalog">المنتجات</a><a href="#offers">العروض</a><a href="#about">عن الشركة</a><a href="#contact">تواصل معنا</a></nav>
      <div class="header-actions">${whatsappUrl() ? `<a class="button button-ghost header-whatsapp" href="${esc(whatsappUrl('مرحبًا، أود الاستفسار عن منتجاتكم.'))}" target="_blank" rel="noopener noreferrer">${icons.whatsapp}<span>دردشة واتساب</span></a>` : ''}<button class="button button-ghost header-login-shortcut" data-action="auth-open">تسجيل الدخول</button><button class="button button-ghost admin-login-shortcut" data-action="admin-open">دخول الإدارة</button><button class="cart-button" data-action="cart-open" aria-label="سلة الطلبات">${icons.bag}<span>طلباتي</span><i data-cart-count hidden>0</i></button><button class="menu-toggle" data-action="menu-toggle" aria-label="القائمة">☰</button></div>
    </header>
    <main id="home">
      <section class="hero ${settings.hero_text_side === 'left' ? 'hero-text-left' : ''}" data-site-section="hero" style="${siteSectionStyle('hero')}"><div class="hero-copy"><span class="eyebrow"><span class="eyebrow-line"></span> ${esc(settings.hero_eyebrow || 'عناية وجمال واحتياجات صيدلية')}</span><h1>${esc(tagline)}<br><em>${esc(heroHighlight)}</em></h1><p>${esc(heroIntro)}</p>
        <div class="hero-actions"><a href="#catalog" class="button button-primary">${esc(settings.hero_products_button || 'تصفح المنتجات')} <span aria-hidden="true">←</span></a><a href="#catalog" class="button button-ghost">${esc(settings.hero_account_button === 'أنشئ حسابًا للطلب' ? 'اطلب من غير بريد إلكتروني' : settings.hero_account_button || 'اطلب من غير بريد إلكتروني')}</a></div>
        <div class="hero-proof"><div class="proof-card"><span class="proof-icon">${icons.assortment}</span><span class="proof-copy"><b>${esc(settings.hero_proof_title || 'تشكيلة متنوعة')}</b><small>${esc(settings.hero_proof_text || 'بشرة، تجميل، ومستلزمات طبية')}</small></span></div><div class="proof-card"><span class="proof-icon teal">${icons.review}</span><span class="proof-copy"><b>${esc(settings.hero_review_title || 'طلب واضح')}</b><small>${esc(settings.hero_review_text || 'الفريق يراجع التفاصيل معك')}</small></span></div></div>
      </div><div class="hero-art"><div class="hero-art-head"><span>ONE MEDICAL</span><small>اختيارات من أقسام مختلفة</small></div><div class="hero-category-grid">${featureTiles}</div><div class="hero-art-foot"><span>كتالوج يتجدد حسب المنتجات المتاحة</span><a href="#catalog">اكتشف المنتجات ←</a></div></div>
      </section>
      <section class="trust-strip" data-site-section="trust" aria-label="مميزات الخدمة" style="${siteSectionStyle('trust')}">${trustItems}</section>
      <section class="offers-section" id="offers" aria-labelledby="offers-title" hidden><div class="section-heading"><div><span class="eyebrow"><span class="eyebrow-line"></span> اختيارات لفترة محدودة</span><h2 id="offers-title">العروض <em>والخصومات</em></h2><p>الأسعار المخفّضة وفترة كل عرض يحددها فريق الشركة.</p></div><a class="text-link" href="#catalog" data-action="show-offers">كل العروض <span>←</span></a></div><div id="offers-grid" class="product-grid"></div></section>
      <section class="catalog-section" data-site-section="catalog" id="catalog" style="${siteSectionStyle('catalog')}"><div class="section-heading"><div><span class="eyebrow"><span class="eyebrow-line"></span> ${esc(settings.catalog_eyebrow || 'اختار اللي محتاجه')}</span><h2>${esc(settings.catalog_heading || 'تصفّح')} <em>${esc(settings.catalog_highlight || 'الكتالوج')}</em></h2><p>${esc(settings.catalog_intro || 'ابحث بالاسم أو التصنيف أو الشركة المصنعة أو كود المنتج.')}</p></div><a class="text-link" href="#catalog" data-action="reset-filters">عرض الكل <span>←</span></a></div>
        <div class="catalog-tools"><label class="search-box">${icons.search}<input id="search" type="search" placeholder="${esc(settings.catalog_search_placeholder || 'ابحث عن منتج، تصنيف، شركة مصنعة أو كود...')}" autocomplete="off" aria-label="ابحث عن المنتجات"><kbd>⌕</kbd><div id="suggestions" class="suggestions" hidden></div></label><button class="filter-mobile" data-action="filters-toggle">الفلاتر <span>☷</span></button>
          <div class="filters" id="filters"><label>التصنيف<select id="category-filter"><option value="">كل التصنيفات</option></select></label><label>السعر حتى <span class="range-value" id="price-value">بدون حد</span><input id="price-filter" type="range" min="0" max="50000" step="100" value="50000"></label><label class="check-filter"><input id="stock-filter" type="checkbox"><span>المتاح فقط</span></label><label class="check-filter"><input id="discount-filter" type="checkbox"><span>العروض</span></label></div></div>
        <div class="category-pills" id="category-pills"><button class="category-pill selected" data-category="">الكل</button></div>
        <div id="product-grid" class="product-grid"><div class="loading-state"><span class="loader"></span><p>نحمّل المنتجات من الكتالوج...</p></div></div>
        <div class="catalog-footnote" id="catalog-footnote"></div>
      </section>
      <section class="service-band" data-site-section="about" id="about" style="${siteSectionStyle('about')}"><div class="service-symbol">${brandLogoMarkup()}</div><div><span class="eyebrow">${esc(settings.about_eyebrow || 'عن One Medical')}</span><h2>${esc(settings.about_heading || 'عناية، تجميل، ومستلزمات صيدلية')}</h2><p>${esc(settings.about_text || 'One Medical متجر إلكتروني لعرض منتجات ومستلزمات الصيدليات والعناية والتجميل، بإدارة دكتور هشام الشطوري، مع تفاصيل واضحة ومتابعة مباشرة لكل طلب.')}</p></div><a class="button button-light" href="#contact">${esc(settings.about_button || 'تواصل مع فريقنا')} <span>←</span></a></section>
      <section class="contact-section" data-site-section="contact" id="contact" style="${siteSectionStyle('contact')}"><div><span class="eyebrow"><span class="eyebrow-line"></span> ${esc(settings.contact_eyebrow || 'تواصل معنا')}</span><h2>${esc(settings.contact_heading || 'محتاج تعرف')} <em>${esc(settings.contact_highlight || 'تفاصيل أكتر؟')}</em></h2><p>${esc(settings.contact_text || 'اسأل عن منتج أو تابع طلبك؛ فريق One Medical يساعدك من خلال بيانات التواصل الرسمية.')}</p></div><div class="contact-cards"><div class="contact-card"><span class="contact-icon">☎</span><small>الهاتف</small>${phoneCallUrl(settings.phone) ? `<a class="contact-phone-link" href="${esc(phoneCallUrl(settings.phone))}" dir="ltr" aria-label="اتصل على ${esc(settings.phone)}">${esc(settings.phone)}</a><button class="contact-copy-button" type="button" data-action="copy-phone" data-phone="${esc(settings.phone)}">نسخ الرقم</button>` : `<b>${esc(settings.phone || 'يُضاف من لوحة الإدارة')}</b>`}</div><div class="contact-card"><span class="contact-icon teal">${icons.whatsapp}</span><small>واتساب</small>${whatsappUrl() ? `<a href="${esc(whatsappUrl('مرحبًا، أود التواصل معكم.'))}" target="_blank" rel="noopener noreferrer">ابدأ محادثة ↗</a>` : '<b>لا يوجد رقم مسجل</b>'}</div><div class="contact-card"><span class="contact-icon">⌖</span><small>العنوان</small>${companyMapUrl() ? `<a href="${companyMapUrl()}" target="_blank" rel="noopener noreferrer">${esc(settings.address || 'عرض الموقع على الخريطة')}</a>` : `<b>${esc(settings.address || 'يُضاف من لوحة الإدارة')}</b>`}</div></div>${companyMapUrl() ? `<iframe class="company-map" title="موقع ${esc(settings.company_name || 'الشركة')}" src="https://maps.google.com/maps?q=${Number(settings.location_latitude)},${Number(settings.location_longitude)}&z=15&output=embed" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>` : ''}</section>
    </main><footer class="site-footer"><a class="brand" href="#home">${brandLogoMarkup()}<span><b>${esc(settings.company_name || 'One Medical')}</b><small>${esc(settings.doctor_name || 'دكتور هشام الشطوري')}</small></span></a><p>© ${new Date().getFullYear()} ${esc(settings.company_name || 'One Medical')}. جميع الحقوق محفوظة.</p><button class="text-link" data-action="admin-open">دخول الإدارة <span>←</span></button></footer>
    ${customerChat.markup()}
        <div class="drawer-backdrop" data-action="cart-close"></div><aside class="cart-drawer" aria-label="طلب المنتجات" aria-hidden="true"><div class="drawer-head"><div><span class="eyebrow">طلب المنتجات</span><h2>قائمة طلبك</h2></div><button class="close-button" data-action="cart-close" aria-label="إغلاق">×</button></div><div id="cart-lines" class="cart-lines"></div><div id="checkout-area" class="checkout-area"></div></aside>
        <dialog id="auth-dialog" class="auth-dialog"><button class="close-button dialog-close" data-action="auth-close" aria-label="إغلاق">×</button><div class="auth-brand">${brandLogoMarkup()}<div><b>${esc(settings.company_name || 'حساب One Medical')}</b><small>حسابات العملاء وفريق العمل</small></div></div><div class="auth-tabs"><button type="button" class="active" data-action="auth-mode" data-mode="login">تسجيل الدخول</button><button type="button" data-action="auth-mode" data-mode="signup">إنشاء حساب للطلب</button></div><form id="auth-form"><div class="field signup-field" hidden><label for="auth-full-name">الاسم بالكامل</label><input id="auth-full-name" name="full_name" maxlength="120" autocomplete="name"></div><div class="field signup-field" hidden><label for="auth-organization">اسم المنشأة (اختياري)</label><input id="auth-organization" name="organization_name" maxlength="120"></div><div class="field signup-field" hidden><label for="auth-organization-type">نوع المنشأة *</label><select id="auth-organization-type" name="organization_type"><option value="">اختر نوع المنشأة</option><option value="pharmacy">صيدلية</option><option value="distributor">موزع</option></select></div><div class="field signup-field" hidden><label for="auth-phone">رقم الهاتف (11 رقمًا)</label><input id="auth-phone" name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" minlength="11" maxlength="11" pattern="[0-9]{11}" placeholder="01xxxxxxxxx"></div><div class="field signup-field" hidden><label for="auth-email">البريد الإلكتروني *</label><input id="auth-email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required placeholder="name@example.com"></div><div class="field login-field"><label for="auth-identifier">رقم الهاتف أو البريد الإلكتروني</label><input id="auth-identifier" name="identifier" type="text" inputmode="text" autocomplete="username" required maxlength="254" placeholder="01xxxxxxxxx أو name@example.com"></div><div class="field"><label for="auth-password">كلمة المرور</label><input id="auth-password" name="password" type="password" autocomplete="current-password" required minlength="8"></div><button class="button button-primary full-button" type="submit" id="auth-submit">تسجيل الدخول</button></form><div class="social-auth-actions"><button class="button button-soft social-auth-button" type="button" data-action="oauth-signin" data-provider="google">المتابعة باستخدام Google</button><button class="button button-soft social-auth-button" type="button" data-action="oauth-signin" data-provider="facebook">المتابعة باستخدام Facebook</button></div><button class="text-link reset-link" data-action="reset-password">نسيت كلمة المرور؟</button><p class="fine-print">يمكنك إرسال الطلب كزائر، أو إنشاء حساب لمتابعة طلباتك. صلاحيات فريق العمل لا تُمنح إلا بموافقة المالك.</p></dialog>
    <dialog id="quick-dialog" class="quick-dialog"><button class="close-button dialog-close" data-action="quick-close" aria-label="إغلاق">×</button><div id="quick-content"></div></dialog>`;
  const sectionKeys = ['hero', 'trust', 'catalog', 'about', 'contact'];
  const requestedOrder = Array.isArray(settings.section_order)
    ? settings.section_order
    : sectionKeys;
  const sectionOrder = [
    ...new Set(requestedOrder.filter((key) => sectionKeys.includes(key))),
    ...sectionKeys.filter((key) => !requestedOrder.includes(key)),
  ];
  const home = document.querySelector('#home');
  for (const key of sectionOrder) {
    const section = home?.querySelector(`[data-site-section="${key}"]`);
    if (section) home.appendChild(section);
  }
  updateCartCount();
  setupSiteEvents();
  customerChat.init();
}

function installFloatingWhatsAppDrag() {
  const button = document.querySelector('.floating-whatsapp');
  if (!button || button.dataset.dragReady === 'true') return;
  button.dataset.dragReady = 'true';
  try {
    const saved = JSON.parse(localStorage.getItem('one-medical-whatsapp-position') || 'null');
    if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
      button.style.left = saved.left + 'px';
      button.style.top = saved.top + 'px';
      button.style.right = 'auto';
      button.style.bottom = 'auto';
    }
  } catch {
    /* Ignore invalid saved positions. */
  }
  let pointerId = null,
    startX = 0,
    startY = 0,
    originX = 0,
    originY = 0,
    moved = false;
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const rect = button.getBoundingClientRect();
    pointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    originX = rect.left;
    originY = rect.top;
    moved = false;
    button.setPointerCapture?.(event.pointerId);
  });
  button.addEventListener('pointermove', (event) => {
    if (pointerId !== event.pointerId) return;
    const dx = event.clientX - startX,
      dy = event.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < 7) return;
    moved = true;
    event.preventDefault();
    const maxLeft = Math.max(0, window.innerWidth - button.offsetWidth);
    const maxTop = Math.max(0, window.innerHeight - button.offsetHeight);
    button.style.left = Math.min(maxLeft, Math.max(0, originX + dx)) + 'px';
    button.style.top = Math.min(maxTop, Math.max(0, originY + dy)) + 'px';
    button.style.right = 'auto';
    button.style.bottom = 'auto';
  });
  const finish = (event) => {
    if (pointerId !== event.pointerId) return;
    if (moved) {
      try {
        const rect = button.getBoundingClientRect();
        localStorage.setItem(
          'one-medical-whatsapp-position',
          JSON.stringify({ left: rect.left, top: rect.top }),
        );
      } catch {
        /* Storage may be unavailable. */
      }
      button.dataset.dragged = 'true';
    }
    pointerId = null;
  };
  button.addEventListener('pointerup', finish);
  button.addEventListener('pointercancel', finish);
  button.addEventListener(
    'click',
    (event) => {
      if (button.dataset.dragged === 'true') {
        event.preventDefault();
        event.stopPropagation();
        button.dataset.dragged = 'false';
      }
    },
    true,
  );
}

function setupSiteEvents() {
  if (!siteClickInstalled) {
    app.addEventListener('click', onSiteClick);
    siteClickInstalled = true;
  }
  installAssistantSubmitHandler();
  installFloatingWhatsAppDrag();
  document.querySelector('#category-pills')?.addEventListener('click', (e) => {
    const pill = e.target.closest('[data-category]');
    if (!pill) return;
    document
      .querySelectorAll('.category-pill')
      .forEach((node) => node.classList.toggle('selected', node === pill));
    document.querySelector('#category-filter').value = pill.dataset.category;
    runSearch(document.querySelector('#search').value);
  });
  document.querySelector('#search')?.addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(e.target.value, true), 280);
  });
  document.querySelector('#search')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.querySelector('#suggestions').hidden = true;
      runSearch(e.target.value);
    }
    if (e.key === 'Escape') document.querySelector('#suggestions').hidden = true;
  });
  ['category-filter', 'price-filter', 'stock-filter', 'discount-filter'].forEach((id) =>
    document
      .querySelector(`#${id}`)
      ?.addEventListener('change', () => runSearch(document.querySelector('#search').value)),
  );
  document.querySelector('#price-filter')?.addEventListener('input', (e) => {
    document.querySelector('#price-value').textContent =
      Number(e.target.value) >= 50000 ? 'بدون حد' : fmt(e.target.value);
  });
  document.querySelector('#auth-form')?.addEventListener('submit', submitAuth);
  document.querySelector('#auth-dialog')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.close();
  });
}

async function runSearch(query = '', showSuggestions = false) {
  if (!isConfigured) return;
  const grid = document.querySelector('#product-grid');
  if (grid)
    grid.innerHTML =
      '<div class="loading-state"><span class="loader"></span><p>نبحث في الكتالوج...</p></div>';
  try {
    const opts = {
      categoryId: document.querySelector('#category-filter')?.value || null,
      maxPrice: Number(document.querySelector('#price-filter')?.value || 50000),
      onlyAvailable: Boolean(document.querySelector('#stock-filter')?.checked),
      onlyDiscounted: Boolean(document.querySelector('#discount-filter')?.checked),
      limit: showSuggestions ? 6 : 48,
    };
    const rows = await searchProducts(query, opts);
    if (!showSuggestions) {
      activeSearchQuery = query;
      activeSearchOptions = { ...opts, limit: 48, offset: 0 };
    }
    if (showSuggestions && query.trim().length > 1) {
      const suggestion = document.querySelector('#suggestions');
      suggestion.innerHTML =
        rows
          .slice(0, 5)
          .map(
            (p) =>
              `<button class="suggestion-item" data-action="suggestion" data-id="${esc(p.id)}"><img src="${esc(productImage(p))}" alt=""><span>${esc(p.name_ar)}<small>${esc(p.category_name || '')}</small></span><b>${fmt(productPrice(p))}</b></button>`,
          )
          .join('') || '<div class="suggestion-empty">لا توجد اقتراحات مطابقة</div>';
      suggestion.hidden = false;
      products = rows;
      if (grid && rows.length) grid.innerHTML = rows.map(productCard).join('');
      return;
    }
    products = rows;
    if (!grid) return;
    grid.innerHTML = rows.length
      ? rows.map(productCard).join('')
      : `<div class="empty-state"><span>⌕</span><h3>لا توجد منتجات مطابقة</h3><p>جرّب كلمات أخرى أو خفف الفلاتر.</p><button class="button button-soft" data-action="reset-filters">إعادة ضبط البحث</button></div>`;
    document.querySelector('#catalog-footnote').innerHTML =
      `<button class="button button-soft" data-action="toggle-favorites">${showingFavorites ? 'العودة للكتالوج' : `المفضلة (${favoriteProductIds.size})`}</button> ${rows.length ? `يعرض ${rows.length} منتجًا من قاعدة بيانات الشركة. ${rows.length === 48 ? '<button class="button button-soft" data-action="load-more-products">تحميل المزيد</button><button class="button button-primary" data-action="load-all-products">عرض كل المنتجات</button>' : ''}` : ''}`;
  } catch (error) {
    if (grid)
      grid.innerHTML = `<div class="empty-state error-state"><span>!</span><h3>تعذر تحميل الكتالوج</h3><p>${esc(error.message || 'تحقق من اتصال قاعدة البيانات وإعداداتها.')}</p></div>`;
  }
}

async function toggleFavorites() {
  if (showingFavorites) {
    showingFavorites = false;
    await runSearch(activeSearchQuery);
    return;
  }
  if (!favoriteProductIds.size) return showToast('لم تضف أي منتجات للمفضلة بعد', 'error');
  try {
    const rows = await listFavoriteProducts([...favoriteProductIds]);
    showingFavorites = true;
    products = rows;
    const grid = document.querySelector('#product-grid');
    if (grid)
      grid.innerHTML = rows.length
        ? rows.map(productCard).join('')
        : '<div class="empty-state"><h3>لا توجد منتجات مفضلة متاحة حاليًا</h3></div>';
    document.querySelector('#catalog-footnote').innerHTML =
      `<button class="button button-soft" data-action="toggle-favorites">العودة للكتالوج</button> يعرض ${rows.length} منتجًا محفوظًا.`;
  } catch (error) {
    showToast(error.message || 'تعذر تحميل المفضلة', 'error');
  }
}
async function loadAllProducts(button) {
  if (!activeSearchOptions) return;
  button.disabled = true;
  button.textContent = 'جارٍ تحميل كل المنتجات...';
  try {
    const rows = await searchAllProducts(activeSearchQuery, activeSearchOptions);
    const grid = document.querySelector('#product-grid');
    if (!grid) return;
    products = rows;
    grid.innerHTML = rows.length
      ? rows.map(productCard).join('')
      : '<div class="empty-state"><h3>لا توجد منتجات مطابقة</h3></div>';
    document.querySelector('#catalog-footnote').innerHTML =
      `<button class="button button-soft" data-action="toggle-favorites">${showingFavorites ? 'العودة للكتالوج' : `المفضلة (${favoriteProductIds.size})`}</button> يعرض كل النتائج (${rows.length} منتجًا). <button class="button button-soft" data-action="show-first-products">عرض أول 48 منتجًا</button>`;
  } catch (error) {
    showToast(error.message || 'تعذر تحميل كل المنتجات', 'error');
    button.disabled = false;
    button.textContent = 'عرض كل المنتجات';
  }
}
async function loadMoreProducts(button) {
  if (!activeSearchOptions || products.length < 48) return;
  button.disabled = true;
  button.textContent = 'جارٍ التحميل...';
  try {
    const rows = await searchProducts(activeSearchQuery, {
      ...activeSearchOptions,
      offset: products.length,
    });
    const grid = document.querySelector('#product-grid');
    if (!grid) return;
    products = [...products, ...rows];
    grid.insertAdjacentHTML('beforeend', rows.map(productCard).join(''));
    document.querySelector('#catalog-footnote').innerHTML =
      `<button class="button button-soft" data-action="toggle-favorites">${showingFavorites ? 'العودة للكتالوج' : `المفضلة (${favoriteProductIds.size})`}</button> يعرض ${products.length} منتجًا من قاعدة بيانات الشركة. ${rows.length === 48 ? '<button class="button button-soft" data-action="load-more-products">تحميل المزيد</button>' : ''}`;
  } catch (error) {
    showToast(error.message || 'تعذر تحميل المزيد من المنتجات', 'error');
    button.disabled = false;
    button.textContent = 'تحميل المزيد';
  }
}
async function renderOffers() {
  const section = document.querySelector('#offers');
  const grid = document.querySelector('#offers-grid');
  if (!section || !grid || !isConfigured) return;
  section.hidden = false;
  grid.innerHTML =
    '<div class="loading-state compact"><span class="loader"></span><p>نحمّل العروض والخصومات...</p></div>';
  try {
    activeOffers = await searchProducts('', { onlyDiscounted: true, limit: 8 });
    section.hidden = false;
    grid.innerHTML = activeOffers.length
      ? activeOffers.map(productCard).join('')
      : '<div class="empty-state"><span>٪</span><h3>لا توجد عروض سارية حاليًا</h3><p>تابعنا لمعرفة العروض والخصومات الجديدة.</p></div>';
  } catch (error) {
    captureSafeLog('offers_load_failed');
    console.error('Offers:', error);
    section.hidden = false;
    grid.innerHTML =
      '<div class="empty-state error-state"><span>!</span><h3>تعذر تحميل العروض</h3><p>حدثت مشكلة مؤقتة أثناء تحميل العروض. حاول تحديث الصفحة لاحقًا.</p></div>';
  }
}

function renderCategories() {
  const select = document.querySelector('#category-filter');
  const pills = document.querySelector('#category-pills');
  if (!select || !pills) return;
  select.innerHTML =
    '<option value="">كل التصنيفات</option>' +
    categories.map((c) => `<option value="${esc(c.id)}">${esc(c.name_ar)}</option>`).join('');
  pills.innerHTML = `<button class="category-pill selected" data-category="">الكل</button>${categories
    .slice(0, 8)
    .map(
      (c) =>
        `<button class="category-pill" data-category="${esc(c.id)}">${esc(c.name_ar)}</button>`,
    )
    .join('')}`;
}

async function onSiteClick(e) {
  const button = e.target.closest('[data-action]');
  if (!button) {
    if (e.target === document.querySelector('.drawer-backdrop')) closeCart();
    return;
  }
  const action = button.dataset.action;
  if (await customerChat.handleAction(action, button)) return;
  if (action === 'copy-phone') {
    const phone = String(button.dataset.phone || '').trim();
    if (phone) {
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(phone);
        else {
          const field = document.createElement('textarea');
          field.value = phone;
          field.setAttribute('readonly', '');
          field.style.position = 'fixed';
          field.style.opacity = '0';
          document.body.append(field);
          field.select();
          const copied = document.execCommand('copy');
          field.remove();
          if (!copied) throw new Error('copy_failed');
        }
        showToast('تم نسخ رقم الهاتف');
      } catch {
        showToast('تعذر نسخ الرقم تلقائيًا، اضغط مطولًا على الرقم لنسخه', 'error');
      }
    }
  }
  if (action === 'customer-chat-open') {
    const widget = document.querySelector('#customer-ai-widget');
    if (widget) {
      widget.hidden = false;
      widget.setAttribute('aria-hidden', 'false');
    }
    button.setAttribute('aria-expanded', 'true');
    document.querySelector('#customer-ai-input')?.focus();
  }
  if (action === 'customer-chat-close') {
    const widget = document.querySelector('#customer-ai-widget');
    if (widget) {
      widget.hidden = true;
      widget.setAttribute('aria-hidden', 'true');
    }
    document
      .querySelector('[data-action="customer-chat-open"]')
      ?.setAttribute('aria-expanded', 'false');
  }
  if (action === 'notifications-toggle') await toggleBrowserNotifications(button);
  if (action === 'auth-open') openAuth();
  if (action === 'account-settings-open') await renderAccountSettings();
  if (action === 'account-settings-back') await openAuth();
  if (action === 'account-settings-save') {
    button.disabled = true;
    try {
      const fullName = document.querySelector('#account-full-name')?.value.trim() || '';
      const phone = document.querySelector('#account-phone')?.value.replace(/\D/g, '') || '';
      const organizationName =
        document.querySelector('#account-organization-name')?.value.trim() || '';
      const organizationType = document.querySelector('#account-organization-type')?.value || '';
      if (!fullName || fullName.length > 120)
        throw new Error('اكتب اسمًا صحيحًا لا يتجاوز 120 حرفًا.');
      if (phone && !/^\d{8,30}$/.test(phone)) throw new Error('رقم الهاتف غير صحيح.');
      if (!['', 'pharmacy', 'distributor'].includes(organizationType))
        throw new Error('نوع المنشأة غير صحيح.');
      let avatarPath = profile?.avatar_path || null;
      const file = document.querySelector('#account-avatar')?.files?.[0];
      if (file) {
        if (
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
          file.size > 4 * 1024 * 1024
        )
          throw new Error('اختر صورة JPG أو PNG أو WebP بحجم أقصى 4MB.');
        avatarPath = await uploadProfileAvatar(file);
      }
      let profileUpdateError = null;
      if (profile?.role === 'customer' && !profile.business_verified) {
        if (
          !/^01[0125]\d{8}$/.test(phone) ||
          !['pharmacy', 'distributor'].includes(organizationType)
        )
          throw new Error(
            'الحساب غير المعتمد يحتاج رقم هاتف مصريًا من 11 رقمًا ونوع منشأة صحيحًا.',
          );
        const { error: completionError } = await supabase.rpc('complete_customer_profile', {
          p_full_name: fullName,
          p_phone: phone,
          p_organization_name: organizationName,
          p_organization_type: organizationType,
        });
        profileUpdateError = completionError;
        if (!profileUpdateError) {
          const { error: avatarError } = await supabase
            .from('profiles')
            .update({ avatar_path: avatarPath })
            .eq('id', session.user.id);
          profileUpdateError = avatarError;
        }
      } else {
        const { error } = await supabase
          .from('profiles')
          .update({
            full_name: fullName,
            phone: phone || null,
            organization_name: organizationName || null,
            organization_type: organizationType,
            avatar_path: avatarPath,
          })
          .eq('id', session.user.id);
        profileUpdateError = error;
      }
      if (profileUpdateError) {
        if (file && avatarPath)
          await deleteStoredImage('profile-avatars', avatarPath).catch(() => {});
        throw profileUpdateError;
      }
      const oldAvatar = profile?.avatar_path;
      profile = await getProfile(session.user.id);
      if (file && oldAvatar && oldAvatar !== profile.avatar_path)
        await deleteStoredImage('profile-avatars', oldAvatar).catch(() => {});
      showToast('تم حفظ إعدادات الحساب بنجاح.');
      await openAuth();
    } catch (error) {
      showToast(error.message || 'تعذر حفظ إعدادات الحساب.', 'error');
      button.disabled = false;
    }
  }
  if (action === 'account-password-change') {
    button.disabled = true;
    try {
      const password = document.querySelector('#account-new-password')?.value || '';
      const confirm = document.querySelector('#account-confirm-password')?.value || '';
      if (password.length < 8) throw new Error('كلمة المرور يجب ألا تقل عن 8 أحرف.');
      if (password !== confirm) throw new Error('تأكيد كلمة المرور غير مطابق.');
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      document.querySelector('#account-new-password').value = '';
      document.querySelector('#account-confirm-password').value = '';
      showToast('تم تحديث كلمة المرور.');
    } catch (error) {
      showToast(error.message || 'تعذر تحديث كلمة المرور.', 'error');
    } finally {
      button.disabled = false;
    }
  }
  if (action === 'auth-close') document.querySelector('#auth-dialog').close();
  if (action === 'auth-mode') setAuthMode(button.dataset.mode);
  if (action === 'oauth-signin') {
    button.disabled = true;
    try {
      await signInWithOAuth(button.dataset.provider);
    } catch (error) {
      showToast(error.message || 'تعذر بدء تسجيل الدخول', 'error');
      button.disabled = false;
    }
  }
  if (action === 'customer-onboarding-submit') {
    button.disabled = true;
    try {
      const fullName = document.querySelector('#onboard-full-name')?.value.trim() || '';
      const phone = document.querySelector('#onboard-phone')?.value.replace(/\D/g, '') || '';
      const organizationName = document.querySelector('#onboard-organization')?.value.trim() || '';
      const organizationType = document.querySelector('#onboard-organization-type')?.value || '';
      if (!fullName) throw new Error('اكتب الاسم بالكامل.');
      if (!/^\d{11}$/.test(phone)) throw new Error('رقم الهاتف يجب أن يتكون من 11 رقمًا.');
      if (!['pharmacy', 'distributor'].includes(organizationType))
        throw new Error('حدد نوع المنشأة.');
      await completeCustomerProfile({
        full_name: fullName,
        phone,
        organization_name: organizationName,
        organization_type: organizationType,
      });
      profile = await getProfile(session.user.id);
      await renderCustomerAccount();
      showToast('تم حفظ بياناتك وإرسال الحساب للمراجعة الإدارية.');
    } catch (error) {
      showToast(error.message || 'تعذر حفظ البيانات', 'error');
      button.disabled = false;
    }
  }
  if (action === 'staff-request-open') {
    const form = document.querySelector('#auth-form');
    form.innerHTML =
      '<div class="field"><label for="staff-request-message">رسالة للمالك (اختياري)</label><textarea id="staff-request-message" maxlength="1000" rows="4" placeholder="اكتب خبرتك أو القسم الذي ترغب في العمل به"></textarea></div><button class="button button-primary full-button" data-action="staff-request-submit" type="button">إرسال طلب الانضمام</button><button class="text-link" data-action="account-home">رجوع</button>';
  }
  if (action === 'staff-request-submit') {
    button.disabled = true;
    try {
      await submitStaffAccessRequest(document.querySelector('#staff-request-message')?.value || '');
      showToast('تم إرسال طلبك للمالك للمراجعة');
      await renderCustomerAccount();
    } catch (error) {
      showToast(error.message || 'تعذر إرسال الطلب', 'error');
      button.disabled = false;
    }
  }
  if (action === 'review-staff-request') {
    button.disabled = true;
    try {
      const approved = button.dataset.approved === 'true';
      await reviewStaffAccessRequest(
        button.dataset.id,
        approved,
        approved ? ['orders.manage'] : [],
      );
      showToast(
        approved ? 'تمت الموافقة على الطلب ومنح صلاحية إدارة الطلبات' : 'تم رفض طلب الانضمام',
      );
      await renderTeamPanel();
    } catch (error) {
      showToast(error.message || 'تعذرت مراجعة الطلب', 'error');
      button.disabled = false;
    }
  }
  if (action === 'reset-password') resetPassword();
  if (action === 'cart-open') openCart();
  if (action === 'cart-close') closeCart();
  if (action === 'menu-toggle') document.querySelector('.main-nav').classList.toggle('nav-open');
  if (action === 'filters-toggle')
    document.querySelector('#filters').classList.toggle('filters-open');
  if (action === 'reset-filters') {
    document.querySelector('#search').value = '';
    document.querySelector('#category-filter').value = '';
    document.querySelector('#price-filter').value = '50000';
    document.querySelector('#stock-filter').checked = false;
    document.querySelector('#discount-filter').checked = false;
    document.querySelector('#price-value').textContent = 'بدون حد';
    runSearch('');
  }
  if (action === 'show-offers') {
    document.querySelector('#discount-filter').checked = true;
    runSearch('');
  }
  if (action === 'add-cart') {
    const p =
      products.find((x) => x.id === button.dataset.id) ||
      activeOffers.find((x) => x.id === button.dataset.id) ||
      (await fetchProduct(button.dataset.id));
    if (p) {
      cart[p.id] = Math.min(Number(cart[p.id] || 0) + 1, 10000);
      persistCart();
      showToast('أُضيف المنتج إلى طلبك');
      button.classList.add('added');
      setTimeout(() => button.classList.remove('added'), 650);
    }
  }
  if (action === 'cart-qty') {
    const id = button.dataset.id;
    const delta = Number(button.dataset.delta);
    const current = Number(cart[id] || 0);
    cart[id] = Math.max(0, current + delta);
    if (!cart[id]) delete cart[id];
    persistCart();
    renderCart();
  }
  if (action === 'cart-remove') {
    delete cart[button.dataset.id];
    persistCart();
    renderCart();
  }
  if (action === 'checkout') submitOrder();
  if (action === 'quick-view' || action === 'suggestion') {
    const p =
      products.find((x) => x.id === button.dataset.id) || (await fetchProduct(button.dataset.id));
    if (p) showQuickView(p);
    if (action === 'suggestion') document.querySelector('#suggestions').hidden = true;
  }
  if (action === 'review-product') {
    const product =
      products.find((item) => item.id === button.dataset.id) ||
      (await fetchProduct(button.dataset.id));
    if (product) showQuickView(product);
    else showToast('المنتج لم يعد متاحًا في الكتالوج.', 'error');
  }
  if (action === 'quick-close') document.querySelector('#quick-dialog').close();
  if (action === 'admin-open') location.hash = 'admin';
  if (action === 'sign-out' && !document.querySelector('.admin-shell')) {
    unsubscribeFromCustomerOrderUpdates();
    try {
      await signOut();
      session = null;
      profile = null;
      document.querySelector('#auth-dialog')?.close();
      location.hash = '';
      siteShell();
      await runSearch('');
      await renderOffers();
      showToast('تم تسجيل الخروج');
    } catch (error) {
      showToast(error.message, 'error');
    }
  }
  if (action === 'toggle-favorites') await toggleFavorites();
  if (action === 'load-more-products') await loadMoreProducts(button);
  if (action === 'load-all-products') await loadAllProducts(button);
  if (action === 'show-first-products') await runSearch(activeSearchQuery);
  if (action === 'favorite-toggle') {
    const id = button.dataset.id;
    if (favoriteProductIds.has(id)) favoriteProductIds.delete(id);
    else favoriteProductIds.add(id);
    persistFavoriteProductIds();
    button.textContent = favoriteProductIds.has(id) ? '♥' : '♡';
    button.setAttribute('aria-pressed', String(favoriteProductIds.has(id)));
    button.setAttribute(
      'aria-label',
      favoriteProductIds.has(id) ? 'إزالة من المفضلة' : 'إضافة للمفضلة',
    );
    if (showingFavorites && !favoriteProductIds.has(id)) {
      button.closest('.product-card')?.remove();
      products = products.filter((product) => product.id !== id);
    }
    const favoriteButton = document.querySelector('[data-action="toggle-favorites"]');
    if (favoriteButton)
      favoriteButton.textContent = showingFavorites
        ? 'العودة للكتالوج'
        : `المفضلة (${favoriteProductIds.size})`;
    showToast(
      favoriteProductIds.has(id) ? 'تمت إضافة المنتج للمفضلة' : 'تمت إزالة المنتج من المفضلة',
    );
  }
  if (action === 'repeat-order') {
    const orders = await listCustomerOrders();
    const order = orders.find((item) => item.id === button.dataset.orderId);
    if (!order) return showToast('تعذر العثور على الطلب السابق', 'error');
    let added = 0;
    for (const item of order.order_items || []) {
      if (!item.product_id) continue;
      const product = await fetchProduct(item.product_id);
      if (!product) continue;
      cart[item.product_id] = Math.min(
        Number(cart[item.product_id] || 0) + Number(item.quantity || 0),
        10000,
      );
      added++;
    }
    if (!added) return showToast('منتجات الطلب السابق لم تعد متاحة في الكتالوج', 'error');
    persistCart();
    openCart();
    showToast('تمت إضافة المنتجات المتاحة من طلبك السابق إلى السلة');
  }
  if (action === 'my-orders') await showCustomerOrders();
  if (action === 'account-home') openAuth();
}

async function fetchProduct(id) {
  try {
    const { data, error } = await supabase
      .from('products')
      .select(
        'id,name_ar,code,manufacturer,description_ar,price,discount_price,discount_starts_at,discount_ends_at,stock,image_path',
      )
      .eq('id', id)
      .eq('is_active', true)
      .single();
    if (error) throw error;
    return data;
  } catch {
    return null;
  }
}
function showQuickView(p) {
  const wa = whatsappUrl(`استفسار عن المنتج: ${p.name_ar}${p.code ? ` — الكود ${p.code}` : ''}`);
  document.querySelector('#quick-content').innerHTML =
    `<div class="quick-layout"><img src="${esc(productImage(p))}" alt="${esc(p.name_ar)}" onerror="this.src='${placeholder}'"><div><span class="eyebrow">${esc(p.category_name || p.manufacturer || 'تفاصيل المنتج')}</span><h2>${esc(p.name_ar)}</h2>${p.code ? `<p class="product-code">الكود: ${esc(p.code)}</p>` : ''}<p>${esc(p.description_ar || 'للحصول على تفاصيل إضافية أو التأكد من التوافر، أرسل استفسارك لفريق الشركة.')}</p><div class="price-row"><span>السعر</span><strong>${fmt(productPrice(p))}</strong>${activeDiscount(p) ? `<del>${fmt(p.price)}</del>` : ''}</div><div class="quick-actions"><button class="button button-primary" data-action="add-cart" data-id="${esc(p.id)}">أضف للطلب</button>${wa ? `<a class="button button-soft" href="${esc(wa)}" target="_blank" rel="noopener noreferrer">اسأل عن المنتج عبر واتساب</a>` : ''}</div></div></div><section class="product-reviews" id="product-reviews" data-product-id="${esc(p.id)}" aria-label="تقييمات المنتج"></section>`;
  document.querySelector('#quick-dialog').showModal();
  void mountProductReviews(p.id, document.querySelector('#quick-content #product-reviews'));
}

async function openAuth() {
  const d = document.querySelector('#auth-dialog');
  if (!d.open) d.showModal();
  if (session) {
    document.querySelector('.social-auth-actions').hidden = true;
    if (!profile) {
      try {
        profile = await getProfile(session.user.id);
      } catch {
        profile = null;
      }
    }
    if (['owner', 'staff'].includes(profile?.role)) {
      document.querySelector('#auth-form').innerHTML =
        `<div class="signed-in"><span class="profile-avatar">م</span><h3>أهلًا ${esc(profile.full_name || 'بك')}</h3><p>${esc(session.user.email || '')}</p><button class="button button-soft full-button" data-action="account-settings-open">إعدادات الحساب</button><button class="button button-ghost full-button" data-action="admin-open">فتح لوحة الإدارة</button><button class="text-link" data-action="sign-out">تسجيل الخروج</button></div>`;
      mountNotificationToggle();
      document.querySelector('.auth-tabs').hidden = true;
      document.querySelector('.reset-link').hidden = true;
      return;
    }
    await renderCustomerAccount();
    mountNotificationToggle();
    return;
  }
  document.querySelector('.social-auth-actions').hidden = false;
  document.querySelector('.auth-tabs').hidden = false;
  setAuthMode('login');
  setTimeout(() => document.querySelector('#auth-identifier')?.focus(), 50);
}
async function renderCustomerAccount() {
  const form = document.querySelector('#auth-form');
  if (profile && profile.role === 'customer' && !profile.business_verified) {
    document.querySelector('.social-auth-actions').hidden = true;
    document.querySelector('.auth-tabs').hidden = true;
    document.querySelector('.reset-link').hidden = true;
    const meta = session?.user?.user_metadata || {};
    const needsDetails =
      !profile.phone || !['pharmacy', 'distributor'].includes(profile.organization_type);
    if (needsDetails) {
      form.innerHTML = `<div class="signed-in"><span class="profile-avatar">${meta.avatar_url || meta.picture ? `<img src="${esc(meta.avatar_url || meta.picture)}" alt="" referrerpolicy="no-referrer">` : 'م'}</span><h3>استكمال بيانات الحساب</h3><p>${esc(session?.user?.email || '')}</p><button type="button" class="button button-soft full-button" data-action="account-settings-open">إعدادات الحساب</button></div><div class="field"><label for="onboard-full-name">الاسم بالكامل</label><input id="onboard-full-name" maxlength="120" value="${esc(profile.full_name || meta.full_name || meta.name || '')}" required></div><div class="field"><label for="onboard-phone">رقم الهاتف (11 رقمًا)</label><input id="onboard-phone" type="tel" inputmode="numeric" maxlength="11" value="${esc(profile.phone || '')}" required></div><div class="field"><label for="onboard-organization">اسم المنشأة</label><input id="onboard-organization" maxlength="120" value="${esc(profile.organization_name || '')}"></div><div class="field"><label for="onboard-organization-type">نوع المنشأة</label><select id="onboard-organization-type" required><option value="">اختر النوع</option><option value="pharmacy" ${profile.organization_type === 'pharmacy' ? 'selected' : ''}>صيدلية</option><option value="distributor" ${profile.organization_type === 'distributor' ? 'selected' : ''}>موزع</option></select></div><button type="button" class="button button-primary full-button" data-action="customer-onboarding-submit">حفظ البيانات وإرسالها للمراجعة</button><p class="fine-print">لن يتم تفعيل الحساب أو اعتماد المنشأة إلا بعد مراجعة إدارة One Medical.</p><button class="text-link" data-action="sign-out">تسجيل الخروج</button>`;
    } else {
      form.innerHTML = `<div class="signed-in"><span class="profile-avatar">${meta.avatar_url || meta.picture ? `<img src="${esc(meta.avatar_url || meta.picture)}" alt="" referrerpolicy="no-referrer">` : 'م'}</span><h3>حسابك قيد المراجعة</h3><p>${esc(session?.user?.email || profile.phone || '')}</p><p class="fine-print">استلمنا بيانات حسابك. ستتمكن من استخدام الحساب بعد موافقة إدارة One Medical.</p><button type="button" class="button button-soft full-button" data-action="account-settings-open">إعدادات الحساب</button><button class="text-link" data-action="sign-out">تسجيل الخروج</button></div>`;
    }
    mountNotificationToggle();
    return;
  }
  document.querySelector('.auth-tabs').hidden = true;
  document.querySelector('.reset-link').hidden = true;
  form.innerHTML =
    '<div class="loading-state compact"><span class="loader"></span><p>نحمّل حسابك...</p></div>';
  try {
    const requests = await listStaffAccessRequests(session.user.id);
    const latest = requests[0];
    const requestLabel =
      latest?.status === 'pending'
        ? 'طلب الانضمام قيد مراجعة المالك'
        : latest?.status === 'approved'
          ? 'تمت الموافقة على طلب الانضمام'
          : latest?.status === 'rejected'
            ? 'تم رفض الطلب السابق، ويمكنك التقديم مجددًا'
            : 'لم ترسل طلب انضمام للفريق بعد';
    form.innerHTML = `<div class="signed-in"><span class="profile-avatar">م</span><h3>أهلًا ${esc(profile?.full_name || 'بك')}</h3><p>${esc(session.user.email || profile?.phone || '')}</p><button class="button button-soft full-button" data-action="account-settings-open">إعدادات الحساب</button><button class="button button-ghost full-button" data-action="my-orders">متابعة طلباتي</button><p class="fine-print">${requestLabel}</p><button class="button button-soft full-button" data-action="staff-request-open">${latest?.status === 'pending' ? 'عرض حالة طلب الانضمام' : 'طلب الانضمام لفريق العمل'}</button><button class="text-link" data-action="sign-out">تسجيل الخروج</button></div>`;
  } catch (error) {
    form.innerHTML = `<div class="signed-in"><h3>تعذر تحميل الحساب</h3><p>${esc(error.message)}</p><button class="text-link" data-action="sign-out">تسجيل الخروج</button></div>`;
  }
}

async function renderAccountSettings() {
  const form = document.querySelector('#auth-form');
  if (!session?.user?.id || !profile) {
    showToast('سجّل الدخول أولًا لفتح إعدادات الحساب.', 'error');
    return;
  }
  document.querySelector('.social-auth-actions').hidden = true;
  document.querySelector('.auth-tabs').hidden = true;
  document.querySelector('.reset-link').hidden = true;
  let avatarUrl = '';
  if (profile.avatar_path) {
    const { data } = await supabase.storage
      .from('profile-avatars')
      .createSignedUrl(profile.avatar_path, 3600);
    avatarUrl = data?.signedUrl || '';
  }
  form.innerHTML = `
    <div class="account-settings-view">
      <button type="button" class="text-link" data-action="account-settings-back">← الرجوع للحساب</button>
      <div class="account-settings-heading"><span class="profile-avatar">${avatarUrl ? `<img src="${esc(avatarUrl)}" alt="الصورة الشخصية">` : 'م'}</span><div><h3>إعدادات الحساب</h3><p>${esc(session.user.email || profile.phone || '')}</p></div></div>
      <div class="field"><label for="account-avatar">الصورة الشخصية</label><input id="account-avatar" type="file" accept="image/jpeg,image/png,image/webp"><small class="fine-print">JPG أو PNG أو WebP — حتى 4MB</small></div>
      <div class="field"><label for="account-full-name">الاسم بالكامل</label><input id="account-full-name" maxlength="120" value="${esc(profile.full_name || '')}" required></div>
      <div class="field"><label for="account-phone">رقم الهاتف</label><input id="account-phone" type="tel" inputmode="numeric" maxlength="30" value="${esc(profile.phone || '')}"></div>
      <div class="field"><label for="account-organization-type">نوع المنشأة</label><select id="account-organization-type"><option value="" ${!profile.organization_type ? 'selected' : ''}>غير محدد</option><option value="pharmacy" ${profile.organization_type === 'pharmacy' ? 'selected' : ''}>صيدلية</option><option value="distributor" ${profile.organization_type === 'distributor' ? 'selected' : ''}>موزع</option></select></div>
      <div class="field"><label for="account-organization-name">اسم المنشأة</label><input id="account-organization-name" maxlength="120" value="${esc(profile.organization_name || '')}"></div>
      <button type="button" class="button button-primary full-button" data-action="account-settings-save">حفظ التغييرات</button>
      <div class="account-password-panel"><h4>تغيير كلمة المرور</h4><div class="field"><label for="account-new-password">كلمة المرور الجديدة</label><input id="account-new-password" type="password" minlength="8" autocomplete="new-password"></div><div class="field"><label for="account-confirm-password">تأكيد كلمة المرور</label><input id="account-confirm-password" type="password" minlength="8" autocomplete="new-password"></div><button type="button" class="button button-soft full-button" data-action="account-password-change">تحديث كلمة المرور</button></div>
      <p class="fine-print">لا يمكنك تغيير دور الحساب أو صلاحياته أو حالة اعتماده من هذه الصفحة.</p>
    </div>`;
  const avatarInput = form.querySelector('#account-avatar');
  avatarInput?.addEventListener('change', () => {
    const file = avatarInput.files?.[0];
    if (!file) return;
    const headingAvatar = form.querySelector('.account-settings-heading .profile-avatar');
    if (headingAvatar) {
      const url = URL.createObjectURL(file);
      headingAvatar.innerHTML = '<img src="' + esc(url) + '" alt="معاينة الصورة الشخصية">';
    }
  });
}

function subscribeToCustomerOrderUpdates() {
  if (!session?.user?.id || customerOrdersChannel) return;
  customerOrdersChannel = supabase
    .channel('one-medical-customer-orders')
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'orders',
        filter: `customer_id=eq.${session.user.id}`,
      },
      (payload) => {
        if (document.querySelector('.customer-orders')) void showCustomerOrders();
        const labels = {
          new: 'جديد',
          reviewing: 'قيد المراجعة',
          waiting_contact: 'في انتظار التواصل',
          confirmed: 'مؤكد',
          preparing: 'قيد التجهيز',
          completed: 'مكتمل',
          cancelled: 'ملغي',
        };
        if (payload.old?.status !== payload.new?.status && payload.new?.status) {
          const statusLabel = labels[payload.new.status] || payload.new.status;
          const completed = payload.new.status === 'completed';
          const message = completed
            ? 'طلبك اكتمل. افتح «طلباتي» وشاركنا تقييمك للمنتجات التي اشتريتها.'
            : `أصبحت حالة طلبك: ${statusLabel}`;
          showToast(completed ? message : `تم تحديث حالة طلبك إلى: ${statusLabel}`);
          sendBrowserNotification(
            completed ? 'اكتمل طلبك — شاركنا رأيك' : 'تحديث حالة طلبك',
            message,
            `order-${payload.new.id}`,
          );
        }
      },
    )
    .subscribe((status) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        captureSafeLog('customer_order_realtime_unavailable');
        console.warn('Live customer order updates unavailable:', status);
      }
    });
}
function unsubscribeFromCustomerOrderUpdates() {
  if (customerOrdersChannel) {
    void supabase.removeChannel(customerOrdersChannel);
    customerOrdersChannel = null;
  }
}
async function showCustomerOrders() {
  const form = document.querySelector('#auth-form');
  form.innerHTML =
    '<div class="loading-state compact"><span class="loader"></span><p>نحمّل طلباتك...</p></div>';
  try {
    const orders = await listCustomerOrders();
    subscribeToCustomerOrderUpdates();
    const labels = {
      new: 'جديد',
      reviewing: 'قيد المراجعة',
      waiting_contact: 'في انتظار التواصل',
      confirmed: 'مؤكد',
      preparing: 'قيد التجهيز',
      completed: 'مكتمل',
      cancelled: 'ملغي',
    };
    const orderCards = orders.map((order) => {
      const reviewButtons = [];
      if (order.status === 'completed') {
        for (const item of order.order_items || []) {
          if (!item.product_id) continue;
          reviewButtons.push(
            `<button type="button" class="button button-soft" data-action="review-product" data-id="${esc(item.product_id)}">قيّم ${esc(item.product_name)}</button>`,
          );
        }
      }
      const reviewActions = reviewButtons.length
        ? `<div class="customer-order-review-actions">${reviewButtons.join('')}</div>`
        : '';
      const orderNumber = esc(order.id.slice(0, 8).toUpperCase());
      const orderStatusClass = esc(order.status);
      const orderStatus = labels[order.status] || orderStatusClass;
      const createdAt = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(
        new Date(order.created_at),
      );
      const orderProducts = (order.order_items || [])
        .map((item) => `${esc(item.product_name)} × ${item.quantity}`)
        .join('، ');
      const deliveryLabel =
        order.delivery_mode === 'delivery'
          ? `توصيل صيدلية: ${fmt(order.delivery_fee)}`
          : 'استلام من مقر الشركة';
      const total = fmt(order.total_amount);
      const repeatButton = `<button type="button" class="button button-soft" data-action="repeat-order" data-order-id="${esc(order.id)}">إعادة الطلب</button>`;
      return `<article class="customer-order"><div><b>#${orderNumber}</b><span class="status-badge status-${orderStatusClass}">${orderStatus}</span></div><small>${createdAt}</small><p>${orderProducts}</p>${reviewActions}<small>${deliveryLabel}</small><strong>${total}</strong>${repeatButton}</article>`;
    });
    const orderContent = orderCards.length
      ? orderCards.join('')
      : '<p class="suggestion-empty">لا توجد طلبات مرتبطة بهذا الحساب بعد.</p>';
    form.innerHTML = `<div class="customer-orders"><button type="button" class="text-link" data-action="account-home">← العودة للحساب</button><h3>طلباتي</h3>${orderContent}</div>`;
  } catch (error) {
    form.innerHTML = `<div class="customer-orders"><button type="button" class="text-link" data-action="account-home">← العودة للحساب</button><h3>تعذر تحميل الطلبات</h3><p>${esc(error.message)}</p></div>`;
  }
}
function setAuthMode(mode) {
  authMode = mode;
  if (session) return;
  document
    .querySelectorAll('.auth-tabs button')
    .forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  document.querySelectorAll('.signup-field').forEach((field) => {
    field.hidden = mode !== 'signup';
    const input = field.querySelector('input,select');
    if (input)
      input.required =
        mode === 'signup' &&
        ['auth-full-name', 'auth-phone', 'auth-organization-type', 'auth-email'].includes(input.id);
  });
  document.querySelectorAll('.login-field').forEach((field) => {
    field.hidden = mode !== 'login';
    const input = field.querySelector('input');
    if (input) input.required = mode === 'login';
  });
  const password = document.querySelector('#auth-password');
  password.required = true;
  password.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
  document.querySelector('.auth-tabs').hidden = false;
  document.querySelector('#auth-submit').textContent =
    mode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول';
  document.querySelector('.reset-link').hidden = mode !== 'login';
  document.querySelector('#auth-form').hidden = false;
}
async function submitAuth(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const fd = new FormData(form);
  const submit = document.querySelector('#auth-submit');
  submit.disabled = true;
  submit.textContent = 'جارٍ الاتصال...';
  try {
    const identifier = String(fd.get('identifier') || '').trim();
    const password = String(fd.get('password') || '');
    if (authMode === 'signup') {
      const email = String(fd.get('email') || '')
        .trim()
        .toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new Error('أدخل بريدًا إلكترونيًا صحيحًا.');
      const phone = String(fd.get('phone') || '').replace(/\D/g, '');
      if (!/^\d{11}$/.test(phone)) throw new Error('رقم الهاتف يجب أن يتكون من 11 رقمًا بالضبط.');
      const organizationType = String(fd.get('organization_type') || '').trim();
      if (!['pharmacy', 'distributor'].includes(organizationType))
        throw new Error('حدد نوع المنشأة: صيدلية أو موزع.');
      await signUp(email, password, {
        full_name: String(fd.get('full_name') || '').trim(),
        organization_name: String(fd.get('organization_name') || '').trim(),
        organization_type: organizationType,
        phone,
      });
      form.reset();
      setAuthMode('login');
      const loginIdentifier = document.querySelector('#auth-identifier');
      if (loginIdentifier) loginIdentifier.value = email;
      showToast(
        'تم إنشاء الحساب. افتح بريدك الإلكتروني واضغط رابط التأكيد، ثم سجّل الدخول. سيظل الحساب بانتظار موافقة الإدارة.',
      );
      loginIdentifier?.focus();
      return;
    }
    const isEmailLogin = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
    const loginPhone = identifier.replace(/\D/g, '');
    if (!isEmailLogin && !/^\d{11}$/.test(loginPhone)) {
      throw new Error('أدخل بريدًا إلكترونيًا صحيحًا أو رقم هاتف من 11 رقمًا.');
    }
    const data = await signIn(isEmailLogin ? identifier : loginPhone, password);
    const nextProfile = await getProfile(data.session.user.id);
    session = data.session;
    profile = nextProfile;
    if (!['owner', 'staff'].includes(nextProfile.role) && !nextProfile.business_verified) {
      await openAuth();
      showToast(
        'حسابك لم يُعتمد من الإدارة بعد. يمكنك استكمال بيانات المنشأة أو انتظار الموافقة.',
        'error',
      );
      return;
    }
    if (['owner', 'staff'].includes(nextProfile.role)) {
      document.querySelector('#auth-dialog').close();
      location.hash = 'admin';
      showToast('تم تسجيل الدخول للإدارة');
    } else {
      await openAuth();
      showToast('تم تسجيل الدخول إلى حسابك');
    }
  } catch (error) {
    showToast(error.message || 'تعذر إكمال العملية', 'error');
  } finally {
    const currentSubmit = document.querySelector('#auth-submit');
    if (currentSubmit) {
      currentSubmit.disabled = false;
      currentSubmit.textContent = authMode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول';
    }
  }
}
async function resetPassword() {
  const email = document.querySelector('#auth-identifier').value.trim();
  if (!email || !email.includes('@')) {
    showToast('استعادة كلمة المرور متاحة باستخدام البريد الإلكتروني', 'error');
    document.querySelector('#auth-identifier').focus();
    return;
  }
  try {
    await sendPasswordReset(email);
    showToast('إذا كان البريد مسجلًا، ستصلك رسالة لإعادة تعيين كلمة المرور.');
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function openCart() {
  document.querySelector('.cart-drawer').classList.add('open');
  document.querySelector('.drawer-backdrop').classList.add('visible');
  document.querySelector('.cart-drawer').setAttribute('aria-hidden', 'false');
  renderCart();
}
function closeCart() {
  document.querySelector('.cart-drawer').classList.remove('open');
  document.querySelector('.drawer-backdrop').classList.remove('visible');
  document.querySelector('.cart-drawer').setAttribute('aria-hidden', 'true');
}
async function loadTurnstileApi() {
  if (window.turnstile) return window.turnstile;
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = () =>
        window.turnstile
          ? resolve(window.turnstile)
          : reject(new Error('تعذر تهيئة اختبار الحماية.'));
      script.onerror = () => reject(new Error('تعذر تحميل اختبار الحماية.'));
      document.head.append(script);
    });
  }
  return turnstileScriptPromise;
}

async function renderOrderTurnstile() {
  if (!TURNSTILE_SITE_KEY) return;
  const container = document.querySelector('#order-turnstile');
  if (!container) return;
  const turnstile = await loadTurnstileApi();
  if (turnstileWidgetId && turnstile.remove) turnstile.remove(turnstileWidgetId);
  turnstileWidgetId = turnstile.render(container, {
    sitekey: TURNSTILE_SITE_KEY,
    theme: 'light',
    size: 'normal',
  });
}

async function renderCart() {
  const ids = Object.keys(cart);
  const linesEl = document.querySelector('#cart-lines');
  const checkout = document.querySelector('#checkout-area');
  if (!ids.length) {
    cartPreviewProducts = [];
    linesEl.innerHTML =
      '<div class="cart-empty"><span>▱</span><h3>قائمة الطلب فارغة</h3><p>أضف المنتجات التي ترغب في طلبها من الكتالوج.</p><button class="button button-soft" data-action="cart-close">العودة للمنتجات</button></div>';
    checkout.innerHTML = '';
    return;
  }
  linesEl.innerHTML =
    '<div class="loading-state compact"><span class="loader"></span><p>نحدّث قائمة الطلب...</p></div>';
  try {
    if (session && (!profile || profile.id !== session.user.id)) {
      try {
        profile = await getProfile(session.user.id);
      } catch {
        profile = null;
      }
    }
    const { data, error } = await supabase
      .from('products')
      .select(
        'id,name_ar,code,price,discount_price,discount_starts_at,discount_ends_at,stock,image_path',
      )
      .in('id', ids)
      .eq('is_active', true);
    if (error) throw error;
    const byId = Object.fromEntries(data.map((p) => [p.id, p]));
    ids.forEach((id) => {
      if (!byId[id]) delete cart[id];
    });
    persistCart();
    const valid = data.filter((p) => cart[p.id]);
    cartPreviewProducts = valid;
    if (!valid.length) return renderCart();
    const total = valid.reduce((sum, p) => sum + productPrice(p) * Number(cart[p.id]), 0);
    linesEl.innerHTML = valid
      .map(
        (p) =>
          `<div class="cart-line"><img src="${esc(productImage(p))}" alt="" onerror="this.src='${placeholder}'"><div class="cart-line-main"><b>${esc(p.name_ar)}</b><small>${fmt(productPrice(p))} للقطعة · قيمة السطر ${fmt(productPrice(p) * Number(cart[p.id]))}</small><div class="quantity-control"><button data-action="cart-qty" data-id="${esc(p.id)}" data-delta="-1" aria-label="تقليل الكمية">−</button><span>${Number(cart[p.id])}</span><button data-action="cart-qty" data-id="${esc(p.id)}" data-delta="1" aria-label="زيادة الكمية" ${Number(cart[p.id]) >= 10000 ? 'disabled' : ''}>＋</button></div></div><button class="remove-line" data-action="cart-remove" data-id="${esc(p.id)}" aria-label="حذف المنتج">×</button></div>`,
      )
      .join('');
    checkout.innerHTML = `<div class="cart-total"><span>قيمة المنتجات</span><strong>${fmt(total)}</strong></div><p class="checkout-note">السعر والتوافر يُراجعان معك هاتفيًا قبل تأكيد الطلب. لا تحتاج إلى حساب أو بريد إلكتروني.</p>
      <form id="checkout-form" class="checkout-form"><h3>بيانات التواصل</h3>${session && profile?.role === 'customer' && profile.business_verified && !['pharmacy', 'distributor'].includes(profile.organization_type) ? '<label>نوع المنشأة<select name="organization_type" required><option value="">اختر نوع المنشأة</option><option value="pharmacy">صيدلية</option><option value="distributor">موزع</option></select></label>' : ''}<label>اسمك<input name="organization_name" required maxlength="120" autocomplete="name"></label><label>رقم الهاتف<input name="phone" type="tel" required inputmode="tel" minlength="8" maxlength="30" autocomplete="tel"></label><label>العنوان أو مكان الاستلام<input name="address" required minlength="3" maxlength="300" placeholder="اكتب العنوان أو استلام من مقر الشركة"></label><label>ملاحظات إضافية<textarea name="customer_note" rows="2" maxlength="500"></textarea></label>${TURNSTILE_SITE_KEY ? '<div id="order-turnstile" class="order-turnstile" aria-label="التحقق من الطلب"></div>' : ''}<label class="honeypot-field" aria-hidden="true">الموقع<input name="company_website" tabindex="-1" autocomplete="off"></label><button class="button button-primary full-button" type="submit">تأكيد كل الطلب وإرساله لواتساب</button></form>`;
    if (TURNSTILE_SITE_KEY) {
      try {
        await renderOrderTurnstile();
      } catch (error) {
        showToast(error.message || 'تعذر تحميل اختبار الحماية', 'error');
      }
    }
    document.querySelector('#checkout-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitOrder(new FormData(e.currentTarget));
    });
  } catch (error) {
    linesEl.innerHTML = `<div class="empty-state error-state"><p>تعذر تحديث الطلب: ${esc(error.message)}</p></div>`;
  }
}
async function submitOrder(formData) {
  const productSnapshot = [...cartPreviewProducts];
  const quantitySnapshot = { ...cart };
  const previewTotal = productSnapshot.reduce(
    (sum, product) => sum + productPrice(product) * Number(quantitySnapshot[product.id] || 0),
    0,
  );
  const submit = document.querySelector('#checkout-form button[type="submit"]');
  if (submit) {
    submit.disabled = true;
    submit.textContent = 'جارٍ إرسال الطلب...';
  }
  let whatsappWindow = null;
  if (whatsappUrl()) {
    whatsappWindow = window.open('about:blank', '_blank');
    if (whatsappWindow) whatsappWindow.opener = null;
  }
  try {
    const payload = {
      lines: Object.entries(cart).map(([product_id, quantity]) => ({ product_id, quantity })),
      organization_name: formData.get('organization_name'),
      phone: formData.get('phone'),
      address: formData.get('address'),
      organization_type: String(formData.get('organization_type') || ''),
      customer_note: formData.get('customer_note') || '',
      company_website: formData.get('company_website') || '',
    };
    const turnstileToken = TURNSTILE_SITE_KEY
      ? window.turnstile?.getResponse(turnstileWidgetId) || ''
      : '';
    if (TURNSTILE_SITE_KEY && !turnstileToken)
      throw new Error('أكمل اختبار الحماية قبل إرسال الطلب.');
    payload.turnstile_token = turnstileToken;
    const result = await createOrder(payload);
    const orderId = result?.id || result?.[0]?.id;
    const orderNumber = String(orderId || '')
      .slice(0, 8)
      .toUpperCase();
    const savedTotal = Number(result?.total_amount ?? result?.[0]?.total_amount);
    const orderMessage = [
      'مرحبًا، أؤكد طلبي المرسل من موقع One Medical وأستفسر عن التوافر.',
      `رقم الطلب: #${orderNumber}`,
      `الاسم: ${String(formData.get('organization_name') || '').trim()}`,
      `الهاتف: ${String(formData.get('phone') || '').trim()}`,
      `العنوان أو الاستلام: ${String(formData.get('address') || '').trim()}`,
      'المنتجات والكميات:',
      ...productSnapshot.map((product) => {
        const quantity = Number(quantitySnapshot[product.id] || 0);
        const unitPrice = productPrice(product);
        return `• ${product.name_ar} × ${quantity} · القطعة ${fmt(unitPrice)} · السطر ${fmt(unitPrice * quantity)}`;
      }),
      `الإجمالي المبدئي: ${fmt(Number.isFinite(savedTotal) ? savedTotal : previewTotal)}`,
      String(formData.get('customer_note') || '').trim()
        ? `ملاحظات: ${String(formData.get('customer_note')).trim()}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    const orderWhatsappUrl = whatsappUrl(orderMessage);
    if (whatsappWindow && orderWhatsappUrl) whatsappWindow.location.replace(orderWhatsappUrl);
    else if (whatsappWindow) whatsappWindow.close();
    cart = {};
    persistCart();
    cartPreviewProducts = [];
    document.querySelector('#cart-lines').innerHTML =
      `<div class="order-success"><span>✓</span><h3>وصل طلبك للمراجعة</h3><p>رقم الطلب <b>#${esc(orderNumber)}</b>. ${orderWhatsappUrl ? 'جهزنا رسالة بكامل المنتجات والكميات والأسعار والإجمالي.' : 'أرسلنا الطلب للفريق؛ أضف رقم واتساب الشركة من الإدارة لفتح رسالة التأكيد.'}</p>${orderWhatsappUrl ? `<a class="button button-soft" href="${esc(orderWhatsappUrl)}" target="_blank" rel="noopener noreferrer">فتح رسالة الطلب في واتساب</a><small>اضغط إرسال داخل واتساب لإتمام التأكيد.</small>` : ''}</div>`;
    document.querySelector('#checkout-area').innerHTML = '';
    showToast('تم تسجيل الطلب وتجهيز تفاصيله على واتساب');
  } catch (error) {
    if (turnstileWidgetId && window.turnstile?.reset) window.turnstile.reset(turnstileWidgetId);
    if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.close();
    showToast(error.message || 'تعذر إرسال الطلب', 'error');
    if (submit) {
      submit.disabled = false;
      submit.textContent = 'تأكيد كل الطلب وإرساله لواتساب';
    }
  }
}

async function renderAdmin() {
  if (!isConfigured) {
    app.innerHTML = `<div class="admin-shell"><main class="admin-main"><div class="admin-access"><span>⚙</span><h2>إعداد الاتصال مطلوب</h2><p>لوحة الإدارة تحتاج إعداد مشروع Supabase وتطبيق ترحيلات قاعدة البيانات أولًا.</p><button class="button button-primary" data-action="admin-back">العودة للموقع</button></div></main></div>`;
    if (!adminClickInstalled) {
      app.addEventListener('click', onAdminClick);
      adminClickInstalled = true;
    }
    return;
  }
  app.innerHTML = `<div class="admin-shell"><header class="admin-top"><button class="brand admin-brand" data-action="admin-back">${brandLogoMarkup()}<span><b>${esc(settings.company_name || 'الإدارة')}</b><small>لوحة التحكم</small></span></button><div class="admin-top-actions"><span class="admin-user">${esc(session?.user?.email || '')}</span><button class="button button-soft" data-action="sign-out">تسجيل الخروج</button><button class="button button-ghost" data-action="admin-back">عرض الموقع ↗</button></div></header><main class="admin-main" id="admin-content"><div class="loading-state"><span class="loader"></span><p>نتحقق من صلاحيات الحساب...</p></div></main></div>`;
  if (!adminClickInstalled) {
    app.addEventListener('click', onAdminClick);
    adminClickInstalled = true;
  }
  try {
    if (!session) throw new Error('يلزم تسجيل الدخول أولًا للوصول إلى الإدارة.');
    profile = await getProfile(session.user.id);
    if (!canAccessAdminRoute(session, profile))
      throw new Error('هذا الحساب ليس لديه صلاحية دخول لوحة الإدارة.');
    await renderAdminTab();
    subscribeToAdminDataChanges();
  } catch (error) {
    document.querySelector('#admin-content').innerHTML =
      `<div class="admin-access"><span>⌑</span><h2>تعذر فتح لوحة الإدارة</h2><p>${esc(error.message)}</p><button class="button button-primary" data-action="admin-back">العودة للموقع</button>${!session ? '<button class="button button-soft" data-action="admin-login">تسجيل الدخول</button>' : ''}</div>`;
  }
}
function can(permission) {
  if (permission === 'users.manage') return profile?.role === 'owner';
  if (permission === 'ai.access')
    return (
      profile?.role === 'owner' ||
      (profile?.role === 'staff' &&
        (profile.staff_permissions || []).some((item) =>
          ['products.manage', 'orders.manage', 'settings.manage'].includes(item),
        ))
    );
  return profile?.role === 'owner' || (profile?.staff_permissions || []).includes(permission);
}
function adminNav() {
  const items = [
    ['dashboard', 'ملخص الأداء', 'orders.manage'],
    ['orders', 'الطلبات والتقارير', 'orders.manage'],
    ['activity', 'سجل النشاط', 'orders.manage'],
    ['products', 'المنتجات', 'products.manage'],
    ['reviews', 'تقييمات المنتجات', 'products.manage'],
    ['import', 'استيراد من PDF', 'products.manage'],
    ['inventory', 'المخزون', 'products.manage'],
    ['offers', 'العروض والخصومات', 'products.manage'],
    ['categories', 'التصنيفات', 'products.manage'],
    ['settings', 'إعدادات الشركة', 'settings.manage'],
    ['team', 'الفريق والصلاحيات', 'users.manage'],
  ];
  return items
    .filter(([, , perm]) => can(perm))
    .map(
      ([id, label]) =>
        `<button class="admin-tab ${adminTab === id ? 'active' : ''}" data-action="admin-tab" data-tab="${id}">${label}${id === 'orders' && activeOrders.length ? `<i>${activeOrders.length}</i>` : ''}</button>`,
    )
    .join('');
}
async function renderAdminTab() {
  const content = document.querySelector('#admin-content');
  if (!content) return;
  if (
    !can(
      {
        dashboard: 'orders.manage',
        orders: 'orders.manage',
        activity: 'orders.manage',
        products: 'products.manage',
        reviews: 'products.manage',
        import: 'products.manage',
        inventory: 'products.manage',
        offers: 'products.manage',
        categories: 'products.manage',
        settings: 'settings.manage',
        team: 'users.manage',
        ai: 'ai.access',
      }[adminTab],
    )
  )
    adminTab = can('orders.manage')
      ? 'orders'
      : can('products.manage')
        ? 'products'
        : can('settings.manage')
          ? 'settings'
          : 'team';
  content.innerHTML = `<div class="admin-welcome"><div><span class="eyebrow">مساحة العمل</span><h1>مرحبًا، ${esc(profile.full_name || 'بك')}</h1><p>إدارة المحتوى والطلبات من مكان واحد.</p></div><div class="admin-welcome-side">${can('ai.access') ? '<button class="admin-ai-entry" type="button" data-action="admin-ai-open"><span class="admin-ai-entry-icon">✦</span><span><b>One Medical في خدمتك في الإدارة</b><small>مساعد الذكاء الاصطناعي للإدارة</small></span></button>' : ''}${notificationToggleMarkup()}<div class="admin-date">${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'full' }).format(new Date())}</div></div></div><nav class="admin-tabs">${adminNav()}</nav><div id="admin-panel"><div class="loading-state"><span class="loader"></span><p>جارٍ تحميل البيانات...</p></div></div>`;
  try {
    if (adminTab === 'dashboard') await renderDashboardPanel();
    if (adminTab === 'activity') await renderActivityPanel();
    if (adminTab === 'orders') await renderOrdersPanel();
    if (adminTab === 'products') await renderProductsPanel();
    if (adminTab === 'reviews') await renderProductReviewsPanel();
    if (adminTab === 'import') await renderProductImportPanel();
    if (adminTab === 'inventory') await renderInventoryPanel();
    if (adminTab === 'offers') await renderOffersPanel();
    if (adminTab === 'categories') await renderCategoriesPanel();
    if (adminTab === 'settings') await renderSettingsPanel();
    if (adminTab === 'team') await renderTeamPanel();
    if (adminTab === 'ai') await renderAdminAssistantPanel();
  } catch (error) {
    document.querySelector('#admin-panel').innerHTML =
      `<div class="empty-state error-state"><h3>تعذر تحميل القسم</h3><p>${esc(error.message)}</p></div>`;
  }
}
function installAssistantSubmitHandler() {
  if (assistantSubmitInstalled) return;
  app.addEventListener('submit', onAssistantSubmit);
  assistantSubmitInstalled = true;
}

function renderAssistantAttachmentPreview(mode = 'admin', root = document) {
  const preview = root.querySelector(
    '#' + (mode === 'admin' ? 'admin-ai-attachment-preview' : 'customer-ai-attachment-preview'),
  );
  if (!preview) return;
  const files = assistantAttachments[mode] || [];
  preview.hidden = !files.length;
  preview.innerHTML = files
    .map(
      (file, index) =>
        '<div class="ai-attachment-chip">' +
        (file.kind === 'image'
          ? '<img src="' + esc(file.dataUrl) + '" alt="معاينة">'
          : '<span>📄</span>') +
        '<span>' +
        esc(file.name) +
        '</span><button type="button" data-action="ai-attachment-remove" data-attachment-index="' +
        index +
        '" aria-label="إزالة المرفق">×</button></div>',
    )
    .join('');
}
function speakAssistantText(value) {
  if (!('speechSynthesis' in window)) {
    showToast('قراءة الرد صوتيًا غير مدعومة على هذا الجهاز.', 'error');
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(String(value || '').slice(0, 5000));
  utterance.lang = 'ar-EG';
  window.speechSynthesis.speak(utterance);
}
function assistantPanelMarkup() {
  return `<section class="ai-chat" aria-label="مساعد الإدارة">
    <div class="ai-chat-head"><b>مساعد One Medical</b><div><button type="button" class="ai-tool-button" data-action="ai-collapse-toggle" aria-label="تصغير المحادثة">−</button><button type="button" class="ai-tool-button" data-action="ai-expand-toggle" aria-label="تكبير المحادثة">⛶</button></div></div>
    <div class="ai-chat-messages" id="admin-ai-messages" aria-live="polite"><div class="ai-message ai-message-assistant">أهلًا بك في مساعد الإدارة. اطلب ما تحتاجه، وسأعرض أي تعديل إداري عليك للموافقة قبل التنفيذ.</div></div>
    <div class="ai-attachment-preview" id="admin-ai-attachment-preview" hidden></div>
    <form class="ai-chat-form" data-ai-form data-ai-mode="admin">
      <label class="ai-tool-button ai-attach-label" aria-label="إرفاق ملف"><input id="admin-ai-pdf" type="file" accept="${profile?.role === 'owner' ? 'application/pdf,.pdf,' : ''}image/jpeg,image/png,image/webp,.txt,.md,.csv,.json,.log" hidden>📎</label>
      <input name="message" type="text" maxlength="1200" autocomplete="off" placeholder="اكتب رسالتك..." aria-label="رسالتك">
      <button class="ai-tool-button" type="button" data-action="ai-voice" aria-label="إملاء صوتي">🎙</button>
      <button class="ai-send-button" type="submit" aria-label="إرسال الرسالة">➤</button>
    </form>
    <progress id="admin-ai-pdf-progress" max="1" value="0" hidden></progress><p id="admin-ai-pdf-status" class="ai-chat-note" role="status"></p>
    <p class="ai-chat-note">كل إجراء إداري يحتاج موافقتك. مساعد ذكاء اصطناعي، وقد يخطئ؛ يُرجى مراجعة المعلومات المهمة.</p>
  </section>`;
}

function renderAssistantThread(mode = 'admin') {
  const container = document.getElementById(
    mode === 'admin' ? 'admin-ai-messages' : 'customer-ai-messages',
  );
  if (!container) return;
  const messages = assistantMessages[mode] || [];
  if (!messages.length) return;
  container.innerHTML = messages
    .map((item, index) => {
      const sources =
        mode === 'admin' && Array.isArray(item.sources)
          ? item.sources
              .filter((source) => /^https?:\/\//i.test(String(source?.url || '')))
              .slice(0, 10)
          : [];
      const sourceMarkup = sources.length
        ? '<div class="ai-sources"><b>المصادر</b><ul>' +
          sources
            .map(
              (source) =>
                '<li><a href="' +
                esc(source.url) +
                '" target="_blank" rel="noopener noreferrer">' +
                esc(source.title || source.url) +
                '</a></li>',
            )
            .join('') +
          '</ul></div>'
        : '';
      const attachments = Array.isArray(item.attachments) ? item.attachments : [];
      const attachmentMarkup = attachments
        .map((file) =>
          file.kind === 'image'
            ? '<img class="ai-message-image" src="' + esc(file.dataUrl) + '" alt="صورة مرفقة">'
            : '<span class="ai-message-file">📄 ' + esc(file.name) + '</span>',
        )
        .join('');
      const tools =
        item.role === 'assistant' && !item.pending
          ? '<div class="ai-message-tools"><button type="button" data-action="ai-copy" data-message-index="' +
            index +
            '">نسخ</button><button type="button" data-action="ai-speak" data-message-index="' +
            index +
            '">استمع</button></div>'
          : '';
      return (
        '<div class="ai-message ' +
        (item.role === 'user' ? 'ai-message-user' : 'ai-message-assistant') +
        '">' +
        esc(String(item.content || '').replace(/\[([^\]]+)\]\(https?:\/\/[^)\s]+\)/g, '$1')) +
        attachmentMarkup +
        sourceMarkup +
        tools +
        (mode === 'admin' && item.action
          ? '<div class="ai-action-proposal"><b>الإجراء المقترح</b><p>' +
            esc(item.action.summary || 'تعديل في لوحة الإدارة') +
            '</p>' +
            '<details><summary>تفاصيل التعديل</summary><pre>' +
            esc(JSON.stringify(item.action.payload, null, 2)) +
            '</pre></details>' +
            (item.actionStatus === 'done'
              ? '<span class="ai-action-status">تم التنفيذ والتحقق من الحفظ</span>'
              : '<div class="ai-action-buttons"><button class="button button-primary" type="button" data-action="ai-confirm" data-message-index="' +
                index +
                '">موافقة وتنفيذ</button><button class="button button-soft" type="button" data-action="ai-cancel" data-message-index="' +
                index +
                '">إلغاء</button></div>') +
            '</div>'
          : '') +
        '</div>'
      );
    })
    .join('');
  container.scrollTop = container.scrollHeight;
}

async function onAssistantSubmit(event) {
  const form = event.target.closest('[data-ai-form]');
  if (!form) return;
  event.preventDefault();
  const mode = form.dataset.aiMode === 'customer' ? 'customer' : 'admin';
  if (mode === 'customer') {
    await customerChat.submit(form);
    return;
  }
  const thread = assistantMessages[mode];
  const input = form.elements.message;
  const message = String(input.value || '').trim();
  const attachments = assistantAttachments.admin.slice();
  const contentParts = buildAssistantMessageContent(message, attachments);
  if (!contentParts.length) return;
  const apiContent = attachments.length ? contentParts : message;
  const button = form.querySelector('button[type="submit"]');
  thread.push({
    role: 'user',
    content:
      message || (attachments.some((file) => file.kind === 'image') ? 'صورة مرفقة' : 'ملف مرفق'),
    apiContent,
    attachments,
  });
  assistantAttachments.admin = [];
  renderAssistantAttachmentPreview('admin');
  assistantMessages[mode] = thread.slice(-8);
  input.value = '';
  button.disabled = true;
  button.innerHTML = '<span class="ai-spinner" aria-hidden="true"></span>';
  assistantMessages[mode].push({ role: 'assistant', content: 'جاري التفكير...', pending: true });
  renderAssistantThread(mode);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (mode === 'admin') {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('انتهت الجلسة. سجّل الدخول مرة تانية.');
      headers.Authorization = 'Bearer ' + token;
    } else if (isConfigured) {
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token)
          headers.Authorization = 'Bearer ' + data.session.access_token;
      } catch {
        /* Public customer chat remains available without a session. */
      }
    }
    const requestMessages = limitAssistantHistoryImages(
      assistantMessages[mode]
        .filter((item) => !item.pending)
        .map((item) => ({ role: item.role, content: item.apiContent || item.content })),
    );
    const sendAssistantRequest = (streaming = true) =>
      fetch('/api/ai/chat', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          mode,
          messages: requestMessages,
          ...(mode === 'customer' ? { stream: streaming } : {}),
        }),
      });
    const response = await sendAssistantRequest(true);
    if (!response.ok) {
      const errorResult = await response.json().catch(() => ({}));
      throw new Error(errorResult.error || 'مش قادر أوصل للمساعد دلوقتي.');
    }
    if (mode === 'customer') {
      const reader = response.body?.getReader();
      if (!reader) throw new Error('المتصفح لم يستطع استقبال الرد المباشر.');
      const decoder = new TextDecoder();
      let buffer = '';
      let streamedAnswer = '';
      let streamError = '';
      const consumeStreamEvent = (event) => {
        const line = event.split('\n').find((item) => item.startsWith('data:'));
        if (!line) return;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        let chunk;
        try {
          chunk = JSON.parse(payload);
        } catch {
          return;
        }
        if (chunk.error) {
          streamError = chunk.error;
          return;
        }
        if (typeof chunk.delta === 'string') {
          streamedAnswer += chunk.delta;
          const pending = assistantMessages[mode].at(-1);
          if (pending?.pending) pending.content = streamedAnswer;
          renderAssistantThread(mode);
        }
      };
      let streamReadError = null;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() || '';
          for (const event of events) consumeStreamEvent(event);
        }
        buffer += decoder.decode();
        if (buffer.trim()) consumeStreamEvent(buffer);
      } catch (readError) {
        streamReadError = readError;
      }
      if (streamError || streamReadError || !streamedAnswer.trim()) {
        try {
          const recoveryResponse = await sendAssistantRequest(false);
          if (!recoveryResponse.ok) {
            const recoveryError = await recoveryResponse.json().catch(() => ({}));
            throw new Error(recoveryError.error || 'تعذر استكمال الرد من النموذج البديل.');
          }
          const recoveryResult = await recoveryResponse.json().catch(() => null);
          if (typeof recoveryResult?.answer !== 'string' || !recoveryResult.answer.trim()) {
            throw new Error('النموذج البديل لم يُرجع ردًا مكتملًا.');
          }
          streamedAnswer = recoveryResult.answer.trim();
        } catch (recoveryError) {
          if (!streamedAnswer.trim()) throw recoveryError;
          streamedAnswer +=
            '\n\nالاتصال اتقطع، والرد المعروض هو الجزء الذي وصل فقط. ابعت «كمّل» لاستكماله.';
        }
      }
      if (assistantMessages[mode].at(-1)?.pending) assistantMessages[mode].pop();
      assistantMessages[mode].push({ role: 'assistant', content: streamedAnswer });
    } else {
      const result = await response.json().catch(() => ({}));
      if (assistantMessages[mode].at(-1)?.pending) assistantMessages[mode].pop();
      assistantMessages[mode].push({
        role: 'assistant',
        content: result.answer,
        action: result.action || null,
        sources: Array.isArray(result.sources) ? result.sources : [],
      });
    }
  } catch (error) {
    if (assistantMessages[mode].at(-1)?.pending) assistantMessages[mode].pop();
    assistantMessages[mode].push({
      role: 'assistant',
      content: error.message || 'حصلت مشكلة بسيطة. جرّب تاني.',
    });
  } finally {
    if (assistantMessages[mode].at(-1)?.pending) assistantMessages[mode].pop();
    renderAssistantThread(mode);
    button.disabled = false;
    button.innerHTML = '➤';
    input.focus();
  }
}

async function renderAdminAssistantPanel() {
  const panel = document.querySelector('#admin-panel');
  if (!panel) return;
  panel.innerHTML = `<div class="panel-heading"><div><h2>مساعد One Medical</h2><p>إدارة المنتجات والطلبات والإعدادات؛ وإدارة الفريق للمالك فقط. لا يتم حفظ أي تعديل دون موافقتك.</p></div></div>${assistantPanelMarkup()}`;
  installAssistantSubmitHandler();
  const pdfInput = panel.querySelector('#admin-ai-pdf');
  pdfInput?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      try {
        assistantAttachments.admin.push(...(await prepareAssistantAttachments([file])));
        renderAssistantAttachmentPreview('admin', panel);
      } catch (error) {
        showToast(error.message || 'تعذر تجهيز المرفق.', 'error');
      } finally {
        event.target.value = '';
      }
      return;
    }
    const status = panel.querySelector('#admin-ai-pdf-status');
    const progress = panel.querySelector('#admin-ai-pdf-progress');
    event.target.disabled = true;
    if (progress) {
      progress.hidden = false;
      progress.value = 0;
    }
    if (status) status.textContent = 'جارٍ قراءة الملف محليًا داخل المتصفح…';
    try {
      if (!session?.user?.id)
        throw new Error('سجّل الدخول بحساب المالك قبل رفع ملفات التعلّم.');
      profile = await getProfile(session.user.id);
      if (profile?.role !== 'owner')
        throw new Error('رفع ملفات التعلّم متاح لحساب المالك فقط.');
      if (
        file.size > 35 * 1024 * 1024 ||
        !(file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
      ) {
        throw new Error('اختر ملف PDF صالحًا بحجم لا يتجاوز 35 ميجابايت.');
      }
      const { extractProductRowsFromPdf } = await import('./lib/pdf-catalog-import.js');
      const pdfCategories = await listAdminCategories();
      const result = await extractProductRowsFromPdf(file, pdfCategories, (state) => {
        if (status) status.textContent = state.message || 'جارٍ قراءة الملف…';
        if (progress && state.total) {
          progress.value =
            state.stage === 'ocr' && Number.isFinite(state.progress)
              ? Math.min(1, (state.page - 1 + state.progress) / state.total)
              : Math.min(1, (state.page || 0) / state.total);
        }
      });
      const approvedAt = new Date().toISOString();
      const { records, truncated, savedCharacters } = buildPdfKnowledgeRecords({
        fileName: file.name,
        pageTexts: result.pageTexts,
        rows: result.rows,
        createdBy: session.user.id,
        approvedAt,
      });
      if (status) status.textContent = 'تم استخراج النص. جارٍ حفظه في قاعدة معرفة الإدارة…';
      const { data, error } = await supabase
        .from('assistant_knowledge')
        .insert(records)
        .select('id');
      if (error) throw error;
      if (!Array.isArray(data) || data.length !== records.length)
        throw new Error('لم يتم تأكيد حفظ كل أجزاء الملف؛ راجع ذاكرة الإدارة قبل إعادة الرفع.');
      const notice =
        'تم حفظ مرجع PDF في ذاكرة الإدارة: ' +
        file.name +
        ' · ' +
        result.pageCount +
        ' صفحة · ' +
        result.rows.length +
        ' صف منتج مستخرج · ' +
        records.length +
        ' جزء معرفة' +
        (truncated
          ? ' (تم حفظ أول ' +
            savedCharacters.toLocaleString('en-US') +
            ' حرف بسبب حد التخزين الآمن)'
          : '') +
        '. لم يتم تعديل الكتالوج أو الأسعار أو المخزون.';
      assistantMessages.admin.push({ role: 'assistant', content: notice });
      renderAssistantThread();
      if (status) status.textContent = notice;
      if (progress) progress.value = 1;
      showToast('تم حفظ ملف PDF في ذاكرة الإدارة');
    } catch (error) {
      if (status) status.textContent = error.message || 'تعذر حفظ ملف PDF.';
      showToast(error.message || 'تعذر حفظ ملف PDF', 'error');
    } finally {
      event.target.disabled = false;
      event.target.value = '';
    }
  });
  renderAssistantThread();
}

async function renderDashboardPanel() {
  const orders = await listOrders(activeOrdersMonth);
  const productsForStats = can('products.manage') ? await listAdminProducts() : [];
  const active = orders.filter((order) => !['completed', 'cancelled'].includes(order.status));
  const total = orders.reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  const completed = orders.filter((order) => order.status === 'completed').length;
  const lowStock = productsForStats.filter(
    (product) => product.is_active && Number(product.stock) <= 5,
  );
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>ملخص أداء الشركة</h2><p>مؤشرات الطلبات والمخزون للشهر المحدد.</p></div><label>الشهر<input id="dashboard-month" type="month" value="${esc(activeOrdersMonth)}"></label></div><div class="monthly-report-stats"><article><small>إجمالي الطلبات</small><b>${orders.length}</b></article><article><small>الطلبات النشطة</small><b>${active.length}</b></article><article><small>الطلبات المكتملة</small><b>${completed}</b></article><article><small>قيمة الطلبات</small><b>${fmt(total)}</b></article>${can('products.manage') ? `<article><small>عدد المنتجات</small><b>${productsForStats.length}</b></article><article><small>مخزون منخفض (5 أو أقل)</small><b>${lowStock.length}</b></article>` : ''}</div>${can('products.manage') ? `<div class="panel-heading"><div><h3>تنبيهات المخزون</h3><p>المنتجات التي تحتاج مراجعة كمية المخزون.</p></div><span class="summary-chip">${lowStock.length} منتج</span></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>المنتج</th><th>الكمية الحالية</th><th>التصنيف</th></tr></thead><tbody>${lowStock.map((product) => `<tr><td>${esc(product.name_ar)}</td><td>${Number(product.stock)}</td><td>${esc(product.category_name || '—')}</td></tr>`).join('') || '<tr><td colspan="3" class="table-empty">لا توجد منتجات منخفضة المخزون حاليًا.</td></tr>'}</tbody></table></div>` : ''}`;
  document.querySelector('#dashboard-month')?.addEventListener('change', async (event) => {
    if (!/^\\d{4}-\\d{2}$/.test(event.target.value)) return;
    activeOrdersMonth = event.target.value;
    await renderDashboardPanel();
  });
}
async function renderActivityPanel() {
  const rows = await listRecentActivity(60);
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>سجل نشاط الإدارة</h2><p>آخر التغييرات المسجلة على الطلبات والمخزون.</p></div><span class="summary-chip">${rows.length} عملية</span></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>العملية</th><th>التفاصيل</th><th>المنفذ</th><th>التاريخ</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row.title)}</td><td>${esc(row.detail)}</td><td class="uuid-cell">${esc(row.actor_id || 'النظام')}</td><td>${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.created_at))}</td></tr>`).join('') || '<tr><td colspan="4" class="table-empty">لا توجد عمليات مسجلة بعد.</td></tr>'}</tbody></table></div>`;
}
async function renderOrdersPanel() {
  activeOrders = await listOrders(activeOrdersMonth);
  const statuses = {
    new: 'جديد',
    reviewing: 'قيد المراجعة',
    waiting_contact: 'في انتظار التواصل',
    confirmed: 'مؤكد',
    preparing: 'قيد التجهيز',
    completed: 'مكتمل',
    cancelled: 'ملغي',
  };
  const editable = (o) => ['new', 'reviewing', 'waiting_contact'].includes(o.status);
  const sortedOrders = [...activeOrders].sort((a, b) => {
    if (activeOrderSort === 'oldest') return new Date(a.created_at) - new Date(b.created_at);
    if (activeOrderSort === 'amount_desc') return Number(b.total_amount) - Number(a.total_amount);
    if (activeOrderSort === 'amount_asc') return Number(a.total_amount) - Number(b.total_amount);
    if (activeOrderSort === 'organization')
      return String(a.organization_name).localeCompare(String(b.organization_name), 'ar');
    return new Date(b.created_at) - new Date(a.created_at);
  });
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>الطلبات والتقارير الشهرية</h2><p>استعرض طلبات أي شهر ونزّل تقريره وقت ما تحتاج.</p></div><span class="summary-chip">${activeOrders.filter((o) => !['completed', 'cancelled'].includes(o.status)).length} طلب نشط</span></div><div class="monthly-report-toolbar"><label>الشهر<input id="orders-month" type="month" value="${esc(activeOrdersMonth)}"></label><button class="button button-soft" data-action="orders-export" ${activeOrders.length ? '' : 'disabled'}>تنزيل تقرير الشهر CSV</button></div><div class="monthly-report-stats"><article><small>إجمالي الطلبات</small><b>${activeOrders.length}</b></article><article><small>قيمة الطلبات</small><b>${fmt(activeOrders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0))}</b></article><article><small>طلبات مكتملة</small><b>${activeOrders.filter((o) => o.status === 'completed').length}</b></article></div><div class="product-table-toolbar"><label for="order-sort">ترتيب الطلبات</label><select id="order-sort"><option value="newest" ${activeOrderSort === 'newest' ? 'selected' : ''}>الأحدث أولًا</option><option value="oldest" ${activeOrderSort === 'oldest' ? 'selected' : ''}>الأقدم أولًا</option><option value="amount_desc" ${activeOrderSort === 'amount_desc' ? 'selected' : ''}>الأعلى قيمة</option><option value="amount_asc" ${activeOrderSort === 'amount_asc' ? 'selected' : ''}>الأقل قيمة</option><option value="organization" ${activeOrderSort === 'organization' ? 'selected' : ''}>اسم المنشأة</option></select></div><div class="orders-list">${
      sortedOrders.length
        ? sortedOrders
            .map(
              (o) =>
                `<article class="order-card"><div class="order-card-head"><div><span class="order-number">طلب #${esc(o.id.slice(0, 8).toUpperCase())}</span><span class="status-badge status-${esc(o.status)}">${statuses[o.status] || esc(o.status)}</span></div><small>${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(o.created_at))}</small></div><div class="order-customer"><b>${esc(o.organization_name)}</b><span>${esc(o.phone)} · ${esc(o.address)}</span><small>${esc(o.customer_note || '')}</small></div><div class="order-products">${(o.order_items || []).map((i) => `<span>${esc(i.product_name)} × ${i.quantity} <b>${fmt(i.unit_price)}</b></span>`).join('')}</div><details class="order-editor"><summary>تعديل بيانات العميل أو عناصر الطلب</summary><div class="order-edit-grid"><section><h4>بيانات التواصل</h4><label>اسم المنشأة<input data-detail="organization_name" value="${esc(o.organization_name)}" maxlength="120"></label><label>الهاتف<input data-detail="phone" value="${esc(o.phone)}" maxlength="30"></label><label>العنوان<input data-detail="address" value="${esc(o.address)}" maxlength="300"></label><label>ملاحظات العميل<textarea data-detail="customer_note" rows="2" maxlength="500">${esc(o.customer_note || '')}</textarea></label><button class="button button-soft" data-action="order-details-save" data-id="${esc(o.id)}">حفظ بيانات العميل</button></section><section><h4>المنتجات والكميات</h4>${editable(o) ? `<div class="order-item-edits">${(o.order_items || []).map((i) => `<label>${esc(i.product_name)}<input type="number" min="1" max="10000" value="${i.quantity}" data-order-product="${esc(i.product_id || '')}" ${!i.product_id ? 'disabled' : ''}></label>`).join('')}</div><button class="button button-soft" data-action="order-items-save" data-id="${esc(o.id)}">حفظ الكميات وإعادة احتساب السعر</button><small>السعر يعاد احتسابه من قاعدة البيانات. لا يمكن تعديل العناصر بعد تأكيد الطلب.</small>` : '<p class="order-locked">تعديل المنتجات متاح قبل تأكيد الطلب فقط.</p>'}</section></div></details><div class="order-card-foot"><span>الإجمالي <b>${fmt(o.total_amount)}</b></span><span class="delivery-order-label">${o.delivery_mode === 'delivery' ? `توصيل صيدلية: ${fmt(o.delivery_fee)}` : 'استلام من مقر الشركة'}</span><label>تحديث الحالة<select data-order-status="${esc(o.id)}">${Object.entries(
                  statuses,
                )
                  .map(
                    ([v, l]) =>
                      `<option value="${v}" ${v === o.status ? 'selected' : ''}>${l}</option>`,
                  )
                  .join(
                    '',
                  )}</select></label><label class="internal-note-label">ملاحظة داخلية<input type="text" data-order-note="${esc(o.id)}" maxlength="1000" placeholder="اختياري"></label><button class="button button-primary" data-action="order-save" data-id="${esc(o.id)}">حفظ التحديث</button></div></article>`,
            )
            .join('')
        : '<div class="empty-state"><span>▱</span><h3>لا توجد طلبات لهذا الشهر</h3><p>ستظهر الطلبات الجديدة هنا بعد إرسال العملاء لها.</p></div>'
    }</div>`;
  document.querySelector('#orders-month')?.addEventListener('change', (event) => {
    activeOrdersMonth = event.target.value;
    renderOrdersPanel();
  });
  document.querySelector('#order-sort')?.addEventListener('change', (event) => {
    activeOrderSort = event.target.value;
    renderOrdersPanel();
  });
}
async function renderProductsPanel() {
  activeAdminProducts = await listAdminProducts();
  const categoryOptions = (await loadCategories())
    .map((c) => `<option value="${esc(c.id)}">${esc(c.name_ar)}</option>`)
    .join('');
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>إدارة المنتجات</h2><p>عدّل التفاصيل والسعر والمخزون، وحدد ترتيب المنتج في الموقع.</p></div><div class="product-heading-actions"><button class="button button-soft" data-action="admin-tab" data-tab="import">معاينة PDF</button><button class="button button-primary" data-action="product-new">＋ منتج جديد</button></div></div><form id="product-form" class="admin-form product-form" hidden><input name="id" type="hidden"><div class="form-title"><h3 id="product-form-title">إضافة منتج</h3><button type="button" class="text-link" data-action="product-cancel">إلغاء</button></div><div class="form-grid"><label>اسم المنتج بالعربية *<input name="name_ar" required maxlength="180"></label><label>التصنيف<select name="category_id"><option value="">بدون تصنيف</option>${categoryOptions}</select></label><label>الكود<input name="code" maxlength="80"></label><label>الباركود<input name="barcode" maxlength="80"></label><label>الشركة المصنعة<input name="manufacturer" maxlength="120"></label><label>السعر بالجنيه *<input name="price" type="number" min="0.01" step="0.01" required></label><label>سعر الخصم<input name="discount_price" type="number" min="0.01" step="0.01"></label><label>الكمية المتاحة *<input name="stock" type="number" min="0" step="1" required></label><label>ترتيب الظهور<input name="sort_order" type="number" min="0" step="1" value="0"></label><label>بداية الخصم<input name="discount_starts_at" type="datetime-local"></label><label>نهاية الخصم<input name="discount_ends_at" type="datetime-local"></label><label class="file-field">صورة المنتج (حتى 4MB)<input name="image" type="file" accept="image/jpeg,image/png,image/webp"></label><label class="wide-field">الوصف<textarea name="description_ar" rows="3" maxlength="1500"></textarea></label><label>عنوان صفحة المنتج في Google<input name="seo_title" maxlength="180" placeholder="اختياري — يُستخدم اسم المنتج تلقائيًا"></label><label class="wide-field">وصف صفحة المنتج في Google<textarea name="seo_description" rows="2" maxlength="320" placeholder="اختياري — يُستخدم وصف المنتج تلقائيًا"></textarea></label><label class="check-filter"><input name="is_active" type="checkbox" checked><span>عرض المنتج في الموقع</span></label></div><button class="button button-primary" type="submit">حفظ المنتج</button></form><div class="product-table-toolbar"><span>ترتيب الجدول</span><select id="product-table-sort"><option value="sort_order">ترتيب الظهور</option><option value="name_ar">الاسم</option><option value="price">السعر</option><option value="stock">المخزون</option></select><small>تغيير الترتيب من هنا للعرض فقط؛ رتّب المنتجات في الموقع من خانة «ترتيب الظهور» عند تعديل المنتج.</small></div><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>المنتج</th><th>التصنيف</th><th>السعر</th><th>المخزون</th><th>الترتيب</th><th>الظهور</th><th></th></tr></thead><tbody id="admin-product-rows">${activeAdminProducts.length ? activeAdminProducts.map(adminProductRow).join('') : '<tr><td colspan="7" class="table-empty">لا توجد منتجات بعد. أضف أول منتج من زر «منتج جديد».</td></tr>'}</tbody></table></div>`;
  document.querySelector('#product-form')?.addEventListener('submit', saveProductForm);
  document.querySelector('#product-table-sort')?.addEventListener('change', (e) => {
    const key = e.target.value;
    const rows = [...activeAdminProducts].sort((a, b) =>
      key === 'name_ar'
        ? String(a.name_ar).localeCompare(String(b.name_ar), 'ar')
        : Number(a[key] || 0) - Number(b[key] || 0),
    );
    document.querySelector('#admin-product-rows').innerHTML = rows.length
      ? rows.map(adminProductRow).join('')
      : '<tr><td colspan="7" class="table-empty">لا توجد منتجات بعد.</td></tr>';
  });
}

async function renderProductReviewsPanel() {
  const reviews = await listAdminProductReviews();
  const pending = reviews.filter((review) => !review.is_published).length;
  document.querySelector('#admin-panel').innerHTML = `
    <div class="panel-heading"><div><h2>تقييمات المنتجات</h2><p>راجع آراء العملاء واعتمد التقييمات المناسبة للظهور في صفحات المنتجات.</p></div><span class="summary-chip">${pending} تقييم قيد المراجعة</span></div>
    <div class="orders-list">${
      reviews.length
        ? reviews
            .map(
              (review) => `
      <article class="order-card product-review-moderation-card">
        <div class="order-card-head"><div><b>${esc(review.products?.name_ar || 'منتج غير متاح')}</b><span class="status-badge ${review.is_published ? 'status-confirmed' : 'status-reviewing'}">${review.is_published ? 'منشور' : 'بانتظار المراجعة'}</span></div><small>${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(review.created_at))}</small></div>
        <p class="product-review-stars" aria-label="${Number(review.rating)} من 5">${'★'.repeat(Number(review.rating))}${'☆'.repeat(5 - Number(review.rating))}</p>
        <p>${esc(review.comment || 'تقييم بدون تعليق')}</p>
        <div class="order-actions">${review.is_published ? `<button class="button button-soft" data-action="review-moderate" data-id="${esc(review.id)}" data-published="false">إخفاء التقييم</button>` : `<button class="button button-primary" data-action="review-moderate" data-id="${esc(review.id)}" data-published="true">اعتماد ونشر</button>`}</div>
      </article>`,
            )
            .join('')
        : '<div class="empty-state"><h3>لا توجد تقييمات حتى الآن</h3><p>ستظهر تقييمات العملاء هنا بعد تطبيق ترحيل التقييمات.</p></div>'
    }</div>`;
}

async function renderOffersPanel() {
  activeAdminProducts = await listAdminProducts();
  const productsWithOffer = activeAdminProducts.filter((p) => p.discount_price != null);
  const options = activeAdminProducts
    .map(
      (p) =>
        `<option value="${esc(p.id)}">${esc(p.name_ar)} · ${fmt(p.price)} · المخزون ${Number(p.stock)}</option>`,
    )
    .join('');
  const localDateTime = (date) =>
    new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const bulkStart = localDateTime(new Date());
  const bulkEnd = localDateTime(new Date(Date.now() + 24 * 60 * 60 * 1000));
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>العروض والخصومات</h2><p>أنشئ عرضًا وحدد سعره وفترته. السعر المخفّض يُحسب مجددًا داخل قاعدة البيانات عند الطلب.</p></div><span class="summary-chip">${productsWithOffer.length} عرضًا مسجلًا</span></div><form id="bulk-offer-form" class="admin-form bulk-offer-form"><div class="form-title"><h3>خصم بنسبة على المنتجات</h3><small>الخصم يبدأ الآن وينتهي افتراضيًا بعد 24 ساعة.</small></div><div class="form-grid"><label>التطبيق على<select name="scope"><option value="all">كل المنتجات</option><option value="selected">منتجات محددة</option></select></label><label>نسبة الخصم %<input name="percentage" type="number" min="1" max="99" step="0.1" required placeholder="مثال 10"></label><label>يبدأ في<input name="starts_at" type="datetime-local" value="${bulkStart}" required></label><label>ينتهي في<input name="ends_at" type="datetime-local" value="${bulkEnd}"></label><label class="wide-field">اختيار المنتجات (استخدم Ctrl أو ⌘ للتحديد المتعدد)<select name="product_ids" multiple size="7">${options}</select></label></div><button class="button button-primary" type="submit">تطبيق الخصم</button></form><form id="offer-form" class="inline-form offer-form"><label>المنتج<select name="product_id" required><option value="">اختر المنتج</option>${options}</select></label><label>سعر العرض بالجنيه<input name="discount_price" type="number" min="0.01" step="0.01" required></label><label>يبدأ في<input name="discount_starts_at" type="datetime-local"></label><label>ينتهي في<input name="discount_ends_at" type="datetime-local"></label><button class="button button-primary" type="submit">حفظ العرض</button></form><div class="offer-admin-list">${productsWithOffer.map((p) => `<article class="offer-admin-card"><div><b>${esc(p.name_ar)}</b><small>السعر الأساسي ${fmt(p.price)} · سعر العرض ${fmt(p.discount_price)} · المخزون ${Number(p.stock)}</small><small>${p.discount_starts_at ? `من ${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(p.discount_starts_at))}` : 'بلا تاريخ بداية'}${p.discount_ends_at ? ` إلى ${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(p.discount_ends_at))}` : ' · بلا تاريخ نهاية'}</small></div><button class="table-action delete-action" data-action="offer-remove" data-id="${esc(p.id)}">إنهاء العرض</button></article>`).join('') || '<div class="empty-state"><span>٪</span><h3>لا توجد عروض مسجلة</h3><p>اختر منتجًا وحدد سعرًا وفترة لعرضه هنا وعلى صفحة الزوار.</p></div>'}</div>`;
  document.querySelector('#offer-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const product = activeAdminProducts.find((row) => row.id === String(data.get('product_id')));
    const discount = Number(data.get('discount_price'));
    const startValue = String(data.get('discount_starts_at') || '');
    const endValue = String(data.get('discount_ends_at') || '');
    if (!product) return showToast('اختر منتجًا صالحًا للعرض.', 'error');
    if (!Number.isFinite(discount) || discount <= 0 || discount >= Number(product.price))
      return showToast('سعر العرض يجب أن يكون أقل من السعر الأساسي وأكبر من صفر.', 'error');
    if (startValue && endValue && new Date(startValue) >= new Date(endValue))
      return showToast('تاريخ نهاية العرض يجب أن يأتي بعد بدايته.', 'error');
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await saveProduct(
        {
          discount_price: discount,
          discount_starts_at: startValue ? new Date(startValue).toISOString() : null,
          discount_ends_at: endValue ? new Date(endValue).toISOString() : null,
        },
        product.id,
      );
      showToast('تم حفظ العرض');
      await renderOffersPanel();
    } catch (error) {
      showToast(error.message || 'تعذر حفظ العرض', 'error');
      button.disabled = false;
    }
  });
  document.querySelector('#bulk-offer-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const percentage = Number(data.get('percentage'));
    const ids =
      data.get('scope') === 'all'
        ? activeAdminProducts.map((product) => product.id)
        : data.getAll('product_ids').map(String);
    if (!ids.length) return showToast('حدد منتجًا واحدًا على الأقل أو اختر كل المنتجات.', 'error');
    if (!Number.isFinite(percentage) || percentage <= 0 || percentage >= 100)
      return showToast('اكتب نسبة خصم بين 1 و99.', 'error');
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const startsAt = data.get('starts_at') ? new Date(data.get('starts_at')).toISOString() : null;
      const endsAt = data.get('ends_at') ? new Date(data.get('ends_at')).toISOString() : null;
      const count = await applyBulkDiscount(ids, percentage, startsAt, endsAt);
      showToast(`تم تطبيق الخصم على ${count} منتج`);
      await renderOffersPanel();
    } catch (error) {
      showToast(error.message || 'تعذر تطبيق الخصم', 'error');
      button.disabled = false;
    }
  });
}
async function renderProductImportPanel() {
  const importCategories = await listAdminCategories();
  categories = importCategories;
  activeAdminProducts = await listAdminProducts();
  const normalize = (value) =>
    String(value || '')
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0640]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const existingNames = new Set(activeAdminProducts.map((product) => normalize(product.name_ar)));
  importCatalogRows.forEach((row) => {
    row.duplicate = existingNames.has(normalize(row.name_ar));
    if (row.name_missing || row.duplicate) row.selected = false;
  });
  const pageValues = [
    ...new Set(importCatalogRows.map((row) => Number(row.source_page) || 1)),
  ].sort((a, b) => a - b);
  if (!pageValues.length) pageValues.push(1);
  if (!pageValues.includes(activeImportPage)) activeImportPage = pageValues[0];
  const pageCounts = Object.fromEntries(
    pageValues.map((page) => [
      page,
      importCatalogRows.filter((row) => row.source_page === page).length,
    ]),
  );
  const categoryOptions = (selected) =>
    `<option value="" ${selected ? '' : 'selected'}>اختر التصنيف</option>${importCategories.map((category) => `<option value="${esc(category.name_ar)}" ${category.name_ar === selected ? 'selected' : ''}>${esc(category.name_ar)}</option>`).join('')}`;
  const renderPage = () => {
    const pageRows = importCatalogRows
      .map((row, index) => ({ ...row, index }))
      .filter((row) => row.source_page === activeImportPage);
    const count = document.querySelector('#import-page-count');
    if (count) count.textContent = `${pageCounts[activeImportPage] || 0} منتج`;
    const pageText = importPdfPageTexts.find((entry) => entry.page === activeImportPage);
    const textDetails = document.querySelector('#import-page-text-details');
    if (textDetails) {
      textDetails.hidden = !pageText;
      textDetails.querySelector('summary').textContent = pageText
        ? `عرض النص المستخرج من صفحة ${activeImportPage} · ${pageText.mode}`
        : '';
      textDetails.querySelector('pre').textContent = pageText?.text || '';
    }
    const tableBody = document.querySelector('#import-product-rows');
    if (tableBody)
      tableBody.innerHTML =
        pageRows
          .map(
            (row) =>
              `<tr class="${row.name_missing || row.duplicate || row.price_needs_review ? 'import-row-review' : ''}"><td><input type="checkbox" aria-label="اختيار المنتج ${row.index + 1}" data-import-index="${row.index}" data-import-field="selected" ${row.selected ? 'checked' : ''} ${row.name_missing || row.duplicate || row.imported ? 'disabled' : ''}></td><td><input data-import-index="${row.index}" data-import-field="name_ar" value="${esc(row.name_ar)}" maxlength="180" placeholder="اكتب اسم المنتج"></td><td><input data-import-index="${row.index}" data-import-field="price" type="number" min="0.01" step="0.01" value="${Number(row.price) || ''}" placeholder="سعر المستهلك"></td><td><select data-import-index="${row.index}" data-import-field="category_name">${categoryOptions(row.category_name)}</select></td><td><input data-import-index="${row.index}" data-import-field="stock" type="number" min="0" step="1" value="${Number(row.stock) || 0}"></td><td><label class="import-image-picker">صورة<input data-import-index="${row.index}" data-import-field="image_file" type="file" accept="image/jpeg,image/png,image/webp"></label><small data-import-image-name="${row.index}">${esc(row.image_file?.name || 'اختياري')}</small></td><td><small>صفحة ${row.source_page}${row.source_mode ? ` · ${row.source_mode}` : ''}${row.confidence != null ? ` · دقة القراءة ${Math.round(row.confidence)}%` : ''}${row.name_missing ? ' · اكتب الاسم' : row.duplicate ? ' · موجود بالفعل' : row.price_needs_review ? ' · راجع سعر المستهلك' : ' · راجع الاسم'}</small><button type="button" class="table-action import-row-delete" data-action="import-row-delete" data-import-index="${row.index}">حذف الصف</button></td></tr>`,
          )
          .join('') ||
        '<tr><td colspan="7" class="table-empty">لا توجد منتجات في هذه الصفحة. أضف صفًا يدويًا أو ارفع ملف PDF.</td></tr>';
  };
  const selectedCount = importCatalogRows.filter((row) => row.selected).length;
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>إضافة المنتجات من ملف PDF</h2><p>${importCatalogRows.length} صفًا للمراجعة. لا يتم استيراد أي منتج تلقائيًا؛ راجع البيانات قبل الحفظ.</p></div><span class="summary-chip">${selectedCount} محدد</span></div><div class="import-pdf-controls"><label class="import-pdf-file-label">رفع ملف PDF<input id="import-pdf-file" type="file" accept="application/pdf,.pdf"></label><button class="button button-soft" data-action="import-add-manual">إضافة منتج يدوي</button> <div class="import-pdf-progress-wrap"><progress id="import-pdf-progress" max="1" value="${importPdfProgress}"></progress><small id="import-pdf-status" role="status">${esc(importPdfStatus)}</small></div></div><div class="import-preview-note"><b>راجع قبل الاستيراد</b><p>تقدر تعدل الاسم والسعر والتصنيف والكمية بنفسك. ملف PDF لا يحتوي صورًا فردية؛ ارفع صورة المنتج الأصلية من عمود الصورة أو بعد الإضافة. قراءة OCR مساعدة وتحتاج مراجعة.</p>${importPdfWarnings.map((warning) => `<p class="import-pdf-warning">${esc(warning)}</p>`).join('')}</div><details id="import-page-text-details" class="import-page-text-details" hidden><summary></summary><pre></pre></details><div class="import-preview-toolbar"><label>صفحة PDF<select id="import-page">${pageValues.map((page) => `<option value="${page}" ${page === activeImportPage ? 'selected' : ''}>صفحة ${page} · ${pageCounts[page]} منتج</option>`).join('')}</select></label><span id="import-page-count"></span><button class="button button-soft" data-action="import-select-page" data-selected="true">اختيار الصفحة</button><button class="button button-ghost" data-action="import-select-page" data-selected="false">إلغاء اختيار الصفحة</button><button class="button button-primary" data-action="import-save" ${selectedCount ? '' : 'disabled'}>إضافة المحدد وإتاحته للطلب (${selectedCount})</button></div><div class="admin-table-wrap import-preview-table"><table class="admin-table"><thead><tr><th>اختيار</th><th>اسم المنتج</th><th>سعر المستهلك</th><th>التصنيف</th><th>الكمية</th><th>صورة أصلية</th><th>المراجعة والحذف</th></tr></thead><tbody id="import-product-rows"></tbody></table></div>`;
  renderPage();
  document.querySelector('#import-page')?.addEventListener('change', (event) => {
    activeImportPage = Number(event.target.value);
    renderPage();
  });
  const updateRow = (event) => {
    const field = event.target.dataset.importField;
    const row = importCatalogRows[Number(event.target.dataset.importIndex)];
    if (!row || !field) return;
    if (field === 'image_file') {
      row.image_file = event.target.files?.[0] || null;
      const note = document.querySelector(
        `[data-import-image-name="${Number(event.target.dataset.importIndex)}"]`,
      );
      if (note) note.textContent = row.image_file?.name || 'اختياري';
      return;
    }
    row[field] =
      field === 'selected'
        ? event.target.checked
        : field === 'price' || field === 'stock'
          ? Number(event.target.value)
          : event.target.value;
    if (field === 'name_ar') {
      row.name_missing =
        !normalize(row.name_ar) || normalize(row.name_ar).startsWith('[راجع الاسم');
      row.duplicate = existingNames.has(normalize(row.name_ar));
      if (row.name_missing || row.duplicate) row.selected = false;
      const checkbox = document.querySelector(
        `[data-import-index="${Number(event.target.dataset.importIndex)}"][data-import-field="selected"]`,
      );
      if (checkbox) {
        checkbox.disabled = row.name_missing || row.duplicate || row.imported;
        checkbox.checked = row.selected;
      }
    }
    const count = importCatalogRows.filter((item) => item.selected).length;
    const chip = document.querySelector('.panel-heading .summary-chip');
    if (chip) chip.textContent = `${count} محدد`;
    const importButton = document.querySelector('[data-action="import-save"]');
    if (importButton) {
      importButton.disabled = count === 0;
      importButton.textContent = `إضافة المحدد وإتاحته للطلب (${count})`;
    }
  };
  document.querySelector('#import-product-rows')?.addEventListener('input', updateRow);
  document.querySelector('#import-product-rows')?.addEventListener('change', updateRow);
  document.querySelector('#import-pdf-file')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const status = document.querySelector('#import-pdf-status');
    const progress = document.querySelector('#import-pdf-progress');
    event.target.disabled = true;
    importPdfStatus = 'جارٍ فتح الملف…';
    importPdfProgress = 0;
    if (status) status.textContent = importPdfStatus;
    if (progress) progress.value = importPdfProgress;
    try {
      const { extractProductRowsFromPdf } = await import('./lib/pdf-catalog-import.js');
      const result = await extractProductRowsFromPdf(file, importCategories, (state) => {
        importPdfStatus = state.message;
        if (status) status.textContent = importPdfStatus;
        if (progress && state.total)
          importPdfProgress =
            state.stage === 'ocr' && Number.isFinite(state.progress)
              ? Math.min(1, (state.page - 1 + state.progress) / state.total)
              : Math.min(1, (state.page || 0) / state.total);
        if (progress) progress.value = importPdfProgress;
      });
      if (!result.rows.length)
        throw new Error(
          'لم أجد صفوفًا واضحة فيها اسم صنف وسعر. اكتب المنتجات يدويًا أو راجع النص المستخرج.',
        );
      importCatalogRows = result.rows;
      importPdfPageTexts = result.pageTexts;
      importPdfWarnings = result.warnings;
      activeImportPage = 1;
      importPdfProgress = 1;
      importPdfStatus = `تمت قراءة ${result.rows.length} صفًا من ${result.pageCount} صفحة؛ راجعها قبل الاستيراد.`;
      showToast(
        `تمت قراءة ${importCatalogRows.length} صفًا من ${result.pageCount} صفحة · راجع الأسماء والسعر قبل الحفظ`,
      );
      await renderProductImportPanel();
    } catch (error) {
      importPdfStatus = error.message || 'تعذرت قراءة الملف.';
      if (status) status.textContent = importPdfStatus;
      showToast(error.message || 'تعذرت قراءة ملف PDF', 'error');
      event.target.disabled = false;
    }
  });
}

async function renderInventoryPanel() {
  activeAdminProducts = await listAdminProducts();
  const movements = await listInventoryMovements();
  const options = activeAdminProducts
    .map(
      (p) => `<option value="${esc(p.id)}">${esc(p.name_ar)} · المتاح ${Number(p.stock)}</option>`,
    )
    .join('');
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>إدارة المخزون</h2><p>حدّث الكمية المتاحة وسجّل سبب التعديل. كل تغيير يُحفظ في سجل التدقيق.</p></div><span class="summary-chip">${activeAdminProducts.length} منتج</span></div><form id="inventory-form" class="inline-form inventory-form"><label>المنتج<select name="product_id" required><option value="">اختر المنتج</option>${options}</select></label><label>الكمية الجديدة<input name="new_stock" type="number" min="0" max="10000000" step="1" required></label><label>سبب التعديل<input name="reason" maxlength="100" required placeholder="استلام شحنة، جرد، تصحيح"></label><button class="button button-primary" type="submit">حفظ كمية المخزون</button></form><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>المنتج</th><th>الكمية الحالية</th><th>آخر تحديث للمخزون</th><th>الحركة</th><th>التاريخ</th></tr></thead><tbody>${movements.map((m) => `<tr><td>${esc(m.products?.name_ar || 'منتج محذوف')}</td><td>${Number(m.new_stock)}</td><td>${Number(m.old_stock)} ← ${Number(m.new_stock)}</td><td>${esc(m.reason || 'تعديل يدوي')}</td><td>${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(m.created_at))}</td></tr>`).join('') || '<tr><td colspan="5" class="table-empty">لا توجد حركات مخزون مسجلة بعد.</td></tr>'}</tbody></table></div>`;
  document.querySelector('#inventory-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await adjustProductStock(
        String(data.get('product_id')),
        Number(data.get('new_stock')),
        String(data.get('reason')).trim(),
      );
      showToast('تم تحديث المخزون وإضافة سجل الحركة');
      await renderInventoryPanel();
    } catch (error) {
      showToast(error.message || 'تعذر تحديث المخزون', 'error');
      button.disabled = false;
    }
  });
}
async function renderCategoriesPanel() {
  categories = await listAdminCategories();
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>التصنيفات</h2><p>غيّر أسماء الأقسام وترتيب ظهورها في الموقع.</p></div></div><form id="category-form" class="inline-form"><input name="id" type="hidden"><label>اسم التصنيف<input name="name_ar" maxlength="100" required></label><label>وصف مختصر<input name="description_ar" maxlength="250"></label><label>عنوان التصنيف في Google<input name="seo_title" maxlength="180" placeholder="اختياري"></label><label>وصف التصنيف في Google<input name="seo_description" maxlength="320" placeholder="اختياري"></label><label>ترتيب الظهور<input name="sort_order" type="number" min="0" step="1" value="0"></label><button class="button button-primary">حفظ التصنيف</button></form><div class="category-admin-list">${categories.map((c) => `<div class="${c.is_active ? '' : 'category-disabled'}"><span class="category-icon">◇</span><b>${esc(c.name_ar)}</b><small>${esc(c.description_ar || '')}</small><span class="category-count">ترتيب ${Number(c.sort_order)} · ${c.is_active ? 'نشط' : 'مخفي'}</span><button class="table-action" data-action="category-edit" data-id="${esc(c.id)}">تعديل</button><button class="table-action" data-action="category-toggle" data-id="${esc(c.id)}" data-active="${c.is_active}">${c.is_active ? 'إخفاء' : 'إظهار'}</button></div>`).join('') || '<div class="empty-state"><p>لا توجد تصنيفات بعد.</p></div>'}</div>`;
  document.querySelector('#category-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const d = new FormData(e.currentTarget);
      const id = String(d.get('id') || '');
      await saveCategory(
        {
          name_ar: String(d.get('name_ar')).trim(),
          description_ar: String(d.get('description_ar') || '').trim() || null,
          seo_title: String(d.get('seo_title') || '').trim() || null,
          seo_description: String(d.get('seo_description') || '').trim() || null,
          sort_order: Number(d.get('sort_order') || 0),
        },
        id || null,
      );
      showToast(id ? 'تم تعديل التصنيف' : 'تمت إضافة التصنيف');
      await renderCategoriesPanel();
    } catch (error) {
      showToast(error.message, 'error');
    }
  });
}
async function renderSettingsPanel() {
  const { data, error } = await supabase
    .from('site_public_settings')
    .select('*')
    .eq('id', 1)
    .single();
  if (error) throw error;
  settings = data;
  const sectionNames = {
    hero: 'مقدمة الصفحة',
    trust: 'شريط المميزات',
    catalog: 'المنتجات والبحث',
    about: 'نبذة الشركة',
    contact: 'التواصل',
  };
  const sectionOrder = data.section_order || ['hero', 'trust', 'catalog', 'about', 'contact'];
  const orderControls = sectionOrder
    .map(
      (key, index) =>
        `<div class="section-order-item"><span class="section-order-index">${String(index + 1).padStart(2, '0')}</span><b>${sectionNames[key] || key}</b><div><button type="button" data-action="section-move" data-section="${esc(key)}" data-direction="-1" aria-label="تحريك ${esc(sectionNames[key] || key)} لأعلى">↑</button><button type="button" data-action="section-move" data-section="${esc(key)}" data-direction="1" aria-label="تحريك ${esc(sectionNames[key] || key)} لأسفل">↓</button></div></div>`,
    )
    .join('');
  const designKeys = ['hero', 'trust', 'catalog', 'about', 'contact'];
  const designColors = {
    hero: ['#f3f8fa', '#173d58'],
    trust: ['#ffffff', '#173d58'],
    catalog: ['#fbfdfe', '#173d58'],
    about: ['#123f58', '#ffffff'],
    contact: ['#ffffff', '#173d58'],
  };
  const siteDesign = data.site_design || {};
  const designMarkup = `<section class="homepage-style-panel"><h3 class="settings-group-title">تصميم أقسام الصفحة الرئيسية</h3><p class="field-help">فعّل التخصيص لكل قسم لتغيير الخلفية ولون النص والحجم والمحاذاة. ترتيب الأقسام من القائمة أعلاه.</p><div class="homepage-style-grid">${designKeys
    .map((key) => {
      const item = siteDesign[key] || {};
      return `<fieldset class="homepage-style-item"><legend>${sectionNames[key]}</legend><label class="check-filter"><input name="design_enabled_${key}" type="checkbox" ${['background', 'text', 'font_scale', 'align'].some((field) => item[field] !== undefined) ? 'checked' : ''}><span>تخصيص هذا القسم</span></label><label class="check-filter"><input name="section_visible_${key}" type="checkbox" ${item.visible === false ? '' : 'checked'}><span>عرض القسم</span></label><div class="form-grid"><label>الخلفية<input name="design_bg_${key}" type="color" value="${/^#[0-9a-f]{6}$/i.test(item.background || '') ? item.background : designColors[key][0]}"></label><label>لون النص<input name="design_text_${key}" type="color" value="${/^#[0-9a-f]{6}$/i.test(item.text || '') ? item.text : designColors[key][1]}"></label><label>حجم الخط %<input name="design_size_${key}" type="number" min="85" max="125" step="1" value="${Math.min(125, Math.max(85, Number(item.font_scale) || 100))}"></label><label>محاذاة النص<select name="design_align_${key}"><option value="right" ${item.align === 'left' || item.align === 'center' ? '' : 'selected'}>يمين</option><option value="center" ${item.align === 'center' ? 'selected' : ''}>وسط</option><option value="left" ${item.align === 'left' ? 'selected' : ''}>يسار</option></select></label></div></fieldset>`;
    })
    .join('')}</div></section>`;
  const groups = [
    {
      title: 'مقدمة الصفحة',
      fields: [
        { key: 'hero_eyebrow', label: 'النص الصغير فوق العنوان', max: 120 },
        { key: 'tagline', label: 'العنوان الرئيسي', max: 180 },
        { key: 'hero_highlight', label: 'تكملة العنوان', max: 180 },
        { key: 'hero_intro', label: 'وصف الصفحة الرئيسية', max: 600, rows: 3, wide: true },
        {
          key: 'hero_text_side',
          label: 'موضع نص المقدمة',
          options: [
            ['right', 'يمين الصفحة'],
            ['left', 'يسار الصفحة'],
          ],
        },
        { key: 'hero_products_button', label: 'زر تصفح المنتجات', max: 80 },
        { key: 'hero_account_button', label: 'زر الطلب المباشر', max: 100 },
        { key: 'hero_proof_title', label: 'عنوان المعلومة الأولى', max: 80 },
        { key: 'hero_proof_text', label: 'نص المعلومة الأولى', max: 120 },
        { key: 'hero_review_title', label: 'عنوان المعلومة الثانية', max: 80 },
        { key: 'hero_review_text', label: 'نص المعلومة الثانية', max: 120 },
      ],
    },
    {
      title: 'شريط المميزات',
      fields: [1, 2, 3, 4].flatMap((i) => [
        { key: `trust_${i}_title`, label: `عنوان الميزة ${i}`, max: 80 },
        { key: `trust_${i}_text`, label: `وصف الميزة ${i}`, max: 120 },
      ]),
    },
    {
      title: 'قسم المنتجات والبحث',
      fields: [
        { key: 'catalog_eyebrow', label: 'النص الصغير', max: 80 },
        { key: 'catalog_heading', label: 'عنوان القسم', max: 120 },
        { key: 'catalog_highlight', label: 'الكلمة المميزة', max: 120 },
        { key: 'catalog_intro', label: 'وصف القسم', max: 240, wide: true },
        { key: 'catalog_search_placeholder', label: 'النص داخل مربع البحث', max: 120, wide: true },
      ],
    },
    {
      title: 'نبذة الشركة',
      fields: [
        { key: 'about_eyebrow', label: 'النص الصغير', max: 80 },
        { key: 'about_heading', label: 'عنوان القسم', max: 160 },
        { key: 'about_text', label: 'نبذة الشركة', max: 800, rows: 3, wide: true },
        { key: 'about_button', label: 'نص زر التواصل', max: 80 },
      ],
    },
    {
      title: 'قسم التواصل',
      fields: [
        { key: 'contact_eyebrow', label: 'النص الصغير', max: 80 },
        { key: 'contact_heading', label: 'بداية العنوان', max: 100 },
        { key: 'contact_highlight', label: 'تكملة العنوان', max: 100 },
        { key: 'contact_text', label: 'وصف التواصل', max: 400, rows: 2, wide: true },
      ],
    },
  ];
  const contentKeys = groups.flatMap((group) => group.fields.map((field) => field.key));
  const renderFields = (fields) =>
    fields
      .map(
        (field) =>
          `<label class="${field.wide ? 'wide-field' : ''}">${field.label}${field.options ? `<select name="${field.key}">${field.options.map(([value, label]) => `<option value="${value}" ${data[field.key] === value ? 'selected' : ''}>${label}</option>`).join('')}</select>` : field.rows ? `<textarea name="${field.key}" rows="${field.rows}" maxlength="${field.max}">${esc(data[field.key] || '')}</textarea>` : `<input name="${field.key}" maxlength="${field.max}" value="${esc(data[field.key] || '')}">`}</label>`,
      )
      .join('');
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>إعدادات الموقع</h2><p>عدّل الهوية والمحتوى والتوصيل من لوحة الشركة.</p></div></div><section class="section-order-panel"><div><h3>ترتيب أقسام الصفحة</h3><p>استخدم الأسهم لتغيير مكان القسم. يحفظ الموقع الترتيب ويعرضه للزوار بعد العودة للصفحة.</p></div><div class="section-order-list">${orderControls}</div></section><form id="settings-form" class="admin-form settings-form"><h3 class="settings-group-title">الهوية</h3><div class="form-grid"><label>اسم الشركة<input name="company_name" required maxlength="140" value="${esc(data.company_name || '')}"></label><label>اسم الطبيب<input name="doctor_name" required maxlength="140" value="${esc(data.doctor_name || '')}"></label><label class="wide-field">شعار الشركة (JPG أو PNG أو WebP، حتى 4MB)<input name="logo" type="file" accept="image/jpeg,image/png,image/webp"></label><label class="logo-preview-field">الشعار الحالي${brandLogoMarkup('settings-logo-preview')}</label><label class="wide-field">شريط الإعلان<input name="announcement" maxlength="180" value="${esc(data.announcement || '')}"></label></div><h3 class="settings-group-title">التوصيل والأسعار</h3><div class="form-grid"><label>رسوم توصيل الصيدليات بالجنيه<input name="pharmacy_delivery_fee" type="number" min="0" max="1000000" step="0.01" value="${Number(data.pharmacy_delivery_fee || 0)}"></label><p class="field-help">التوصيل للصيدليات فقط. حساب الموزع يُسجّل للاستلام من مقر الشركة بلا رسوم توصيل.</p></div>${groups.map((group) => `<h3 class="settings-group-title">${group.title}</h3><div class="form-grid">${renderFields(group.fields)}</div>`).join('')}${designMarkup}<h3 class="settings-group-title">بيانات التواصل</h3><div class="form-grid"><label>رقم الهاتف<input name="phone" maxlength="40" value="${esc(data.phone || '')}"></label><label>رقم واتساب الرسمي<input name="whatsapp_number" inputmode="tel" maxlength="24" value="${esc(data.whatsapp_number || '')}" placeholder="رقم الشركة مع مفتاح الدولة"></label><label>رسالة الترحيب لواتساب<input name="whatsapp_welcome" maxlength="240" value="${esc(data.whatsapp_welcome || '')}"></label><label class="wide-field">العنوان<input name="address" maxlength="240" value="${esc(data.address || '')}"></label></div><h3 class="settings-group-title">موقع الشركة الجغرافي</h3><p class="field-help">ابحث عن عنوان الشركة، ثم اضغط على الخريطة أو حرّك الدبوس إلى المكان الدقيق. قرّب الخريطة قبل الاختيار.</p><div class="location-picker-toolbar"><label>عنوان البحث<input id="company-location-query" type="search" maxlength="240" value="${esc(data.address || '')}" placeholder="القرية، الشارع، أو معلم قريب"></label><button type="button" id="company-location-search" class="button button-soft">بحث على الخريطة</button><button type="button" id="company-location-clear" class="button button-ghost">مسح الموقع</button></div><small id="company-location-status" class="map-picker-status" role="status">اكتب العنوان واضغط بحث، أو اختر النقطة مباشرةً.</small><div id="company-map-picker" class="company-map-picker" role="application" aria-label="خريطة اختيار موقع الشركة"></div><p id="company-map-coordinates" class="map-picker-coordinates">${data.location_latitude != null && data.location_longitude != null ? `الموقع المحفوظ: ${Number(data.location_latitude).toFixed(6)}، ${Number(data.location_longitude).toFixed(6)}` : 'لم يتم اختيار الموقع بعد.'}</p><input type="hidden" name="location_latitude" value="${data.location_latitude ?? ''}"><input type="hidden" name="location_longitude" value="${data.location_longitude ?? ''}"><div id="settings-map-preview" class="settings-map-preview">${companyMapUrl() ? `<iframe title="معاينة موقع الشركة" src="https://maps.google.com/maps?q=${Number(data.location_latitude)},${Number(data.location_longitude)}&z=15&output=embed" loading="lazy"></iframe><a href="${companyMapUrl()}" target="_blank" rel="noopener noreferrer">فتح الموقع على الخريطة ↗</a>` : '<p>أدخل خط العرض والطول لعرض موقع الشركة على الخريطة.</p>'}</div><button class="button button-primary" type="submit">حفظ التغييرات</button></form>`;
  const { default: L } = await import('leaflet');
  await import('leaflet/dist/leaflet.css');
  const settingsForm = document.querySelector('#settings-form');
  const refreshMapPreview = () => {
    const lat = Number(settingsForm.elements.location_latitude.value);
    const lon = Number(settingsForm.elements.location_longitude.value);
    const preview = document.querySelector('#settings-map-preview');
    if (
      !settingsForm.elements.location_latitude.value ||
      !settingsForm.elements.location_longitude.value ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      preview.innerHTML = '<p>أدخل خط العرض والطول لعرض موقع الشركة على الخريطة.</p>';
      return;
    }
    preview.innerHTML = `<iframe title="معاينة موقع الشركة" src="https://maps.google.com/maps?q=${lat},${lon}&z=15&output=embed" loading="lazy"></iframe><a href="https://www.google.com/maps?q=${lat},${lon}" target="_blank" rel="noopener noreferrer">فتح الموقع على الخريطة ↗</a>`;
  };
  const latitudeField = settingsForm.elements.location_latitude;
  const longitudeField = settingsForm.elements.location_longitude;
  const mapStatus = document.querySelector('#company-location-status');
  const mapCoordinates = document.querySelector('#company-map-coordinates');
  const savedLatitude = Number(latitudeField.value);
  const savedLongitude = Number(longitudeField.value);
  const hasSavedLocation =
    latitudeField.value !== '' &&
    longitudeField.value !== '' &&
    Number.isFinite(savedLatitude) &&
    Number.isFinite(savedLongitude);
  const initialCenter = hasSavedLocation ? [savedLatitude, savedLongitude] : [26.5, 31.5];
  const map = L.map('company-map-picker', { scrollWheelZoom: true }).setView(
    initialCenter,
    hasSavedLocation ? 17 : 6,
  );
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
  }).addTo(map);
  let locationMarker = null;
  const updateMarker = (
    lat,
    lon,
    zoom = false,
    message = 'تم تحديد الموقع. حرّك الدبوس أو اضغط على مكان آخر للتعديل.',
  ) => {
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    )
      return;
    latitudeField.value = lat.toFixed(6);
    longitudeField.value = lon.toFixed(6);
    if (!locationMarker) {
      locationMarker = L.marker([lat, lon], { draggable: true }).addTo(map);
      locationMarker.on('dragend', () => {
        const point = locationMarker.getLatLng();
        updateMarker(point.lat, point.lng, false);
      });
    } else locationMarker.setLatLng([lat, lon]);
    if (zoom) map.setView([lat, lon], Math.max(17, map.getZoom()));
    if (mapCoordinates)
      mapCoordinates.textContent = `تم تحديد الموقع: ${lat.toFixed(6)}، ${lon.toFixed(6)} · حرّك الدبوس للتدقيق`;
    if (mapStatus) mapStatus.textContent = message;
    refreshMapPreview();
  };
  if (hasSavedLocation)
    updateMarker(
      savedLatitude,
      savedLongitude,
      false,
      'هذا هو الموقع المحفوظ. حرّك الدبوس أو اضغط لاختيار نقطة أدق.',
    );
  map.on('click', (event) => updateMarker(event.latlng.lat, event.latlng.lng, false));
  requestAnimationFrame(() => map.invalidateSize());
  const geocodeCache = new Map();
  let lastGeocodeRequest = 0;
  document.querySelector('#company-location-search')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const query = document.querySelector('#company-location-query')?.value.trim();
    if (!query) {
      if (mapStatus) mapStatus.textContent = 'اكتب اسم القرية أو الشارع أو معلمًا قريبًا أولًا.';
      return;
    }
    if (Date.now() - lastGeocodeRequest < 1100 && !geocodeCache.has(query.toLowerCase())) {
      if (mapStatus) mapStatus.textContent = 'انتظر لحظة قبل إجراء بحث جديد.';
      return;
    }
    button.disabled = true;
    if (mapStatus) mapStatus.textContent = 'جارٍ البحث عن أقرب مكان مطابق…';
    try {
      const broaderLocation = query.split(/\s+(?:شارع|شرق|غرب|قدام|بجوار|أمام)\s+/)[0].trim();
      const fallbackQuery =
        /شطورة/.test(query) && !/سوهاج/.test(query)
          ? 'شطورة سوهاج مصر'
          : broaderLocation && broaderLocation !== query
            ? `${broaderLocation} مصر`
            : '';
      const variants = [query, ...(fallbackQuery ? [fallbackQuery] : [])];
      let result = null;
      let usedFallback = false;
      for (const [index, variant] of variants.entries()) {
        const cacheKey = variant.toLowerCase();
        result = geocodeCache.get(cacheKey) || null;
        if (!result) {
          const wait = 1100 - (Date.now() - lastGeocodeRequest);
          if (lastGeocodeRequest && wait > 0)
            await new Promise((resolve) => setTimeout(resolve, wait));
          lastGeocodeRequest = Date.now();
          const response = await fetch(
            `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=eg&q=${encodeURIComponent(variant)}`,
            { headers: { Accept: 'application/json' } },
          );
          if (!response.ok)
            throw new Error(
              'خدمة البحث عن العنوان غير متاحة الآن. حرّك الخريطة وحدد الموقع يدويًا.',
            );
          const matches = await response.json();
          result = matches[0] || null;
          if (result) geocodeCache.set(cacheKey, result);
        }
        if (result) {
          usedFallback = index > 0;
          break;
        }
      }
      if (!result)
        throw new Error(
          'لم نعثر على العنوان. جرّب اسم القرية والمحافظة أو كبّر الخريطة وحدد المكان يدويًا.',
        );
      updateMarker(
        Number(result.lat),
        Number(result.lon),
        true,
        usedFallback
          ? 'ظهر موقع القرية تقريبيًا؛ قرّب الخريطة وحرّك الدبوس إلى الشركة.'
          : 'نتيجة العنوان تقريبية؛ راجع الدبوس وحرّكه لنقطة الشركة الدقيقة.',
      );
    } catch (error) {
      if (mapStatus) mapStatus.textContent = error.message || 'تعذر البحث عن العنوان.';
    } finally {
      button.disabled = false;
    }
  });
  document.querySelector('#company-location-clear')?.addEventListener('click', () => {
    latitudeField.value = '';
    longitudeField.value = '';
    if (locationMarker) {
      locationMarker.remove();
      locationMarker = null;
    }
    if (mapCoordinates) mapCoordinates.textContent = 'لم يتم اختيار الموقع بعد.';
    if (mapStatus) mapStatus.textContent = 'اختر نقطة على الخريطة أو ابحث عن العنوان.';
    refreshMapPreview();
  });
  settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const d = new FormData(form);
      const keys = [
        'company_name',
        'doctor_name',
        'announcement',
        ...contentKeys,
        'phone',
        'whatsapp_number',
        'whatsapp_welcome',
        'address',
      ];
      const payload = Object.fromEntries(keys.map((key) => [key, String(d.get(key) || '').trim()]));
      payload.whatsapp_number = normalizedWhatsAppNumber(payload.whatsapp_number);
      payload.pharmacy_delivery_fee = Number(d.get('pharmacy_delivery_fee') || 0);
      if (!Number.isFinite(payload.pharmacy_delivery_fee) || payload.pharmacy_delivery_fee < 0)
        throw new Error('رسوم التوصيل يجب أن تكون رقمًا موجبًا أو صفرًا.');
      const latitude = String(d.get('location_latitude') || '').trim();
      const longitude = String(d.get('location_longitude') || '').trim();
      if (Boolean(latitude) !== Boolean(longitude))
        throw new Error('أدخل خط العرض وخط الطول معًا لتحديد موقع الشركة.');
      if (latitude) {
        payload.location_latitude = Number(latitude);
        payload.location_longitude = Number(longitude);
        if (
          !Number.isFinite(payload.location_latitude) ||
          payload.location_latitude < -90 ||
          payload.location_latitude > 90 ||
          !Number.isFinite(payload.location_longitude) ||
          payload.location_longitude < -180 ||
          payload.location_longitude > 180
        )
          throw new Error('إحداثيات موقع الشركة غير صحيحة.');
      } else {
        payload.location_latitude = null;
        payload.location_longitude = null;
      }
      payload.site_design = {};
      for (const key of designKeys) {
        const section = { visible: d.get(`section_visible_${key}`) === 'on' };
        if (d.get(`design_enabled_${key}`) === 'on')
          Object.assign(section, {
            background: String(d.get(`design_bg_${key}`)),
            text: String(d.get(`design_text_${key}`)),
            font_scale: Number(d.get(`design_size_${key}`) || 100),
            align: String(d.get(`design_align_${key}`) || 'right'),
          });
        payload.site_design[key] = section;
      }
      const logo = d.get('logo');
      if (logo?.size) payload.logo_path = await uploadCompanyLogo(logo);
      await saveSettings(payload);
      settings = { ...settings, ...payload };
      document.querySelectorAll('.brand-logo').forEach((img) => {
        img.src = companyLogoUrl(settings.logo_path);
      });
      showToast('تم حفظ إعدادات الموقع والموقع الجغرافي');
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      button.disabled = false;
    }
  });
}
async function renderTeamPanel() {
  const users = await listProfiles();
  const requests = profile?.role === 'owner' ? await listStaffAccessRequests() : [];
  const orgTypes = { pharmacy: 'صيدلية', distributor: 'موزع' };
  const pending = requests.filter((request) => request.status === 'pending');
  document.querySelector('#admin-panel').innerHTML =
    `<div class="panel-heading"><div><h2>طلبات الانضمام للفريق</h2><p>راجع الطلبات ووافق أو ارفض. الموافقة تمنح صلاحية إدارة الطلبات فقط ويمكن تعديلها لاحقًا.</p></div><span class="summary-chip">${pending.length} طلب قيد المراجعة</span></div><div class="orders-list">${pending.map((request) => `<article class="order-card"><div class="order-card-head"><b>${esc(request.full_name)}</b><small>${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(new Date(request.created_at))}</small></div><p>${esc(request.email)} · ${esc(request.phone)}</p><p>${esc(request.message || 'بدون رسالة إضافية')}</p><div class="order-actions"><button class="button button-primary" data-action="review-staff-request" data-id="${esc(request.id)}" data-approved="true">موافقة ومنح صلاحية الطلبات</button><button class="button button-soft" data-action="review-staff-request" data-id="${esc(request.id)}" data-approved="false">رفض الطلب</button></div></article>`).join('') || '<p class="table-empty">لا توجد طلبات انضمام معلّقة.</p>'}</div><div class="panel-heading"><div><h2>إدارة الحسابات والصلاحيات</h2><p>تعديل الأدوار والصلاحيات للحسابات الموجودة.</p></div></div><form id="team-form" class="inline-form"><label>معرّف الحساب (UUID)<input name="user_id" required placeholder="من جدول الحسابات أدناه"></label><label>الدور<select name="role"><option value="staff">موظف</option><option value="customer">عميل</option></select></label><label>الصلاحيات<select name="permissions" multiple size="4"><option value="products.manage">إدارة المنتجات</option><option value="orders.manage">إدارة الطلبات</option><option value="settings.manage">إدارة الإعدادات</option><option value="users.manage">إدارة الفريق</option></select></label><button class="button button-primary">تحديث الدور</button></form><div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>الاسم والمنشأة</th><th>رقم التواصل</th><th>الدور</th><th>اعتماد المنشأة</th><th>الصلاحيات</th><th>معرّف الحساب</th></tr></thead><tbody>${users.map((u) => `<tr><td><b>${esc(u.full_name || '—')}</b><small class="sub-cell">${esc(u.organization_name || '—')} · ${esc(orgTypes[u.organization_type] || '—')}</small></td><td>${esc(u.phone || '—')}</td><td>${u.role === 'owner' ? 'مالك' : u.role === 'staff' ? 'موظف' : 'عميل'}</td><td>${u.role === 'customer' ? `<button class="verify-button ${u.business_verified ? 'verified' : ''}" data-action="verify-user" data-id="${esc(u.id)}" data-verified="${u.business_verified}">${u.business_verified ? 'معتمد · إلغاء' : 'بانتظار الاعتماد · اعتماد'}</button>` : '—'}</td><td>${esc((u.staff_permissions || []).join('، ') || '—')}</td><td class="uuid-cell">${esc(u.id)}</td></tr>`).join('') || '<tr><td colspan="6" class="table-empty">لا توجد حسابات بعد.</td>'}</tbody></table></div>`;
  document.querySelector('#team-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    try {
      await setStaffPermissions(
        String(d.get('user_id')).trim(),
        String(d.get('role')),
        d.getAll('permissions'),
      );
      showToast('تم تحديث صلاحيات الحساب');
      await renderTeamPanel();
    } catch (error) {
      showToast(error.message, 'error');
    }
  });
}
function downloadMonthlyOrdersCsv() {
  const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const rows = [
    ['رقم الطلب', 'التاريخ', 'الحالة', 'الاسم', 'الهاتف', 'العنوان', 'المنتجات', 'الإجمالي'],
    ...activeOrders.map((order) => [
      order.id,
      new Date(order.created_at).toISOString(),
      order.status,
      order.organization_name,
      order.phone,
      order.address,
      (order.order_items || [])
        .map((item) => `${item.product_name} × ${item.quantity}`)
        .join(' | '),
      order.total_amount,
    ]),
  ];
  const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(quote).join(',')).join('\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `one-medical-orders-${activeOrdersMonth}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

async function importSelectedProducts(button) {
  const selected = importCatalogRows.filter((row) => row.selected);
  if (!selected.length) return showToast('اختر المنتجات التي تريد استيرادها.', 'error');
  if (
    selected.some(
      (row) =>
        !row.name_ar.trim() ||
        row.name_missing ||
        !Number.isFinite(Number(row.price)) ||
        Number(row.price) <= 0 ||
        !Number.isInteger(Number(row.stock)) ||
        Number(row.stock) < 0,
    )
  ) {
    return showToast('راجع اسم كل منتج وسعره وكميته قبل الاستيراد.', 'error');
  }
  if (selected.some((row) => !row.category_name))
    return showToast('اختر تصنيفًا لكل منتج محدد.', 'error');
  if (
    selected.some(
      (row) =>
        row.image_file &&
        (!['image/jpeg', 'image/png', 'image/webp'].includes(row.image_file.type) ||
          row.image_file.size > 4 * 1024 * 1024),
    )
  )
    return showToast('صورة المنتج يجب أن تكون JPG أو PNG أو WebP وبحجم لا يتجاوز 4MB.', 'error');
  const importCategories = await listAdminCategories();
  const categoryIds = new Map(importCategories.map((category) => [category.name_ar, category.id]));
  const knownNames = new Set(
    activeAdminProducts.map((product) =>
      String(product.name_ar).toLowerCase().replace(/\s+/g, ' ').trim(),
    ),
  );
  const skipped = selected.filter((row) =>
    knownNames.has(row.name_ar.toLowerCase().replace(/\s+/g, ' ').trim()),
  );
  const rows = selected.filter(
    (row) => !knownNames.has(row.name_ar.toLowerCase().replace(/\s+/g, ' ').trim()),
  );
  if (!rows.length) return showToast('المنتجات المحددة موجودة بالفعل في الكتالوج.', 'error');
  const missingCategories = [
    ...new Set(rows.map((row) => row.category_name).filter((name) => !categoryIds.has(name))),
  ];
  if (missingCategories.length)
    return showToast(`التصنيفات غير موجودة: ${missingCategories.join('، ')}`, 'error');
  const payload = rows.map((row) => ({
    id: crypto.randomUUID(),
    name_ar: row.name_ar.trim(),
    price: Number(row.price),
    category_id: categoryIds.get(row.category_name),
    stock: Number(row.stock),
    sort_order:
      row.source_page * 10000 + row.source_row * 10 + (row.source_side === 'right' ? 1 : 0),
    is_active: true,
  }));
  button.disabled = true;
  button.textContent = 'جارٍ الاستيراد...';
  try {
    await importProductsBatch(payload);
    let imageErrors = 0;
    for (const [index, row] of rows.entries()) {
      if (!row.image_file) continue;
      button.textContent = `تمت الإضافة · رفع الصور ${index + 1}/${rows.length}`;
      try {
        const image_path = await uploadProductImage(row.image_file);
        await saveProduct({ image_path }, payload[index].id);
      } catch {
        imageErrors += 1;
      }
    }
    rows.forEach((row) => {
      row.selected = false;
      row.imported = true;
    });
    showToast(
      `تمت إضافة ${rows.length} منتج وإتاحتها للطلب فورًا${skipped.length ? ` · تم تجاوز ${skipped.length} مكرر` : ''}${imageErrors ? ` · تعذر رفع ${imageErrors} صورة` : ''}`,
    );
    await renderProductImportPanel();
  } catch (error) {
    showToast(error.message || 'تعذر استيراد المنتجات', 'error');
    button.disabled = false;
    button.textContent = 'إضافة المحدد وإتاحته للطلب';
  }
}

async function onAdminClick(e) {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  if (b.dataset.action === 'notifications-toggle') {
    await toggleBrowserNotifications(b);
    return;
  }
  if (b.dataset.action === 'ai-attachment-remove') {
    assistantAttachments.admin.splice(Number(b.dataset.attachmentIndex), 1);
    renderAssistantAttachmentPreview('admin');
    return;
  }
  if (b.dataset.action === 'ai-copy' || b.dataset.action === 'ai-speak') {
    const item = assistantMessages.admin[Number(b.dataset.messageIndex)];
    if (item?.content) {
      if (b.dataset.action === 'ai-copy') {
        try {
          await navigator.clipboard.writeText(item.content);
          showToast('تم نسخ الرد.');
        } catch {
          showToast('تعذر النسخ تلقائيًا.', 'error');
        }
      } else speakAssistantText(item.content);
    }
    return;
  }
  if (b.dataset.action === 'review-moderate') {
    const published = b.dataset.published === 'true';
    b.disabled = true;
    try {
      await setProductReviewPublished(b.dataset.id, published);
      showToast(published ? 'تم اعتماد التقييم ونشره' : 'تم إخفاء التقييم');
      await renderProductReviewsPanel();
    } catch (error) {
      showToast(error.message || 'تعذر تحديث التقييم', 'error');
      b.disabled = false;
    }
    return;
  }
  if (b.dataset.action === 'ai-cancel') {
    const item = assistantMessages.admin[Number(b.dataset.messageIndex)];
    if (item?.action) {
      const action = item.action;
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (token)
          await fetch('/api/ai/admin-action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
            body: JSON.stringify({ event: 'cancelled', action }),
          });
      } catch {
        /* Cancellation remains available even if audit logging is temporarily unavailable. */
      }
      item.action = null;
      item.content += '\\n\\nتم إلغاء الإجراء بناءً على طلبك.';
      renderAssistantThread();
    }
    return;
  }
  if (b.dataset.action === 'ai-confirm') {
    const item = assistantMessages.admin[Number(b.dataset.messageIndex)];
    if (!item?.action || item.actionStatus === 'done') return;
    if (
      !window.confirm(
        'هل توافق على تنفيذ التعديل الموضح بالتفاصيل؟ سيتم التحقق من صلاحياتك قبل الحفظ.',
      )
    )
      return;
    b.disabled = true;
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('انتهت الجلسة. سجّل الدخول مرة تانية.');
      const response = await fetch('/api/ai/admin-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        credentials: 'same-origin',
        body: JSON.stringify({ action: item.action }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'تعذر تنفيذ الإجراء.');
      item.actionStatus = 'done';
      item.content += '\\n\\n' + (result.summary || 'تم التنفيذ والتحقق من الحفظ.');
      showToast(result.summary || 'تم تنفيذ التعديل بنجاح.');
      await renderAdminTab();
    } catch (error) {
      showToast(error.message || 'تعذر تنفيذ الإجراء.', 'error');
      b.disabled = false;
    }
    return;
  }
  if (b.dataset.action === 'admin-ai-open') {
    if (!can('ai.access')) {
      showToast('حسابك لا يملك صلاحية استخدام مساعد الإدارة.', 'error');
      return;
    }
    adminTab = 'ai';
    await renderAdminTab();
    return;
  }
  if (b.dataset.action === 'admin-back') {
    location.hash = '';
    siteShell();
    await runSearch('');
    await renderOffers();
  }
  if (b.dataset.action === 'admin-login') {
    if (!isConfigured) return;
    location.hash = '';
    siteShell();
    renderCategories();
    await runSearch('');
    await renderOffers();
    await openAuth();
  }
  if (b.dataset.action === 'sign-out') {
    b.disabled = true;
    try {
      await signOut();
      session = null;
      profile = null;
      location.hash = '';
      siteShell();
      await runSearch('');
      await renderOffers();
      showToast('تم تسجيل الخروج');
    } catch (error) {
      showToast(error.message, 'error');
      b.disabled = false;
    }
  }
  if (b.dataset.action === 'admin-tab') {
    adminTab = b.dataset.tab;
    await renderAdminTab();
  }
  if (b.dataset.action === 'orders-export') downloadMonthlyOrdersCsv();
  if (b.dataset.action === 'import-select-page') {
    const selected = b.dataset.selected === 'true';
    importCatalogRows
      .filter((row) => row.source_page === activeImportPage)
      .forEach((row) => {
        row.selected = selected && !row.name_missing && !row.duplicate && !row.imported;
      });
    await renderProductImportPanel();
  }
  if (b.dataset.action === 'import-add-manual') {
    const pageRows = importCatalogRows.filter((row) => row.source_page === activeImportPage);
    const nextRow = Math.max(0, ...pageRows.map((row) => Number(row.source_row) || 0)) + 1;
    importCatalogRows.push({
      name_ar: '',
      price: '',
      category_name: categories[0]?.name_ar || '',
      stock: 0,
      source_page: activeImportPage,
      source_side: 'manual',
      source_row: nextRow,
      selected: false,
      name_missing: true,
      name_needs_review: true,
    });
    await renderProductImportPanel();
    const newRow = importCatalogRows.length - 1;
    const input = document.querySelector(
      `[data-import-index="${newRow}"][data-import-field="name_ar"]`,
    );
    input?.focus();
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (b.dataset.action === 'import-row-delete') {
    const row = importCatalogRows[Number(b.dataset.importIndex)];
    if (row) {
      importCatalogRows.splice(Number(b.dataset.importIndex), 1);
      await renderProductImportPanel();
      showToast('تم حذف الصف من المعاينة');
    }
  }
  if (b.dataset.action === 'import-save') await importSelectedProducts(b);
  if (b.dataset.action === 'order-save') {
    const id = b.dataset.id;
    const status = document.querySelector(`[data-order-status="${CSS.escape(id)}"]`).value;
    const note = document.querySelector(`[data-order-note="${CSS.escape(id)}"]`).value;
    b.disabled = true;
    try {
      await changeOrderStatus(id, status, note);
      showToast('تم تحديث حالة الطلب وتسجيل التغيير');
      await renderOrdersPanel();
    } catch (error) {
      showToast(error.message, 'error');
      b.disabled = false;
    }
  }
  if (b.dataset.action === 'order-details-save') {
    const id = b.dataset.id;
    const card = b.closest('.order-card');
    const get = (key) => card.querySelector(`[data-detail="${key}"]`).value;
    b.disabled = true;
    try {
      await updateOrderDetails(id, {
        organization_name: get('organization_name'),
        phone: get('phone'),
        address: get('address'),
        customer_note: get('customer_note'),
      });
      showToast('تم تحديث بيانات العميل وتسجيل التعديل');
      await renderOrdersPanel();
    } catch (error) {
      showToast(error.message, 'error');
      b.disabled = false;
    }
  }
  if (b.dataset.action === 'order-items-save') {
    const id = b.dataset.id;
    const card = b.closest('.order-card');
    const fields = [...card.querySelectorAll('[data-order-product]')];
    if (fields.some((field) => !field.dataset.orderProduct)) {
      showToast('يوجد منتج محذوف من الكتالوج. راجع الطلب قبل تعديل عناصره.', 'error');
      return;
    }
    const lines = fields.map((field) => ({
      product_id: field.dataset.orderProduct,
      quantity: Number(field.value),
    }));
    b.disabled = true;
    try {
      await replaceOrderItems(id, lines);
      showToast('تم تعديل عناصر الطلب وإعادة احتساب الأسعار');
      await renderOrdersPanel();
    } catch (error) {
      showToast(error.message, 'error');
      b.disabled = false;
    }
  }
  if (b.dataset.action === 'offer-remove') {
    const product = activeAdminProducts.find((p) => p.id === b.dataset.id);
    if (product) {
      b.disabled = true;
      try {
        await saveProduct(
          { discount_price: null, discount_starts_at: null, discount_ends_at: null },
          product.id,
        );
        showToast('تم إنهاء العرض');
        await renderOffersPanel();
      } catch (error) {
        showToast(error.message, 'error');
        b.disabled = false;
      }
    }
  }
  if (b.dataset.action === 'product-new') {
    const f = document.querySelector('#product-form');
    f.hidden = false;
    f.reset();
    f.querySelector('[name=id]').value = '';
    f.querySelector('[name=is_active]').checked = true;
    f.elements.sort_order.value = String(
      Math.max(0, ...activeAdminProducts.map((p) => Number(p.sort_order || 0))) + 10,
    );
    document.querySelector('#product-form-title').textContent = 'إضافة منتج';
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (b.dataset.action === 'product-cancel') document.querySelector('#product-form').hidden = true;
  if (b.dataset.action === 'product-toggle') {
    const product = activeAdminProducts.find((row) => row.id === b.dataset.id);
    if (product) {
      b.disabled = true;
      try {
        const saved = await saveProduct({ is_active: !product.is_active }, product.id);
        if (saved.is_active !== !product.is_active)
          throw new Error('لم يتم تأكيد تغيير حالة المنتج.');
        showToast(saved.is_active ? 'تم إظهار المنتج في الموقع' : 'تم إخفاء المنتج من الموقع');
        await renderProductsPanel();
      } catch (error) {
        showToast(error.message || 'تعذر تحديث حالة المنتج', 'error');
        b.disabled = false;
      }
    }
  }
  if (b.dataset.action === 'product-delete') {
    const p = activeAdminProducts.find((x) => x.id === b.dataset.id);
    if (
      p &&
      window.confirm(
        `هل تريد حذف «${p.name_ar}»؟ المنتجات المرتبطة بطلبات سابقة لا يمكن حذفها حفاظًا على سجل الطلب.`,
      )
    ) {
      b.disabled = true;
      try {
        await deleteProduct(p);
        showToast('تم حذف المنتج');
        await renderProductsPanel();
      } catch (error) {
        showToast(error.message, 'error');
        await renderProductsPanel();
      }
    }
  }
  if (b.dataset.action === 'category-edit') {
    const c = categories.find((x) => x.id === b.dataset.id);
    if (c) {
      const f = document.querySelector('#category-form');
      f.elements.id.value = c.id;
      f.elements.name_ar.value = c.name_ar;
      f.elements.description_ar.value = c.description_ar || '';
      f.elements.seo_title.value = c.seo_title || '';
      f.elements.seo_description.value = c.seo_description || '';
      f.elements.sort_order.value = String(c.sort_order || 0);
      f.scrollIntoView({ behavior: 'smooth', block: 'center' });
      f.elements.name_ar.focus();
    }
  }
  if (b.dataset.action === 'section-move') {
    const order = [...(settings.section_order || ['hero', 'trust', 'catalog', 'about', 'contact'])];
    const index = order.indexOf(b.dataset.section);
    const next = index + Number(b.dataset.direction);
    if (index >= 0 && next >= 0 && next < order.length) {
      [order[index], order[next]] = [order[next], order[index]];
      try {
        await saveSettings({ section_order: order });
        settings = { ...settings, section_order: order };
        showToast('تم تغيير ترتيب الأقسام');
        await renderSettingsPanel();
      } catch (error) {
        showToast(error.message, 'error');
      }
    }
  }
  if (b.dataset.action === 'category-toggle') {
    try {
      await setCategoryActive(b.dataset.id, b.dataset.active !== 'true');
      showToast(b.dataset.active === 'true' ? 'تم إخفاء التصنيف' : 'تم إظهار التصنيف');
      await renderCategoriesPanel();
    } catch (error) {
      showToast(error.message, 'error');
    }
  }
  if (b.dataset.action === 'verify-user') {
    try {
      await setBusinessVerification(b.dataset.id, b.dataset.verified !== 'true');
      showToast(b.dataset.verified === 'true' ? 'تم إلغاء اعتماد المنشأة' : 'تم اعتماد المنشأة');
      await renderTeamPanel();
    } catch (error) {
      showToast(error.message, 'error');
    }
  }
  if (b.dataset.action === 'product-edit') {
    const p = activeAdminProducts.find((x) => x.id === b.dataset.id);
    if (p) {
      const f = document.querySelector('#product-form');
      f.hidden = false;
      f.reset();
      Object.entries(p).forEach(([k, v]) => {
        const el = f.elements.namedItem(k);
        if (el && el.type !== 'file') el.value = v ?? '';
      });
      f.elements.is_active.checked = p.is_active;
      for (const k of ['discount_starts_at', 'discount_ends_at'])
        if (p[k]) f.elements[k].value = p[k].slice(0, 16);
      document.querySelector('#product-form-title').textContent = 'تعديل المنتج';
      f.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
}
async function saveProductForm(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const d = new FormData(form);
  const id = String(d.get('id') || '');
  const payload = {
    name_ar: String(d.get('name_ar')).trim(),
    category_id: d.get('category_id') || null,
    code: String(d.get('code') || '').trim() || null,
    barcode: String(d.get('barcode') || '').trim() || null,
    manufacturer: String(d.get('manufacturer') || '').trim() || null,
    description_ar: String(d.get('description_ar') || '').trim() || null,
    seo_title: String(d.get('seo_title') || '').trim() || null,
    seo_description: String(d.get('seo_description') || '').trim() || null,
    price: Number(d.get('price')),
    discount_price: d.get('discount_price') ? Number(d.get('discount_price')) : null,
    discount_starts_at: d.get('discount_starts_at')
      ? new Date(d.get('discount_starts_at')).toISOString()
      : null,
    discount_ends_at: d.get('discount_ends_at')
      ? new Date(d.get('discount_ends_at')).toISOString()
      : null,
    sort_order: Number(d.get('sort_order') || 0),
    stock: Number(d.get('stock')),
    is_active: form.elements.is_active.checked,
  };
  const submit = form.querySelector('button[type=submit]');
  submit.disabled = true;
  submit.textContent = 'جارٍ الحفظ...';
  try {
    const file = form.elements.image.files[0];
    if (file) payload.image_path = await uploadProductImage(file);
    await saveProduct(payload, id || null);
    showToast(id ? 'تم تحديث المنتج' : 'تمت إضافة المنتج');
    await renderProductsPanel();
  } catch (error) {
    showToast(error.message || 'تعذر حفظ المنتج', 'error');
  } finally {
    if (submit.isConnected) {
      submit.disabled = false;
      submit.textContent = 'حفظ المنتج';
    }
  }
}

function subscribeToPublicDataChanges() {
  if (!isConfigured || publicDataChannel) return;
  const refresh = (table) => {
    pendingPublicDataTables.add(table);
    clearTimeout(publicDataRefreshTimer);
    publicDataRefreshTimer = setTimeout(async () => {
      const changed = new Set(pendingPublicDataTables);
      pendingPublicDataTables.clear();
      try {
        const categoriesChanged = changed.has('categories');
        const settingsChanged = changed.has('company_settings');
        const productsChanged = changed.has('products');
        if (categoriesChanged || settingsChanged) {
          const selected = document.querySelector('#category-filter')?.value || '';
          const viewState = settingsChanged
            ? {
                query: document.querySelector('#search')?.value || '',
                price: document.querySelector('#price-filter')?.value || '50000',
                stock: Boolean(document.querySelector('#stock-filter')?.checked),
                discounted: Boolean(document.querySelector('#discount-filter')?.checked),
                scrollY: window.scrollY,
              }
            : null;
          const [nextCategories, nextSettings] = await Promise.all([
            categoriesChanged ? loadCategories() : Promise.resolve(categories),
            settingsChanged ? loadSettings() : Promise.resolve(settings),
          ]);
          categories = nextCategories;
          settings = nextSettings;
          if (
            location.hash !== '#admin' &&
            settingsChanged &&
            document.querySelector('#product-grid')
          ) {
            siteShell();
            renderCategories();
            document.querySelector('#search').value = viewState.query;
            document.querySelector('#price-filter').value = viewState.price;
            document.querySelector('#stock-filter').checked = viewState.stock;
            document.querySelector('#discount-filter').checked = viewState.discounted;
            window.scrollTo({ top: viewState.scrollY, behavior: 'instant' });
          } else if (
            location.hash !== '#admin' &&
            categoriesChanged &&
            document.querySelector('#category-filter')
          ) {
            renderCategories();
            document.querySelector('#category-filter').value = categories.some(
              (item) => item.id === selected,
            )
              ? selected
              : '';
          }
        }
        if (location.hash === '#admin') {
          if (productsChanged) scheduleAdminDataRefresh('products');
          if (categoriesChanged) scheduleAdminDataRefresh('categories');
          if (settingsChanged) {
            const brandName = document.querySelector('.admin-brand span b');
            if (brandName) brandName.textContent = settings.company_name || 'الإدارة';
            scheduleAdminDataRefresh('company_settings');
          }
          return;
        }
        if (document.querySelector('#product-grid') && (productsChanged || categoriesChanged)) {
          await Promise.all([
            runSearch(document.querySelector('#search')?.value || ''),
            renderOffers(),
          ]);
        }
      } catch (error) {
        captureSafeLog('public_catalog_refresh_failed');
        console.warn('Live catalog refresh:', error);
      }
    }, 350);
  };
  publicDataChannel = supabase
    .channel('one-medical-public-data')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () =>
      refresh('products'),
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, () =>
      refresh('categories'),
    )
    .on('postgres_changes', { event: '*', schema: 'public', table: 'company_settings' }, () =>
      refresh('company_settings'),
    )
    .subscribe((status) => {
      const shouldResync = shouldResyncAfterRealtimeStatus(publicRealtimeRecovery, status);
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        captureSafeLog('public_realtime_unavailable');
        console.warn('Live updates are temporarily unavailable:', status);
      }
      if (shouldResync) {
        refresh('products');
        refresh('categories');
        refresh('company_settings');
      }
    });
}

function subscribeToAdminDataChanges() {
  if (!isConfigured || !session || adminDataChannel || location.hash !== '#admin') return;
  let channel = supabase.channel('one-medical-admin-data');
  if (can('orders.manage')) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'orders' },
      (payload) => {
        scheduleAdminDataRefresh('orders');
        if (payload.eventType === 'INSERT')
          sendBrowserNotification(
            'طلب جديد',
            'وصل طلب جديد إلى One Medical.',
            `new-order-${payload.new?.id || 'latest'}`,
          );
      },
    );
  }
  if (can('users.manage')) {
    channel = channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () =>
        scheduleAdminDataRefresh('profiles'),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'staff_access_requests' },
        (payload) => {
          scheduleAdminDataRefresh('staff_access_requests');
          if (payload.eventType === 'INSERT')
            sendBrowserNotification(
              'طلب انضمام جديد',
              'وصل طلب جديد للانضمام إلى فريق العمل.',
              'new-staff-request',
            );
        },
      );
  }
  if (can('products.manage')) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'inventory_movements' },
      () => scheduleAdminDataRefresh('inventory_movements'),
    );
  }
  adminDataChannel = channel.subscribe((status) => {
    const shouldResync = shouldResyncAfterRealtimeStatus(adminRealtimeRecovery, status);
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      captureSafeLog('admin_realtime_unavailable');
      console.warn('Live admin updates are temporarily unavailable:', status);
    }
    if (shouldResync) {
      if (can('orders.manage')) scheduleAdminDataRefresh('orders');
      if (can('users.manage')) {
        scheduleAdminDataRefresh('profiles');
        scheduleAdminDataRefresh('staff_access_requests');
      }
      if (can('products.manage')) scheduleAdminDataRefresh('inventory_movements');
    }
  });
}

function scheduleAdminDataRefresh(table) {
  pendingAdminDataTables.add(table);
  clearTimeout(adminDataRefreshTimer);
  adminDataRefreshTimer = setTimeout(async () => {
    if (location.hash !== '#admin') {
      pendingAdminDataTables.clear();
      return;
    }
    const panel = document.querySelector('#admin-panel');
    if (!panel) return;
    if (panel.contains(document.activeElement)) {
      if (!adminRefreshWaitingForFocus) {
        adminRefreshWaitingForFocus = true;
        panel.addEventListener(
          'focusout',
          () => {
            adminRefreshWaitingForFocus = false;
            const queued = [...pendingAdminDataTables];
            if (queued.length) scheduleAdminDataRefresh(queued[0]);
          },
          { once: true },
        );
      }
      return;
    }
    const changed = new Set(pendingAdminDataTables);
    pendingAdminDataTables.clear();
    try {
      if (changed.has('orders') && adminTab === 'orders') await renderOrdersPanel();
      else if (
        (changed.has('orders') || changed.has('inventory_movements')) &&
        adminTab === 'dashboard'
      )
        await renderDashboardPanel();
      else if (
        (changed.has('orders') || changed.has('inventory_movements')) &&
        adminTab === 'activity'
      )
        await renderActivityPanel();
      else if (
        (changed.has('profiles') || changed.has('staff_access_requests')) &&
        adminTab === 'team'
      )
        await renderTeamPanel();
      else if (changed.has('inventory_movements') && adminTab === 'inventory')
        await renderInventoryPanel();
      else if (changed.has('company_settings') && adminTab === 'settings')
        await renderSettingsPanel();
      else if (
        (changed.has('products') &&
          ['products', 'import', 'offers', 'inventory'].includes(adminTab)) ||
        (changed.has('categories') && ['categories', 'products', 'import'].includes(adminTab))
      )
        await renderAdminTab();
    } catch (error) {
      captureSafeLog('admin_data_refresh_failed');
      console.warn('Live admin refresh:', error);
    }
  }, 300);
}

function unsubscribeFromAdminDataChanges() {
  if (!adminDataChannel) return;
  const channel = adminDataChannel;
  adminDataChannel = null;
  void supabase.removeChannel(channel);
}
async function initialize() {
  if (isConfigured) {
    supabase.auth.onAuthStateChange(handleAuthStateChange);
    try {
      const { data } = await supabase.auth.getSession();
      session = data.session;
      if (session) {
        profile = await getProfile(session.user.id);
        subscribeToCustomerOrderUpdates();
      }
    } catch (error) {
      captureSafeLog('auth_session_restore_failed');
      console.error('Auth session:', error);
    }
    try {
      [settings, categories] = await Promise.all([loadSettings(), loadCategories()]);
    } catch (error) {
      captureSafeLog('supabase_initialization_failed');
      console.error('Supabase bootstrap:', error);
    }
    subscribeToPublicDataChanges();
  }
  window.addEventListener('hashchange', () => {
    if (location.hash === '#admin') void renderAdmin();
    else if (location.hash === '#auth' && isConfigured) void openAuth();
    else if (document.querySelector('.admin-shell')) {
      unsubscribeFromAdminDataChanges();
      siteShell();
      runSearch('');
      renderOffers();
    }
  });
  if (location.hash === '#admin') {
    await renderAdmin();
    return;
  }
  const routeParts = location.pathname.split('/').filter(Boolean);
  if (routeParts.length === 2 && ['product', 'category'].includes(routeParts[0])) {
    setupSiteEvents();
    customerChat.init();
    if (routeParts[0] === 'product')
      void mountProductReviews(routeParts[1], document.querySelector('#product-reviews'));
    return;
  }
  siteShell();
  if (isConfigured && location.hash === '#auth') await openAuth();
  if (!isConfigured)
    document.querySelector('#product-grid').innerHTML =
      `<div class="empty-state config-state"><span>⚙</span><h3>جاهز للاتصال بكتالوج الشركة</h3><p>أضف متغيري Supabase في ملف <code>.env.local</code> وطبّق migration قاعدة البيانات لعرض المنتجات الحقيقية.</p></div>`;
  else {
    renderCategories();
    await runSearch('');
    await renderOffers();
  }
}

function handleAuthStateChange(event, nextSession) {
  session = nextSession;
  if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return;
  if (event === 'SIGNED_IN') customerChat.reset();
  const revision = ++authRevision;

  if (!nextSession) {
    customerChat.reset();
    unsubscribeFromCustomerOrderUpdates();
    profile = null;
    assistantMessages.admin = [];
    unsubscribeFromAdminDataChanges();
    if (preserveAuthDialogOnSignOut) {
      preserveAuthDialogOnSignOut = false;
      return;
    }
    if (location.hash === '#admin') void renderAdmin();
    else if (document.querySelector('#auth-dialog')?.open) {
      document.querySelector('#auth-dialog').close();
      siteShell();
    }
    return;
  }

  profile = null;
  if (location.hash === '#admin') {
    const content = document.querySelector('#admin-content');
    if (content)
      content.innerHTML =
        '<div class="loading-state"><span class="loader"></span><p>نتحقق من صلاحيات الحساب...</p></div>';
    setTimeout(() => {
      if (revision === authRevision && session?.user?.id === nextSession.user.id)
        void renderAdmin();
    }, 0);
    return;
  }

  setTimeout(async () => {
    if (revision !== authRevision || session?.user?.id !== nextSession.user.id) return;
    try {
      profile = await getProfile(nextSession.user.id);
      subscribeToCustomerOrderUpdates();
    } catch {
      profile = null;
    }
    if (revision === authRevision && document.querySelector('#auth-dialog')?.open) await openAuth();
  }, 0);
}

initialize();
