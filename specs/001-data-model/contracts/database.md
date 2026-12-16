# Contract: Database Interface

What later weeks may rely on from this week's migrations. Tables and columns are in
[data-model.md](../data-model.md).

## Roles

| Role | Login | Purpose |
|---|---|---|
| Migration owner (`orderflow` locally and in CI) | yes | Owns the tables and runs `prisma migrate` |
| `orderflow_app` | no (`NOLOGIN`) | Holds the application's privileges. Week 2 adds a login user that is a member of it, and points the API's `DATABASE_URL` at that user |

The migration creates `orderflow_app` only when it does not exist.

## Function `allocate_order_number`

```sql
allocate_order_number(p_store_id uuid, p_at timestamptz DEFAULT now()) RETURNS text
```

| Aspect | Contract |
|---|---|
| Output | `{store_code}-{YYMM}-{seq}`, for example `RUNX-2612-0042` |
| `YYMM` | Year and month of `p_at` in the store's `timezone` |
| `seq` | The store's next value for that month, zero-padded to 4 digits. Five or more digits are kept whole (`RUNX-2612-10000`) |
| Concurrency | Concurrent calls for one store and month are serialized on the counter row, and each call returns a distinct value |
| Transaction | Call it inside the transaction that inserts the order. A rollback undoes the increment |
| Errors | Raises `P0002` (`no_data_found`) when the store does not exist |
| Privilege | `EXECUTE` granted to `orderflow_app`. Runs with the caller's rights (`SECURITY INVOKER`) |

## Trigger `stores_default_warehouse`

`AFTER INSERT ON stores FOR EACH ROW`: inserts one `warehouses` row with `is_default = true`
and name `Main` for the new store.

## Trigger `inventory_reservations_one_way`

`BEFORE UPDATE ON inventory_reservations FOR EACH ROW`. It raises `23514` (check_violation)
with `CONSTRAINT = 'inventory_reservations_one_way'` unless:

- `OLD.status = 'Active'`, and `NEW.status` is `Released` or `Consumed`, with `NEW.released_at`
  set, and
- `quantity`, `order_item_id`, `variant_id`, and `store_id` are unchanged.

The caller writes the matching `order_status_history` row (subject `Reservation`) in the same
transaction.

## Errors callers will see

| Rule | PostgreSQL error | Constraint name pattern |
|---|---|---|
| Value outside an enum | `22P02` invalid_text_representation | n/a |
| CHECK (stock, money, shape) | `23514` check_violation | `<table>_<rule>_check` |
| Unique (SKU, phone, order number, one active reservation, one owner, one default warehouse) | `23505` unique_violation | `<table>_<columns>_key` or `<table>_<rule>_uq` |
| Cross-store link or missing parent | `23503` foreign_key_violation | `<table>_<column>_fkey` |
| Delete of a referenced variant or order | `23503` foreign_key_violation | |
| UPDATE or DELETE without the grant, including `id`, `store_id`, `store_code`, and `order_number` | `42501` insufficient_privilege | n/a |
| A reservation moving other than `Active` to `Released` or `Consumed` | `23514` check_violation | `inventory_reservations_one_way` |

Constraint names are stable, so week 7 and later can map a specific violation to an
operation error. For example, `inventory_physical_gte_reserved_check` means a stock shortage.
