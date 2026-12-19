-- specs/007-order-confirmation: confirmation, deposit, atomic reservation, and
-- cancellation before handover (data-model.md § Migration, contracts/database.md).
-- No table, column, or table grant changes.

-- ---------------------------------------------------------------------------
-- R7: deposit, disposition, and balance rules
-- ---------------------------------------------------------------------------

ALTER TABLE "orders"
  -- Nothing requested means no amount, channel, or reference; a request names its channel.
  ADD CONSTRAINT "orders_deposit_fields_check"
    CHECK (
      ("deposit_status" = 'NotRequested'
        AND "deposit_amount" IS NULL AND "deposit_channel" IS NULL AND "deposit_reference" IS NULL)
      OR ("deposit_status" <> 'NotRequested'
        AND "deposit_channel" IS NOT NULL AND btrim("deposit_channel") <> '')
    ),
  -- Received names who received it and when; nothing else does.
  ADD CONSTRAINT "orders_deposit_received_check"
    CHECK (
      ("deposit_status" = 'Received')
        = ("deposit_received_by" IS NOT NULL AND "deposit_received_at" IS NOT NULL)
      AND ("deposit_status" = 'Received'
        OR ("deposit_received_by" IS NULL AND "deposit_received_at" IS NULL))
    ),
  -- BR-01: an order past confirmation never waits for a deposit.
  ADD CONSTRAINT "orders_ready_no_pending_deposit_check"
    CHECK (
      "order_status" IN ('Draft', 'AwaitingConfirmation', 'Cancelled')
      OR "deposit_status" <> 'AwaitingTransfer'
    ),
  -- §7.4: a disposition settles a received deposit of a cancelled order, and
  -- such an order always has one.
  ADD CONSTRAINT "orders_disposition_check"
    CHECK (
      ("deposit_disposition" IS NULL
        OR ("order_status" = 'Cancelled' AND "deposit_status" = 'Received'))
      AND (NOT ("order_status" = 'Cancelled' AND "deposit_status" = 'Received')
        OR "deposit_disposition" IS NOT NULL)
    ),
  -- §7.4: balance due is the total less a received deposit.
  ADD CONSTRAINT "orders_balance_due_check"
    CHECK (
      "balance_due" = "total"
        - CASE WHEN "deposit_status" = 'Received' THEN "deposit_amount" ELSE 0 END
    );

-- R8: a cancelled draft keeps what it lacked. Every other status but Draft
-- stays complete, as week 1 required.
ALTER TABLE "orders" DROP CONSTRAINT "orders_complete_unless_draft_check";
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_complete_unless_draft_check"
    CHECK (
      "order_status" = 'Draft'
      OR ("order_status" = 'Cancelled' AND cardinality("missing_fields") > 0)
      OR (
        "customer_id" IS NOT NULL
        AND "customer_name" IS NOT NULL
        AND "customer_phone" IS NOT NULL
        AND "governorate" IS NOT NULL
        AND "area" IS NOT NULL
        AND "street" IS NOT NULL
      )
    );

-- ---------------------------------------------------------------------------
-- R4: reserved quantity follows the reservation rows
-- ---------------------------------------------------------------------------

-- An Active reservation raises the variant's reserved quantity; its one move
-- to Released or Consumed lowers it. The week-1 CHECK physical >= reserved
-- rolls the statement back when stock does not cover it. Week 10 consumes the
-- reservation (lowering reserved here) before it inserts the ShipmentIssue
-- movement (lowering physical).
CREATE FUNCTION "inventory_reservations_apply_to_inventory"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  delta integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'Active' THEN
      RETURN NEW;
    END IF;
    delta := NEW."quantity";
  ELSIF OLD."status" = 'Active' AND NEW."status" IN ('Released', 'Consumed') THEN
    delta := -NEW."quantity";
  ELSE
    RETURN NEW;
  END IF;

  UPDATE "inventory" i
     SET "reserved_quantity" = i."reserved_quantity" + delta,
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
            CONSTRAINT = 'inventory_reservations_apply_to_inventory',
            TABLE = 'inventory_reservations';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "inventory_reservations_apply_to_inventory"
  AFTER INSERT OR UPDATE OF "status" ON "inventory_reservations"
  FOR EACH ROW EXECUTE FUNCTION "inventory_reservations_apply_to_inventory"();

