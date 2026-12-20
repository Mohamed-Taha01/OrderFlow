-- Week 11 (specs/011-daily-dashboard data-model.md § Migration): the owner now
-- edits the low-stock threshold from the settings screen. The week-1 CHECK
-- keeps it at 0 or more; this one caps it at 1000, the same bound as
-- LOW_STOCK_THRESHOLD_MAX in packages/shared.

ALTER TABLE "stores"
  ADD CONSTRAINT "stores_low_stock_threshold_max_check" CHECK ("low_stock_threshold" <= 1000);
