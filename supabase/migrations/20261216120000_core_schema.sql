-- OrderFlow core schema. Source of truth: plan.md sections 6, 9, 10, 11, and 14.
--
-- Access model:
--   * Every operational table carries store_id and has RLS enabled.
--   * Active members of a store can read its rows. A disabled member reads nothing,
--     because every policy goes through private.is_active_member().
--   * Catalog tables (categories, products, variants, images) are written directly
--     by members holding catalog.manage.
--   * Orders, inventory, reservations, shipments, and every log table are written
--     only by security-definer functions. Clients have no insert/update/delete on them.
--   * Composite foreign keys (store_id, id) keep child rows inside their parent's store.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------

create type public.record_status as enum ('Active', 'Archived');
create type public.member_status as enum ('Active', 'Disabled');
create type public.catalog_status as enum ('Published', 'Archived');
create type public.order_source as enum ('Storefront', 'WhatsApp', 'Instagram', 'Facebook', 'Phone', 'Other');
create type public.order_status as enum (
  'Draft', 'AwaitingConfirmation', 'Ready', 'InFulfillment', 'OutForDelivery', 'Delivered', 'Cancelled'
);
create type public.line_status as enum ('Open', 'Held', 'Shipped', 'Cancelled');
create type public.payment_method as enum ('Cod', 'CodWithDeposit');
create type public.deposit_status as enum ('NotRequested', 'AwaitingTransfer', 'Received');
create type public.deposit_disposition as enum ('ReturnedManually', 'Kept', 'MovedToNewOrder');
create type public.collection_status as enum ('Pending', 'Collected', 'Failed');
create type public.shipment_status as enum ('HandedOver', 'Delivered', 'Failed');
create type public.movement_type as enum ('Opening', 'Receipt', 'Adjustment', 'ShipmentIssue', 'ReturnInspection');
create type public.reservation_status as enum ('Active', 'Released', 'Consumed');
create type public.contact_result as enum ('Confirmed', 'Refused', 'NoAnswer', 'WrongNumber');
create type public.discrepancy_status as enum ('Open', 'Resolved');
create type public.history_subject as enum ('Order', 'Line', 'Shipment');

-- ---------------------------------------------------------------------------
-- Pure helpers
-- ---------------------------------------------------------------------------

-- Mirrors normalizeEgyptianPhone in packages/shared/src/phone.ts. Returns null when invalid.
create function public.normalize_phone(input text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  candidate text := regexp_replace(btrim(coalesce(input, '')), '[\s-]', '', 'g');
begin
  if left(candidate, 2) = '00' then
    candidate := '+' || substr(candidate, 3);
  end if;

  if candidate ~ '^01\d{9}$' then
    candidate := '+20' || substr(candidate, 2);
  elsif candidate ~ '^20(10|11|12|15)\d{8}$' then
    candidate := '+' || candidate;
  end if;

  if candidate ~ '^\+20(10|11|12|15)\d{8}$' then
    return candidate;
  end if;
  return null;
end;
$$;

create function private.all_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'orders.create_manual', 'orders.confirm', 'orders.deposit', 'payments.collect', 'orders.cancel',
    'catalog.manage', 'inventory.receive', 'inventory.adjust', 'inventory.resolve_discrepancy',
    'fulfillment.pick', 'fulfillment.review', 'fulfillment.pack',
    'shipping.handover', 'shipping.update', 'customers.read', 'settings.manage', 'members.manage'
  ]::text[]
$$;

-- Blocks UPDATE and DELETE on append-only tables, whoever the caller is.
create function private.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------------
-- Stores and members
-- ---------------------------------------------------------------------------

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  store_code text not null unique check (store_code ~ '^[A-Z]{4}$'),
  logo_url text,
  primary_color text check (primary_color is null or primary_color ~ '^#[0-9a-fA-F]{6}$'),
  description text,
  contact_info text,
  policy_text text,
  default_language text not null default 'ar' check (default_language in ('ar', 'en')),
  currency text not null default 'EGP',
  timezone text not null default 'Africa/Cairo',
  shipping_fee numeric(12, 2) not null default 0 check (shipping_fee >= 0),
  low_stock_threshold integer not null default 3 check (low_stock_threshold >= 0),
  require_different_reviewer boolean not null default false,
  status public.record_status not null default 'Active',
  custom_domain text unique,
  created_at timestamptz not null default now()
);