-- ---------------------------------------------------------------------------
-- Functions (contracts/database.md). SECURITY INVOKER: they run as the caller,
-- orderflow_app under the caller's app.store_id, so RLS confines every row.
-- A refusal is a check violation named after its code (research.md R14).
-- ---------------------------------------------------------------------------

-- Locks the order and checks the member saw its latest state (R3, R12).
CREATE FUNCTION "order_for_action"(p_order_id uuid, p_expected_updated_at timestamptz)
RETURNS "orders"
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
BEGIN
  SELECT * INTO o FROM "orders" WHERE "id" = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order not found: "order_not_found"'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_found', TABLE = 'orders';
  END IF;
  IF p_expected_updated_at IS NOT NULL AND o."updated_at" <> p_expected_updated_at THEN
    RAISE EXCEPTION 'order % changed since it was read: "order_stale"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_stale', TABLE = 'orders';
  END IF;
  RETURN o;
END;
$$;

-- §7.3 steps 2, 4, 5, 6 on an order the caller already locked (R3, R5, R6).
CREATE FUNCTION "reserve_order_steps"(p_order_id uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
  problems jsonb;
BEGIN
  SELECT * INTO o FROM "orders" WHERE "id" = p_order_id;

  IF o."order_status" <> 'AwaitingConfirmation' THEN
    RAISE EXCEPTION 'order % is %: "order_not_awaiting_confirmation"', o."id", o."order_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_awaiting_confirmation', TABLE = 'orders';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "contact_attempts" a
     WHERE a."store_id" = o."store_id" AND a."order_id" = o."id" AND a."result" = 'Confirmed'
  ) THEN
    RAISE EXCEPTION 'order % has no confirmed call: "order_not_confirmed"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_confirmed', TABLE = 'orders';
  END IF;
  IF o."deposit_status" = 'AwaitingTransfer' THEN
    RAISE EXCEPTION 'order % waits for its deposit: "deposit_pending"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'deposit_pending', TABLE = 'orders';
  END IF;

  -- Step 2: every open line is still for sale.
  SELECT jsonb_agg(
           jsonb_build_object('orderItemId', i."id", 'wanted', i."quantity", 'available', 0)
           ORDER BY i."id")
    INTO problems
    FROM "order_items" i
    JOIN "product_variants" v ON v."store_id" = i."store_id" AND v."id" = i."variant_id"
    JOIN "products" p ON p."store_id" = v."store_id" AND p."id" = v."product_id"
   WHERE i."store_id" = o."store_id" AND i."order_id" = o."id" AND i."line_status" = 'Open'
     AND (v."status" <> 'Published' OR p."status" <> 'Published');

  IF problems IS NOT NULL THEN
    INSERT INTO "order_status_history"
      ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
    SELECT o."store_id", o."id", 'Line', (e->>'orderItemId')::uuid, 'reservation',
           e->>'wanted', 'NotForSale', p_actor, e->>'available'
      FROM jsonb_array_elements(problems) e;
    RETURN jsonb_build_object('outcome', 'not_for_sale', 'lines', problems);
  END IF;

  -- Lock the stock rows in variant order, so two orders sharing variants
  -- never deadlock; a waiting confirmation then reads the committed balance.
  PERFORM 1
     FROM "inventory" i
     JOIN "warehouses" w ON w."id" = i."warehouse_id" AND w."store_id" = i."store_id" AND w."is_default"
    WHERE i."store_id" = o."store_id"
      AND i."variant_id" IN (
        SELECT l."variant_id" FROM "order_items" l
         WHERE l."store_id" = o."store_id" AND l."order_id" = o."id" AND l."line_status" = 'Open')
    ORDER BY i."variant_id"
      FOR UPDATE OF i;

  -- Steps 4: the whole order or nothing. One variant may sit on two lines.
  WITH wanted AS (
    SELECT l."variant_id", sum(l."quantity") AS wanted
      FROM "order_items" l
     WHERE l."store_id" = o."store_id" AND l."order_id" = o."id" AND l."line_status" = 'Open'
     GROUP BY l."variant_id"
  ), short AS (
    SELECT w."variant_id", (i."physical_quantity" - i."reserved_quantity") AS available
      FROM wanted w
      JOIN "inventory" i ON i."store_id" = o."store_id" AND i."variant_id" = w."variant_id"
      JOIN "warehouses" h ON h."id" = i."warehouse_id" AND h."store_id" = i."store_id" AND h."is_default"
     WHERE i."physical_quantity" - i."reserved_quantity" < w.wanted
  )
  SELECT jsonb_agg(
           jsonb_build_object('orderItemId', l."id", 'wanted', l."quantity", 'available', s.available)
           ORDER BY l."id")
    INTO problems
    FROM "order_items" l
    JOIN short s ON s."variant_id" = l."variant_id"
   WHERE l."store_id" = o."store_id" AND l."order_id" = o."id" AND l."line_status" = 'Open';

  IF problems IS NOT NULL THEN
    INSERT INTO "order_status_history"
      ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
    SELECT o."store_id", o."id", 'Line', (e->>'orderItemId')::uuid, 'reservation',
           e->>'wanted', 'Shortage', p_actor, e->>'available'
      FROM jsonb_array_elements(problems) e;
    RETURN jsonb_build_object('outcome', 'shortage', 'lines', problems);
  END IF;

  -- Step 5: one active reservation per open line (the week-1 unique index
  -- refuses a second); the trigger raises reserved.
  WITH reserved AS (
    INSERT INTO "inventory_reservations" ("store_id", "order_item_id", "variant_id", "quantity")
    SELECT l."store_id", l."id", l."variant_id", l."quantity"
      FROM "order_items" l
     WHERE l."store_id" = o."store_id" AND l."order_id" = o."id" AND l."line_status" = 'Open'
    RETURNING "id"
  )
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  SELECT o."store_id", o."id", 'Reservation', r."id", 'status', NULL, 'Active', p_actor
    FROM reserved r;

  -- Step 6.
  UPDATE "orders" SET "order_status" = 'Ready', "updated_at" = now() WHERE "id" = o."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (o."store_id", o."id", 'Order', o."id", 'status', 'AwaitingConfirmation', 'Ready', p_actor);

  RETURN jsonb_build_object('outcome', 'ready', 'lines', '[]'::jsonb);
