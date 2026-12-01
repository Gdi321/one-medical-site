-- Keep owner-only approval, but do not require optional organization fields to exist.
-- Signup currently labels organization name/type as optional, so their absence must not
-- make an otherwise valid customer profile impossible to approve.
create or replace function public.set_customer_business_verification(
  p_target_user_id uuid,
  p_verified boolean
)
returns void
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
begin
  if public.current_profile_role() is distinct from 'owner' then
    raise exception 'اعتماد حسابات العملاء متاح للمالك فقط.' using errcode = '42501';
  end if;

  update public.profiles
  set business_verified = p_verified
  where id = p_target_user_id
    and role = 'customer';

  if not found then
    raise exception 'لم يتم العثور على حساب عميل صالح للاعتماد.' using errcode = '22023';
  end if;
end;
$function$;
