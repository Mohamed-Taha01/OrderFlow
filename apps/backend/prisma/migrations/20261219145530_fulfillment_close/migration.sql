-- Week 9: hold, discrepancy resolution, review, and packing
-- (specs/009-fulfillment-close). No table and no column here; the
-- resolution note arrived in the migration before this one. Rules the week-1
-- record_rules migration already holds (packed after reviewed; a resolved
-- case names its resolution, resolver, and time) are not repeated.

-- ---------------------------------------------------------------------------
-- Rules (data-model.md § Migrations, research.md R5, R6)
-- ---------------------------------------------------------------------------

ALTER TABLE "order_items"
  -- E-20: review records one result, "passed", with who and when.
  ADD CONSTRAINT "order_items_review_fields_check"
    CHECK (
      ("review_result" IS NULL AND "reviewed_by" IS NULL AND "reviewed_at" IS NULL)
      OR ("review_result" = 'Passed' AND "reviewed_by" IS NOT NULL AND "reviewed_at" IS NOT NULL)
    ),
  ADD CONSTRAINT "order_items_packing_fields_check"
    CHECK (("packed_by" IS NULL) = ("packed_at" IS NULL));

ALTER TABLE "stock_discrepancies"
  -- A partial shipment carries the customer's agreement; nothing else carries a
  -- note. IS NOT DISTINCT FROM keeps a NULL resolution from passing the check.
  ADD CONSTRAINT "stock_discrepancies_resolution_note_check"
    CHECK (
      ("resolution" IS NOT DISTINCT FROM 'PartialShipment' AND "resolution_note" IS NOT NULL
        AND btrim("resolution_note") <> '')
      OR ("resolution" IS DISTINCT FROM 'PartialShipment' AND "resolution_note" IS NULL)
    );

-- Constitution IV: a review or a packing, once recorded, is evidence.
CREATE FUNCTION "order_items_progress_once"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD."review_result" IS NOT NULL AND NEW."review_result" IS DISTINCT FROM OLD."review_result")
     OR (OLD."reviewed_by" IS NOT NULL AND NEW."reviewed_by" IS DISTINCT FROM OLD."reviewed_by")
     OR (OLD."reviewed_at" IS NOT NULL AND NEW."reviewed_at" IS DISTINCT FROM OLD."reviewed_at")
     OR (OLD."packed_by" IS NOT NULL AND NEW."packed_by" IS DISTINCT FROM OLD."packed_by")
     OR (OLD."packed_at" IS NOT NULL AND NEW."packed_at" IS DISTINCT FROM OLD."packed_at") THEN
    RAISE EXCEPTION 'line % keeps its review and packing: "order_items_progress_once"', OLD."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_items_progress_once', TABLE = 'order_items';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "order_items_progress_once"
  BEFORE UPDATE OF "review_result", "reviewed_by", "reviewed_at", "packed_by", "packed_at"
  ON "order_items"
  FOR EACH ROW EXECUTE FUNCTION "order_items_progress_once"();

-- FR-002: a resolved case never changes again.
CREATE FUNCTION "stock_discrepancies_resolve_once"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'Resolved' THEN
    RAISE EXCEPTION 'case % is already resolved: "case_not_open"', OLD."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'case_not_open', TABLE = 'stock_discrepancies';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "stock_discrepancies_resolve_once"
  BEFORE UPDATE ON "stock_discrepancies"
  FOR EACH ROW EXECUTE FUNCTION "stock_discrepancies_resolve_once"();

GRANT UPDATE ("resolution_note") ON "stock_discrepancies" TO orderflow_app;

-- ---------------------------------------------------------------------------
-- Internal (contracts/database.md § Internal)
-- ---------------------------------------------------------------------------

-- The line under RLS, with its order locked: every action of weeks 7–9 on an
-- order serialises on that order's row (R2).
CREATE FUNCTION "line_for_action"(p_order_item_id uuid)
RETURNS "order_items"
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  l "order_items";
  o "orders";
BEGIN
  SELECT * INTO l FROM "order_items" WHERE "id" = p_order_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'line not found: "line_not_found"'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'line_not_found', TABLE = 'order_items';
  END IF;
  o := "order_for_action"(l."order_id", NULL);
  SELECT * INTO l FROM "order_items" WHERE "id" = p_order_item_id;
  RETURN l;
END;
$$;

-- Closes one case with its history row (R6, R9).
CREATE FUNCTION "resolve_case"(
  p_case_id uuid,
  p_actor uuid,
  p_resolution "discrepancy_resolution",
  p_note text
)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  c "stock_discrepancies";
  v_order_id uuid;
