-- Initial schema for the medical company catalog and order workflow.
-- Apply once to a new Supabase project. Never expose a service_role key to the browser.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create type public.profile_role as enum ('owner', 'staff', 'customer');
create type public.order_status as enum (
  'new', 'reviewing', 'waiting_contact', 'confirmed', 'preparing', 'completed', 'cancelled'
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  organization_name text,
  organization_type text not null default '',
  phone text,
  business_verified boolean not null default false,
  role public.profile_role not null default 'customer',
  staff_permissions text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_full_name_len check (char_length(full_name) <= 120),
  constraint profiles_org_fields_valid check (
    char_length(coalesce(organization_name,'')) <= 120 and char_length(coalesce(phone,'')) <= 30 and
    organization_type in ('','pharmacy','distributor')
  ),
  constraint profiles_permissions_valid check (staff_permissions <@ array['products.manage','orders.manage','settings.manage','users.manage']::text[])
);

create table public.categories (
  id uuid primary key default extensions.gen_random_uuid(),
  name_ar text not null unique,
  description_ar text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint categories_name_len check (char_length(name_ar) between 1 and 100)
);
insert into public.categories (name_ar, sort_order) values
  ('العناية بالبشرة', 10),
  ('التجميل والعطور', 20),
  ('المستلزمات الطبية', 30)
on conflict (name_ar) do nothing;

create table public.products (
  id uuid primary key default extensions.gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name_ar text not null,
  code text unique,
  barcode text unique,
  manufacturer text,
  description_ar text,
  price numeric(12,2) not null,
  discount_price numeric(12,2),
  discount_starts_at timestamptz,
  discount_ends_at timestamptz,
  sort_order integer not null default 0,
  stock integer not null default 0,
  image_path text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint products_name_len check (char_length(name_ar) between 1 and 180),
  constraint products_price_positive check (price > 0),
  constraint products_discount_valid check (discount_price is null or (discount_price > 0 and discount_price < price)),
  constraint products_stock_nonnegative check (stock >= 0),
  constraint products_discount_dates_valid check (discount_starts_at is null or discount_ends_at is null or discount_ends_at > discount_starts_at),
  constraint products_image_path_len check (image_path is null or char_length(image_path) <= 500)
);

