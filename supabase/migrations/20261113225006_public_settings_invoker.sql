-- Make the public settings view obey caller RLS and grant access only to its safe columns.
alter view public.site_public_settings set (security_invoker = true);

drop policy if exists settings_manage_read on public.company_settings;
drop policy if exists settings_public_read on public.company_settings;
create policy settings_public_read on public.company_settings
  for select to anon, authenticated
  using (id = 1);

revoke select on table public.company_settings from public, anon, authenticated;
grant select (
  id, company_name, doctor_name, tagline, hero_highlight, hero_eyebrow, hero_text_side,
  hero_intro, hero_products_button, hero_account_button, hero_proof_title, hero_proof_text,
  hero_review_title, hero_review_text, trust_1_title, trust_1_text, trust_2_title, trust_2_text,
  trust_3_title, trust_3_text, trust_4_title, trust_4_text, catalog_eyebrow, catalog_heading,
  catalog_highlight, catalog_intro, catalog_search_placeholder, phone, whatsapp_number,
  whatsapp_welcome, address, about_heading, about_eyebrow, about_text, about_button,
  contact_eyebrow, contact_heading, contact_highlight, contact_text, announcement, section_order,
  updated_at, pharmacy_delivery_fee, logo_path, location_latitude, location_longitude, site_design
) on table public.company_settings to anon, authenticated;

revoke all on public.site_public_settings from public;
grant select on public.site_public_settings to anon, authenticated;
