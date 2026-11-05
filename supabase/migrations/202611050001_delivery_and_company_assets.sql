-- Secure pharmacy-only delivery, company branding assets and order totals.
alter table public.company_settings
  add column if not exists pharmacy_delivery_fee numeric(12,2) not null default 0,
  add column if not exists logo_path text;

alter table public.company_settings
  drop constraint if exists company_settings_delivery_fee_valid,
  add constraint company_settings_delivery_fee_valid check (pharmacy_delivery_fee >= 0),
  drop constraint if exists company_settings_logo_path_len,
  add constraint company_settings_logo_path_len check (logo_path is null or char_length(logo_path) <= 500);

alter table public.orders
  add column if not exists delivery_fee numeric(12,2) not null default 0,
  add column if not exists delivery_mode text not null default 'pickup';
update public.orders o set delivery_mode = case when p.organization_type = 'pharmacy' then 'delivery' else 'pickup' end
from public.profiles p where p.id = o.customer_id;
alter table public.orders
  drop constraint if exists orders_delivery_mode_valid,
  add constraint orders_delivery_mode_valid check (delivery_mode in ('delivery','pickup'));
alter table public.orders
  drop constraint if exists orders_delivery_fee_nonnegative,
  add constraint orders_delivery_fee_nonnegative check (delivery_fee >= 0);

-- The fee is derived from trusted profile and company settings at insert time.
-- Any fee supplied by a browser is discarded. Distributors receive pickup only.
create or replace function public.assign_pharmacy_delivery_fee()
returns trigger language plpgsql security definer set search_path = public, auth as $$
declare
  v_organization_type text;
  v_pharmacy_fee numeric(12,2);
begin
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
drop trigger if exists orders_assign_pharmacy_delivery on public.orders;
create trigger orders_assign_pharmacy_delivery
before insert on public.orders
for each row execute function public.assign_pharmacy_delivery_fee();

-- Recompute from server-priced order items whenever an RPC updates the total.
create or replace function public.recalculate_order_total_with_delivery()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.total_amount := coalesce(
    (select sum(oi.line_total) from public.order_items oi where oi.order_id = new.id), 0
  ) + coalesce(new.delivery_fee, 0);
  return new;
end;
$$;
drop trigger if exists orders_recalculate_total_with_delivery on public.orders;
create trigger orders_recalculate_total_with_delivery
before update of total_amount on public.orders
for each row execute function public.recalculate_order_total_with_delivery();

-- One short-lived counter per authenticated customer limits accidental or abusive order spam.
create table if not exists public.order_submission_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0)
);
alter table public.order_submission_limits enable row level security;
revoke all on table public.order_submission_limits from public, anon, authenticated;

-- Inventory audit entries retain the manager-supplied reason from the trusted RPC.
create or replace function public.log_inventory_change()
returns trigger language plpgsql security definer set search_path = public, auth as $$
begin
  insert into public.inventory_movements (product_id, actor_id, old_stock, new_stock, reason)
  values (
    new.id, auth.uid(), old.stock, new.stock,
    coalesce(nullif(left(trim(current_setting('app.inventory_reason', true)), 100), ''), 'manual_update')
  );
  return new;
end;
$$;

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
begin
  if v_user_id is null then
    raise exception 'يجب تسجيل الدخول قبل إرسال الطلب.' using errcode = '28000';
  end if;
  select role, business_verified, organization_type
    into v_role, v_business_verified, v_organization_type
  from public.profiles where id = v_user_id;
  if v_role is distinct from 'customer'::public.profile_role then
    raise exception 'هذا الحساب غير مخصص لإنشاء طلبات العملاء.' using errcode = '42501';
  end if;
  if not coalesce(v_business_verified,false) then
    raise exception 'حساب المنشأة غير معتمد بعد. تواصل مع الشركة لاعتماد الحساب قبل إرسال الطلب.' using errcode = '42501';
  end if;
  if v_organization_type not in ('pharmacy','distributor') then
    raise exception 'نوع المنشأة غير صالح لإرسال الطلب.' using errcode = '42501';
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
  if v_organization_type = 'distributor' then
    v_address := 'استلام من مقر الشركة';
  end if;
  if char_length(v_org) < 1 or char_length(v_phone) < 8 or char_length(v_address) < 3 then
    raise exception 'أدخل اسم المنشأة ورقم هاتف وعنوانًا صالحًا.' using errcode = '22023';
  end if;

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
    return jsonb_build_object('error', 'وصلت إلى الحد المؤقت للطلبات. انتظر عشر دقائق ثم حاول مرة أخرى.');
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
  select total_amount, delivery_fee, delivery_mode into v_total, v_delivery_fee, v_delivery_mode
  from public.orders where id = v_order_id;
  insert into public.order_events (order_id, actor_id, event_type, new_status, details)
  values (v_order_id, v_user_id, 'submitted', 'new', jsonb_build_object(
    'line_count', v_line_count, 'estimated_total', v_total, 'delivery_fee', v_delivery_fee,
    'delivery_mode', v_delivery_mode
  ));
  return jsonb_build_object(
    'id', v_order_id, 'status', 'new', 'total_amount', v_total,
    'delivery_fee', v_delivery_fee,
    'delivery_mode', v_delivery_mode
  );
end;
$$;

create or replace function public.admin_adjust_inventory(
  p_product_id uuid,
  p_new_stock integer,
  p_reason text
)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare
  v_stock integer;
  v_reason text := left(trim(coalesce(p_reason, '')), 100);
begin
  if auth.uid() is null or not public.current_profile_has_permission('products.manage') then
    raise exception 'لا تملك صلاحية إدارة المخزون.' using errcode = '42501';
  end if;
  if p_product_id is null or p_new_stock is null or p_new_stock < 0 or p_new_stock > 10000000 then
    raise exception 'قيمة المخزون خارج النطاق المسموح.' using errcode = '22023';
  end if;
  if char_length(v_reason) < 2 then
    raise exception 'اكتب سببًا واضحًا لتعديل المخزون.' using errcode = '22023';
  end if;
  perform set_config('app.inventory_reason', v_reason, true);
  update public.products set stock = p_new_stock where id = p_product_id returning stock into v_stock;
  if not found then raise exception 'المنتج غير موجود.' using errcode = 'P0002'; end if;
  return jsonb_build_object('product_id', p_product_id, 'stock', v_stock);
end;
$$;

-- A separate public-read bucket for the company logo; writes require settings.manage.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-assets', 'company-assets', true, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
create policy "company_images_public_read" on storage.objects for select to anon, authenticated
using (bucket_id = 'company-assets');
create policy "company_images_manager_upload" on storage.objects for insert to authenticated
with check (bucket_id = 'company-assets' and public.current_profile_has_permission('settings.manage'));
create policy "company_images_manager_update" on storage.objects for update to authenticated
using (bucket_id = 'company-assets' and public.current_profile_has_permission('settings.manage'))
with check (bucket_id = 'company-assets' and public.current_profile_has_permission('settings.manage'));
create policy "company_images_manager_delete" on storage.objects for delete to authenticated
using (bucket_id = 'company-assets' and public.current_profile_has_permission('settings.manage'));

revoke all on function public.assign_pharmacy_delivery_fee() from public, anon, authenticated;
revoke all on function public.recalculate_order_total_with_delivery() from public, anon, authenticated;
revoke all on function public.admin_adjust_inventory(uuid, integer, text) from public, anon;
grant execute on function public.admin_adjust_inventory(uuid, integer, text) to authenticated;
