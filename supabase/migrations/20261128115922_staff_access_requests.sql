-- Staff applications are stored separately from profile roles.
-- A new account always remains a customer until an owner explicitly approves it.
create table public.staff_access_requests (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null check (char_length(email) <= 254),
  full_name text not null check (char_length(full_name) between 1 and 120),
  phone text not null check (char_length(phone) between 8 and 30),
  message text not null default '' check (char_length(message) <= 1000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id)
);

create index staff_access_requests_user_created_idx
  on public.staff_access_requests (user_id, created_at desc);
create index staff_access_requests_status_created_idx
  on public.staff_access_requests (status, created_at desc);
create unique index staff_access_requests_one_pending_per_user_idx
  on public.staff_access_requests (user_id) where status = 'pending';

alter table public.staff_access_requests enable row level security;
revoke all on table public.staff_access_requests from public, anon;
grant select on table public.staff_access_requests to authenticated;

create policy staff_access_requests_owner_or_self_read
  on public.staff_access_requests for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.current_profile_role() = 'owner'
  );

create or replace function public.submit_staff_access_request(p_message text default '')
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role public.profile_role;
  v_name text;
  v_phone text;
  v_email text;
  v_request_id uuid;
begin
  if v_user_id is null then
    raise exception 'سجّل الدخول أولًا لإرسال طلب الانضمام.' using errcode = '42501';
  end if;

  select role, trim(full_name), trim(coalesce(phone, ''))
    into v_role, v_name, v_phone
  from public.profiles
  where id = v_user_id;

  if v_role is distinct from 'customer'::public.profile_role then
    raise exception 'طلب الانضمام متاح للحسابات غير الإدارية فقط.' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) < 1 or char_length(v_phone) < 8 then
    raise exception 'أكمل الاسم ورقم الهاتف في ملف حسابك أولًا.' using errcode = '22023';
  end if;

  select email into v_email from auth.users where id = v_user_id;
  if nullif(trim(coalesce(v_email, '')), '') is null then
    raise exception 'تعذر التحقق من البريد الإلكتروني للحساب.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.staff_access_requests
    where user_id = v_user_id and status = 'pending'
  ) then
    raise exception 'لديك طلب انضمام قيد المراجعة بالفعل.' using errcode = '23505';
  end if;

  insert into public.staff_access_requests (user_id, email, full_name, phone, message)
  values (v_user_id, v_email, v_name, v_phone, left(trim(coalesce(p_message, '')), 1000))
  returning id into v_request_id;

  return jsonb_build_object('id', v_request_id, 'status', 'pending');
end;
$function$;

create or replace function public.review_staff_access_request(
  p_request_id uuid,
  p_approved boolean,
  p_permissions text[] default '{}'::text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $function$
declare
  v_request public.staff_access_requests%rowtype;
  v_permissions text[] := coalesce(p_permissions, '{}'::text[]);
  v_next_status text;
begin
  if auth.uid() is null or public.current_profile_role() is distinct from 'owner' then
    raise exception 'مراجعة طلبات الانضمام متاحة للمالك فقط.' using errcode = '42501';
  end if;

  if not (v_permissions <@ array['products.manage','orders.manage','settings.manage','users.manage']::text[]) then
    raise exception 'قائمة الصلاحيات تحتوي قيمة غير مسموحة.' using errcode = '22023';
  end if;

  select * into strict v_request
  from public.staff_access_requests
  where id = p_request_id
  for update;

  if v_request.status <> 'pending' then
    raise exception 'تمت مراجعة هذا الطلب من قبل.' using errcode = '22023';
  end if;

  if p_approved then
    update public.profiles
    set role = 'staff',
        staff_permissions = v_permissions
    where id = v_request.user_id
      and role = 'customer';

    if not found then
      raise exception 'تعذر اعتماد الطلب لأن حساب المستخدم لم يعد حساب عميل.' using errcode = '22023';
    end if;
    v_next_status := 'approved';
  else
    v_next_status := 'rejected';
  end if;

  update public.staff_access_requests
  set status = v_next_status,
      reviewed_at = now(),
      reviewed_by = auth.uid()
  where id = v_request.id;

  return jsonb_build_object(
    'id', v_request.id,
    'user_id', v_request.user_id,
    'email', v_request.email,
    'status', v_next_status
  );
end;
$function$;

revoke all on function public.submit_staff_access_request(text) from public, anon;
grant execute on function public.submit_staff_access_request(text) to authenticated;
revoke all on function public.review_staff_access_request(uuid, boolean, text[]) from public, anon;
grant execute on function public.review_staff_access_request(uuid, boolean, text[]) to authenticated;
