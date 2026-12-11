-- The function is SECURITY DEFINER and validates auth.uid() internally.
-- Restrict the PostgREST RPC surface to signed-in users instead of PostgreSQL PUBLIC.
revoke execute on function public.submit_staff_access_request(text) from public, anon;
grant execute on function public.submit_staff_access_request(text) to authenticated;
