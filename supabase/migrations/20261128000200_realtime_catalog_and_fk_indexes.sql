-- Enable realtime notifications for storefront catalog and editable public settings.
-- This migration is intended for review and must be applied before live updates are active.
alter publication supabase_realtime add table
  public.products,
  public.categories,
  public.site_public_settings;

-- Cover foreign-key lookups flagged by Supabase performance advisors.
create index if not exists inventory_movements_product_id_idx
  on public.inventory_movements (product_id);
create index if not exists inventory_movements_actor_id_idx
  on public.inventory_movements (actor_id);
create index if not exists order_events_actor_id_idx
  on public.order_events (actor_id);
create index if not exists order_items_product_id_idx
  on public.order_items (product_id);
create index if not exists order_staff_notes_actor_id_idx
  on public.order_staff_notes (actor_id);
