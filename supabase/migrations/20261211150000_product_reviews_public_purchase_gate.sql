-- Fix public review reads and require a completed purchase before a customer can review.
drop policy if exists "product_reviews_public_or_owner_read" on public.product_reviews;

create policy "product_reviews_public_published_read"
  on public.product_reviews
  for select
  to anon, authenticated
  using (is_published = true);

create policy "product_reviews_customer_own_read"
  on public.product_reviews
  for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "product_reviews_product_manager_read"
  on public.product_reviews
  for select
  to authenticated
  using (public.current_profile_has_permission('products.manage'));

drop policy if exists "product_reviews_verified_customer_insert" on public.product_reviews;

create policy "product_reviews_verified_customer_completed_purchase_insert"
  on public.product_reviews
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'customer'
        and p.business_verified = true
    )
    and exists (
      select 1
      from public.products p
      where p.id = product_id
        and p.is_active = true
    )
    and exists (
      select 1
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
      where o.customer_id = (select auth.uid())
        and o.status = 'completed'
        and oi.product_id = product_reviews.product_id
    )
  );

comment on policy "product_reviews_public_published_read" on public.product_reviews
  is 'Anonymous visitors can read only published customer reviews.';
comment on policy "product_reviews_verified_customer_completed_purchase_insert" on public.product_reviews
  is 'Only verified customers can review products included in their completed orders.';