END;
$$;

-- §8 before any courier handover, on an order the caller already locked (R8).
CREATE FUNCTION "cancel_order_steps"(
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

-- Retry after a shortage, and the reservation step on its own.
CREATE FUNCTION "reserve_order"(p_order_id uuid, p_actor uuid, p_expected_updated_at timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
  result jsonb;
BEGIN
  o := "order_for_action"(p_order_id, p_expected_updated_at);
  result := "reserve_order_steps"(o."id", p_actor);
  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN result;
END;
$$;

CREATE FUNCTION "cancel_order"(
  p_order_id uuid,
  p_actor uuid,
  p_reason text,
  p_disposition "deposit_disposition",
  p_disposition_note text,
  p_expected_updated_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
BEGIN
  o := "order_for_action"(p_order_id, p_expected_updated_at);
  RETURN "cancel_order_steps"(o."id", p_actor, p_reason, p_disposition, p_disposition_note);
END;
$$;

-- One call (§7.3). Refused cancels under orders.confirm (E-18).
CREATE FUNCTION "record_contact_attempt"(
  p_order_id uuid,
  p_actor uuid,
  p_result "contact_result",
  p_notes text,
  p_deposit_amount numeric,
  p_deposit_channel text,
  p_deposit_reference text,
  p_disposition "deposit_disposition",
  p_disposition_note text,
  p_expected_updated_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
  result jsonb;
BEGIN
  o := "order_for_action"(p_order_id, p_expected_updated_at);

  IF o."order_status" <> 'AwaitingConfirmation' THEN
    RAISE EXCEPTION 'order % is %: "order_not_awaiting_confirmation"', o."id", o."order_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_awaiting_confirmation', TABLE = 'orders';
  END IF;
  IF p_deposit_amount IS NOT NULL AND p_result <> 'Confirmed' THEN
    RAISE EXCEPTION 'a deposit goes only with a confirmed call: "deposit_not_allowed"'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'deposit_not_allowed', TABLE = 'orders';
  END IF;
  IF p_disposition IS NOT NULL AND p_result <> 'Refused' THEN
    RAISE EXCEPTION 'a disposition goes only with a refused call: "disposition_not_allowed"'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'disposition_not_allowed', TABLE = 'orders';
  END IF;
  IF p_deposit_amount IS NOT NULL THEN
    IF o."deposit_status" <> 'NotRequested' THEN
      RAISE EXCEPTION 'order % already has a deposit: "deposit_already_requested"', o."id"
        USING ERRCODE = 'check_violation', CONSTRAINT = 'deposit_already_requested', TABLE = 'orders';
    END IF;
    IF p_deposit_amount <= 0 OR p_deposit_amount > o."total" THEN
      RAISE EXCEPTION 'deposit % is not within the total %: "deposit_above_total"', p_deposit_amount, o."total"
        USING ERRCODE = 'check_violation', CONSTRAINT = 'deposit_above_total', TABLE = 'orders';
    END IF;
  END IF;

  INSERT INTO "contact_attempts" ("store_id", "order_id", "result", "notes", "created_by")
  VALUES (o."store_id", o."id", p_result, nullif(btrim(p_notes), ''), p_actor);

  IF p_result IN ('NoAnswer', 'WrongNumber') THEN
    result := jsonb_build_object('outcome', 'recorded', 'lines', '[]'::jsonb);
  ELSIF p_result = 'Refused' THEN
    result := "cancel_order_steps"(o."id", p_actor, 'customer_refused', p_disposition, p_disposition_note);
  ELSIF p_deposit_amount IS NOT NULL THEN
    UPDATE "orders"
       SET "deposit_status" = 'AwaitingTransfer',
           "deposit_amount" = p_deposit_amount,
           "deposit_channel" = btrim(p_deposit_channel),
           "deposit_reference" = nullif(btrim(p_deposit_reference), ''),
           "payment_method" = 'CodWithDeposit',
           "updated_at" = now()
     WHERE "id" = o."id";
    INSERT INTO "order_status_history"
      ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
    VALUES (o."store_id", o."id", 'Order', o."id", 'deposit', 'NotRequested', 'AwaitingTransfer', p_actor,
            p_deposit_amount::numeric(12, 2)::text);
    result := jsonb_build_object('outcome', 'awaiting_deposit', 'lines', '[]'::jsonb);
  ELSIF o."deposit_status" = 'AwaitingTransfer' THEN
    result := jsonb_build_object('outcome', 'awaiting_deposit', 'lines', '[]'::jsonb);
  ELSE
    result := "reserve_order_steps"(o."id", p_actor);
  END IF;

  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN result;
END;
$$;

-- Request or correct the deposit (§7.4).
CREATE FUNCTION "set_deposit"(
  p_order_id uuid,
  p_actor uuid,
  p_amount numeric,
  p_channel text,
  p_reference text,
  p_expected_updated_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
BEGIN
  o := "order_for_action"(p_order_id, p_expected_updated_at);

  IF o."order_status" <> 'AwaitingConfirmation' THEN
    RAISE EXCEPTION 'order % is %: "order_not_awaiting_confirmation"', o."id", o."order_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_awaiting_confirmation', TABLE = 'orders';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "contact_attempts" a
     WHERE a."store_id" = o."store_id" AND a."order_id" = o."id" AND a."result" = 'Confirmed'
  ) THEN
    RAISE EXCEPTION 'order % has no confirmed call: "order_not_confirmed"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_confirmed', TABLE = 'orders';
  END IF;
  IF o."deposit_status" = 'Received' THEN
    RAISE EXCEPTION 'order % already received its deposit: "deposit_already_received"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'deposit_already_received', TABLE = 'orders';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > o."total" THEN
    RAISE EXCEPTION 'deposit % is not within the total %: "deposit_above_total"', p_amount, o."total"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'deposit_above_total', TABLE = 'orders';
  END IF;

  UPDATE "orders"
     SET "deposit_status" = 'AwaitingTransfer',
         "deposit_amount" = p_amount,
         "deposit_channel" = btrim(p_channel),
         "deposit_reference" = nullif(btrim(p_reference), ''),
         "payment_method" = 'CodWithDeposit',
         "updated_at" = now()
   WHERE "id" = o."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  VALUES (o."store_id", o."id", 'Order', o."id", 'deposit', o."deposit_status"::text, 'AwaitingTransfer', p_actor,
          p_amount::numeric(12, 2)::text);

  RETURN jsonb_build_object('outcome', 'updated', 'lines', '[]'::jsonb);
END;
$$;

-- The customer will pay everything on delivery: drop the request, then reserve.
CREATE FUNCTION "withdraw_deposit"(p_order_id uuid, p_actor uuid, p_expected_updated_at timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
  result jsonb;
BEGIN
  o := "order_for_action"(p_order_id, p_expected_updated_at);

  IF o."order_status" <> 'AwaitingConfirmation' THEN
    RAISE EXCEPTION 'order % is %: "order_not_awaiting_confirmation"', o."id", o."order_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_awaiting_confirmation', TABLE = 'orders';
  END IF;
  IF o."deposit_status" <> 'AwaitingTransfer' THEN
    RAISE EXCEPTION 'order % has no deposit awaiting transfer: "deposit_not_awaiting_transfer"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'deposit_not_awaiting_transfer', TABLE = 'orders';
  END IF;

  UPDATE "orders"
     SET "deposit_status" = 'NotRequested',
         "deposit_amount" = NULL,
         "deposit_channel" = NULL,
         "deposit_reference" = NULL,
         "payment_method" = 'Cod',
         "updated_at" = now()
   WHERE "id" = o."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by")
  VALUES (o."store_id", o."id", 'Order', o."id", 'deposit', 'AwaitingTransfer', 'NotRequested', p_actor);

  result := "reserve_order_steps"(o."id", p_actor);
  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN result;
END;
$$;

-- The money arrived: record who and when, set the balance, then reserve.
-- On a shortage the receipt stays and the order keeps waiting (FR-019).
CREATE FUNCTION "receive_deposit"(p_order_id uuid, p_actor uuid, p_expected_updated_at timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  o "orders";
  result jsonb;
BEGIN
  o := "order_for_action"(p_order_id, p_expected_updated_at);

  IF o."order_status" <> 'AwaitingConfirmation' THEN
    RAISE EXCEPTION 'order % is %: "order_not_awaiting_confirmation"', o."id", o."order_status"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'order_not_awaiting_confirmation', TABLE = 'orders';
  END IF;
  IF o."deposit_status" <> 'AwaitingTransfer' THEN
    RAISE EXCEPTION 'order % has no deposit awaiting transfer: "deposit_not_awaiting_transfer"', o."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'deposit_not_awaiting_transfer', TABLE = 'orders';
  END IF;

  UPDATE "orders"
     SET "deposit_status" = 'Received',
         "deposit_received_by" = p_actor,
         "deposit_received_at" = now(),
         "balance_due" = "total" - "deposit_amount",
         "updated_at" = now()
   WHERE "id" = o."id";
  INSERT INTO "order_status_history"
    ("store_id", "order_id", "subject", "subject_id", "field", "old_status", "new_status", "changed_by", "reason")
  VALUES (o."store_id", o."id", 'Order', o."id", 'deposit', 'AwaitingTransfer', 'Received', p_actor,
          o."deposit_amount"::text);

  result := "reserve_order_steps"(o."id", p_actor);
  UPDATE "orders" SET "updated_at" = now() WHERE "id" = o."id";
  RETURN result;
END;
$$;

-- ---------------------------------------------------------------------------
-- Grants: the application role runs the functions; nobody else does.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  "order_for_action"(uuid, timestamptz),
  "reserve_order_steps"(uuid, uuid),
  "cancel_order_steps"(uuid, uuid, text, "deposit_disposition", text),
  "reserve_order"(uuid, uuid, timestamptz),
  "cancel_order"(uuid, uuid, text, "deposit_disposition", text, timestamptz),
  "record_contact_attempt"(uuid, uuid, "contact_result", text, numeric, text, text, "deposit_disposition", text, timestamptz),
  "set_deposit"(uuid, uuid, numeric, text, text, timestamptz),
  "withdraw_deposit"(uuid, uuid, timestamptz),
  "receive_deposit"(uuid, uuid, timestamptz)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION
  "order_for_action"(uuid, timestamptz),
  "reserve_order_steps"(uuid, uuid),
  "cancel_order_steps"(uuid, uuid, text, "deposit_disposition", text),
  "reserve_order"(uuid, uuid, timestamptz),
  "cancel_order"(uuid, uuid, text, "deposit_disposition", text, timestamptz),
  "record_contact_attempt"(uuid, uuid, "contact_result", text, numeric, text, text, "deposit_disposition", text, timestamptz),
  "set_deposit"(uuid, uuid, numeric, text, text, timestamptz),
  "withdraw_deposit"(uuid, uuid, timestamptz),
  "receive_deposit"(uuid, uuid, timestamptz)
TO orderflow_app;
