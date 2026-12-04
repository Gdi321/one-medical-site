-- Emergency rollback for the additive customer email/OAuth onboarding migration.
-- Run only if the migration must be reverted.
drop function if exists public.complete_customer_profile(text, text, text, text);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
begin
  insert into public.profiles (id, full_name, organization_name, organization_type, phone)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120),
    left(coalesce(new.raw_user_meta_data ->> 'organization_name', ''), 120),
    case when new.raw_user_meta_data ->> 'organization_type' in ('pharmacy','distributor')
      then new.raw_user_meta_data ->> 'organization_type' else '' end,
    left(coalesce(new.raw_user_meta_data ->> 'phone', ''), 30)
  )
  on conflict (id) do nothing;
  return new;
end;
$function$;
