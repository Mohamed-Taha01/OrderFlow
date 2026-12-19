-- Week 10: partial shipment, courier handover, delivery or failure, and
-- cancellation until delivery (specs/010-shipping-tracking). No table and no
-- column: shipments, shipment items, the ShipmentIssue movement, the Consumed
-- reservation, and the Shipment history subject exist since week 1 (E-01).

-- ---------------------------------------------------------------------------
-- Rules (data-model.md § Migrations 2, research.md R4, R7)
-- ---------------------------------------------------------------------------

ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_courier_check" CHECK (btrim("shipping_company") <> ''),
  ADD CONSTRAINT "shipments_tracking_number_check"
    CHECK ("tracking_number" IS NULL OR btrim("tracking_number") <> ''),
  ADD CONSTRAINT "shipments_status_update_check"
    CHECK (
      ("status_updated_by" IS NULL) = ("status_updated_at" IS NULL)
      AND ("status" = 'HandedOver' OR "status_updated_at" IS NOT NULL)
    );

-- Constitution IV: a handover is evidence. Only the status (one of the §6.3
-- moves), who set it and when, and the one-way cancellation flag change.
CREATE FUNCTION "shipments_record_rules"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."store_id" IS DISTINCT FROM OLD."store_id"
     OR NEW."order_id" IS DISTINCT FROM OLD."order_id"
     OR NEW."shipping_company" IS DISTINCT FROM OLD."shipping_company"
     OR NEW."tracking_number" IS DISTINCT FROM OLD."tracking_number"
     OR NEW."customer_agreed_by" IS DISTINCT FROM OLD."customer_agreed_by"
     OR NEW."customer_agreed_at" IS DISTINCT FROM OLD."customer_agreed_at"
     OR NEW."customer_agreement_note" IS DISTINCT FROM OLD."customer_agreement_note"
     OR NEW."handed_over_by" IS DISTINCT FROM OLD."handed_over_by"
     OR NEW."handed_over_at" IS DISTINCT FROM OLD."handed_over_at"
     OR (NEW."status" IS DISTINCT FROM OLD."status"
         AND NOT ((OLD."status" = 'HandedOver' AND NEW."status" IN ('Delivered', 'Failed'))
                  OR (OLD."status" = 'Failed' AND NEW."status" = 'Delivered')))
     OR (OLD."cancellation_requested" AND NOT NEW."cancellation_requested") THEN
    RAISE EXCEPTION 'shipment % keeps its handover and moves only as §6.3 allows: "shipments_record_rules"', OLD."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'shipments_record_rules', TABLE = 'shipments';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "shipments_record_rules"
  BEFORE UPDATE ON "shipments"
  FOR EACH ROW EXECUTE FUNCTION "shipments_record_rules"();

-- E-21: a line leaves whole, on a shipment of its own order. The unique index
-- of the migration before this one keeps it to one shipment.
CREATE FUNCTION "shipment_items_line_quantity"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_line_order uuid;
  v_line_quantity integer;
  v_shipment_order uuid;
BEGIN
  SELECT l."order_id", l."quantity" INTO v_line_order, v_line_quantity
    FROM "order_items" l
   WHERE l."store_id" = NEW."store_id" AND l."id" = NEW."order_item_id";
  SELECT s."order_id" INTO v_shipment_order
    FROM "shipments" s
   WHERE s."store_id" = NEW."store_id" AND s."id" = NEW."shipment_id";

  IF v_line_order IS NULL OR v_line_order IS DISTINCT FROM v_shipment_order
     OR NEW."quantity" <> v_line_quantity THEN
    RAISE EXCEPTION 'line % leaves whole on a shipment of its order: "shipment_items_line_quantity"', NEW."order_item_id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'shipment_items_line_quantity', TABLE = 'shipment_items';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "shipment_items_line_quantity"
  BEFORE INSERT ON "shipment_items"
  FOR EACH ROW EXECUTE FUNCTION "shipment_items_line_quantity"();

-- An item never changes (constitution IV). Revoking the table privilege also
-- revokes the week-1 column privileges.
REVOKE UPDATE ON "shipment_items" FROM orderflow_app;