create table public.company_settings (
  id integer primary key check (id = 1),
  company_name text not null default 'One Medical',
  doctor_name text not null default 'دكتور هشام الشطوري',
  tagline text not null default 'كل احتياجات صيدليتك',
  hero_highlight text not null default 'في مكان واحد',
  hero_eyebrow text not null default 'عناية وجمال واحتياجات صيدلية',
  hero_text_side text not null default 'right',
  hero_intro text not null default '',
  hero_products_button text not null default 'تصفح المنتجات',
  hero_account_button text not null default 'أنشئ حسابًا للطلب',
  hero_proof_title text not null default 'تشكيلة متنوعة',
  hero_proof_text text not null default 'بشرة، تجميل، ومستلزمات طبية',
  hero_review_title text not null default 'طلب واضح',
  hero_review_text text not null default 'الفريق يراجع التفاصيل معك',
  trust_1_title text not null default 'عناية بالبشرة والشعر',
  trust_1_text text not null default 'منتجات يضيفها فريق الشركة',
  trust_2_title text not null default 'تجميل وعطور',
  trust_2_text text not null default 'أقسام متنوعة حسب الكتالوج',
  trust_3_title text not null default 'مستلزمات طبية',
  trust_3_text text not null default 'للصيدليات والعيادات',
  trust_4_title text not null default 'طلب منظم',
  trust_4_text text not null default 'مراجعة وتأكيد قبل الاعتماد',
  catalog_eyebrow text not null default 'اختار اللي محتاجه',
  catalog_heading text not null default 'تصفّح',
  catalog_highlight text not null default 'الكتالوج',
  catalog_intro text not null default 'ابحث بالاسم أو التصنيف أو الشركة المصنعة أو كود المنتج.',
  catalog_search_placeholder text not null default 'ابحث عن منتج، تصنيف، شركة مصنعة أو كود...',
  phone text not null default '',
  email text not null default '',
  whatsapp_number text not null default '',
  whatsapp_welcome text not null default '',
  address text not null default '',
  about_heading text not null default 'عناية، تجميل، ومستلزمات صيدلية',
  about_eyebrow text not null default 'عن One Medical',
  about_text text not null default '',
  about_button text not null default 'تواصل مع فريقنا',
  contact_eyebrow text not null default 'تواصل معنا',
  contact_heading text not null default 'محتاج تعرف',
  contact_highlight text not null default 'تفاصيل أكتر؟',
  contact_text text not null default '',
  announcement text not null default '',
  section_order text[] not null default array['hero','trust','catalog','about','contact']::text[],
  updated_at timestamptz not null default now(),
  constraint settings_lengths check (
    char_length(company_name) <= 140 and char_length(doctor_name) <= 140 and char_length(tagline) <= 180 and
    char_length(hero_highlight) <= 180 and char_length(hero_eyebrow) <= 120 and hero_text_side in ('right','left') and char_length(hero_intro) <= 600 and
    char_length(hero_products_button) <= 80 and char_length(hero_account_button) <= 100 and
    char_length(hero_proof_title) <= 80 and char_length(hero_proof_text) <= 120 and
    char_length(hero_review_title) <= 80 and char_length(hero_review_text) <= 120 and
    char_length(trust_1_title) <= 80 and char_length(trust_1_text) <= 120 and
    char_length(trust_2_title) <= 80 and char_length(trust_2_text) <= 120 and
    char_length(trust_3_title) <= 80 and char_length(trust_3_text) <= 120 and
    char_length(trust_4_title) <= 80 and char_length(trust_4_text) <= 120 and
    char_length(catalog_eyebrow) <= 80 and char_length(catalog_heading) <= 120 and
    char_length(catalog_highlight) <= 120 and char_length(catalog_intro) <= 240 and
    char_length(catalog_search_placeholder) <= 120 and
    char_length(phone) <= 40 and char_length(email) <= 254 and
    char_length(whatsapp_number) <= 24 and char_length(whatsapp_welcome) <= 240 and
    char_length(address) <= 240 and char_length(about_heading) <= 160 and char_length(about_eyebrow) <= 80 and
    char_length(about_text) <= 800 and char_length(about_button) <= 80 and
    char_length(contact_eyebrow) <= 80 and char_length(contact_heading) <= 100 and
    char_length(contact_highlight) <= 100 and char_length(contact_text) <= 400 and
    char_length(announcement) <= 180 and
    section_order <@ array['hero','trust','catalog','about','contact']::text[] and
    section_order @> array['hero','trust','catalog','about','contact']::text[] and
    cardinality(section_order) = 5
  )
);
insert into public.company_settings (id, company_name, doctor_name)
values (1, 'One Medical', 'دكتور هشام الشطوري') on conflict (id) do nothing;

create table public.orders (
  id uuid primary key default extensions.gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete restrict,
  organization_name text not null,
  phone text not null,
  address text not null,
  customer_note text not null default '',
  status public.order_status not null default 'new',
  total_amount numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_org_len check (char_length(organization_name) between 1 and 120),
  constraint orders_phone_len check (char_length(phone) between 8 and 30),
  constraint orders_address_len check (char_length(address) between 3 and 300),
  constraint orders_customer_note_len check (char_length(customer_note) <= 500),
  constraint orders_total_nonnegative check (total_amount >= 0)
);

create table public.order_items (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete restrict,
  product_name text not null,
  product_code text,
  quantity integer not null,
  unit_price numeric(12,2) not null,
  line_total numeric(14,2) generated always as (quantity * unit_price) stored,
  created_at timestamptz not null default now(),
  constraint order_items_quantity_valid check (quantity between 1 and 10000),
  constraint order_items_price_valid check (unit_price > 0)
);