BEGIN
  UPDATE "stock_discrepancies"
     SET "status" = 'Resolved', "resolution" = p_resolution, "resolved_by" = p_actor,
         "resolved_at" = now(), "resolution_note" = NULLIF(btrim(p_note), '')
   WHERE "id" = p_case_id
  RETURNING * INTO c;

  SELECT l."order_id" INTO v_order_id
    FROM "order_items" l
   WHERE l."store_id" = c."store_id" AND l."id" = c."order_item_id";

  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (c."store_id", v_order_id, 'Line', c."order_item_id", 'discrepancy', 'Open', p_resolution::text, p_actor);
END;
$$;

-- The line's open case, or null.
CREATE FUNCTION "open_case_of"(p_line "order_items")
RETURNS "stock_discrepancies"
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT * FROM "stock_discrepancies" c
   WHERE c."store_id" = p_line."store_id" AND c."order_item_id" = p_line."id" AND c."status" = 'Open';
$$;

-- The order's other lines still to ship or decide (Open or Held).
CREATE FUNCTION "other_active_lines"(p_line "order_items")
RETURNS int
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT count(*)::int FROM "order_items" l
   WHERE l."store_id" = p_line."store_id" AND l."order_id" = p_line."order_id"
     AND l."id" <> p_line."id" AND l."line_status" IN ('Open', 'Held');
$$;

CREATE FUNCTION "move_line"(p_line "order_items", p_actor uuid, p_to "line_status", p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  UPDATE "order_items" SET "line_status" = p_to WHERE "id" = p_line."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  VALUES (p_line."store_id", p_line."order_id", 'Line', p_line."id", 'status',
          p_line."line_status"::text, p_to::text, p_actor, p_reason);
END;
$$;

CREATE FUNCTION "raise_refusal"(p_code text, p_message text)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%: "%"', p_message, p_code
    USING ERRCODE = 'check_violation', CONSTRAINT = p_code, TABLE = 'order_items';
END;
$$;

-- ---------------------------------------------------------------------------
-- Review and packing (contracts/database.md, R5)
-- ---------------------------------------------------------------------------

CREATE FUNCTION "review_line"(p_order_item_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  l "order_items";
  o "orders";
  v_different boolean;
BEGIN
  l := "line_for_action"(p_order_item_id);
  SELECT * INTO o FROM "orders" WHERE "id" = l."order_id";

  IF o."order_status" <> 'InFulfillment' THEN
    PERFORM "raise_refusal"('order_not_in_fulfillment', format('order %s is %s', o."id", o."order_status"));
  END IF;
  IF l."line_status" <> 'Open' THEN
    PERFORM "raise_refusal"('line_not_open', format('line %s is %s', l."id", l."line_status"));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "picking_records" r
                  WHERE r."store_id" = l."store_id" AND r."order_item_id" = l."id" AND r."status" = 'Picked') THEN
    PERFORM "raise_refusal"('line_not_picked', format('line %s is not picked', l."id"));
  END IF;
  IF l."reviewed_at" IS NOT NULL THEN
    PERFORM "raise_refusal"('line_already_reviewed', format('line %s is already reviewed', l."id"));
  END IF;

  SELECT s."require_different_reviewer" INTO v_different FROM "stores" s WHERE s."id" = l."store_id";
  IF v_different AND o."preparation_started_by" = p_actor THEN
    PERFORM "raise_refusal"('reviewer_is_preparer', format('the preparer of order %s cannot review it', o."id"));
  END IF;

  UPDATE "order_items"
     SET "review_result" = 'Passed', "reviewed_by" = p_actor, "reviewed_at" = now()
   WHERE "id" = l."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (l."store_id", o."id", 'Line', l."id", 'review', NULL, 'Passed', p_actor);

  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN jsonb_build_object('outcome', 'reviewed');
END;
$$;

