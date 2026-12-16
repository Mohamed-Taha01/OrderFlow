-- User Story 4: the application role and its grants.
-- Constitution IV, research.md R5, data-model.md § Application role grants.
--
-- orderflow_app is NOLOGIN: it holds the application's privileges. Week 2 adds
-- the login user that is a member of it and points the API at that user.
-- The migration owner keeps owning the tables.
--
-- A table added later needs its own grants in its migration: this one only
-- covers the tables that exist now.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orderflow_app') THEN
    CREATE ROLE orderflow_app NOLOGIN;
  END IF;
END;
$$;

GRANT USAGE ON SCHEMA public TO orderflow_app;

DO $$
DECLARE
  -- Insert-only: no UPDATE, no DELETE (constitution IV).
  append_only CONSTANT text[] := ARRAY[
    'stock_movements', 'order_status_history', 'contact_attempts', 'permission_denials'
  ];
  -- Rows the merchant may delete. A variant with order history stays
  -- protected by the RESTRICT foreign keys (FR-024).
  deletable CONSTANT text[] := ARRAY[
    'categories', 'products', 'product_variants', 'product_images', 'inventory'
  ];
  -- Never updated after insert, on any table (FR-024a).
  frozen CONSTANT text[] := ARRAY['id', 'store_id'];
  t record;
  updatable text;
BEGIN
  FOR t IN
    SELECT c.relname AS name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relname <> '_prisma_migrations'
  LOOP
    EXECUTE format('GRANT SELECT, INSERT ON %I TO orderflow_app', t.name);

    IF t.name = ANY (append_only) THEN
      CONTINUE;
    END IF;

    IF t.name = 'inventory_reservations' THEN
      -- One way, once: enforced by the inventory_reservations_one_way trigger.
      updatable := '"status", "released_at"';
    ELSE
      SELECT string_agg(format('%I', a.attname), ', ' ORDER BY a.attnum)
        INTO updatable
        FROM pg_attribute a
       WHERE a.attrelid = format('public.%I', t.name)::regclass
         AND a.attnum > 0
         AND NOT a.attisdropped
         AND NOT a.attname = ANY (frozen)
         AND NOT (t.name = 'stores' AND a.attname = 'store_code')
         AND NOT (t.name = 'orders' AND a.attname = 'order_number');
    END IF;

    IF updatable IS NOT NULL THEN
      EXECUTE format('GRANT UPDATE (%s) ON %I TO orderflow_app', updatable, t.name);
    END IF;

    IF t.name = ANY (deletable) THEN
      EXECUTE format('GRANT DELETE ON %I TO orderflow_app', t.name);
    END IF;
  END LOOP;
END;
$$;

-- Whichever of this migration and order_number runs second grants EXECUTE.
DO $$
BEGIN
  IF to_regprocedure('allocate_order_number(uuid, timestamptz)') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION allocate_order_number(uuid, timestamptz) TO orderflow_app;
  END IF;
END;
$$;
