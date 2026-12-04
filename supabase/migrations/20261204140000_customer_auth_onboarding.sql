-- Customer onboarding for email and OAuth accounts. Authorization remains server-controlled.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  insert into public.profiles (id, full_name, organization_name, organization_type, phone)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 120),
    left(coalesce(new.raw_user_meta_data ->> 'organization_name', ''), 120),
    case when new.raw_user_meta_data ->> 'organization_type' in ('pharmacy','distributor')
      then new.raw_user_meta_data ->> 'organization_type' else '' end,
    left(coalesce(new.raw_user_meta_data ->> 'phone', ''), 30)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.complete_customer_profile(
  p_full_name text,
  p_phone text,
  p_organization_name text,
  p_organization_type text
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if v_user_id is null then
    raise exception 'يجب تسجيل الدخول أولًا';
  end if;
  if char_length(trim(coalesce(p_full_name, ''))) not between 2 and 120 then
    raise exception 'الاسم بالكامل مطلوب';
  end if;
  if v_phone !~ '^\d{11}$' then
    raise exception 'رقم الهاتف يجب أن يتكون من 11 رقمًا';
  end if;
  if p_organization_type is null or p_organization_type not in ('pharmacy','distributor') then
    raise exception 'نوع المنشأة غير صحيح';
  end if;
  update public.profiles
  set full_name = trim(p_full_name),
      phone = v_phone,
      organization_name = left(trim(coalesce(p_organization_name, '')), 120),
      organization_type = p_organization_type
  where id = v_user_id and role = 'customer';
  if not found then
    raise exception 'لا يمكن تعديل بيانات هذا الحساب';
  end if;
end;
$$;

revoke all on function public.complete_customer_profile(text,text,text,text) from public, anon;
grant execute on function public.complete_customer_profile(text,text,text,text) to authenticated;
