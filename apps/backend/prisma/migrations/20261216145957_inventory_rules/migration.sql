-- User Story 1: stock balances cannot become impossible.
-- Constitution III (inventory integrity) and IV (one-way reservations).
-- Source: specs/001-data-model/data-model.md, FR-009 to FR-011.

ALTER TABLE "inventory"
  ADD CONSTRAINT "inventory_reserved_nonneg_check" CHECK ("reserved_quantity" >= 0),
  ADD CONSTRAINT "inventory_physical_gte_reserved_check" CHECK ("physical_quantity" >= "reserved_quantity");

ALTER TABLE "inventory_reservations"
  ADD CONSTRAINT "inventory_reservations_quantity_positive_check" CHECK ("quantity" > 0),
  ADD CONSTRAINT "inventory_reservations_released_at_check"
    CHECK (("status" = 'Active') = ("released_at" IS NULL));

-- One active reservation per order line. Released and consumed rows stay as history.
CREATE UNIQUE INDEX "inventory_reservations_one_active_uq"
  ON "inventory_reservations" ("order_item_id")
  WHERE "status" = 'Active';

-- A reservation changes at most once, one way: Active to Released or Consumed.
-- Its quantity and links never change. The operation that changes it writes a
-- status-history row with subject 'Reservation' in the same transaction.
CREATE FUNCTION "inventory_reservations_one_way"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."store_id" IS DISTINCT FROM OLD."store_id"
     OR NEW."order_item_id" IS DISTINCT FROM OLD."order_item_id"
     OR NEW."variant_id" IS DISTINCT FROM OLD."variant_id"
     OR NEW."quantity" IS DISTINCT FROM OLD."quantity"
     OR NEW."created_at" IS DISTINCT FROM OLD."created_at" THEN
    RAISE EXCEPTION 'a reservation''s quantity and links never change'
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'inventory_reservations_one_way',
            TABLE = 'inventory_reservations';
  END IF;

  IF (NEW."status" IS DISTINCT FROM OLD."status"
      OR NEW."released_at" IS DISTINCT FROM OLD."released_at")
     AND NOT (OLD."status" = 'Active' AND NEW."status" IN ('Released', 'Consumed')) THEN
    RAISE EXCEPTION 'a reservation moves once, from Active to Released or Consumed (was %, asked %)',
        OLD."status", NEW."status"
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'inventory_reservations_one_way',
            TABLE = 'inventory_reservations';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "inventory_reservations_one_way"
  BEFORE UPDATE ON "inventory_reservations"
  FOR EACH ROW EXECUTE FUNCTION "inventory_reservations_one_way"();
