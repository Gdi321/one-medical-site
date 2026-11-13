-- Keep the homepage editor and public location fields in the same settings row.
alter table public.company_settings
  add column if not exists site_design jsonb not null default '{}'::jsonb,
  add column if not exists location_latitude numeric(9,6),
  add column if not exists location_longitude numeric(9,6);

alter table public.company_settings
  drop constraint if exists company_settings_site_design_object,
  add constraint company_settings_site_design_object check (jsonb_typeof(site_design) = 'object'),
  drop constraint if exists company_settings_location_latitude_valid,
  add constraint company_settings_location_latitude_valid check (location_latitude is null or location_latitude between -90 and 90),
  drop constraint if exists company_settings_location_longitude_valid,
  add constraint company_settings_location_longitude_valid check (location_longitude is null or location_longitude between -180 and 180);

-- Keep the company email private while preserving the public catalog settings.
drop policy if exists settings_public_read on public.company_settings;
drop policy if exists settings_manage_read on public.company_settings;
create policy settings_manage_read on public.company_settings
  for select to authenticated
  using (public.current_profile_has_permission('settings.manage'));
revoke select on table public.company_settings from public, anon;
grant select on table public.company_settings to authenticated;

create or replace view public.site_public_settings with (security_barrier = true) as
select id, company_name, doctor_name, tagline, hero_highlight, hero_eyebrow, hero_text_side,
  hero_intro, hero_products_button, hero_account_button, hero_proof_title, hero_proof_text,
  hero_review_title, hero_review_text, trust_1_title, trust_1_text, trust_2_title, trust_2_text,
  trust_3_title, trust_3_text, trust_4_title, trust_4_text, catalog_eyebrow, catalog_heading,
  catalog_highlight, catalog_intro, catalog_search_placeholder, phone, whatsapp_number,
  whatsapp_welcome, address, about_heading, about_eyebrow, about_text, about_button,
  contact_eyebrow, contact_heading, contact_highlight, contact_text, announcement, section_order,
  updated_at, pharmacy_delivery_fee, logo_path, location_latitude, location_longitude, site_design
from public.company_settings where id = 1;
revoke all on public.site_public_settings from public;
grant select on public.site_public_settings to anon, authenticated;

-- Guest orders store the phone and address supplied at checkout; customer email is not required.
alter table public.orders alter column customer_id drop not null;
create index if not exists orders_phone_created_idx on public.orders (phone, created_at desc);

-- The old authenticated pharmacy flow remains server-verified. Public requests are pickup/quote requests.
create or replace function public.assign_pharmacy_delivery_fee()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare
  v_organization_type text;
  v_pharmacy_fee numeric(12,2);
begin
  if new.customer_id is null then
    new.delivery_fee := 0;
    new.delivery_mode := 'pickup';
    return new;
  end if;
  select organization_type into v_organization_type
  from public.profiles where id = new.customer_id;
  if not found or v_organization_type not in ('pharmacy','distributor') then
    raise exception 'نوع المنشأة غير صالح للطلب.' using errcode = '42501';
  end if;
  if v_organization_type = 'pharmacy' then
    select pharmacy_delivery_fee into v_pharmacy_fee
    from public.company_settings where id = 1;
    new.delivery_fee := coalesce(v_pharmacy_fee, 0);
    new.delivery_mode := 'delivery';
  else
    new.delivery_fee := 0;
    new.delivery_mode := 'pickup';
    new.address := 'استلام من مقر الشركة';
  end if;
  return new;
end;
$$;

-- Preserve verified customer orders. Anyone else is recorded as a public request with phone throttling.
create or replace function public.submit_customer_order(p_order jsonb)
returns jsonb language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_user_id uuid := auth.uid();
  v_role public.profile_role;
  v_business_verified boolean;
  v_organization_type text;
  v_order_id uuid;
  v_delivery_fee numeric(12,2) := 0;
  v_delivery_mode text := 'pickup';
  v_line jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_unit_price numeric(12,2);
  v_line_count integer := 0;
  v_order_attempts integer := 0;
  v_total numeric(14,2) := 0;
  v_org text;
  v_phone text;
  v_address text;
  v_note text;
  v_is_guest boolean := false;