create table public.order_events (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  old_status public.order_status,
  new_status public.order_status,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.order_staff_notes (
  id uuid primary key default extensions.gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  note text not null,
  created_at timestamptz not null default now(),
  constraint order_staff_notes_len check (char_length(note) between 1 and 1000)
);

create table public.inventory_movements (
  id uuid primary key default extensions.gen_random_uuid(),
  product_id uuid references public.products(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  old_stock integer not null,
  new_stock integer not null,
  reason text not null default 'manual_update',
  created_at timestamptz not null default now()
);

create index products_active_category_idx on public.products (category_id, sort_order, name_ar) where is_active;
create index products_active_stock_idx on public.products (stock) where is_active;
create index products_name_trgm_idx on public.products using gin (name_ar extensions.gin_trgm_ops);
create index products_manufacturer_trgm_idx on public.products using gin (manufacturer extensions.gin_trgm_ops);
create index orders_customer_created_idx on public.orders (customer_id, created_at desc);
create index orders_status_created_idx on public.orders (status, created_at desc);
create index order_items_order_idx on public.order_items (order_id);
create index order_events_order_idx on public.order_events (order_id, created_at desc);
create index order_staff_notes_order_idx on public.order_staff_notes (order_id, created_at desc);

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public, extensions as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger categories_touch before update on public.categories for each row execute function public.touch_updated_at();
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();
create trigger settings_touch before update on public.company_settings for each row execute function public.touch_updated_at();

create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public, auth as $$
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
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_auth_user();

create or replace function public.current_profile_role()
returns public.profile_role language sql stable security definer set search_path = public, auth as $$
  select p.role from public.profiles p where p.id = (select auth.uid())
$$;

create or replace function public.current_profile_has_permission(p_permission text)
returns boolean language sql stable security definer set search_path = public, auth as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid())
      and (p.role = 'owner' or (p.role = 'staff' and p_permission = any(p.staff_permissions)))
  )
$$;

create or replace function public.normalize_search_text(p_text text)
returns text language sql immutable parallel safe set search_path = public as $$
  select translate(
    lower(regexp_replace(coalesce(p_text, ''), '[ـًٌٍَُِّْٰ]', '', 'g')),
    'أإآىة', 'ااايه'
  )
$$;