-- ---------------------------------------------------------------------------
-- Internal (contracts/database.md § Internal)
-- ---------------------------------------------------------------------------

-- §6.1: OutForDelivery once no line is Open or Held and one has shipped;
-- Delivered once every shipment is (research.md R6). A cancelled order never
-- moves again. The caller holds the order's lock.
CREATE FUNCTION "settle_order"(p_order_id uuid, p_actor uuid)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
  v_target "order_status";
BEGIN
  SELECT * INTO o FROM "orders" WHERE "id" = p_order_id;

  IF o."order_status" = 'Cancelled'
     OR EXISTS (SELECT 1 FROM "order_items" l
                 WHERE l."store_id" = o."store_id" AND l."order_id" = o."id"
                   AND l."line_status" IN ('Open', 'Held'))
     OR NOT EXISTS (SELECT 1 FROM "order_items" l
                     WHERE l."store_id" = o."store_id" AND l."order_id" = o."id"
                       AND l."line_status" = 'Shipped') THEN
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM "shipments" s
              WHERE s."store_id" = o."store_id" AND s."order_id" = o."id" AND s."status" <> 'Delivered') THEN
    v_target := 'OutForDelivery';
  ELSE
    v_target := 'Delivered';
  END IF;

  IF o."order_status" = v_target THEN
    RETURN;
  END IF;

  UPDATE "orders" SET "order_status" = v_target, "updated_at" = now() WHERE "id" = o."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (o."store_id", o."id", 'Order', o."id", 'status', o."order_status"::text, v_target::text, p_actor);
END;
$$;

