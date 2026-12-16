-- User Story 2: public order numbers from a locked monthly counter.
-- Constitution III: MAX(order_number) + 1 is forbidden.
-- Contract: specs/001-data-model/contracts/database.md, research.md R4.

ALTER TABLE "order_counters"
  ADD CONSTRAINT "order_counters_last_value_nonneg_check" CHECK ("last_value" >= 0),
  ADD CONSTRAINT "order_counters_year_month_check" CHECK ("year_month" ~ '^[0-9]{6}$');

-- Returns {store_code}-{YYMM}-{seq} for the store's next order this month.
-- The upsert takes the counter row's lock, so concurrent callers for one store
-- and month queue on it. Call it inside the transaction that inserts the
-- order: a rollback gives the number back.
CREATE FUNCTION "allocate_order_number"(
  p_store_id uuid,
  p_at timestamptz DEFAULT now()
) RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_code text;
  v_timezone text;
  v_year_month text;
  v_value integer;
BEGIN
  SELECT "store_code", "timezone" INTO v_code, v_timezone
    FROM "stores" WHERE "id" = p_store_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'store % does not exist', p_store_id
      USING ERRCODE = 'no_data_found';
  END IF;

  v_year_month := to_char(p_at AT TIME ZONE v_timezone, 'YYYYMM');

  INSERT INTO "order_counters" AS c ("store_id", "year_month", "last_value")
  VALUES (p_store_id, v_year_month, 1)
  ON CONFLICT ("store_id", "year_month")
    DO UPDATE SET "last_value" = c."last_value" + 1
  RETURNING c."last_value" INTO v_value;

  -- Pad to four digits only when shorter: lpad alone would truncate 10000.
  RETURN v_code || '-' || substr(v_year_month, 3, 4) || '-' ||
         CASE WHEN v_value < 10000 THEN lpad(v_value::text, 4, '0') ELSE v_value::text END;
END;
$$;

-- The application role arrives with User Story 4. Whichever of the two
-- migrations runs second grants EXECUTE, so neither story depends on the other.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orderflow_app') THEN
    GRANT EXECUTE ON FUNCTION "allocate_order_number"(uuid, timestamptz) TO orderflow_app;
  END IF;
END;
$$;