create or replace function public.search_products(
  p_query_text text default '',
  p_category_id uuid default null,
  p_max_price numeric default null,
  p_only_available boolean default false,
  p_only_discounted boolean default false,
  p_limit integer default 48,
  p_offset integer default 0
)
returns table (
  id uuid, category_id uuid, category_name text, name_ar text, code text, barcode text,
  manufacturer text, description_ar text, price numeric, discount_price numeric,
  discount_starts_at timestamptz, discount_ends_at timestamptz, stock integer,
  image_path text, current_price numeric, is_discounted boolean, discount_percent integer
)
language sql stable security definer set search_path = public, extensions, auth as $$
  with term as (
    select public.normalize_search_text(left(trim(coalesce(p_query_text, '')), 100)) as q
  ), candidates as (
    select p.*, c.name_ar as cat_name,
      (p.discount_price is not null and p.discount_price < p.price
        and (p.discount_starts_at is null or p.discount_starts_at <= now())
        and (p.discount_ends_at is null or p.discount_ends_at >= now())) as deal,
      public.normalize_search_text(concat_ws(' ', p.name_ar, p.code, p.barcode, p.manufacturer, c.name_ar)) as search_blob,
      public.normalize_search_text(p.name_ar) as normalized_name
    from public.products p
    left join public.categories c on c.id = p.category_id and c.is_active
    where p.is_active
      and (p_category_id is null or p.category_id = p_category_id)
      and (not coalesce(p_only_available, false) or p.stock > 0)
  ), filtered as (
    select c.*, t.q
    from candidates c cross join term t
    where (t.q = '' or c.search_blob like '%' || t.q || '%'
      or (char_length(t.q) >= 3 and (
        extensions.similarity(c.normalized_name, t.q) > 0.18
        or extensions.similarity(public.normalize_search_text(coalesce(c.manufacturer,'')), t.q) > 0.22
      )))
      and (p_max_price is null or (case when c.deal then c.discount_price else c.price end) <= p_max_price)
      and (not coalesce(p_only_discounted, false) or c.deal)
  )
  select f.id, f.category_id, f.cat_name, f.name_ar, f.code, f.barcode, f.manufacturer,
    f.description_ar, f.price, f.discount_price, f.discount_starts_at, f.discount_ends_at,
    f.stock, f.image_path,
    case when f.deal then f.discount_price else f.price end as current_price,
    f.deal as is_discounted,
    case when f.deal then round((1 - f.discount_price / f.price) * 100)::integer else 0 end as discount_percent
  from filtered f
  order by
    case when f.q = '' then 0 when f.normalized_name = f.q then 0 when f.normalized_name like f.q || '%' then 1
      when f.code is not null and public.normalize_search_text(f.code) = f.q then 2 else 3 end,
    case when f.q <> '' then extensions.similarity(f.normalized_name, f.q) else 0 end desc,
    f.sort_order, f.name_ar
  limit least(greatest(coalesce(p_limit, 48), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

create or replace function public.submit_customer_order(p_order jsonb)
returns jsonb language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_user_id uuid := auth.uid();
  v_role public.profile_role;
  v_business_verified boolean;
  v_order_id uuid;
  v_line jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_unit_price numeric(12,2);
  v_line_count integer := 0;
  v_total numeric(14,2) := 0;
  v_org text;
  v_phone text;
  v_address text;
  v_note text;
begin
  if v_user_id is null then raise exception 'يجب تسجيل الدخول قبل إرسال الطلب.' using errcode = '28000'; end if;
  select role, business_verified into v_role, v_business_verified from public.profiles where id = v_user_id;
  if v_role is distinct from 'customer'::public.profile_role then
    raise exception 'هذا الحساب غير مخصص لإنشاء طلبات العملاء.' using errcode = '42501';
  end if;
  if not coalesce(v_business_verified,false) then
    raise exception 'حساب المنشأة غير معتمد بعد. تواصل مع الشركة لاعتماد الحساب قبل إرسال الطلب.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_order) is distinct from 'object' or jsonb_typeof(p_order -> 'lines') is distinct from 'array' then
    raise exception 'بيانات الطلب غير مكتملة.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_order -> 'lines') not between 1 and 40 then
    raise exception 'يجب أن يحتوي الطلب على منتج واحد على الأقل، وبحد أقصى 40 منتجًا.' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_order -> 'lines')) <>
     (select count(distinct value ->> 'product_id') from jsonb_array_elements(p_order -> 'lines')) then
    raise exception 'أزل المنتجات المكررة من الطلب ثم أعد المحاولة.' using errcode = '22023';
  end if;
  v_org := left(trim(coalesce(p_order ->> 'organization_name','')), 120);
  v_phone := left(trim(coalesce(p_order ->> 'phone','')), 30);
  v_address := left(trim(coalesce(p_order ->> 'address','')), 300);
  v_note := left(trim(coalesce(p_order ->> 'customer_note','')), 500);
  if char_length(v_org) < 1 or char_length(v_phone) < 8 or char_length(v_address) < 3 then
    raise exception 'أدخل اسم المنشأة ورقم هاتف وعنوانًا صالحًا.' using errcode = '22023';
  end if;

  insert into public.orders (customer_id, organization_name, phone, address, customer_note)
  values (v_user_id, v_org, v_phone, v_address, v_note)
  returning id into v_order_id;

  for v_line in select value from jsonb_array_elements(p_order -> 'lines') loop
    begin
      v_quantity := (v_line ->> 'quantity')::integer;
    exception when others then
      raise exception 'كمية أحد المنتجات غير صالحة.' using errcode = '22023';
    end;
    if v_quantity < 1 or v_quantity > 10000 then raise exception 'كمية المنتج خارج النطاق المسموح.' using errcode = '22023'; end if;
    begin
      select * into strict v_product from public.products
      where id = (v_line ->> 'product_id')::uuid and is_active for update;
    exception when no_data_found then
      raise exception 'أحد المنتجات لم يعد متاحًا. حدّث قائمة الطلب وحاول مرة أخرى.' using errcode = '22023';
    end;
    if v_product.stock < v_quantity then
      raise exception 'الكمية المطلوبة من المنتج «%» أكبر من المتاح حاليًا.', v_product.name_ar using errcode = '22023';
    end if;
    if v_product.discount_price is not null and v_product.discount_price < v_product.price
      and (v_product.discount_starts_at is null or v_product.discount_starts_at <= now())
      and (v_product.discount_ends_at is null or v_product.discount_ends_at >= now()) then
      v_unit_price := v_product.discount_price;
    else
      v_unit_price := v_product.price;
    end if;
    insert into public.order_items (order_id, product_id, product_name, product_code, quantity, unit_price)
    values (v_order_id, v_product.id, v_product.name_ar, v_product.code, v_quantity, v_unit_price);
    v_total := v_total + (v_unit_price * v_quantity);
    v_line_count := v_line_count + 1;
  end loop;

  update public.orders set total_amount = v_total where id = v_order_id;
  insert into public.order_events (order_id, actor_id, event_type, new_status, details)
  values (v_order_id, v_user_id, 'submitted', 'new', jsonb_build_object('line_count', v_line_count, 'estimated_total', v_total));
  return jsonb_build_object('id', v_order_id, 'status', 'new', 'total_amount', v_total);
