-- Week 8: the ready list and picking per line (specs/008-ready-list-picking).
-- No table and no column (E-01). Two partial unique indexes, one CHECK,
-- narrowed grants, and the preparation functions (research.md R1, R5–R7,
-- contracts/database.md). Nothing here reads or writes stock.

-- ---------------------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------------------

-- A "picked" record is final for its line (Clarifications Q2, R5).
CREATE UNIQUE INDEX "picking_records_one_picked"
  ON "picking_records" ("store_id", "order_item_id")
  WHERE "status" = 'Picked';

-- One open case per line: week 9 resolves exactly one case per hold (R6).
CREATE UNIQUE INDEX "stock_discrepancies_one_open"
  ON "stock_discrepancies" ("store_id", "order_item_id")
  WHERE "status" = 'Open';

ALTER TABLE "stock_discrepancies"
  ADD CONSTRAINT "stock_discrepancies_reason_check" CHECK (btrim("reason") <> '');

-- A recorded shelf count is evidence: picking records are insert-only, and a
-- case's facts never change; only its resolution moves (week 9) (R7).
REVOKE UPDATE ON "picking_records" FROM orderflow_app;
REVOKE UPDATE ON "stock_discrepancies" FROM orderflow_app;
GRANT UPDATE ("status", "resolved_by", "resolved_at", "resolution")
  ON "stock_discrepancies" TO orderflow_app;

-- ---------------------------------------------------------------------------
-- Functions (contracts/database.md)
-- ---------------------------------------------------------------------------

-- On an order the caller already locked: being prepared, by p_actor.
CREATE FUNCTION "order_for_preparation"(p_order_id uuid, p_actor uuid)
RETURNS "orders"
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
BEGIN
  SELECT * INTO o FROM "orders" WHERE "id" = p_order_id;
  IF o."order_status" <> 'InFulfillment' THEN
    RAISE EXCEPTION 'order % is %: "order_not_in_fulfillment"', o."id", o."order_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_in_fulfillment', TABLE = 'orders';
  END IF;
  IF o."preparation_started_by" IS DISTINCT FROM p_actor THEN
    RAISE EXCEPTION 'order % is prepared by someone else: "not_current_preparer"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'not_current_preparer', TABLE = 'orders';
  END IF;
  RETURN o;
END;
$$;

