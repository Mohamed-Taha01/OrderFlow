-- Record rules: money, quantity, and shape checks that every story relies on.
-- Prisma cannot express CHECK constraints, so they live here (research.md R1).
-- Source: specs/001-data-model/data-model.md, FR-025, FR-026.

-- stores
ALTER TABLE "stores"
  ADD CONSTRAINT "stores_name_not_empty_check" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "stores_shipping_fee_nonneg_check" CHECK ("shipping_fee" >= 0),
  ADD CONSTRAINT "stores_low_stock_threshold_nonneg_check" CHECK ("low_stock_threshold" >= 0),
  ADD CONSTRAINT "stores_default_language_check" CHECK ("default_language" IN ('ar', 'en'));

-- catalog
ALTER TABLE "products"
  ADD CONSTRAINT "products_base_price_nonneg_check" CHECK ("base_price" >= 0);

ALTER TABLE "product_variants"
  ADD CONSTRAINT "product_variants_price_override_nonneg_check"
    CHECK ("price_override" IS NULL OR "price_override" >= 0);

-- stock movements: signed, never zero
ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_quantity_nonzero_check" CHECK ("quantity" <> 0);

-- orders
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_money_nonneg_check"
    CHECK ("subtotal" >= 0 AND "shipping_fee" >= 0 AND "total" >= 0 AND "balance_due" >= 0),
  ADD CONSTRAINT "orders_total_check"
    CHECK ("total" = "subtotal" + "shipping_fee"),
  ADD CONSTRAINT "orders_deposit_amount_check"
    CHECK (
      "deposit_status" = 'NotRequested'
      OR ("deposit_amount" > 0 AND "deposit_amount" <= "total")
    ),
  ADD CONSTRAINT "orders_payment_method_check"
    CHECK (("payment_method" = 'CodWithDeposit') = ("deposit_status" <> 'NotRequested')),
  ADD CONSTRAINT "orders_complete_unless_draft_check"
    CHECK (
      "order_status" = 'Draft'
      OR (
        "customer_id" IS NOT NULL
        AND "customer_name" IS NOT NULL
        AND "customer_phone" IS NOT NULL
        AND "governorate" IS NOT NULL
        AND "area" IS NOT NULL
        AND "street" IS NOT NULL
      )
    );

-- order lines
ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_prices_nonneg_check"
    CHECK ("catalog_unit_price" >= 0 AND "unit_price" >= 0),
  ADD CONSTRAINT "order_items_price_override_reason_check"
    CHECK (
      "unit_price" = "catalog_unit_price"
      OR ("price_override_reason" IS NOT NULL AND btrim("price_override_reason") <> '')
    ),
  ADD CONSTRAINT "order_items_quantity_positive_check" CHECK ("quantity" > 0),
  ADD CONSTRAINT "order_items_line_total_check" CHECK ("line_total" = "unit_price" * "quantity"),
  ADD CONSTRAINT "order_items_packed_after_review_check"
    CHECK ("packed_at" IS NULL OR "reviewed_at" IS NOT NULL);

-- preparation records
ALTER TABLE "picking_records"
  ADD CONSTRAINT "picking_records_quantities_check"
    CHECK ("expected_quantity" > 0 AND "picked_quantity" >= 0);

ALTER TABLE "stock_discrepancies"
  ADD CONSTRAINT "stock_discrepancies_quantities_nonneg_check"
    CHECK ("expected_quantity" >= 0 AND "actual_quantity" >= 0),
  ADD CONSTRAINT "stock_discrepancies_resolution_check"
    CHECK (
      ("status" = 'Resolved')
      = ("resolution" IS NOT NULL AND "resolved_by" IS NOT NULL AND "resolved_at" IS NOT NULL)
      AND ("status" = 'Resolved'
           OR ("resolution" IS NULL AND "resolved_by" IS NULL AND "resolved_at" IS NULL))
    );

-- shipping
ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_customer_agreement_check"
    CHECK (
      ("customer_agreed_by" IS NULL AND "customer_agreed_at" IS NULL AND "customer_agreement_note" IS NULL)
      OR ("customer_agreed_by" IS NOT NULL AND "customer_agreed_at" IS NOT NULL AND "customer_agreement_note" IS NOT NULL)
    );

ALTER TABLE "shipment_items"
  ADD CONSTRAINT "shipment_items_quantity_positive_check" CHECK ("quantity" > 0);