CREATE FUNCTION "pack_line"(p_order_item_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  l "order_items";
  o "orders";
BEGIN
  l := "line_for_action"(p_order_item_id);
  SELECT * INTO o FROM "orders" WHERE "id" = l."order_id";

  IF o."order_status" <> 'InFulfillment' THEN
    PERFORM "raise_refusal"('order_not_in_fulfillment', format('order %s is %s', o."id", o."order_status"));
  END IF;
  IF l."line_status" <> 'Open' THEN
    PERFORM "raise_refusal"('line_not_open', format('line %s is %s', l."id", l."line_status"));
  END IF;
  IF l."reviewed_at" IS NULL THEN
    PERFORM "raise_refusal"('line_not_reviewed', format('line %s is not reviewed', l."id"));
  END IF;
  IF l."packed_at" IS NOT NULL THEN
    PERFORM "raise_refusal"('line_already_packed', format('line %s is already packed', l."id"));
  END IF;

  UPDATE "order_items" SET "packed_by" = p_actor, "packed_at" = now() WHERE "id" = l."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (l."store_id", o."id", 'Line', l."id", 'packing', NULL, 'Packed', p_actor);

  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN jsonb_build_object('outcome', 'packed');
END;
$$;

-- ---------------------------------------------------------------------------
-- Discrepancy resolution (contracts/database.md, R3, R7, R8)
-- ---------------------------------------------------------------------------

-- "Returned to open", or the later return of a line held after a partial shipment.
CREATE FUNCTION "return_held_line"(p_order_item_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  l "order_items";
  o "orders";
  c "stock_discrepancies";
BEGIN
  l := "line_for_action"(p_order_item_id);
  SELECT * INTO o FROM "orders" WHERE "id" = l."order_id";

  IF o."order_status" = 'Cancelled' THEN
    PERFORM "raise_refusal"('resolution_not_allowed', format('order %s is cancelled', o."id"));
  END IF;
  IF o."order_status" <> 'InFulfillment' THEN
    PERFORM "raise_refusal"('order_not_in_fulfillment', format('order %s is %s', o."id", o."order_status"));
  END IF;
  IF l."line_status" <> 'Held' THEN
    PERFORM "raise_refusal"('line_not_held', format('line %s is %s', l."id", l."line_status"));
  END IF;

  c := "open_case_of"(l);
  IF c."id" IS NOT NULL THEN
    PERFORM "resolve_case"(c."id", p_actor, 'ReturnedToOpen', NULL);
  END IF;
  PERFORM "move_line"(l, p_actor, 'Open', NULL);

  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN jsonb_build_object('outcome', 'returned');
END;
$$;

-- "Adjusted": one adjustment referencing the case, then the line back to work
-- (E-20). On a cancelled order the line stays Cancelled.
CREATE FUNCTION "adjust_held_line"(p_order_item_id uuid, p_actor uuid, p_quantity int, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  l "order_items";
  o "orders";
  c "stock_discrepancies";
  v_constraint text;
BEGIN
  l := "line_for_action"(p_order_item_id);
  SELECT * INTO o FROM "orders" WHERE "id" = l."order_id";

  c := "open_case_of"(l);
  IF c."id" IS NULL THEN
    IF l."line_status" <> 'Held' THEN
      PERFORM "raise_refusal"('line_not_held', format('line %s is %s', l."id", l."line_status"));
    END IF;
    PERFORM "raise_refusal"('case_not_open', format('line %s has no open case', l."id"));
  END IF;
  IF o."order_status" NOT IN ('InFulfillment', 'Cancelled') THEN
    PERFORM "raise_refusal"('order_not_in_fulfillment', format('order %s is %s', o."id", o."order_status"));
  END IF;

  BEGIN
    INSERT INTO "stock_movements"
      ("store_id", "variant_id", "movement_type", "quantity", "reason", "reference_type", "reference_id", "created_by")
    VALUES (l."store_id", c."variant_id", 'Adjustment', p_quantity, btrim(p_reason), 'StockDiscrepancy', c."id", p_actor);
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'inventory_physical_gte_reserved_check' THEN
      PERFORM "raise_refusal"('adjustment_below_reserved',
                              format('an adjustment of %s leaves physical below reserved', p_quantity));
    END IF;
    RAISE;
  END;

  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (l."store_id", o."id", 'Line', l."id", 'stock_adjustment', NULL, p_quantity::text, p_actor);

  PERFORM "resolve_case"(c."id", p_actor, 'Adjusted', NULL);
  IF o."order_status" = 'InFulfillment' THEN
    PERFORM "move_line"(l, p_actor, 'Open', NULL);
  END IF;

  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN jsonb_build_object('outcome', 'adjusted');
END;
$$;

-- "Partial shipment": the customer agreed; the line stays Held and reserved,
-- outside the week-10 shipment (§7.7, E-20).
CREATE FUNCTION "agree_partial_shipment"(p_order_item_id uuid, p_actor uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  l "order_items";
  o "orders";
  c "stock_discrepancies";
BEGIN
  l := "line_for_action"(p_order_item_id);
  SELECT * INTO o FROM "orders" WHERE "id" = l."order_id";

  IF o."order_status" = 'Cancelled' THEN
    PERFORM "raise_refusal"('resolution_not_allowed', format('order %s is cancelled', o."id"));
  END IF;
  IF o."order_status" <> 'InFulfillment' THEN
    PERFORM "raise_refusal"('order_not_in_fulfillment', format('order %s is %s', o."id", o."order_status"));
  END IF;
  IF l."line_status" <> 'Held' THEN
    PERFORM "raise_refusal"('line_not_held', format('line %s is %s', l."id", l."line_status"));
  END IF;
  c := "open_case_of"(l);
  IF c."id" IS NULL THEN
    PERFORM "raise_refusal"('case_not_open', format('line %s has no open case', l."id"));
  END IF;
  IF "other_active_lines"(l) = 0 THEN
    PERFORM "raise_refusal"('nothing_else_to_ship', format('line %s is the last one to ship', l."id"));
  END IF;

  PERFORM "resolve_case"(c."id", p_actor, 'PartialShipment', p_note);

  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN jsonb_build_object('outcome', 'partial_agreed');
END;
$$;

-- "Line cancelled", or the later cancel of a line held after a partial
-- shipment. The last line cancels the order through week 7's path (R8).
CREATE FUNCTION "cancel_held_line"(
  p_order_item_id uuid,
  p_actor uuid,
  p_reason text,
  p_disposition "deposit_disposition",
  p_disposition_note text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  l "order_items";
  o "orders";
  c "stock_discrepancies";
  v_outcome text;
BEGIN
  l := "line_for_action"(p_order_item_id);
  SELECT * INTO o FROM "orders" WHERE "id" = l."order_id";
  c := "open_case_of"(l);

  -- A case outlives its order's cancellation (week 8 R10): close it, touch nothing else.
  IF o."order_status" = 'Cancelled' THEN
    IF c."id" IS NULL THEN
      PERFORM "raise_refusal"('case_not_open', format('line %s has no open case', l."id"));
    END IF;
    IF p_disposition IS NOT NULL THEN
      PERFORM "raise_refusal"('disposition_not_allowed', format('order %s is already cancelled', o."id"));
    END IF;
    PERFORM "resolve_case"(c."id", p_actor, 'LineCancelled', NULL);
    UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
    RETURN jsonb_build_object('outcome', 'case_closed');
  END IF;

  IF o."order_status" <> 'InFulfillment' THEN
    PERFORM "raise_refusal"('order_not_in_fulfillment', format('order %s is %s', o."id", o."order_status"));
  END IF;
  IF l."line_status" <> 'Held' THEN
    PERFORM "raise_refusal"('line_not_held', format('line %s is %s', l."id", l."line_status"));
  END IF;

  IF "other_active_lines"(l) = 0 THEN
    -- §8: the last remaining line cancels the order, nothing having shipped.
    PERFORM "cancel_order_steps"(o."id", p_actor, p_reason, p_disposition, p_disposition_note);
    v_outcome := 'order_cancelled';
  ELSE
    IF p_disposition IS NOT NULL THEN
      PERFORM "raise_refusal"('disposition_not_allowed', format('order %s keeps other lines', o."id"));
    END IF;

    -- Lock the variant's stock row before the reservation trigger updates it,
    -- as cancel_order_steps does.
    PERFORM 1
       FROM "inventory" i
       JOIN "warehouses" w ON w."id" = i."warehouse_id" AND w."store_id" = i."store_id" AND w."is_default"
      WHERE i."store_id" = l."store_id" AND i."variant_id" = l."variant_id"
        FOR UPDATE OF i;

    WITH released AS (
      UPDATE "inventory_reservations" r
         SET "status" = 'Released', "released_at" = now()
       WHERE r."store_id" = l."store_id" AND r."order_item_id" = l."id" AND r."status" = 'Active'
      RETURNING r."id"
    )
    INSERT INTO "order_status_history"
      ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
    SELECT l."store_id", o."id", 'Reservation', r."id", 'status', 'Active', 'Released', p_actor, p_reason
      FROM released r;

    PERFORM "move_line"(l, p_actor, 'Cancelled', p_reason);
    UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
    v_outcome := 'line_cancelled';
  END IF;

  IF c."id" IS NOT NULL THEN
    PERFORM "resolve_case"(c."id", p_actor, 'LineCancelled', NULL);
  END IF;
  RETURN jsonb_build_object('outcome', v_outcome);
END;
$$;

REVOKE ALL ON FUNCTION
  "line_for_action"(uuid),
  "resolve_case"(uuid, uuid, "discrepancy_resolution", text),
  "open_case_of"("order_items"),
  "other_active_lines"("order_items"),
  "move_line"("order_items", uuid, "line_status", text),
  "raise_refusal"(text, text),
  "review_line"(uuid, uuid),
  "pack_line"(uuid, uuid),
  "return_held_line"(uuid, uuid),
  "adjust_held_line"(uuid, uuid, int, text),
  "agree_partial_shipment"(uuid, uuid, text),
  "cancel_held_line"(uuid, uuid, text, "deposit_disposition", text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  "line_for_action"(uuid),
  "resolve_case"(uuid, uuid, "discrepancy_resolution", text),
  "open_case_of"("order_items"),
  "other_active_lines"("order_items"),
  "move_line"("order_items", uuid, "line_status", text),
  "raise_refusal"(text, text),
  "review_line"(uuid, uuid),
  "pack_line"(uuid, uuid),
  "return_held_line"(uuid, uuid),
  "adjust_held_line"(uuid, uuid, int, text),
  "agree_partial_shipment"(uuid, uuid, text),
  "cancel_held_line"(uuid, uuid, text, "deposit_disposition", text)
TO orderflow_app;
