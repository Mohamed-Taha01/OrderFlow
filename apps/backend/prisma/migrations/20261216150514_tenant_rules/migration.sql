-- User Story 5: every record belongs to exactly one store.
-- Constitution II, data-model.md, research.md R10, FR-005 to FR-008.
-- Same-store links are composite foreign keys in the data_model migration.

-- Shapes
ALTER TABLE "stores"
  ADD CONSTRAINT "stores_slug_check" CHECK ("slug" ~ '^[a-z0-9](-?[a-z0-9])*$'),
  ADD CONSTRAINT "stores_store_code_check" CHECK ("store_code" ~ '^[A-Z]{4}$');

ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase_check" CHECK ("email" = lower("email"));

-- E.164 shape only. The pilot's +20 rule stays in the shared Zod schema, so a
-- GCC country code needs no migration (constitution VII).
ALTER TABLE "customers"
  ADD CONSTRAINT "customers_phone_e164_check" CHECK ("phone_e164" ~ '^\+[1-9][0-9]{7,14}$');

-- One default warehouse per store, created with the store.
CREATE UNIQUE INDEX "warehouses_one_default_uq"
  ON "warehouses" ("store_id")
  WHERE "is_default";

CREATE FUNCTION "stores_default_warehouse"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "warehouses" ("store_id", "name", "is_default")
  VALUES (NEW."id", 'Main', true);
  RETURN NEW;
END;
$$;

CREATE TRIGGER "stores_default_warehouse"
  AFTER INSERT ON "stores"
  FOR EACH ROW EXECUTE FUNCTION "stores_default_warehouse"();

-- At most one owner per store, and the owner cannot be disabled. The
-- store-creation transaction (week 2) writes the owner, so each store has one.
CREATE UNIQUE INDEX "store_memberships_one_owner_uq"
  ON "store_memberships" ("store_id")
  WHERE "is_owner";

ALTER TABLE "store_memberships"
  ADD CONSTRAINT "store_memberships_owner_active_check"
    CHECK (NOT ("is_owner" AND "status" = 'Disabled'));
