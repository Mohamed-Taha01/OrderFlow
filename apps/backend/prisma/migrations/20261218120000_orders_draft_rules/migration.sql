-- specs/006-admin-orders data-model.md § Migration (research.md R3, R5).
-- No table, column, or grant changes.

-- R3: what a draft lacks is one of six known items; a draft lacks at least
-- one, and an order awaiting confirmation lacks none. Week 1's
-- orders_complete_unless_draft_check already requires the customer, name,
-- phone, and address once the order is not a draft.
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_missing_fields_values_check"
    CHECK ("missing_fields" <@ ARRAY['full_name', 'phone', 'governorate', 'area', 'street', 'lines']::text[]),
  ADD CONSTRAINT "orders_draft_has_missing_check"
    CHECK ("order_status" <> 'Draft' OR cardinality("missing_fields") > 0),
  ADD CONSTRAINT "orders_complete_has_none_missing_check"
    CHECK ("order_status" <> 'AwaitingConfirmation' OR cardinality("missing_fields") = 0);

-- R5, BR-07, scenario 11: once an order is past AwaitingConfirmation, its
-- customer, delivery address, and line content stay as confirmed. Status,
-- money, review, packing, and deposit columns stay writable for weeks 7–10.
-- Raised as a CHECK violation named "order_locked", so the API maps it with
-- isCheckViolation like any other database rule.
CREATE FUNCTION "orders_details_frozen"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."order_status" NOT IN ('Draft', 'AwaitingConfirmation') THEN
    RAISE EXCEPTION 'order % is past confirmation: "order_locked"', OLD."id"
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'order_locked',
            TABLE = 'orders';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "orders_details_frozen"
  BEFORE UPDATE OF "customer_id", "customer_name", "customer_phone",
                   "governorate", "area", "street", "landmark"
  ON "orders"
  FOR EACH ROW
  WHEN (
    OLD."customer_id" IS DISTINCT FROM NEW."customer_id"
    OR OLD."customer_name" IS DISTINCT FROM NEW."customer_name"
    OR OLD."customer_phone" IS DISTINCT FROM NEW."customer_phone"
    OR OLD."governorate" IS DISTINCT FROM NEW."governorate"
    OR OLD."area" IS DISTINCT FROM NEW."area"
    OR OLD."street" IS DISTINCT FROM NEW."street"
    OR OLD."landmark" IS DISTINCT FROM NEW."landmark"
  )
  EXECUTE FUNCTION "orders_details_frozen"();

-- The parent order is read under the caller's RLS policy, by (store_id, id),
-- so the composite key of E-03 is used and no other store is visible.
CREATE FUNCTION "order_items_frozen"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  status "order_status";
BEGIN
  SELECT o."order_status" INTO status
    FROM "orders" o
   WHERE o."store_id" = NEW."store_id"
     AND o."id" = NEW."order_id";

  IF status IS NOT NULL AND status NOT IN ('Draft', 'AwaitingConfirmation') THEN
    RAISE EXCEPTION 'order % is past confirmation: "order_locked"', NEW."order_id"
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'order_locked',
            TABLE = 'order_items';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "order_items_frozen_insert"
  BEFORE INSERT ON "order_items"
  FOR EACH ROW EXECUTE FUNCTION "order_items_frozen"();

CREATE TRIGGER "order_items_frozen_update"
  BEFORE UPDATE OF "variant_id", "quantity", "unit_price", "catalog_unit_price", "price_override_reason"
  ON "order_items"
  FOR EACH ROW
  WHEN (
    OLD."variant_id" IS DISTINCT FROM NEW."variant_id"
    OR OLD."quantity" IS DISTINCT FROM NEW."quantity"
    OR OLD."unit_price" IS DISTINCT FROM NEW."unit_price"
    OR OLD."catalog_unit_price" IS DISTINCT FROM NEW."catalog_unit_price"
    OR OLD."price_override_reason" IS DISTINCT FROM NEW."price_override_reason"
  )
  EXECUTE FUNCTION "order_items_frozen"();