begin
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

  if v_user_id is not null then
    select role, business_verified, organization_type
      into v_role, v_business_verified, v_organization_type
    from public.profiles where id = v_user_id;
    if v_role is distinct from 'customer'::public.profile_role then
      v_user_id := null;
      v_is_guest := true;
    elsif not coalesce(v_business_verified,false) then
      v_user_id := null;
      v_is_guest := true;
    elsif v_organization_type not in ('pharmacy','distributor') then
      raise exception 'نوع المنشأة غير صالح لإرسال الطلب.' using errcode = '42501';
    end if;
  else
    v_is_guest := true;
  end if;

  if v_is_guest and nullif(trim(coalesce(p_order ->> 'company_website','')), '') is not null then
    raise exception 'تعذر قبول الطلب.' using errcode = '42501';
  end if;
  v_org := left(trim(coalesce(p_order ->> 'organization_name', p_order ->> 'customer_name','')), 120);
  v_phone := left(trim(coalesce(p_order ->> 'phone','')), 30);
  v_address := left(trim(coalesce(p_order ->> 'address','')), 300);
  v_note := left(trim(coalesce(p_order ->> 'customer_note','')), 500);
  if v_organization_type = 'distributor' then
    v_address := 'استلام من مقر الشركة';
  end if;
  if char_length(v_org) < 1 or char_length(v_phone) < 8 or char_length(v_address) < 3 then
    raise exception 'أدخل الاسم ورقم هاتف وعنوانًا صالحًا.' using errcode = '22023';
  end if;
  if v_is_guest then
    perform pg_advisory_xact_lock(hashtextextended(v_phone, 0));
    select count(*) into v_order_attempts from public.orders
    where customer_id is null and phone = v_phone and created_at >= now() - interval '10 minutes';
    if v_order_attempts >= 4 then
      raise exception 'وصلت إلى الحد المؤقت للطلبات. انتظر عشر دقائق ثم حاول مرة أخرى.' using errcode = '22023';
    end if;
  else
    insert into public.order_submission_limits (user_id, window_started_at, attempts)
    values (v_user_id, now(), 1)
    on conflict (user_id) do update set
      window_started_at = case
        when public.order_submission_limits.window_started_at <= now() - interval '10 minutes' then now()
        else public.order_submission_limits.window_started_at
      end,
      attempts = case
        when public.order_submission_limits.window_started_at <= now() - interval '10 minutes' then 1
        else public.order_submission_limits.attempts + 1
      end
    returning attempts into v_order_attempts;
    if v_order_attempts > 6 then
      raise exception 'وصلت إلى الحد المؤقت للطلبات. انتظر عشر دقائق ثم حاول مرة أخرى.' using errcode = '22023';
    end if;
  end if;

  insert into public.orders (customer_id, organization_name, phone, address, customer_note, delivery_fee)
  values (v_user_id, v_org, v_phone, v_address, v_note, 0)
  returning id, delivery_fee, delivery_mode into v_order_id, v_delivery_fee, v_delivery_mode;

  for v_line in select value from jsonb_array_elements(p_order -> 'lines') loop
    begin
      v_quantity := (v_line ->> 'quantity')::integer;
    exception when others then
      raise exception 'كمية أحد المنتجات غير صالحة.' using errcode = '22023';
    end;
    if v_quantity < 1 or v_quantity > 10000 then
      raise exception 'كمية المنتج خارج النطاق المسموح.' using errcode = '22023';
    end if;
    begin
      select * into strict v_product from public.products
      where id = (v_line ->> 'product_id')::uuid and is_active for update;
    exception when no_data_found then
      raise exception 'أحد المنتجات لم يعد متاحًا. حدّث قائمة الطلب وحاول مرة أخرى.' using errcode = '22023';
    end;
    if v_product.stock < v_quantity and not v_is_guest then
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
  select total_amount, delivery_fee, delivery_mode into v_total, v_delivery_fee, v_delivery_mode
  from public.orders where id = v_order_id;
  insert into public.order_events (order_id, actor_id, event_type, new_status, details)
  values (v_order_id, v_user_id, 'submitted', 'new', jsonb_build_object(
    'line_count', v_line_count, 'estimated_total', v_total, 'delivery_fee', v_delivery_fee,
    'delivery_mode', v_delivery_mode, 'guest_order', v_is_guest
  ));
  return jsonb_build_object(
    'id', v_order_id, 'status', 'new', 'total_amount', v_total,
    'delivery_fee', v_delivery_fee, 'delivery_mode', v_delivery_mode
  );
end;
$$;

revoke all on function public.submit_customer_order(jsonb) from public;
grant execute on function public.submit_customer_order(jsonb) to anon, authenticated;

create or replace function public.admin_apply_bulk_discount(
  p_product_ids uuid[], p_discount_percent numeric, p_starts_at timestamptz, p_ends_at timestamptz
)
returns integer language plpgsql security definer set search_path = public, auth as $$
declare
  v_updated integer;
begin
  if not public.current_profile_has_permission('products.manage') then
    raise exception 'ليس لديك صلاحية إدارة المنتجات.' using errcode = '42501';
  end if;
  if p_discount_percent is null or p_discount_percent <= 0 or p_discount_percent >= 100 then
    raise exception 'نسبة الخصم يجب أن تكون بين 1 و99.' using errcode = '22023';
  end if;
  if p_product_ids is null or cardinality(p_product_ids) < 1 or cardinality(p_product_ids) > 1000 then
    raise exception 'اختر من منتج واحد إلى 1000 منتج.' using errcode = '22023';
  end if;
  if p_starts_at is not null and p_ends_at is not null and p_ends_at <= p_starts_at then
    raise exception 'وقت نهاية العرض يجب أن يأتي بعد بدايته.' using errcode = '22023';
  end if;
  update public.products
  set discount_price = round(price * (1 - p_discount_percent / 100), 2),
      discount_starts_at = p_starts_at,
      discount_ends_at = p_ends_at
  where id = any(p_product_ids)
    and round(price * (1 - p_discount_percent / 100), 2) > 0
    and round(price * (1 - p_discount_percent / 100), 2) < price;
  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;
revoke all on function public.admin_apply_bulk_discount(uuid[], numeric, timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_apply_bulk_discount(uuid[], numeric, timestamptz, timestamptz) to authenticated;

update public.company_settings
set hero_account_button = 'اطلب مباشرة برقم الهاتف'
where id = 1 and hero_account_button = 'أنشئ حسابًا للطلب';