-- One unshipped line: its reservation released once, its open case closed,
-- the line cancelled (research.md R9). The caller holds the order's lock.
CREATE FUNCTION "cancel_line_steps"(p_line "order_items", p_actor uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  c "stock_discrepancies";
BEGIN
  -- Lock the variant's stock row before the reservation trigger updates it,
  -- as cancel_order_steps does.
  PERFORM 1
     FROM "inventory" i
     JOIN "warehouses" w ON w."id" = i."warehouse_id" AND w."store_id" = i."store_id" AND w."is_default"
    WHERE i."store_id" = p_line."store_id" AND i."variant_id" = p_line."variant_id"
      FOR UPDATE OF i;

  WITH released AS (
    UPDATE "inventory_reservations" r
       SET "status" = 'Released', "released_at" = now()
     WHERE r."store_id" = p_line."store_id" AND r."order_item_id" = p_line."id" AND r."status" = 'Active'
    RETURNING r."id"
  )
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  SELECT p_line."store_id", p_line."order_id", 'Reservation', r."id", 'status', 'Active', 'Released', p_actor, p_reason
    FROM released r;

  c := "open_case_of"(p_line);
  IF c."id" IS NOT NULL THEN
    PERFORM "resolve_case"(c."id", p_actor, 'LineCancelled', NULL);
  END IF;

  PERFORM "move_line"(p_line, p_actor, 'Cancelled', p_reason);
END;
$$;

-- Whether a line of the order has left with a courier.
CREATE FUNCTION "order_has_shipped_line"(p_store_id uuid, p_order_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM "order_items" l
                  WHERE l."store_id" = p_store_id AND l."order_id" = p_order_id AND l."line_status" = 'Shipped');
$$;

-- ---------------------------------------------------------------------------
-- Handover (contracts/database.md, research.md R2–R5)
-- ---------------------------------------------------------------------------

CREATE FUNCTION "hand_over_shipment"(
  p_order_id uuid,
  p_actor uuid,
  p_courier text,
  p_tracking_number text,
  p_lines jsonb,
  p_agreement_note text,
  p_expected_updated_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
  l "order_items";
  r record;
  v_ids uuid[];
  v_left integer;
  v_note text := NULLIF(btrim(p_agreement_note), '');
  v_shipment_id uuid;
  v_reservation_id uuid;
BEGIN
  o := "order_for_action"(p_order_id, p_expected_updated_at);

  IF o."order_status" <> 'InFulfillment' THEN
    PERFORM "raise_refusal"('order_not_in_fulfillment', format('order %s is %s', o."id", o."order_status"));
  END IF;
  IF p_courier IS NULL OR btrim(p_courier) = '' THEN
    PERFORM "raise_refusal"('courier_required', 'a shipment needs a courier');
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    PERFORM "raise_refusal"('shipment_lines_invalid', 'a shipment needs at least one line');
  END IF;

  SELECT array_agg((e->>'orderItemId')::uuid) INTO v_ids FROM jsonb_array_elements(p_lines) e;
  IF cardinality(v_ids) <> (SELECT count(DISTINCT x) FROM unnest(v_ids) x)
     OR array_position(v_ids, NULL) IS NOT NULL THEN
    PERFORM "raise_refusal"('shipment_lines_invalid', 'a line appears twice or has no id');
  END IF;

  FOR r IN SELECT (e->>'orderItemId')::uuid AS id, (e->>'quantity')::int AS quantity
             FROM jsonb_array_elements(p_lines) e LOOP
    SELECT * INTO l FROM "order_items"
     WHERE "store_id" = o."store_id" AND "order_id" = o."id" AND "id" = r.id;
    IF NOT FOUND THEN
      PERFORM "raise_refusal"('line_not_found', format('line %s is not on order %s', r.id, o."id"));
    END IF;
    IF l."line_status" <> 'Open' THEN
      PERFORM "raise_refusal"('line_not_open', format('line %s is %s', l."id", l."line_status"));
    END IF;
    IF l."reviewed_at" IS NULL THEN
      PERFORM "raise_refusal"('line_not_reviewed', format('line %s is not reviewed', l."id"));
    END IF;
    IF l."packed_at" IS NULL THEN
      PERFORM "raise_refusal"('line_not_packed', format('line %s is not packed', l."id"));
    END IF;
    IF r.quantity IS DISTINCT FROM l."quantity" THEN
      PERFORM "raise_refusal"('shipment_quantity_mismatch',
                              format('line %s ships %s, not %s (E-21)', l."id", l."quantity", r.quantity));
    END IF;
  END LOOP;

  -- §7.7: a shipment that leaves a line to ship behind carries the customer's agreement.
  SELECT count(*) INTO v_left
    FROM "order_items" x
   WHERE x."store_id" = o."store_id" AND x."order_id" = o."id"
     AND x."line_status" IN ('Open', 'Held') AND NOT (x."id" = ANY (v_ids));
  IF v_left > 0 AND v_note IS NULL THEN
    PERFORM "raise_refusal"('agreement_required', format('%s line(s) stay behind', v_left));
  END IF;
  IF v_left = 0 AND v_note IS NOT NULL THEN
    PERFORM "raise_refusal"('agreement_not_needed', 'every remaining line leaves');
  END IF;

  -- Stock rows in variant order, as reserve_order_steps and cancel_order_steps (R3).
  PERFORM 1
     FROM "inventory" i
     JOIN "warehouses" w ON w."id" = i."warehouse_id" AND w."store_id" = i."store_id" AND w."is_default"
    WHERE i."store_id" = o."store_id"
      AND i."variant_id" IN (SELECT x."variant_id" FROM "order_items" x
                              WHERE x."store_id" = o."store_id" AND x."id" = ANY (v_ids))
    ORDER BY i."variant_id"
      FOR UPDATE OF i;

  INSERT INTO "shipments"
    ("store_id", "order_id", "shipping_company", "tracking_number", "status",
     "customer_agreed_by", "customer_agreed_at", "customer_agreement_note", "handed_over_by", "handed_over_at")
  VALUES
    (o."store_id", o."id", btrim(p_courier), NULLIF(btrim(p_tracking_number), ''), 'HandedOver',
     CASE WHEN v_note IS NULL THEN NULL ELSE p_actor END,
     CASE WHEN v_note IS NULL THEN NULL ELSE now() END,
     v_note, p_actor, now())
  RETURNING "id" INTO v_shipment_id;

  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (o."store_id", o."id", 'Shipment', v_shipment_id, 'status', NULL, 'HandedOver', p_actor);

  FOR l IN SELECT * FROM "order_items" x
            WHERE x."store_id" = o."store_id" AND x."id" = ANY (v_ids)
            ORDER BY x."variant_id", x."id" LOOP
    INSERT INTO "shipment_items" ("store_id", "shipment_id", "order_item_id", "quantity")
    VALUES (o."store_id", v_shipment_id, l."id", l."quantity");

    -- §7.8: the reservation is consumed (reserved falls) before the issue
    -- movement (physical falls), so physical >= reserved holds throughout.
    UPDATE "inventory_reservations" res
       SET "status" = 'Consumed', "released_at" = now()
     WHERE res."store_id" = l."store_id" AND res."order_item_id" = l."id" AND res."status" = 'Active'
    RETURNING res."id" INTO v_reservation_id;
    IF v_reservation_id IS NULL THEN
      PERFORM "raise_refusal"('reservation_missing', format('line %s has no active reservation', l."id"));
    END IF;
    INSERT INTO "order_status_history"
      ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
    VALUES (o."store_id", o."id", 'Reservation', v_reservation_id, 'status', 'Active', 'Consumed', p_actor);
    v_reservation_id := NULL;

    INSERT INTO "stock_movements"
      ("store_id", "variant_id", "movement_type", "quantity", "reason", "reference_type", "reference_id", "created_by")
    VALUES (l."store_id", l."variant_id", 'ShipmentIssue', -l."quantity", 'Shipment', 'Shipment', v_shipment_id, p_actor);

    PERFORM "move_line"(l, p_actor, 'Shipped', NULL);
  END LOOP;

  PERFORM "settle_order"(o."id", p_actor);
  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";

  RETURN jsonb_build_object(
    'outcome', 'handed_over',
    'shipmentId', v_shipment_id,
    'orderStatus', (SELECT "order_status" FROM "orders" WHERE "id" = o."id"));
END;
$$;

-- ---------------------------------------------------------------------------
-- Delivered or failed (research.md R7)
-- ---------------------------------------------------------------------------

CREATE FUNCTION "set_shipment_status"(
  p_shipment_id uuid,
  p_actor uuid,
  p_status "shipment_status",
  p_expected_updated_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  s "shipments";
  o "orders";
BEGIN
  SELECT * INTO s FROM "shipments" WHERE "id" = p_shipment_id;
  IF NOT FOUND THEN
    PERFORM "raise_refusal"('shipment_not_found', 'shipment not found');
  END IF;
  o := "order_for_action"(s."order_id", p_expected_updated_at);
  SELECT * INTO s FROM "shipments" WHERE "id" = p_shipment_id;

  IF NOT ((s."status" = 'HandedOver' AND p_status IN ('Delivered', 'Failed'))
          OR (s."status" = 'Failed' AND p_status = 'Delivered')) THEN
    PERFORM "raise_refusal"('shipment_status_not_allowed',
                            format('shipment %s is %s, not %s', s."id", s."status", p_status));
  END IF;

  UPDATE "shipments"
     SET "status" = p_status, "status_updated_by" = p_actor, "status_updated_at" = now()
   WHERE "id" = s."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (s."store_id", o."id", 'Shipment', s."id", 'status', s."status"::text, p_status::text, p_actor);

  -- No stock moves (§7.8). A cancelled order keeps its status.
  PERFORM "settle_order"(o."id", p_actor);
  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";

  RETURN jsonb_build_object(
    'outcome', lower(p_status::text),
    'shipmentId', s."id",
    'orderStatus', (SELECT "order_status" FROM "orders" WHERE "id" = o."id"));
END;
$$;

-- ---------------------------------------------------------------------------
-- Cancellation until delivery (research.md R8, R9)
-- ---------------------------------------------------------------------------

-- Week 7's steps, now allowed after handover and refused after a delivery.
-- CREATE OR REPLACE keeps the owner and grants.
CREATE OR REPLACE FUNCTION "cancel_order_steps"(
  p_order_id uuid,
  p_actor uuid,
  p_reason text,
  p_disposition "deposit_disposition",
  p_disposition_note text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
BEGIN
  SELECT * INTO o FROM "orders" WHERE "id" = p_order_id;

  IF o."order_status" = 'Cancelled' THEN
    RAISE EXCEPTION 'order % is already cancelled: "order_already_cancelled"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_already_cancelled', TABLE = 'orders';
  END IF;
  -- §8 and E-21: unavailable once the customer has received anything.
  IF o."order_status" = 'Delivered'
     OR EXISTS (SELECT 1 FROM "shipments" s
                 WHERE s."store_id" = o."store_id" AND s."order_id" = o."id" AND s."status" = 'Delivered') THEN
    RAISE EXCEPTION 'order % has a delivered shipment: "order_delivered"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_delivered', TABLE = 'orders';
  END IF;
  IF o."deposit_status" = 'Received' AND p_disposition IS NULL THEN
    RAISE EXCEPTION 'order % has a received deposit: "disposition_required"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'disposition_required', TABLE = 'orders';
  END IF;
  IF o."deposit_status" <> 'Received' AND p_disposition IS NOT NULL THEN
    RAISE EXCEPTION 'order % has no received deposit: "disposition_not_allowed"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'disposition_not_allowed', TABLE = 'orders';
  END IF;

  -- Lock the stock rows of the active reservations in variant order, as
  -- reserve_order_steps does, so a cancellation and a confirmation sharing
  -- variants never deadlock through the trigger's updates below.
  PERFORM 1
     FROM "inventory" i
     JOIN "warehouses" w ON w."id" = i."warehouse_id" AND w."store_id" = i."store_id" AND w."is_default"
    WHERE i."store_id" = o."store_id"
      AND i."variant_id" IN (
        SELECT r."variant_id" FROM "inventory_reservations" r
          JOIN "order_items" l ON l."store_id" = r."store_id" AND l."id" = r."order_item_id"
         WHERE r."store_id" = o."store_id" AND r."status" = 'Active' AND l."order_id" = o."id")
    ORDER BY i."variant_id"
      FOR UPDATE OF i;

  -- Release each active reservation once; the trigger lowers reserved and
  -- the week-1 one-way trigger refuses a second release. Consumed
  -- reservations of shipped lines stay as they are: nothing is restocked.
  WITH released AS (
    UPDATE "inventory_reservations" r
       SET "status" = 'Released', "released_at" = now()
      FROM "order_items" l
     WHERE r."store_id" = o."store_id" AND r."status" = 'Active'
       AND l."store_id" = r."store_id" AND l."id" = r."order_item_id" AND l."order_id" = o."id"
    RETURNING r."id"
  )
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  SELECT o."store_id", o."id", 'Reservation', r."id", 'status', 'Active', 'Released', p_actor, p_reason
    FROM released r;

  -- Close every open or held line; shipped lines and lines removed before
  -- confirmation stay as they are.
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  SELECT o."store_id", o."id", 'Line', l."id", 'status', l."line_status"::text, 'Cancelled', p_actor, p_reason
    FROM "order_items" l
   WHERE l."store_id" = o."store_id" AND l."order_id" = o."id" AND l."line_status" IN ('Open', 'Held');
  UPDATE "order_items" l
     SET "line_status" = 'Cancelled'
   WHERE l."store_id" = o."store_id" AND l."order_id" = o."id" AND l."line_status" IN ('Open', 'Held');

  -- Status and disposition in one statement (orders_disposition_check).
  UPDATE "orders"
     SET "order_status" = 'Cancelled', "deposit_disposition" = p_disposition, "updated_at" = now()
   WHERE "id" = o."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  VALUES (o."store_id", o."id", 'Order', o."id", 'status', o."order_status"::text, 'Cancelled', p_actor, p_reason);

  IF p_disposition IS NOT NULL THEN
    INSERT INTO "order_status_history"
      ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
    VALUES (o."store_id", o."id", 'Order', o."id", 'deposit_disposition', NULL, p_disposition::text, p_actor,
            p_disposition_note);
  END IF;

  -- §8: goods already with the courier are flagged; the system does not call
  -- the courier, and nothing returns to stock on its own.
  WITH flagged AS (
    UPDATE "shipments" s
       SET "cancellation_requested" = true
     WHERE s."store_id" = o."store_id" AND s."order_id" = o."id"
       AND s."status" <> 'Delivered' AND NOT s."cancellation_requested"
    RETURNING s."id"
  )
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  SELECT o."store_id", o."id", 'Shipment', f."id", 'cancellation_requested', 'false', 'true', p_actor, p_reason
    FROM flagged f;

  RETURN jsonb_build_object('outcome', 'cancelled', 'lines', '[]'::jsonb);
END;
$$;

-- Any unshipped line, under orders.cancel alone (E-21). The last line with
-- nothing shipped cancels the order through week 7's path.
CREATE FUNCTION "cancel_line"(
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
  v_reason text := NULLIF(btrim(p_reason), '');
  v_outcome text;
BEGIN
  l := "line_for_action"(p_order_item_id);
  SELECT * INTO o FROM "orders" WHERE "id" = l."order_id";

  IF o."order_status" NOT IN ('Ready', 'InFulfillment') THEN
    PERFORM "raise_refusal"('line_cancel_not_allowed', format('order %s is %s', o."id", o."order_status"));
  END IF;
  IF l."line_status" NOT IN ('Open', 'Held') THEN
    PERFORM "raise_refusal"('line_not_open', format('line %s is %s', l."id", l."line_status"));
  END IF;
  IF v_reason IS NULL THEN
    PERFORM "raise_refusal"('reason_required', 'a cancelled line needs a reason');
  END IF;

  IF "other_active_lines"(l) = 0 AND NOT "order_has_shipped_line"(o."store_id", o."id") THEN
    c := "open_case_of"(l);
    PERFORM "cancel_order_steps"(o."id", p_actor, v_reason, p_disposition, p_disposition_note);
    IF c."id" IS NOT NULL THEN
      PERFORM "resolve_case"(c."id", p_actor, 'LineCancelled', NULL);
    END IF;
    v_outcome := 'order_cancelled';
  ELSE
    IF p_disposition IS NOT NULL THEN
      PERFORM "raise_refusal"('disposition_not_allowed', format('order %s keeps other lines', o."id"));
    END IF;
    PERFORM "cancel_line_steps"(l, p_actor, v_reason);
    PERFORM "settle_order"(o."id", p_actor);
    v_outcome := 'line_cancelled';
  END IF;

  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN jsonb_build_object(
    'outcome', v_outcome,
    'orderStatus', (SELECT "order_status" FROM "orders" WHERE "id" = o."id"));
END;
$$;

-- Week 9's held-line cancel, now aware of shipments: the last held line after
-- a partial shipment moves the order to OutForDelivery (research.md R9).
CREATE OR REPLACE FUNCTION "cancel_held_line"(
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

  IF "other_active_lines"(l) = 0 AND NOT "order_has_shipped_line"(o."store_id", o."id") THEN
    -- §8: the last remaining line cancels the order, nothing having shipped.
    PERFORM "cancel_order_steps"(o."id", p_actor, p_reason, p_disposition, p_disposition_note);
    IF c."id" IS NOT NULL THEN
      PERFORM "resolve_case"(c."id", p_actor, 'LineCancelled', NULL);
    END IF;
    RETURN jsonb_build_object('outcome', 'order_cancelled');
  END IF;

  IF p_disposition IS NOT NULL THEN
    PERFORM "raise_refusal"('disposition_not_allowed', format('order %s keeps other lines', o."id"));
  END IF;
  PERFORM "cancel_line_steps"(l, p_actor, p_reason);
  PERFORM "settle_order"(o."id", p_actor);
  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN jsonb_build_object('outcome', 'line_cancelled');
END;
$$;

REVOKE ALL ON FUNCTION
  "settle_order"(uuid, uuid),
  "cancel_line_steps"("order_items", uuid, text),
  "order_has_shipped_line"(uuid, uuid),
  "hand_over_shipment"(uuid, uuid, text, text, jsonb, text, timestamptz),
  "set_shipment_status"(uuid, uuid, "shipment_status", timestamptz),
  "cancel_line"(uuid, uuid, text, "deposit_disposition", text)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  "settle_order"(uuid, uuid),
  "cancel_line_steps"("order_items", uuid, text),
  "order_has_shipped_line"(uuid, uuid),
  "hand_over_shipment"(uuid, uuid, text, text, jsonb, text, timestamptz),
  "set_shipment_status"(uuid, uuid, "shipment_status", timestamptz),
  "cancel_line"(uuid, uuid, text, "deposit_disposition", text)
TO orderflow_app;