end;
$$;

create or replace function public.log_order_change()
returns trigger language plpgsql security definer set search_path = public, auth as $$
begin
  if old.status is distinct from new.status then
    insert into public.order_events (order_id, actor_id, event_type, old_status, new_status, details)
    values (new.id, auth.uid(), 'status_changed', old.status, new.status, '{}'::jsonb);
  end if;
  return new;
end;
$$;
create trigger order_change_audit after update on public.orders for each row execute function public.log_order_change();

create or replace function public.log_inventory_change()
returns trigger language plpgsql security definer set search_path = public, auth as $$
begin
  if old.stock is distinct from new.stock then
    insert into public.inventory_movements (product_id, actor_id, old_stock, new_stock, reason)
    values (new.id, auth.uid(), old.stock, new.stock,
      case when auth.uid() is null then 'system' else 'manual_or_order_update' end);
  end if;
  return new;
end;
$$;
create trigger product_stock_audit after update of stock on public.products for each row execute function public.log_inventory_change();

create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_new_status public.order_status,
  p_internal_note text default null
)
returns public.orders language plpgsql security definer set search_path = public, auth as $$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_product public.products%rowtype;
  v_live_price numeric(12,2);
  v_allowed boolean := false;
begin
  if not public.current_profile_has_permission('orders.manage') then
    raise exception 'لا تملك صلاحية إدارة الطلبات.' using errcode = '42501';
  end if;
  select * into strict v_order from public.orders where id = p_order_id for update;
  v_allowed := case v_order.status
    when 'new' then p_new_status in ('reviewing','cancelled')
    when 'reviewing' then p_new_status in ('waiting_contact','confirmed','cancelled')
    when 'waiting_contact' then p_new_status in ('reviewing','confirmed','cancelled')
    when 'confirmed' then p_new_status in ('preparing','cancelled')
    when 'preparing' then p_new_status in ('completed','cancelled')
    else false
  end;
  if p_new_status = v_order.status then v_allowed := true; end if;
  if not v_allowed then raise exception 'تغيير الحالة المطلوب غير مسموح به من الحالة الحالية.' using errcode = '22023'; end if;
  if p_new_status = 'confirmed' and v_order.status <> 'confirmed' then
    if exists (select 1 from public.order_items oi where oi.order_id = v_order.id and oi.product_id is null) then
      raise exception 'تعذر تأكيد الطلب لوجود منتج محذوف. راجع تفاصيله أولًا.' using errcode = '22023';
    end if;
    for v_item in
      select oi.product_id, sum(oi.quantity)::integer as qty, min(oi.product_name) as item_name
      from public.order_items oi where oi.order_id = v_order.id group by oi.product_id
    loop
      select * into v_product from public.products where id = v_item.product_id for update;
      if not found or not v_product.is_active or v_product.stock < v_item.qty then
        raise exception 'المخزون الحالي لا يكفي لتأكيد المنتج «%».', v_item.item_name using errcode = '22023';
      end if;
      if v_product.discount_price is not null and v_product.discount_price < v_product.price
        and (v_product.discount_starts_at is null or v_product.discount_starts_at <= now())
        and (v_product.discount_ends_at is null or v_product.discount_ends_at >= now()) then
        v_live_price := v_product.discount_price;
      else v_live_price := v_product.price;
      end if;
      update public.order_items set unit_price = v_live_price
      where order_id = v_order.id and product_id = v_product.id;
      update public.products set stock = stock - v_item.qty where id = v_product.id;
    end loop;
    update public.orders set total_amount = coalesce(
      (select sum(oi.line_total) from public.order_items oi where oi.order_id = v_order.id),0)
    where id = v_order.id;
    insert into public.order_events (order_id, actor_id, event_type, details)
    select v_order.id, auth.uid(), 'confirmation_prices_recalculated',
      jsonb_build_object('confirmed_total',coalesce(sum(oi.line_total),0))
    from public.order_items oi where oi.order_id = v_order.id;
  end if;
  if p_new_status = 'cancelled' and v_order.status in ('confirmed','preparing') then
    for v_item in
      select oi.product_id, sum(oi.quantity)::integer as qty
      from public.order_items oi where oi.order_id = v_order.id group by oi.product_id
    loop
      update public.products set stock = stock + v_item.qty where id = v_item.product_id;
    end loop;
  end if;
  update public.orders set status = p_new_status
  where id = v_order.id returning * into v_order;
  if p_internal_note is not null and length(trim(p_internal_note)) > 0 then
    insert into public.order_staff_notes (order_id, actor_id, note)
    values (v_order.id, auth.uid(), left(trim(p_internal_note),1000));
  end if;
  return v_order;