create table public.store_members (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  user_id uuid not null references auth.users (id),
  is_owner boolean not null default false,
  status public.member_status not null default 'Active',
  permissions text[] not null default '{}' check (permissions <@ private.all_permissions()),
  display_name text,
  created_at timestamptz not null default now(),
  unique (store_id, user_id),
  check (not (is_owner and status = 'Disabled'))
);
create unique index store_members_one_owner on public.store_members (store_id) where is_owner;
create index store_members_user on public.store_members (user_id);

-- RLS helpers. Security definer so policies on store_members itself do not recurse.
create function private.is_active_member(target_store uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.store_members m
    where m.store_id = target_store
      and m.user_id = auth.uid()
      and m.status = 'Active'
  )
$$;

create function private.has_permission(target_store uuid, permission_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.store_members m
    where m.store_id = target_store
      and m.user_id = auth.uid()
      and m.status = 'Active'
      and (m.is_owner or permission_key = any (m.permissions))
  )
$$;

grant execute on function private.is_active_member(uuid) to authenticated;
grant execute on function private.has_permission(uuid, text) to authenticated;

create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  name text not null,
  is_default boolean not null default false,
  unique (store_id, id)
);
create unique index warehouses_one_default on public.warehouses (store_id) where is_default;

-- Append-only. Written by private.check_permission(), which does not raise, so the row survives.
create table public.permission_denials (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id),
  user_id uuid,
  permission_key text not null,
  created_at timestamptz not null default now()
);
create index permission_denials_store on public.permission_denials (store_id, created_at desc);

-- Use in RPC functions as:
--   if not private.check_permission(p_store, 'orders.cancel') then
--     return jsonb_build_object('error', 'forbidden');
--   end if;
-- Returning instead of raising keeps the denial row committed.
create function private.check_permission(target_store uuid, permission_key text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.has_permission(target_store, permission_key) then
    return true;
  end if;
  insert into public.permission_denials (store_id, user_id, permission_key)
  values (target_store, auth.uid(), permission_key);
  return false;
end;
$$;

-- ---------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  name text not null check (length(btrim(name)) between 1 and 120),
  description text,
  status public.record_status not null default 'Active',
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (store_id, id)
);
create index categories_store on public.categories (store_id, display_order);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  category_id uuid,
  name text not null check (length(btrim(name)) between 1 and 200),
  description text,
  base_price numeric(12, 2) not null check (base_price >= 0),
  status public.catalog_status not null default 'Published',
  created_at timestamptz not null default now(),
  unique (store_id, id),
  foreign key (store_id, category_id) references public.categories (store_id, id)
);
create index products_store_status on public.products (store_id, status);
create index products_store_category on public.products (store_id, category_id);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  product_id uuid not null,
  sku text not null check (length(btrim(sku)) between 1 and 64),
  size text,
  color text,
  price_override numeric(12, 2) check (price_override is null or price_override >= 0),
  status public.catalog_status not null default 'Published',
  created_at timestamptz not null default now(),
  unique (store_id, id),
  unique (store_id, sku),
  foreign key (store_id, product_id) references public.products (store_id, id)
);
create index product_variants_product on public.product_variants (store_id, product_id);

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  product_id uuid not null,
  color text,
  url text not null,
  sort_order integer not null default 0,
  foreign key (store_id, product_id) references public.products (store_id, id) on delete cascade
);
create index product_images_product on public.product_images (store_id, product_id, sort_order);

-- ---------------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------------

create table public.inventory (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  variant_id uuid not null,
  warehouse_id uuid not null,
  physical_quantity integer not null default 0,
  reserved_quantity integer not null default 0,
  unique (store_id, variant_id, warehouse_id),
  check (reserved_quantity >= 0),
  check (physical_quantity >= reserved_quantity),
  foreign key (store_id, variant_id) references public.product_variants (store_id, id),
  foreign key (store_id, warehouse_id) references public.warehouses (store_id, id)
);

