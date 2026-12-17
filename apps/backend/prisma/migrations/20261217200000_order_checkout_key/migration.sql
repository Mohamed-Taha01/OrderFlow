-- specs/005-storefront-checkout research.md R6: one order per checkout key per store.
-- Nulls are distinct, so orders without a key (manual orders, week 6) are unaffected.
-- No grant: the week-1 UPDATE column list predates this column, so orderflow_app cannot change it.

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "checkout_key" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "orders_store_id_checkout_key_key" ON "orders"("store_id", "checkout_key");