end;
$$;

create or replace function public.admin_replace_order_items(p_order_id uuid, p_lines jsonb)
returns numeric language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_order public.orders%rowtype;
  v_line jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_price numeric(12,2);
  v_total numeric(14,2) := 0;
  v_count integer := 0;
begin
  if not public.current_profile_has_permission('orders.manage') then
    raise exception 'لا تملك صلاحية إدارة الطلبات.' using errcode = '42501';
  end if;
  select * into strict v_order from public.orders where id = p_order_id for update;
  if v_order.status not in ('new','reviewing','waiting_contact') then
    raise exception 'لا يمكن تعديل المنتجات بعد تأكيد الطلب.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 40 then
    raise exception 'يجب أن يحتوي الطلب على منتج واحد على الأقل.' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_lines)) <>
     (select count(distinct value ->> 'product_id') from jsonb_array_elements(p_lines)) then
    raise exception 'قائمة المنتجات تحتوي عناصر مكررة.' using errcode = '22023';
  end if;
  delete from public.order_items where order_id = v_order.id;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_quantity := (v_line ->> 'quantity')::integer;
    if v_quantity < 1 or v_quantity > 10000 then raise exception 'كمية المنتج غير صالحة.' using errcode = '22023'; end if;
    select * into strict v_product from public.products where id = (v_line ->> 'product_id')::uuid and is_active for update;
    if v_product.stock < v_quantity then raise exception 'الكمية المتاحة لا تكفي للمنتج «%».', v_product.name_ar using errcode = '22023'; end if;
    if v_product.discount_price is not null and v_product.discount_price < v_product.price
      and (v_product.discount_starts_at is null or v_product.discount_starts_at <= now())
      and (v_product.discount_ends_at is null or v_product.discount_ends_at >= now()) then
      v_price := v_product.discount_price;
    else v_price := v_product.price;
    end if;
    insert into public.order_items (order_id, product_id, product_name, product_code, quantity, unit_price)
    values (v_order.id, v_product.id, v_product.name_ar, v_product.code, v_quantity, v_price);
    v_total := v_total + v_price * v_quantity;
    v_count := v_count + 1;
  end loop;
  update public.orders set total_amount = v_total where id = v_order.id;
  insert into public.order_events (order_id, actor_id, event_type, details)
  values (v_order.id, auth.uid(), 'items_replaced', jsonb_build_object('line_count',v_count,'estimated_total',v_total));
  return v_total;
end;
$$;

create or replace function public.admin_update_order_details(
  p_order_id uuid, p_organization_name text, p_phone text, p_address text, p_customer_note text default ''
)
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  v_order public.orders%rowtype;
  v_org text := left(trim(coalesce(p_organization_name,'')),120);
  v_phone text := left(trim(coalesce(p_phone,'')),30);
  v_address text := left(trim(coalesce(p_address,'')),300);
  v_note text := left(trim(coalesce(p_customer_note,'')),500);
