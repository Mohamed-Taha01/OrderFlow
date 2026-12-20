-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "contact_address" TEXT,
ADD COLUMN     "contact_email" TEXT,
ADD COLUMN     "contact_phone" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "logo_storage_key" TEXT;

-- Week 12 (specs/012-release-candidate data-model.md § Migration `store_identity`):
-- the store's identity, edited from the settings screen and shown on the
-- storefront. The limits match packages/shared/src/store.ts; the API checks
-- them first, these are the last line.

-- A color typed in capitals before this week is kept, in the one spelling the
-- CHECK accepts. Anything else that breaks a new rule fails this migration.
UPDATE "stores" SET "primary_color" = lower("primary_color")
  WHERE "primary_color" IS NOT NULL AND "primary_color" <> lower("primary_color");

ALTER TABLE "stores"
  ADD CONSTRAINT "stores_description_length_check"
    CHECK ("description" IS NULL OR char_length("description") BETWEEN 1 AND 500),
  ADD CONSTRAINT "stores_contact_phone_check"
    CHECK ("contact_phone" IS NULL OR "contact_phone" ~ '^\+20(10|11|12|15)[0-9]{8}$'),
  ADD CONSTRAINT "stores_contact_email_check"
    CHECK ("contact_email" IS NULL OR (
      char_length("contact_email") <= 254
      AND "contact_email" = lower("contact_email")
      AND "contact_email" LIKE '%_@_%')),
  ADD CONSTRAINT "stores_contact_address_length_check"
    CHECK ("contact_address" IS NULL OR char_length("contact_address") BETWEEN 1 AND 200),
  ADD CONSTRAINT "stores_primary_color_check"
    CHECK ("primary_color" IS NULL OR "primary_color" ~ '^#[0-9a-f]{6}$'),
  ADD CONSTRAINT "stores_logo_pair_check"
    CHECK (("logo_url" IS NULL) = ("logo_storage_key" IS NULL)),
  ADD CONSTRAINT "stores_name_length_check"
    CHECK (char_length("name") <= 80);

-- The API role writes the new columns (the week-1 grants were per column, so
-- new columns get none on their own), and can no longer change what is fixed
-- at creation: the address, the currency, and the timezone (R2). store_code
-- was never granted.
GRANT UPDATE ("description", "contact_phone", "contact_email", "contact_address", "logo_storage_key")
  ON "stores" TO orderflow_app;
REVOKE UPDATE ("slug", "currency", "timezone") ON "stores" FROM orderflow_app;
