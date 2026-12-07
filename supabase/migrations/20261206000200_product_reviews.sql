-- Product ratings and customer comments. Adds a new feature table only.
create table public.product_reviews (
  id uuid primary key default extensions.gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  rating smallint not null,
  comment text not null default '',
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  constraint product_reviews_rating_valid check (rating between 1 and 5),
  constraint product_reviews_comment_len check (char_length(comment) <= 1000),
  constraint product_reviews_one_per_customer unique (product_id, user_id)
);
create index product_reviews_product_created_idx on public.product_reviews (product_id, created_at desc) where is_published = true;
create index product_reviews_user_idx on public.product_reviews (user_id, product_id);
alter table public.product_reviews enable row level security;
revoke all on table public.product_reviews from public;
grant select on table public.product_reviews to anon, authenticated;
grant insert on table public.product_reviews to authenticated;
grant update (is_published) on table public.product_reviews to authenticated;
create policy "product_reviews_public_or_owner_read" on public.product_reviews
  for select to anon, authenticated
  using (is_published = true or user_id = (select auth.uid()) or public.current_profile_has_permission('products.manage'));
create policy "product_reviews_verified_customer_insert" on public.product_reviews
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'customer' and p.business_verified = true)
    and exists (select 1 from public.products p where p.id = product_id and p.is_active = true)
  );
create policy "product_reviews_product_manager_moderate" on public.product_reviews
  for update to authenticated
  using (public.current_profile_has_permission('products.manage'))
  with check (public.current_profile_has_permission('products.manage'));
create view public.product_review_summary with (security_invoker = true) as
  select product_id, count(*)::integer as review_count, round(avg(rating)::numeric, 1) as average_rating
  from public.product_reviews where is_published = true group by product_id;
grant select on public.product_review_summary to anon, authenticated;
