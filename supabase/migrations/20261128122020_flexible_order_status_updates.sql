-- Allow administrators to correct an order to any supported workflow status.
-- Inventory is reserved when an order enters a fulfillment state and restored
-- when a reserved order is moved back to an unfulfilled state or cancelled.
create or replace function public.admin_update_order_status(
  p_order_id uuid,
  p_new_status public.order_status,
  p_internal_note text default null
)
returns public.orders
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_product public.products%rowtype;
  v_live_price numeric(12,2);
  v_should_reserve boolean := false;
  v_should_restore boolean := false;
begin
  if not public.current_profile_has_permission('orders.manage') then
    raise exception 'لا تملك صلاحية إدارة الطلبات.' using errcode = '42501';
  end if;

  select * into strict v_order
  from public.orders
  where id = p_order_id
  for update;

  if p_new_status is not distinct from v_order.status then
    if p_internal_note is not null and length(trim(p_internal_note)) > 0 then
      insert into public.order_staff_notes (order_id, actor_id, note)
      values (v_order.id, auth.uid(), left(trim(p_internal_note),1000));
    end if;
    return v_order;
  end if;

  -- Completed orders are terminal: reopening them could consume inventory twice.
  if v_order.status = 'completed' then
    raise exception 'الطلب المكتمل لا يمكن تغيير حالته.' using errcode = '22023';
  end if;

  -- Completed orders have already consumed their stock. Moving them between
  -- statuses must never deduct stock a second time.
  v_should_reserve := p_new_status in ('confirmed','preparing','completed')
    and v_order.status not in ('confirmed','preparing','completed');

  -- A reservation is returned only when leaving a reserved, unfinished order.
  v_should_restore := v_order.status in ('confirmed','preparing')
    and p_new_status in ('new','reviewing','waiting_contact','cancelled');

  if v_should_reserve then
    if exists (
      select 1 from public.order_items oi
      where oi.order_id = v_order.id and oi.product_id is null
    ) then
      raise exception 'تعذر اعتماد الطلب لوجود منتج محذوف. راجع تفاصيله أولًا.'
        using errcode = '22023';
    end if;

    for v_item in
      select oi.product_id, sum(oi.quantity)::integer as qty,
        min(oi.product_name) as item_name
      from public.order_items oi
      where oi.order_id = v_order.id
      group by oi.product_id
    loop
      select * into v_product
      from public.products
      where id = v_item.product_id
      for update;

      if not found or not v_product.is_active or v_product.stock < v_item.qty then
        raise exception 'المخزون الحالي لا يكفي لتأكيد المنتج «%».', v_item.item_name
          using errcode = '22023';
      end if;

      if v_product.discount_price is not null
        and v_product.discount_price < v_product.price
        and (v_product.discount_starts_at is null or v_product.discount_starts_at <= now())
        and (v_product.discount_ends_at is null or v_product.discount_ends_at >= now()) then
        v_live_price := v_product.discount_price;
      else
        v_live_price := v_product.price;
      end if;

      update public.order_items
      set unit_price = v_live_price
      where order_id = v_order.id and product_id = v_product.id;

      update public.products
      set stock = stock - v_item.qty
      where id = v_product.id;
    end loop;

    update public.orders
    set total_amount = coalesce((
      select sum(oi.line_total)
      from public.order_items oi
      where oi.order_id = v_order.id
    ),0)
    where id = v_order.id;

    insert into public.order_events (order_id, actor_id, event_type, details)
    select v_order.id, auth.uid(), 'confirmation_prices_recalculated',
      jsonb_build_object('confirmed_total',coalesce(sum(oi.line_total),0))
    from public.order_items oi
    where oi.order_id = v_order.id;
  elsif v_should_restore then
    for v_item in
      select oi.product_id, sum(oi.quantity)::integer as qty
      from public.order_items oi
      where oi.order_id = v_order.id and oi.product_id is not null
      group by oi.product_id
    loop
      update public.products
      set stock = stock + v_item.qty
      where id = v_item.product_id;
    end loop;
  end if;

  update public.orders
  set status = p_new_status
  where id = v_order.id
  returning * into v_order;

  if p_internal_note is not null and length(trim(p_internal_note)) > 0 then
    insert into public.order_staff_notes (order_id, actor_id, note)
    values (v_order.id, auth.uid(), left(trim(p_internal_note),1000));
  end if;

  return v_order;
end;
$function$;
