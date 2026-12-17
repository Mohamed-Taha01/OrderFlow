-- Week 3: catalog and stock rules Prisma cannot express (rule E-04).
-- Source: specs/003-product-catalog/data-model.md § Changes, research.md R3–R5, R8, R9.
--
-- No table is added, so no grant or RLS policy is due: every table here has
-- had FORCE RLS and its orderflow_app grants since week 2. The triggers run
-- as the caller, so RLS applies inside them too.

-- ---------------------------------------------------------------------------
-- Photos: a row can only point at a file under its own store's prefix (FR-018).
-- ---------------------------------------------------------------------------

ALTER TABLE "product_images"
  ADD CONSTRAINT "product_images_key_in_store_check"
    CHECK ("storage_key" LIKE 'stores/' || "store_id"::text || '/%');

CREATE UNIQUE INDEX "product_images_storage_key_uq" ON "product_images" ("storage_key");

-- ---------------------------------------------------------------------------
-- Names
-- ---------------------------------------------------------------------------

ALTER TABLE "categories"
  ADD CONSTRAINT "categories_name_not_empty_check" CHECK (btrim("name") <> '');

-- Unique in the store, ignoring case and surrounding spaces, whatever the status (FR-002).
CREATE UNIQUE INDEX "categories_name_uq" ON "categories" ("store_id", lower(btrim("name")));

ALTER TABLE "products"
  ADD CONSTRAINT "products_name_not_empty_check" CHECK (btrim("name") <> '');

-- ---------------------------------------------------------------------------
-- Variants (research.md R8, R9)
-- ---------------------------------------------------------------------------

-- Stored trimmed and uppercase, so `ts-blk-m` can never sit beside `TS-BLK-M`:
-- the week-1 UNIQUE (store_id, sku) then covers every spelling.
ALTER TABLE "product_variants"
  ADD CONSTRAINT "product_variants_sku_normalized_check"
    CHECK ("sku" = upper(btrim("sku")) AND "sku" <> ''),
  ADD CONSTRAINT "product_variants_size_color_trimmed_check"
    CHECK (
      ("size" IS NULL OR ("size" = btrim("size") AND "size" <> ''))
      AND ("color" IS NULL OR ("color" = btrim("color") AND "color" <> ''))
    );

-- One variant per size and color pair in a product, ignoring case (FR-007).
CREATE UNIQUE INDEX "product_variants_pair_uq" ON "product_variants" (
  "store_id", "product_id", lower(coalesce("size", '')), lower(coalesce("color", ''))
);

-- Every variant gets its balance row in the store's default warehouse
-- (FR-013, research.md R4), as every store gets its warehouse (week 1).
CREATE FUNCTION "product_variants_inventory_row"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "inventory" ("store_id", "variant_id", "warehouse_id")
  SELECT NEW."store_id", NEW."id", w."id"
    FROM "warehouses" w
   WHERE w."store_id" = NEW."store_id" AND w."is_default";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'store % has no default warehouse', NEW."store_id"
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'product_variants_inventory_row',
            TABLE = 'product_variants';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "product_variants_inventory_row"
  AFTER INSERT ON "product_variants"
  FOR EACH ROW EXECUTE FUNCTION "product_variants_inventory_row"();

-- ---------------------------------------------------------------------------
-- Stock movements (research.md R3, R5)
-- ---------------------------------------------------------------------------

-- An opening count is applied once per variant (FR-020, SC-005).
CREATE UNIQUE INDEX "stock_movements_one_opening_uq"
  ON "stock_movements" ("store_id", "variant_id")
  WHERE "movement_type" = 'Opening';

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_reason_not_empty_check" CHECK (btrim("reason") <> ''),
  -- The sign follows the type. Week 1 already refuses zero.
  ADD CONSTRAINT "stock_movements_sign_check"
    CHECK (
      ("movement_type" IN ('Opening', 'Receipt', 'ReturnInspection') AND "quantity" > 0)
      OR ("movement_type" = 'ShipmentIssue' AND "quantity" < 0)
      OR "movement_type" = 'Adjustment'
    );

-- Physical quantity changes only here: each movement is applied to its
-- variant's balance in the same statement, so physical always equals the sum
-- of the ledger (SC-003). A result below reserved fails the week-1 CHECK
-- inventory_physical_gte_reserved_check and the movement rolls back with it.
--
-- Week 10 must consume the reservation (lower reserved_quantity) before it
-- inserts the ShipmentIssue movement (contracts/database.md).
CREATE FUNCTION "stock_movements_apply_to_inventory"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "inventory" i
     SET "physical_quantity" = i."physical_quantity" + NEW."quantity",
         "updated_at" = now()
    FROM "warehouses" w
   WHERE w."id" = i."warehouse_id"
     AND w."store_id" = i."store_id"
     AND w."is_default"
     AND i."store_id" = NEW."store_id"
     AND i."variant_id" = NEW."variant_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'variant % has no inventory row', NEW."variant_id"
      USING ERRCODE = 'check_violation',
            CONSTRAINT = 'stock_movements_apply_to_inventory',
            TABLE = 'stock_movements';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "stock_movements_apply_to_inventory"
  AFTER INSERT ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION "stock_movements_apply_to_inventory"();
