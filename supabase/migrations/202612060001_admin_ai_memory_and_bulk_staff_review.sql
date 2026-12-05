-- Owner-approved administrative knowledge memory and atomic bulk staff-request review.
-- This migration is additive: it does not modify existing customer, order, inventory, or role data.

create table if not exists public.assistant_knowledge (
  id uuid primary key default extensions.gen_random_uuid(),
  domain text not null check (domain in ('general', 'products', 'orders', 'settings', 'team')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  content text not null check (char_length(btrim(content)) between 1 and 3000),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id),
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assistant_knowledge_domain_title_unique unique (domain, title)
);

alter table public.assistant_knowledge enable row level security;

revoke all on table public.assistant_knowledge from anon, public;
grant select, insert, update, delete on public.assistant_knowledge to authenticated;

create policy assistant_knowledge_read_scoped
  on public.assistant_knowledge
  for select
  to authenticated
  using (
    public.current_profile_role() = 'owner'
    or (
      public.current_profile_role() = 'staff'
      and (
        domain = 'general'
        or (domain = 'products' and public.current_profile_has_permission('products.manage'))
        or (domain = 'orders' and public.current_profile_has_permission('orders.manage'))
        or (domain = 'settings' and public.current_profile_has_permission('settings.manage'))
      )
    )
  );

create policy assistant_knowledge_owner_insert
  on public.assistant_knowledge
  for insert
  to authenticated
  with check (
    public.current_profile_role() = 'owner'
    and created_by = (select auth.uid())
    and approved_by = (select auth.uid())
    and approved_at is not null
  );

create policy assistant_knowledge_owner_update
  on public.assistant_knowledge
  for update
  to authenticated
  using (public.current_profile_role() = 'owner')
  with check (
    public.current_profile_role() = 'owner'
    and approved_by = (select auth.uid())
    and approved_at is not null
  );

create policy assistant_knowledge_owner_delete
  on public.assistant_knowledge
  for delete
  to authenticated
  using (public.current_profile_role() = 'owner');

create index assistant_knowledge_active_domain_updated_idx
  on public.assistant_knowledge (domain, updated_at desc)
  where is_active = true;

create or replace function public.review_all_staff_access_requests(
  p_expected_count integer,
  p_permissions text[] default array['orders.manage']::text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $function$
declare
  v_permissions text[] := coalesce(p_permissions, array['orders.manage']::text[]);
  v_actual_count integer;
  v_approved_count integer := 0;
  v_request record;
begin
  if auth.uid() is null or public.current_profile_role() is distinct from 'owner' then
    raise exception 'مراجعة طلبات الانضمام متاحة للمالك فقط.' using errcode = '42501';
  end if;

  if p_expected_count is null or p_expected_count < 1 or p_expected_count > 500 then
    raise exception 'عدد طلبات الانضمام خارج النطاق المسموح.' using errcode = '22023';
  end if;

  if v_permissions <> array['orders.manage']::text[] then
    raise exception 'الاعتماد الجماعي يمنح صلاحية إدارة الطلبات فقط.' using errcode = '22023';
  end if;

  -- Serialize the batch with new requests and single-request reviews.
  lock table public.staff_access_requests in share row exclusive mode;

  select count(*) into v_actual_count
  from public.staff_access_requests
  where status = 'pending';

  if v_actual_count <> p_expected_count then
    raise exception 'تغير عدد الطلبات المعلقة؛ لم يتم اعتماد أي طلب. حدّث القائمة وحاول مرة أخرى.' using errcode = '40001';
  end if;

  for v_request in
    select id
    from public.staff_access_requests
    where status = 'pending'
    order by created_at, id
    for update
  loop
    perform public.review_staff_access_request(v_request.id, true, v_permissions);
    v_approved_count := v_approved_count + 1;
  end loop;

  return jsonb_build_object('approved_count', v_approved_count);
end;
$function$;

revoke all on function public.review_all_staff_access_requests(integer, text[]) from public, anon;
grant execute on function public.review_all_staff_access_requests(integer, text[]) to authenticated;
