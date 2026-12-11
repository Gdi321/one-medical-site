import { supabase } from './supabase.js';
import { ratingStars, reviewSummaryLabel } from './product-review-utils.js';
function escapeHtml(value = '') {
  return String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
}
function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(date);
}
export async function listAdminProductReviews() {
  if (!supabase) throw new Error('اتصال قاعدة البيانات غير متاح.');
  const { data, error } = await supabase
    .from('product_reviews')
    .select('id,product_id,rating,comment,is_published,created_at,products(name_ar)')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return data || [];
}

export async function setProductReviewPublished(reviewId, isPublished) {
  if (!supabase) throw new Error('اتصال قاعدة البيانات غير متاح.');
  const { error } = await supabase
    .from('product_reviews')
    .update({ is_published: Boolean(isPublished) })
    .eq('id', reviewId);
  if (error) throw error;
}

export async function mountProductReviews(productId, container) {
  if (!supabase || !container || !/^[0-9a-f-]{36}$/i.test(String(productId || ''))) return;
  const loadState = async () => {
    const [summaryResult, reviewsResult, sessionResult] = await Promise.all([
      supabase
        .from('product_review_summary')
        .select('review_count,average_rating')
        .eq('product_id', productId)
        .maybeSingle(),
      supabase
        .from('product_reviews')
        .select('id,rating,comment,created_at')
        .eq('product_id', productId)
        .eq('is_published', true)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase.auth.getSession(),
    ]);
    if (summaryResult.error) throw summaryResult.error;
    if (reviewsResult.error) throw reviewsResult.error;
    const session = sessionResult.data?.session || null;
    let profile = null,
      hasReviewed = false,
      hasPurchased = false;
    if (session?.user?.id) {
      const [profileResult, ownReviewResult, purchaseResult] = await Promise.all([
        supabase
          .from('profiles')
          .select('role,business_verified')
          .eq('id', session.user.id)
          .maybeSingle(),
        supabase
          .from('product_reviews')
          .select('id')
          .eq('product_id', productId)
          .eq('user_id', session.user.id)
          .maybeSingle(),
        supabase
          .from('order_items')
          .select('id,orders!inner(status,customer_id)')
          .eq('product_id', productId)
          .eq('orders.customer_id', session.user.id)
          .eq('orders.status', 'completed')
          .limit(1)
          .maybeSingle(),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (ownReviewResult.error) throw ownReviewResult.error;
      if (purchaseResult.error) throw purchaseResult.error;
      profile = profileResult.data;
      hasReviewed = Boolean(ownReviewResult.data?.id);
      hasPurchased = Boolean(purchaseResult.data?.id);
    }
    return {
      summary: summaryResult.data || { review_count: 0, average_rating: 0 },
      reviews: reviewsResult.data || [],
      session,
      profile,
      hasReviewed,
      hasPurchased,
    };
  };
  const render = async (notice = '') => {
    const state = await loadState();
    const count = Number(state.summary.review_count || 0),
      average = Number(state.summary.average_rating || 0);
    const eligible =
      state.profile?.role === 'customer' && state.profile?.business_verified === true;
    const cards = state.reviews.length
      ? state.reviews
          .map(
            (review) => `<article class="product-review-card">
      <div class="product-review-card-head"><span>عميل معتمد</span><span class="product-review-stars" aria-label="${Number(review.rating)} من 5">${ratingStars(review.rating)}</span></div>
      <p>${escapeHtml(review.comment || 'تقييم بدون تعليق')}</p><small>${escapeHtml(dateLabel(review.created_at))}</small></article>`,
          )
          .join('')
      : '<p class="product-review-status">لا توجد تقييمات لهذا المنتج حتى الآن. كن أول من يشارك رأيه.</p>';
    let participation = '';
    if (!state.session)
      participation =
        '<p class="product-review-login">لتقييم المنتج أو كتابة تعليق، <a href="/#auth">سجّل الدخول إلى حسابك</a>.</p>';
    else if (!eligible)
      participation =
        '<p class="product-review-login">إضافة التقييمات متاحة لحسابات العملاء بعد اعتمادها من إدارة One Medical.</p>';
    else if (!state.hasPurchased)
      participation =
        '<p class="product-review-login">يمكنك تقييم المنتج بعد إتمام طلب يحتوي عليه واعتماد حالته «مكتمل» من إدارة One Medical.</p>';
    else if (state.hasReviewed)
      participation =
        '<p class="product-review-login">شكرًا لمشاركتك. تم تسجيل تقييمك لهذا المنتج.</p>';
    else
      participation = `<form class="product-review-form" data-product-review-form>
      <fieldset><legend>تقييمك للمنتج</legend>
        <label class="product-review-choice"><input type="radio" name="rating" value="5" required><span aria-hidden="true">★★★★★</span><span class="sr-only">5 نجوم</span></label>
        <label class="product-review-choice"><input type="radio" name="rating" value="4"><span aria-hidden="true">★★★★</span><span class="sr-only">4 نجوم</span></label>
        <label class="product-review-choice"><input type="radio" name="rating" value="3"><span aria-hidden="true">★★★</span><span class="sr-only">3 نجوم</span></label>
        <label class="product-review-choice"><input type="radio" name="rating" value="2"><span aria-hidden="true">★★</span><span class="sr-only">نجمتان</span></label>
        <label class="product-review-choice"><input type="radio" name="rating" value="1"><span aria-hidden="true">★</span><span class="sr-only">نجمة واحدة</span></label>
      </fieldset>
      <label for="product-review-comment">تعليقك (اختياري)</label><textarea id="product-review-comment" name="comment" maxlength="1000" placeholder="اكتب رأيك في المنتج..."></textarea>
      <p class="product-review-status" data-review-status role="status" aria-live="polite">${escapeHtml(notice)}</p>
      <button class="button button-primary" type="submit">إرسال التقييم</button></form>`;
    container.innerHTML = `<h2>تقييمات وآراء العملاء</h2><div class="product-review-average"><span class="product-review-stars" aria-hidden="true">${ratingStars(Math.round(average))}</span><span>${escapeHtml(reviewSummaryLabel(average, count))}</span></div>
      <div class="product-review-list">${cards}</div>${participation}`;
  };
  try {
    await render();
    container.addEventListener('submit', async (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.matches('[data-product-review-form]')) return;
      event.preventDefault();
      const submit = form.querySelector('button[type="submit"]'),
        status = form.querySelector('[data-review-status]');
      const formData = new FormData(form),
        rating = Number(formData.get('rating')),
        comment = String(formData.get('comment') || '').trim();
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        if (status) status.textContent = 'اختر تقييمًا من نجمة إلى خمس نجوم.';
        return;
      }
      if (submit) submit.disabled = true;
      if (status) status.textContent = 'جارٍ إرسال تقييمك...';
      const { error } = await supabase
        .from('product_reviews')
        .insert({ product_id: productId, rating, comment });
      if (error) {
        if (status)
          status.textContent =
            error.code === '23505'
              ? 'سبق لك تقييم هذا المنتج.'
              : 'تعذر إرسال التقييم. تأكد من اعتماد حسابك ثم حاول مرة أخرى.';
        if (submit) submit.disabled = false;
        return;
      }
      await render('تم استلام تقييمك، وسيظهر بعد مراجعة إدارة One Medical.');
    });
  } catch (error) {
    console.warn('Product reviews unavailable:', error?.code || error?.message || 'unknown');
    container.innerHTML =
      '<h2>تقييمات وآراء العملاء</h2><p class="product-review-status">التقييمات غير متاحة حاليًا. حاول مرة أخرى لاحقًا.</p>';
  }
}
