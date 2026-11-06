alter table public.products
  add column if not exists seo_title text,
  add column if not exists seo_description text;

alter table public.categories
  add column if not exists seo_title text,
  add column if not exists seo_description text;

alter table public.products
  drop constraint if exists products_seo_title_len,
  add constraint products_seo_title_len check (seo_title is null or char_length(seo_title) <= 180),
  drop constraint if exists products_seo_description_len,
  add constraint products_seo_description_len check (seo_description is null or char_length(seo_description) <= 320);

alter table public.categories
  drop constraint if exists categories_seo_title_len,
  add constraint categories_seo_title_len check (seo_title is null or char_length(seo_title) <= 180),
  drop constraint if exists categories_seo_description_len,
  add constraint categories_seo_description_len check (seo_description is null or char_length(seo_description) <= 320);