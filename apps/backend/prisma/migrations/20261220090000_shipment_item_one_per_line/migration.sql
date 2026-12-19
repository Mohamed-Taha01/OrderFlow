-- Week 10 (specs/010-shipping-tracking, plan.md E-21): a line leaves on one
-- shipment, whole. The week-1 index on (store_id, order_item_id) becomes unique.

-- DropIndex
DROP INDEX "shipment_items_store_id_order_item_id_idx";

-- CreateIndex
CREATE UNIQUE INDEX "shipment_items_store_id_order_item_id_key" ON "shipment_items"("store_id", "order_item_id");