-- Every variant gets a zero balance row in the store's default warehouse.
create function private.create_inventory_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.inventory (store_id, variant_id, warehouse_id)
  select new.store_id, new.id, w.id
  from public.warehouses w
  where w.store_id = new.store_id and w.is_default;
  return new;
end;
$$;

create trigger product_variants_inventory
after insert on public.product_variants
for each row execute function private.create_inventory_row();

create table public.stock_movements (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id),
  variant_id uuid not null,
  movement_type public.movement_type not null,
  quantity integer not null check (quantity <> 0),
  reason text,
  reference_type text,
  reference_id uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (store_id, variant_id) references public.product_variants (store_id, id)
);
create index stock_movements_variant on public.stock_movements (store_id, variant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Customers and orders
-- ---------------------------------------------------------------------------

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  full_name text not null,
  phone_e164 text not null check (phone_e164 ~ '^\+20(10|11|12|15)\d{8}$'),
  created_at timestamptz not null default now(),
  unique (store_id, id),
  unique (store_id, phone_e164)
);

create table public.order_counters (
  store_id uuid not null references public.stores (id),
  year_month text not null check (year_month ~ '^\d{4}$'),
  last_value integer not null default 0,
  primary key (store_id, year_month)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  order_number text not null,
  customer_id uuid,
  source public.order_source not null,
  order_status public.order_status not null,
  missing_fields text[] not null default '{}',
  shortage_reason text,

  payment_method public.payment_method not null default 'Cod',
  deposit_status public.deposit_status not null default 'NotRequested',
  deposit_amount numeric(12, 2) check (deposit_amount is null or deposit_amount > 0),
  deposit_channel text,
  deposit_reference text,
  deposit_received_by uuid,
  deposit_received_at timestamptz,
  deposit_disposition public.deposit_disposition,

  collection_status public.collection_status not null default 'Pending',
  collected_by uuid,
  collected_at timestamptz,

  subtotal numeric(12, 2) not null default 0 check (subtotal >= 0),
  shipping_fee numeric(12, 2) not null default 0 check (shipping_fee >= 0),
  total numeric(12, 2) not null default 0 check (total >= 0),
  balance_due numeric(12, 2) not null default 0,
  notes text,

  customer_name text,
  customer_phone text check (customer_phone is null or customer_phone ~ '^\+20(10|11|12|15)\d{8}$'),
  governorate text,
  area text,
  street text,
  landmark text,

  confirmed_by uuid,
  confirmed_at timestamptz,
  preparation_started_by uuid,
  preparation_started_at timestamptz,
  current_preparer uuid,
  cancelled_by uuid,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_by uuid,
  created_at timestamptz not null default now(),

  unique (store_id, id),
  unique (store_id, order_number),
  foreign key (store_id, customer_id) references public.customers (store_id, id),
  check (deposit_amount is null or deposit_amount <= total),
  check ((deposit_status = 'NotRequested') = (deposit_amount is null))
);
create index orders_store_status on public.orders (store_id, order_status, created_at desc);
create index orders_store_phone on public.orders (store_id, customer_phone);
create index orders_store_source on public.orders (store_id, source, created_at desc);
create index orders_store_created on public.orders (store_id, created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  order_id uuid not null,
  variant_id uuid not null,
  product_name text not null,
  sku text not null,
  size text,
  color text,
  catalog_unit_price numeric(12, 2) not null check (catalog_unit_price >= 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  price_override_reason text,
  quantity integer not null check (quantity > 0),
  line_total numeric(12, 2) not null check (line_total >= 0),
  line_status public.line_status not null default 'Open',
  picked_quantity integer not null default 0 check (picked_quantity >= 0),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_result text,
  packed_by uuid,
  packed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (store_id, id),
  foreign key (store_id, order_id) references public.orders (store_id, id),
  -- Restrict: a variant with order history cannot be deleted, only archived.
  foreign key (store_id, variant_id) references public.product_variants (store_id, id),
  check (unit_price = catalog_unit_price or price_override_reason is not null),
  check (packed_at is null or reviewed_at is not null)
);
create index order_items_order on public.order_items (store_id, order_id);
create index order_items_sku on public.order_items (store_id, sku);

create table public.inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  order_item_id uuid not null,
  variant_id uuid not null,
  quantity integer not null check (quantity > 0),
  status public.reservation_status not null default 'Active',
  created_at timestamptz not null default now(),
  released_at timestamptz,
  foreign key (store_id, order_item_id) references public.order_items (store_id, id),
  foreign key (store_id, variant_id) references public.product_variants (store_id, id)
);
-- One active reservation per order line (plan.md section 9, rule 5).
create unique index inventory_reservations_one_active
  on public.inventory_reservations (order_item_id) where status = 'Active';

