-- Move order submission and image writes behind trusted server-side endpoints.
-- The server route verifies the customer, runs rate limits and Turnstile, and keeps
-- the Supabase service_role credential exclusively on the server.

create or replace function public.submit_customer_order_from_server(
  p_order jsonb,
  p_customer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_claim_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  v_previous_sub text := current_setting('request.jwt.claim.sub', true);
  v_result jsonb;
begin
  if v_claim_role is distinct from 'service_role' then
    raise exception 'يجب تنفيذ الطلب من خادم موثوق.' using errcode = '42501';
  end if;

  -- p_customer_id is supplied only by the server after verifying the user's JWT.
  -- Re-establish auth.uid() for the existing customer, approval and order rules.
  perform set_config('request.jwt.claim.sub', coalesce(p_customer_id::text, ''), true);
  v_result := public.submit_customer_order(p_order);
  perform set_config('request.jwt.claim.sub', coalesce(v_previous_sub, ''), true);
  return v_result;
exception when others then
  perform set_config('request.jwt.claim.sub', coalesce(v_previous_sub, ''), true);
  raise;
end;
$function$;

-- The old function is retained only as an internal implementation detail.
revoke execute on function public.submit_customer_order(jsonb)
  from public, anon, authenticated, service_role;
revoke execute on function public.submit_customer_order_from_server(jsonb, uuid)
  from public, anon, authenticated;
grant execute on function public.submit_customer_order_from_server(jsonb, uuid)
  to service_role;

-- Browser clients can no longer write raw bytes to these buckets.
-- Read policies are intentionally retained; the authenticated server endpoint performs
-- profile permission checks, decodes images, and stores normalized WebP files with service_role.
drop policy if exists product_images_staff_upload on storage.objects;
drop policy if exists product_images_staff_update on storage.objects;
drop policy if exists product_images_staff_delete on storage.objects;

drop policy if exists company_images_manager_upload on storage.objects;
drop policy if exists company_images_manager_update on storage.objects;
drop policy if exists company_images_manager_delete on storage.objects;

drop policy if exists profile_avatars_insert_own on storage.objects;
drop policy if exists profile_avatars_delete_own on storage.objects;