-- §7.5: the first start sets InFulfillment, the preparer, and the time.
CREATE FUNCTION "start_preparation"(p_order_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
BEGIN
  o := "order_for_action"(p_order_id, NULL);

  IF o."order_status" = 'InFulfillment' THEN
    RAISE EXCEPTION 'order % is already being prepared: "preparation_already_started"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'preparation_already_started', TABLE = 'orders';
  END IF;
  IF o."order_status" <> 'Ready' THEN
    RAISE EXCEPTION 'order % is %: "order_not_ready"', o."id", o."order_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_ready', TABLE = 'orders';
  END IF;

  UPDATE "orders"
     SET "order_status" = 'InFulfillment',
         "preparation_started_by" = p_actor,
         "preparation_started_at" = now(),
         "updated_at" = now()
   WHERE "id" = o."id";

  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  VALUES (o."store_id", o."id", 'Order', o."id", 'status', 'Ready', 'InFulfillment', p_actor, NULL);

  RETURN jsonb_build_object('outcome', 'started');
END;
$$;

-- §7.5: takeover replaces the current preparer; picked lines stay as they are.
CREATE FUNCTION "take_over_preparation"(p_order_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
BEGIN
  o := "order_for_action"(p_order_id, NULL);

  IF o."order_status" <> 'InFulfillment' THEN
    RAISE EXCEPTION 'order % is %: "order_not_in_fulfillment"', o."id", o."order_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_in_fulfillment', TABLE = 'orders';
  END IF;
  IF o."preparation_started_by" = p_actor THEN
    RAISE EXCEPTION 'order % is already prepared by this member: "already_current_preparer"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'already_current_preparer', TABLE = 'orders';
  END IF;

  UPDATE "orders"
     SET "preparation_started_by" = p_actor,
         "preparation_started_at" = now(),
         "updated_at" = now()
   WHERE "id" = o."id";

  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  VALUES (o."store_id", o."id", 'Order', o."id", 'preparer',
          o."preparation_started_by"::text, p_actor::text, p_actor, NULL);

  RETURN jsonb_build_object('outcome', 'taken_over');
END;
$$;

-- One pick on one line. Short holds the line and opens a case (E-19).
CREATE FUNCTION "record_pick"(p_order_item_id uuid, p_actor uuid, p_picked_quantity int, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  l "order_items";
  o "orders";
  v_status "picking_status";
BEGIN
  SELECT * INTO l FROM "order_items" WHERE "id" = p_order_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'line not found: "line_not_found"'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'line_not_found', TABLE = 'order_items';
  END IF;

  o := "order_for_action"(l."order_id", NULL);
  -- Re-read under the order lock: every line change locks the order first.
  SELECT * INTO l FROM "order_items" WHERE "id" = p_order_item_id;
  o := "order_for_preparation"(o."id", p_actor);

  IF l."line_status" <> 'Open' THEN
    RAISE EXCEPTION 'line % is %: "line_not_open"', l."id", l."line_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'line_not_open', TABLE = 'order_items';
  END IF;
  IF EXISTS (SELECT 1 FROM "picking_records" r
              WHERE r."store_id" = l."store_id" AND r."order_item_id" = l."id" AND r."status" = 'Picked') THEN
    RAISE EXCEPTION 'line % is already picked: "line_already_picked"', l."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'line_already_picked', TABLE = 'order_items';
  END IF;
  IF p_picked_quantity IS NULL OR p_picked_quantity < 0 OR p_picked_quantity > l."quantity" THEN
    RAISE EXCEPTION 'line % wants %, not %: "picked_above_quantity"', l."id", l."quantity", p_picked_quantity
      USING ERRCODE = 'check_violation', CONSTRAINT = 'picked_above_quantity', TABLE = 'order_items';
  END IF;

  v_status := CASE WHEN p_picked_quantity = l."quantity" THEN 'Picked' ELSE 'Short' END;
  IF v_status = 'Short' AND (p_reason IS NULL OR btrim(p_reason) = '') THEN
    RAISE EXCEPTION 'a short pick on line % needs a reason: "reason_required"', l."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'reason_required', TABLE = 'order_items';
  END IF;

  INSERT INTO "picking_records"
    ("store_id", "order_item_id", "expected_quantity", "picked_quantity", "status", "picked_by")
  VALUES (l."store_id", l."id", l."quantity", p_picked_quantity, v_status, p_actor);

  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  VALUES (l."store_id", o."id", 'Line', l."id", 'picking',
          l."quantity"::text, v_status::text, p_actor, p_picked_quantity::text);

  IF v_status = 'Short' THEN
    -- §7.6 steps 1–4: hold the line, open the case, keep the reservation,
    -- and write no stock movement.
    INSERT INTO "stock_discrepancies"
      ("store_id", "order_item_id", "variant_id", "expected_quantity", "actual_quantity", "reason", "reported_by")
    VALUES (l."store_id", l."id", l."variant_id", l."quantity", p_picked_quantity, btrim(p_reason), p_actor);

    UPDATE "order_items" SET "line_status" = 'Held' WHERE "id" = l."id";
    INSERT INTO "order_status_history"
      ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
    VALUES (l."store_id", o."id", 'Line', l."id", 'status', 'Open', 'Held', p_actor, 'short_pick');
  END IF;

  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";

  RETURN jsonb_build_object('outcome', CASE WHEN v_status = 'Picked' THEN 'picked' ELSE 'held' END);
END;
$$;

REVOKE ALL ON FUNCTION
  "order_for_preparation"(uuid, uuid),
  "start_preparation"(uuid, uuid),
  "take_over_preparation"(uuid, uuid),
  "record_pick"(uuid, uuid, int, text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  "order_for_preparation"(uuid, uuid),
  "start_preparation"(uuid, uuid),
  "take_over_preparation"(uuid, uuid),
  "record_pick"(uuid, uuid, int, text)
TO orderflow_app;