create table public.contact_attempts (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id),
  order_id uuid not null,
  result public.contact_result not null,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  foreign key (store_id, order_id) references public.orders (store_id, id)
);
create index contact_attempts_order on public.contact_attempts (store_id, order_id, created_at desc);

create table public.picking_records (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id),
  order_item_id uuid not null,
  expected_quantity integer not null check (expected_quantity >= 0),
  picked_quantity integer not null check (picked_quantity >= 0),
  status text not null,
  picked_by uuid,
  created_at timestamptz not null default now(),
  foreign key (store_id, order_item_id) references public.order_items (store_id, id)
);

create table public.stock_discrepancies (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  order_item_id uuid not null,
  variant_id uuid not null,
  expected_quantity integer not null,
  actual_quantity integer not null check (actual_quantity >= 0),
  reason text not null,
  status public.discrepancy_status not null default 'Open',
  reported_by uuid,
  reported_at timestamptz not null default now(),
  resolved_by uuid,
  resolved_at timestamptz,
  resolution text,
  foreign key (store_id, order_item_id) references public.order_items (store_id, id),
  foreign key (store_id, variant_id) references public.product_variants (store_id, id)
);
create index stock_discrepancies_open on public.stock_discrepancies (store_id, status);

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  order_id uuid not null,
  shipping_company text not null,
  tracking_number text,
  status public.shipment_status not null default 'HandedOver',
  customer_agreed_by uuid,
  customer_agreed_at timestamptz,
  customer_agreement_note text,
  handed_over_by uuid,
  handed_over_at timestamptz not null default now(),
  status_updated_by uuid,
  status_updated_at timestamptz,
  cancellation_requested boolean not null default false,
  unique (store_id, id),
  foreign key (store_id, order_id) references public.orders (store_id, id)
);
create index shipments_order on public.shipments (store_id, order_id);

create table public.shipment_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  shipment_id uuid not null,
  order_item_id uuid not null,
  quantity integer not null check (quantity > 0),
  unique (shipment_id, order_item_id),
  foreign key (store_id, shipment_id) references public.shipments (store_id, id),
  foreign key (store_id, order_item_id) references public.order_items (store_id, id)
);

create table public.status_history (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id),
  order_id uuid not null,
  subject public.history_subject not null,
  subject_id uuid not null,
  old_status text,
  new_status text not null,
  changed_by uuid,
  reason text,
  created_at timestamptz not null default now(),
  foreign key (store_id, order_id) references public.orders (store_id, id)
);
create index status_history_order on public.status_history (store_id, order_id, created_at);

-- Append-only tables.
create trigger permission_denials_append_only before update or delete on public.permission_denials
  for each row execute function private.forbid_change();
create trigger stock_movements_append_only before update or delete on public.stock_movements
  for each row execute function private.forbid_change();
create trigger contact_attempts_append_only before update or delete on public.contact_attempts
  for each row execute function private.forbid_change();
create trigger status_history_append_only before update or delete on public.status_history
  for each row execute function private.forbid_change();

-- ---------------------------------------------------------------------------
-- Store creation and order numbers
-- ---------------------------------------------------------------------------

