const SITE_URL = 'https://one-medical-site.vercel.app';
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY;

function escapeHtml(value = '') {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char],
  );
}
function jsonForHtml(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
async function rows(table, query) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('Supabase environment is not configured');
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!response.ok) throw new Error(`Supabase request failed: ${response.status}`);
  return response.json();
}
function publicImage(path, bucket = 'product-assets') {
  if (!path) return `${SITE_URL}/images/one-medical-logo.jpg`;
  if (/^https?:\/\//i.test(path)) return path;
  const safePath = String(path).split('/').map(encodeURIComponent).join('/');
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${safePath}`;
}
function money(value) {
  return new Intl.NumberFormat('ar-EG', {
    style: 'currency',
    currency: 'EGP',
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}
function discounted(product) {
  const now = Date.now();
  return (
    product.discount_price != null &&
    Number(product.discount_price) > 0 &&
    Number(product.discount_price) < Number(product.price) &&
    (!product.discount_starts_at || new Date(product.discount_starts_at).getTime() <= now) &&
    (!product.discount_ends_at || new Date(product.discount_ends_at).getTime() >= now)
  );
}
function currentPrice(product) {
  return discounted(product) ? Number(product.discount_price) : Number(product.price);
}
function productCard(product) {
  const image = publicImage(product.image_path);
  return `<article class="product-card">
    <div class="product-media"><a class="image-button" href="/product/${encodeURIComponent(product.id)}" aria-label="عرض ${escapeHtml(product.name_ar)}"><img src="${escapeHtml(image)}" alt="${escapeHtml(product.name_ar)}" loading="lazy"></a>
      <span class="stock-pill ${Number(product.stock) > 0 ? 'in-stock' : 'out-stock'}">${Number(product.stock) > 0 ? 'متوفر' : 'غير متوفر'}</span></div>
    <div class="product-info"><p class="product-meta">${escapeHtml(product.category_name || 'منتجات متنوعة')}</p>
      <h3><a href="/product/${encodeURIComponent(product.id)}">${escapeHtml(product.name_ar)}</a></h3>
      <div class="price-row"><strong>${money(currentPrice(product))}</strong>${discounted(product) ? `<del>${money(product.price)}</del>` : ''}</div>
      <div class="card-actions"><a class="button button-primary" href="/product/${encodeURIComponent(product.id)}">تفاصيل المنتج</a></div>
    </div>
  </article>`;
}
function chrome(settings, content) {
  const logo = publicImage(settings.logo_path, 'company-assets');
  const company = settings.company_name || 'One Medical';
  return `<div class="announcement"><span class="announcement-dot"></span> ${escapeHtml(settings.announcement || 'عناية بالبشرة والتجميل والمستلزمات الطبية من One Medical')}</div>
  <header class="site-header"><a class="brand" href="/" aria-label="الصفحة الرئيسية"><img class="brand-logo" src="${escapeHtml(logo)}" alt="شعار ${escapeHtml(company)}"><span><b>${escapeHtml(company)}</b><small>${escapeHtml(settings.doctor_name || 'دكتور هشام الشطوري')}</small></span></a><div class="header-actions">${settings.whatsapp_number ? `<a class="button button-ghost header-whatsapp" href="https://wa.me/${String(settings.whatsapp_number).replace(/\D/g, '')}" target="_blank" rel="noopener noreferrer">دردشة واتساب</a>` : ''}<a class="button button-ghost admin-login-shortcut" href="/#admin">دخول الإدارة</a><button class="menu-toggle" type="button" data-route-menu aria-label="القائمة">☰</button></div>
    <nav class="main-nav" aria-label="التنقل الرئيسي"><a href="/">الرئيسية</a><a href="/#catalog">المنتجات</a><a href="/#offers">العروض</a><a href="/#about">عن الشركة</a><a href="/#contact">تواصل معنا</a></nav>
  </header>${content}
  <button class="customer-ai-launcher" type="button" data-action="customer-chat-open" aria-controls="customer-ai-widget" aria-expanded="false"><span class="ai-sparkle-icon">✦</span><span>اسأل One Medical AI</span></button>
  <section class="customer-ai-widget" id="customer-ai-widget" role="dialog" aria-label="مساعد العملاء" aria-modal="false" aria-hidden="true" hidden>
    <div class="customer-ai-head"><div><b>مساعد One Medical</b><small>مساعدك للمنتجات والخدمات والطلبات</small></div><button class="close-button" type="button" data-action="customer-chat-close" aria-label="إغلاق المحادثة">×</button></div>
    <div class="ai-chat-messages customer-ai-messages" id="customer-ai-messages" aria-live="polite"><div class="ai-message ai-message-assistant">أهلًا بيك في One Medical. اسألني عن المنتجات أو العروض أو طريقة الطلب، وهساعدك بالمعلومات المتاحة.</div></div>
    <form class="ai-chat-form customer-ai-form" data-ai-form data-ai-mode="customer">
      <input id="customer-ai-input" name="message" type="text" maxlength="1200" required autocomplete="off" placeholder="اسأل عن منتج أو خدمة..." aria-label="رسالتك لمساعد العملاء">
      <button class="button button-primary" type="submit">إرسال</button><button class="button button-soft cc-stop" type="button" data-action="chat-stop" hidden>إيقاف</button>
    </form>
    <p class="ai-chat-note">المساعد للاستفسار عن المنتجات والطلبات فقط، ولا يقدّم تشخيصًا أو وصفة علاج. المحادثة تُحفظ مؤقتًا في جلسة المتصفح فقط وتُمسح عند تسجيل الخروج. لا تكتب كلمات مرور أو بيانات شخصية هنا.</p>
  </section>
  <footer class="site-footer"><a class="brand" href="/"><img class="brand-logo" src="${escapeHtml(logo)}" alt=""><span><b>${escapeHtml(company)}</b><small>${escapeHtml(settings.doctor_name || '')}</small></span></a><p>© ${new Date().getFullYear()} ${escapeHtml(company)}. جميع الحقوق محفوظة.</p><a class="text-link" href="/#admin">دخول الإدارة <span>←</span></a></footer>`;
}
function metaTag(name, content, property = false) {
  return `<meta ${property ? 'property' : 'name'}="${name}" content="${escapeHtml(content)}" />`;
}
function applyHead(html, { title, description, canonical, image, schema }) {
  const tags = [
    metaTag('description', description),
    metaTag('og:type', 'website', true),
    metaTag('og:title', title, true),
    metaTag('og:description', description, true),
    metaTag('og:url', canonical, true),
    metaTag('og:image', image, true),
    metaTag('twitter:card', 'summary_large_image'),
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    `<script type="application/ld+json">${jsonForHtml(schema)}</script>`,
  ].join('\n    ');
  let output = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  for (const [pattern, replacement] of [
    [/<meta name="description"[^>]*>/i, metaTag('description', description)],
    [/<meta property="og:type"[^>]*>/i, metaTag('og:type', 'website', true)],
    [/<meta property="og:title"[^>]*>/i, metaTag('og:title', title, true)],
    [/<meta property="og:description"[^>]*>/i, metaTag('og:description', description, true)],
    [/<meta property="og:url"[^>]*>/i, metaTag('og:url', canonical, true)],
    [/<meta property="og:image"[^>]*>/i, metaTag('og:image', image, true)],
    [/<meta name="twitter:card"[^>]*>/i, metaTag('twitter:card', 'summary_large_image')],
    [/<link rel="canonical"[^>]*>/i, `<link rel="canonical" href="${escapeHtml(canonical)}" />`],
  ])
    output = pattern.test(output)
      ? output.replace(pattern, replacement)
      : output.replace('</head>', `    ${replacement}\n  </head>`);
  return output.replace('</head>', `    ${tags.split('\n').slice(-1)[0]}\n  </head>`);
}
async function baseHtml() {
  const response = await fetch(`${SITE_URL}/`);
  if (!response.ok) throw new Error('Unable to load the site shell');
  return response.text();
}
async function loadSettings() {
  const data = await rows(
    'site_public_settings',
    'select=company_name,doctor_name,announcement,logo_path,address,location_latitude,location_longitude&id=eq.1&limit=1',
  );
  return data[0] || {};
}
function notFound(response) {
  response.status(404).setHeader('Content-Type', 'text/html; charset=utf-8');
  response.send(
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>الصفحة غير موجودة | One Medical</title></head><body><main><h1>الصفحة غير موجودة</h1><a href="/">العودة للرئيسية</a></main></body></html>',
  );
}
export default async function handler(request, response) {
  try {
    const type = request.query?.type;
    const id = String(request.query?.id || '');
    if (!['product', 'category'].includes(type) || !/^[0-9a-f-]{36}$/i.test(id))
      return notFound(response);
    const settings = await loadSettings();
    let title,
      description,
      image = `${SITE_URL}/images/one-medical-logo.jpg`,
      canonical,
      content,
      schema;
    if (type === 'product') {
      const found = await rows(
        'products',
        `select=id,name_ar,code,manufacturer,description_ar,price,discount_price,discount_starts_at,discount_ends_at,stock,image_path,category_id,seo_title,seo_description,updated_at&id=eq.${encodeURIComponent(id)}&is_active=eq.true&limit=1`,
      );
      const product = found[0];
      if (!product) return notFound(response);
      const category = product.category_id
        ? (
            await rows(
              'categories',
              `select=id,name_ar&is_active=eq.true&id=eq.${encodeURIComponent(product.category_id)}&limit=1`,
            )
          )[0]
        : null;
      title = product.seo_title || `${product.name_ar} | ${settings.company_name || 'One Medical'}`;
      description =
        product.seo_description ||
        product.description_ar ||
        `تعرف على ${product.name_ar} من ${settings.company_name || 'One Medical'}، وتواصل مع فريق الشركة لمعرفة التفاصيل والتوافر.`;
      description = String(description).slice(0, 320);
      image = publicImage(product.image_path);
      canonical = `${SITE_URL}/product/${product.id}`;
      const price = currentPrice(product);
      const categoryHref = category
        ? `<a href="/category/${encodeURIComponent(category.id)}">${escapeHtml(category.name_ar)}</a>`
        : 'المنتجات';
      content = `<main id="seo-route-page" class="catalog-route-page"><div class="route-container">
        <nav class="route-breadcrumbs" aria-label="مسار التنقل"><a href="/">الرئيسية</a><span>›</span><a href="/#catalog">المنتجات</a><span>›</span><span>${escapeHtml(product.name_ar)}</span></nav>
        <section class="product-detail-layout"><div class="product-detail-media"><img src="${escapeHtml(image)}" alt="${escapeHtml(product.name_ar)}"></div>
          <div class="product-detail-copy"><span class="eyebrow"><span class="eyebrow-line"></span>${categoryHref}</span><h1>${escapeHtml(product.name_ar)}</h1>
            ${product.code ? `<p class="product-code">كود المنتج: ${escapeHtml(product.code)}</p>` : ''}
            ${product.manufacturer ? `<p class="route-product-meta">الشركة المصنعة: ${escapeHtml(product.manufacturer)}</p>` : ''}
            <p class="route-product-description">${escapeHtml(product.description_ar || 'للحصول على تفاصيل إضافية أو التأكد من التوافر، تواصل مع فريق الشركة.')}</p>
            ${settings.location_latitude != null && settings.location_longitude != null && Number.isFinite(Number(settings.location_latitude)) && Number.isFinite(Number(settings.location_longitude)) ? `<p class="route-company-location"><span>موقع الشركة:</span> <a href="https://www.google.com/maps?q=${Number(settings.location_latitude)},${Number(settings.location_longitude)}" target="_blank" rel="noopener noreferrer">${escapeHtml(settings.address || 'عرض الموقع على الخريطة')} ↗</a></p>` : ''}
            <div class="price-row route-price"><strong>${money(price)}</strong>${discounted(product) ? `<del>${money(product.price)}</del>` : ''}</div>
            <p class="route-stock ${Number(product.stock) > 0 ? 'in-stock' : 'out-stock'}">${Number(product.stock) > 0 ? 'متوفر حاليًا' : 'غير متوفر حاليًا'}</p>
            <div class="route-actions"><a class="button button-primary" href="/#catalog">العودة للكتالوج</a></div>
          </div></section><section id="product-reviews" class="product-reviews" data-product-id="${escapeHtml(product.id)}" aria-label="تقييمات المنتج"></section></div></main>`;
      schema = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name_ar,
        description,
        image: [image],
        sku: product.code || undefined,
        brand: product.manufacturer ? { '@type': 'Brand', name: product.manufacturer } : undefined,
        category: category?.name_ar,
        offers: {
          '@type': 'Offer',
          price: price.toFixed(2),
          priceCurrency: 'EGP',
          availability:
            Number(product.stock) > 0
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
          url: canonical,
        },
      };
    } else {
      const found = await rows(
        'categories',
        `select=id,name_ar,description_ar,seo_title,seo_description,updated_at&is_active=eq.true&id=eq.${encodeURIComponent(id)}&limit=1`,
      );
      const category = found[0];
      if (!category) return notFound(response);
      const productRows = await rows(
        'products',
        `select=id,name_ar,code,manufacturer,description_ar,price,discount_price,discount_starts_at,discount_ends_at,stock,image_path,updated_at&is_active=eq.true&category_id=eq.${encodeURIComponent(id)}&order=sort_order.asc&limit=100`,
      );
      const categoryName = category.name_ar;
      title = category.seo_title || `${categoryName} | ${settings.company_name || 'One Medical'}`;
      description = String(
        category.seo_description ||
          category.description_ar ||
          `تصفح منتجات ${categoryName} من ${settings.company_name || 'One Medical'}، واكتشف المنتجات المتاحة وتفاصيلها.`,
      ).slice(0, 320);
      canonical = `${SITE_URL}/category/${category.id}`;
      const enriched = productRows.map((product) => ({ ...product, category_name: categoryName }));
      content = `<main id="seo-route-page" class="catalog-route-page"><div class="route-container">
        <nav class="route-breadcrumbs" aria-label="مسار التنقل"><a href="/">الرئيسية</a><span>›</span><a href="/#catalog">التصنيفات</a><span>›</span><span>${escapeHtml(categoryName)}</span></nav>
        <section class="route-heading"><span class="eyebrow"><span class="eyebrow-line"></span> تصنيف المنتجات</span><h1>${escapeHtml(categoryName)}</h1><p>${escapeHtml(category.description_ar || description)}</p></section>
        <section class="route-category-products"><div class="section-heading"><div><h2>منتجات <em>${escapeHtml(categoryName)}</em></h2><p>تصفح المنتجات المتاحة في هذا التصنيف.</p></div></div>
          <div class="product-grid">${enriched.length ? enriched.map(productCard).join('') : '<div class="empty-state"><h3>لا توجد منتجات منشورة في هذا التصنيف حاليًا</h3><p>سيظهر هنا كل منتج يضيفه فريق الشركة من لوحة الإدارة.</p></div>'}</div>
        </section></div></main>`;
      schema = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: categoryName,
        description,
        url: canonical,
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: enriched.length,
          itemListElement: enriched.map((product, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            url: `${SITE_URL}/product/${product.id}`,
            name: product.name_ar,
          })),
        },
      };
    }
    let html = await baseHtml();
    html = applyHead(html, { title, description, canonical, image, schema });
    const appContent = chrome(settings, content);
    html = html.replace('<div id="app"></div>', `<div id="app">${appContent}</div>`);
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    response.status(200).send(html);
  } catch (error) {
    console.error('SEO route failed:', error);
    response.status(502).send('Unable to render page');
  }
}