begin
  if not public.current_profile_has_permission('orders.manage') then
    raise exception 'لا تملك صلاحية إدارة الطلبات.' using errcode = '42501';
  end if;
  select * into strict v_order from public.orders where id = p_order_id for update;
  if char_length(v_org) < 1 or char_length(v_phone) < 8 or char_length(v_address) < 3 then
    raise exception 'بيانات العميل أو العنوان غير صالحة.' using errcode = '22023';
  end if;
  update public.orders set organization_name=v_org, phone=v_phone, address=v_address, customer_note=v_note where id=v_order.id;
  insert into public.order_events (order_id, actor_id, event_type, details)
  values (v_order.id, auth.uid(), 'customer_details_updated', jsonb_build_object(
    'organization_changed',v_order.organization_name is distinct from v_org,
    'phone_changed',v_order.phone is distinct from v_phone,
    'address_changed',v_order.address is distinct from v_address,
    'note_changed',v_order.customer_note is distinct from v_note));
end;
$$;

create or replace function public.set_staff_permissions(
  p_target_user_id uuid,
  p_role public.profile_role,
  p_permissions text[] default '{}'
)
returns void language plpgsql security definer set search_path = public, auth as $$
declare
  v_current_user uuid := auth.uid();
begin
  if public.current_profile_role() is distinct from 'owner' then raise exception 'هذه العملية متاحة للمالك فقط.' using errcode = '42501'; end if;
  if p_target_user_id = v_current_user then raise exception 'لا يمكن تغيير صلاحيات حساب المالك الحالي.' using errcode = '22023'; end if;
  if exists (select 1 from public.profiles where id = p_target_user_id and role = 'owner') then
    raise exception 'حساب المالك يُدار يدويًا من قاعدة البيانات.' using errcode = '22023';
  end if;
  if p_role not in ('staff','customer') then raise exception 'يمكن تعيين دور موظف أو عميل فقط.' using errcode = '22023'; end if;
  if coalesce(p_permissions,'{}') <@ array['products.manage','orders.manage','settings.manage','users.manage']::text[] then
    update public.profiles set role = p_role,
      staff_permissions = case when p_role = 'staff' then coalesce(p_permissions,'{}') else '{}'::text[] end
    where id = p_target_user_id;
    if not found then raise exception 'لم يتم العثور على الحساب.' using errcode = '22023'; end if;
  else raise exception 'قائمة الصلاحيات تحتوي قيمة غير مسموحة.' using errcode = '22023'; end if;
end;
$$;

create or replace function public.set_customer_business_verification(p_target_user_id uuid, p_verified boolean)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if public.current_profile_role() is distinct from 'owner' then
    raise exception 'اعتماد حسابات العملاء متاح للمالك فقط.' using errcode = '42501';
  end if;
  update public.profiles set business_verified = p_verified
  where id = p_target_user_id and role = 'customer'
    and organization_type in ('pharmacy','distributor')
    and char_length(trim(coalesce(organization_name,''))) > 0
    and char_length(trim(coalesce(phone,''))) >= 8;
  if not found then raise exception 'لم يتم العثور على حساب عميل.' using errcode = '22023'; end if;
end;
$$;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.company_settings enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.order_staff_notes enable row level security;
alter table public.inventory_movements enable row level security;

create policy "profiles_read_self_or_manager" on public.profiles for select to authenticated
using (id = (select auth.uid()) or (public.current_profile_role() = 'owner' and public.current_profile_has_permission('users.manage')));

create policy "active_categories_public_read" on public.categories for select to anon, authenticated
using (is_active or public.current_profile_has_permission('products.manage'));
create policy "categories_manage_insert" on public.categories for insert to authenticated
with check (public.current_profile_has_permission('products.manage'));
create policy "categories_manage_update" on public.categories for update to authenticated
using (public.current_profile_has_permission('products.manage')) with check (public.current_profile_has_permission('products.manage'));
create policy "categories_manage_delete" on public.categories for delete to authenticated
using (public.current_profile_has_permission('products.manage'));

create policy "active_products_public_read" on public.products for select to anon, authenticated
using (is_active or public.current_profile_has_permission('products.manage'));
create policy "products_manage_insert" on public.products for insert to authenticated
with check (public.current_profile_has_permission('products.manage'));
create policy "products_manage_update" on public.products for update to authenticated
using (public.current_profile_has_permission('products.manage')) with check (public.current_profile_has_permission('products.manage'));
create policy "products_manage_delete" on public.products for delete to authenticated
using (public.current_profile_has_permission('products.manage'));