-- plan.md section 13.1: one transaction creates the store, its default warehouse,
-- and the owner membership. One store per account in the pilot.
create function public.create_store(p_name text, p_slug text, p_store_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_store uuid;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if exists (select 1 from public.store_members where user_id = v_user and is_owner) then
    raise exception 'store_already_exists' using errcode = 'P0001';
  end if;

  insert into public.stores (name, slug, store_code)
  values (btrim(p_name), lower(btrim(p_slug)), upper(btrim(p_store_code)))
  returning id into v_store;

  insert into public.warehouses (store_id, name, is_default)
  values (v_store, 'Default', true);

  insert into public.store_members (store_id, user_id, is_owner, status, permissions)
  values (v_store, v_user, true, 'Active', private.all_permissions());

  return v_store;
end;
$$;

-- plan.md section 11.2: STORE-YYMM-NNNN, counter row locked by the upsert.
-- Never MAX(order_number) + 1.
create function private.next_order_number(target_store uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_period text;
  v_value integer;
begin
  select s.store_code, to_char(now() at time zone s.timezone, 'YYMM')
  into v_code, v_period
  from public.stores s
  where s.id = target_store;

  if v_code is null then
    raise exception 'store_not_found' using errcode = 'P0002';
  end if;

  insert into public.order_counters as c (store_id, year_month, last_value)
  values (target_store, v_period, 1)
  on conflict (store_id, year_month) do update set last_value = c.last_value + 1
  returning c.last_value into v_value;

  return v_code || '-' || v_period || '-' || lpad(v_value::text, 4, '0');
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

-- Start from nothing. The storefront (anon) gets its own read paths in a later migration.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema private from public, anon;

-- Objects created by later migrations start closed too. Each migration grants what it needs.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

grant select on all tables in schema public to authenticated;
grant execute on function public.normalize_phone(text) to authenticated;
grant execute on function public.create_store(text, text, text) to authenticated;

-- Catalog: direct writes, gated by RLS below.
grant insert, update, delete on public.categories, public.products, public.product_variants, public.product_images
  to authenticated;

-- Store settings: only these columns. slug, store_code, status, and currency stay fixed.
grant update (
  name, logo_url, primary_color, description, contact_info, policy_text, default_language,
  shipping_fee, low_stock_threshold, require_different_reviewer
) on public.stores to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.stores enable row level security;
alter table public.store_members enable row level security;
alter table public.warehouses enable row level security;
alter table public.permission_denials enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_images enable row level security;
alter table public.inventory enable row level security;
alter table public.stock_movements enable row level security;
alter table public.customers enable row level security;
alter table public.order_counters enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.inventory_reservations enable row level security;
alter table public.contact_attempts enable row level security;
alter table public.picking_records enable row level security;
alter table public.stock_discrepancies enable row level security;
alter table public.shipments enable row level security;
alter table public.shipment_items enable row level security;
alter table public.status_history enable row level security;

create policy stores_select on public.stores for select to authenticated
  using (private.is_active_member(id));
create policy stores_update on public.stores for update to authenticated
  using (private.has_permission(id, 'settings.manage'))
  with check (private.has_permission(id, 'settings.manage'));

-- A user always sees their own membership, so the app can tell a disabled member why.
create policy store_members_select on public.store_members for select to authenticated
  using (user_id = auth.uid() or private.is_active_member(store_id));

create policy permission_denials_select on public.permission_denials for select to authenticated
  using (private.has_permission(store_id, 'members.manage'));

create policy customers_select on public.customers for select to authenticated
  using (private.has_permission(store_id, 'customers.read'));

-- Member read on the remaining operational tables.
do $$
declare
  t text;
begin
  foreach t in array array[
    'warehouses', 'categories', 'products', 'product_variants', 'product_images',
    'inventory', 'stock_movements', 'order_counters', 'orders', 'order_items',
    'inventory_reservations', 'contact_attempts', 'picking_records', 'stock_discrepancies',
    'shipments', 'shipment_items', 'status_history'
  ] loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (private.is_active_member(store_id))',
      t || '_select', t
    );
  end loop;

  foreach t in array array['categories', 'products', 'product_variants', 'product_images'] loop
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (private.has_permission(store_id, %L))',
      t || '_insert', t, 'catalog.manage'
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (private.has_permission(store_id, %L)) with check (private.has_permission(store_id, %L))',
      t || '_update', t, 'catalog.manage', 'catalog.manage'
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using (private.has_permission(store_id, %L))',
      t || '_delete', t, 'catalog.manage'
    );
  end loop;
end;
$$;
