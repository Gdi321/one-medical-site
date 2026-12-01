-- Phone-only signups may not have auth.users.email.
-- Keep staff requests available using the contact email stored in signup metadata when present.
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

  select coalesce(
    nullif(trim(email), ''),
    nullif(trim(raw_user_meta_data ->> 'email_contact'), ''),
    ''
  )
  into v_email
  from auth.users
  where id = v_user_id;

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
