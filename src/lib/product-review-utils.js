export function normalizeReviewRating(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(5, Math.max(0, Math.round(numeric)));
}
export function ratingStars(value) {
  const rating = normalizeReviewRating(value);
  return `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}`;
}
export function reviewSummaryLabel(average, count) {
  const total = Math.max(0, Math.trunc(Number(count) || 0));
  if (!total) return 'لا توجد تقييمات بعد';
  const score = Number(average);
  return `${Number.isFinite(score) ? score.toFixed(1) : '0.0'} من 5 · ${new Intl.NumberFormat('ar-EG').format(total)} تقييم`;
}
