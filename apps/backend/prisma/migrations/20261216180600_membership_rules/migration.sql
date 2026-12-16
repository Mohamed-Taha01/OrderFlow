-- Week 2, T028: store and membership rules Prisma cannot express
-- (specs/002-store-onboarding/data-model.md `stores.slug`,
-- `store_memberships.permissions`, `store_memberships.is_owner`).

-- Words the platform uses itself (research.md R8). Mirrors RESERVED_SLUGS in
-- packages/shared/src/store.ts.
ALTER TABLE "stores"
  ADD CONSTRAINT "stores_slug_reserved_check"
  CHECK ("slug" NOT IN ('www', 'api', 'admin', 'app', 's', 'static', 'assets', 'mail'));

-- The permission keys of plan.md §10, as one function so the CHECK and the
-- owner trigger agree. Mirrors PERMISSION_KEYS in packages/shared; the
-- permission-parity spec keeps the two equal.
CREATE FUNCTION permission_keys() RETURNS text[]
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    SELECT ARRAY[
      'orders.create_manual', 'orders.confirm', 'orders.deposit', 'payments.collect',
      'orders.cancel', 'catalog.manage', 'inventory.receive', 'inventory.adjust',
      'inventory.resolve_discrepancy', 'fulfillment.pick', 'fulfillment.review',
      'fulfillment.pack', 'shipping.handover', 'shipping.update', 'customers.read',
      'settings.manage', 'members.manage'
    ]::text[]
  $$;

GRANT EXECUTE ON FUNCTION permission_keys() TO orderflow_app;

ALTER TABLE "store_memberships"
  ADD CONSTRAINT "store_memberships_permissions_check"
  CHECK ("permissions" <@ permission_keys());

-- The owner holds every permission at all times (FR-015): whatever an insert
-- or update writes, an owner's row ends up with the full list.
CREATE FUNCTION store_memberships_owner_permissions() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
  BEGIN
    IF NEW.is_owner THEN
      NEW.permissions := permission_keys();
    END IF;
    RETURN NEW;
  END;
  $$;

CREATE TRIGGER "store_memberships_owner_permissions"
  BEFORE INSERT OR UPDATE ON "store_memberships"
  FOR EACH ROW EXECUTE FUNCTION store_memberships_owner_permissions();
