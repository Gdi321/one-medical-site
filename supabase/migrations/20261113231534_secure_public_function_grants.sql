-- Keep public catalog reads independent from admin-only SECURITY DEFINER helpers.
drop policy if exists active_products_public_read on public.products;
create policy active_products_public_read
  on public.products for select to anon
  using (is_active);
create policy active_products_authenticated_read
  on public.products for select to authenticated
  using (is_active or public.current_profile_has_permission('products.manage'));

drop policy if exists active_categories_public_read on public.categories;
create policy active_categories_public_read
  on public.categories for select to anon
  using (is_active);
create policy active_categories_authenticated_read
  on public.categories for select to authenticated
  using (is_active or public.current_profile_has_permission('products.manage'));

-- Profile helpers are for authenticated RLS checks, not anonymous RPC calls.
revoke all on function public.current_profile_has_permission(text) from public, anon;
grant execute on function public.current_profile_has_permission(text) to authenticated;
revoke all on function public.current_profile_role() from public, anon;
grant execute on function public.current_profile_role() to authenticated;

-- Trigger and event-trigger functions are internal callbacks.
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.log_inventory_change() from public, anon, authenticated;
revoke all on function public.log_order_change() from public, anon, authenticated;
revoke all on function public.rls_auto_enable() from public, anon, authenticated;

-- Catalog search reads through caller privileges and RLS.
alter function public.search_products(text, uuid, numeric, boolean, boolean, integer, integer) security invoker;
revoke all on function public.search_products(text, uuid, numeric, boolean, boolean, integer, integer) from public, anon, authenticated;
grant execute on function public.search_products(text, uuid, numeric, boolean, boolean, integer, integer) to anon, authenticated;

-- submit_customer_order intentionally remains SECURITY DEFINER: it validates,
-- rate-limits, and writes anonymous guest orders.
