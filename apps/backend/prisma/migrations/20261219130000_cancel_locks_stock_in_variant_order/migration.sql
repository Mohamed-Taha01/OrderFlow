-- specs/007-order-confirmation, code review: cancel_order_steps released
-- reservations without locking their stock rows first, so the reservation
-- trigger updated inventory in join order while reserve_order_steps locks it
-- in variant order. A cancellation and a confirmation sharing two variants
-- could deadlock (40P01). The function now takes the same locks, in the same
-- order, before the release. CREATE OR REPLACE keeps its owner and grants.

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
  IF o."order_status" IN ('OutForDelivery', 'Delivered')
     OR EXISTS (SELECT 1 FROM "order_items" l
                 WHERE l."store_id" = o."store_id" AND l."order_id" = o."id" AND l."line_status" = 'Shipped')
     OR EXISTS (SELECT 1 FROM "shipments" s
                 WHERE s."store_id" = o."store_id" AND s."order_id" = o."id") THEN
    RAISE EXCEPTION 'order % has left with a courier: "order_handed_over"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_handed_over', TABLE = 'orders';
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
  -- the week-1 one-way trigger refuses a second release.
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

  -- Close every open or held line; lines removed before confirmation stay as they are.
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

  RETURN jsonb_build_object('outcome', 'cancelled', 'lines', '[]'::jsonb);
END;
$$;