create policy "settings_public_read" on public.company_settings for select to anon, authenticated using (true);
create policy "settings_manage_update" on public.company_settings for update to authenticated
using (public.current_profile_has_permission('settings.manage')) with check (public.current_profile_has_permission('settings.manage'));

create policy "orders_customer_or_staff_read" on public.orders for select to authenticated
using (customer_id = (select auth.uid()) or public.current_profile_has_permission('orders.manage'));
create policy "orders_customer_insert_rpc_only" on public.orders for insert to authenticated with check (false);
create policy "orders_no_client_update" on public.orders for update to authenticated using (false) with check (false);
create policy "orders_no_client_delete" on public.orders for delete to authenticated using (false);

create policy "items_customer_or_staff_read" on public.order_items for select to authenticated
using (exists (select 1 from public.orders o where o.id = order_id and (o.customer_id = (select auth.uid()) or public.current_profile_has_permission('orders.manage'))));
create policy "items_no_client_write" on public.order_items for all to authenticated using (false) with check (false);

create policy "events_customer_or_staff_read" on public.order_events for select to authenticated
using (exists (select 1 from public.orders o where o.id = order_id and (o.customer_id = (select auth.uid()) or public.current_profile_has_permission('orders.manage'))));
create policy "events_no_client_write" on public.order_events for all to authenticated using (false) with check (false);

create policy "staff_notes_staff_read" on public.order_staff_notes for select to authenticated
using (public.current_profile_has_permission('orders.manage'));
create policy "staff_notes_no_client_write" on public.order_staff_notes for all to authenticated using (false) with check (false);

create policy "inventory_staff_read" on public.inventory_movements for select to authenticated
using (public.current_profile_has_permission('products.manage'));
create policy "inventory_no_client_write" on public.inventory_movements for all to authenticated using (false) with check (false);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-assets', 'product-assets', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "product_images_public_read" on storage.objects for select to anon, authenticated
using (bucket_id = 'product-assets');
create policy "product_images_staff_upload" on storage.objects for insert to authenticated
with check (bucket_id = 'product-assets' and public.current_profile_has_permission('products.manage'));
create policy "product_images_staff_update" on storage.objects for update to authenticated
using (bucket_id = 'product-assets' and public.current_profile_has_permission('products.manage'))
with check (bucket_id = 'product-assets' and public.current_profile_has_permission('products.manage'));
create policy "product_images_staff_delete" on storage.objects for delete to authenticated
using (bucket_id = 'product-assets' and public.current_profile_has_permission('products.manage'));

grant usage on schema public to anon, authenticated;
grant select on public.categories, public.products, public.company_settings to anon, authenticated;
grant select on public.profiles, public.orders, public.order_items, public.order_events, public.inventory_movements to authenticated;
grant select on public.order_staff_notes to authenticated;
grant insert, update, delete on public.categories, public.products to authenticated;
grant update on public.company_settings to authenticated;
grant execute on function public.current_profile_role() to authenticated;
grant execute on function public.current_profile_has_permission(text) to authenticated;
grant execute on function public.normalize_search_text(text) to anon, authenticated;
grant execute on function public.search_products(text, uuid, numeric, boolean, boolean, integer, integer) to anon, authenticated;
grant execute on function public.submit_customer_order(jsonb) to authenticated;
grant execute on function public.admin_update_order_status(uuid, public.order_status, text) to authenticated;
grant execute on function public.admin_replace_order_items(uuid, jsonb) to authenticated;
grant execute on function public.admin_update_order_details(uuid, text, text, text, text) to authenticated;
grant execute on function public.set_staff_permissions(uuid, public.profile_role, text[]) to authenticated;
grant execute on function public.set_customer_business_verification(uuid, boolean) to authenticated;

revoke all on function public.submit_customer_order(jsonb) from public, anon;
revoke all on function public.admin_update_order_status(uuid, public.order_status, text) from public, anon;
revoke all on function public.admin_replace_order_items(uuid, jsonb) from public, anon;
revoke all on function public.admin_update_order_details(uuid, text, text, text, text) from public, anon;
revoke all on function public.set_staff_permissions(uuid, public.profile_role, text[]) from public, anon;
revoke all on function public.set_customer_business_verification(uuid, boolean) from public, anon;
