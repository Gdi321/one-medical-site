-- Enable live updates for records shown in the owner/admin workspace.
do $$
declare
  v_table text;
begin
  foreach v_table in array array['orders','profiles','staff_access_requests','inventory_movements'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end
$$;

-- Support monthly order sorting and the staff request reviewer foreign key.
create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists staff_access_requests_reviewed_by_idx on public.staff_access_requests (reviewed_by);

-- An already-approved customer may complete a missing organization type at checkout.
-- The choice is accepted only for that same approved customer profile.
create or replace function public.submit_customer_order(p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'auth', 'extensions'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_role public.profile_role;
  v_business_verified boolean;
  v_organization_type text;
  v_requested_organization_type text;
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
    elsif nullif(trim(v_organization_type),'') is null then
      v_requested_organization_type := nullif(trim(p_order ->> 'organization_type'),'');
      if v_requested_organization_type is null
        or v_requested_organization_type not in ('pharmacy','distributor') then
        raise exception 'حدد نوع المنشأة لإكمال الطلب: صيدلية أو موزع.' using errcode = '22023';
      end if;

      update public.profiles
      set organization_type = v_requested_organization_type
      where id = v_user_id
        and role = 'customer'
        and business_verified is true
        and nullif(trim(organization_type),'') is null;

      if not found then
        select organization_type into v_organization_type
        from public.profiles where id = v_user_id;
        if v_organization_type not in ('pharmacy','distributor') then
          raise exception 'تعذر حفظ نوع المنشأة. حدّث بيانات الحساب وحاول مرة أخرى.' using errcode = '22023';
        end if;
      else
        v_organization_type := v_requested_organization_type;
      end if;
    elsif v_organization_type not in ('pharmacy','distributor') then
      raise exception 'نوع المنشأة المسجل غير صالح. راجع الإدارة لتصحيح بيانات الحساب.' using errcode = '42501';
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
$function$;
