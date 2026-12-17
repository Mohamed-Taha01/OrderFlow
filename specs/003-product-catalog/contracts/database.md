# Contract: Database Interface (week 3)

These rules extend [../../002-store-onboarding/contracts/database.md](../../002-store-onboarding/contracts/database.md).
Later weeks rely on them.

## Stock moves only through movements

| Rule | Guarantee | Later weeks must |
|---|---|---|
| `physical_quantity` changes only when a `stock_movements` row is inserted (trigger `stock_movements_apply_to_inventory`) | `physical = Σ movements` per variant | Insert a movement and never `UPDATE inventory SET physical_quantity` directly |
| Each new variant gets its inventory row in the default warehouse (trigger `product_variants_inventory_row`) | Every variant has exactly one balance row | Not insert inventory rows themselves |
| A movement that would leave `physical < reserved` fails the week-1 CHECK, and the transaction rolls back | Stock never goes below what is reserved | In week 10, **lower `reserved_quantity` (consume the reservation) before inserting the `ShipmentIssue` movement**, in the same transaction |
| One `Opening` per variant (`stock_movements_one_opening_uq`) | An opening count cannot be applied twice | — |
| The movement's sign follows its type (`stock_movements_sign_check`) | `ShipmentIssue` < 0. `Opening`, `Receipt`, and `ReturnInspection` > 0. `Adjustment` ≠ 0 | Use the right sign |
| `reserved_quantity` is still changed directly | — | In weeks 7 and 10, update it inside the reservation transaction (constitution III) |

## Reference values on `stock_movements`

| `reference_type` | `reference_id` | Written by |
|---|---|---|
| `GoodsReceipt` | the receipt UUID, shared by its lines | week 3 |
| NULL | NULL | `Opening`, `Adjustment` (week 3) |
| `Shipment` | `shipments.id` | week 10 (`ShipmentIssue`) |

## Constraint names the API maps

| Constraint | API answer |
|---|---|
| `product_variants_store_id_sku_key` | 409 `fields['variants.N.sku' \| 'sku'] = taken` |
| `product_variants_pair_uq` | 409 `fields['variants.N.size' \| 'size'] = taken` |
| `categories_name_uq` | 409 `fields.name = taken` |
| `stock_movements_one_opening_uq` | 409 `opening_exists` |
| `inventory_physical_gte_reserved_check` | 409 `below_reserved` |
| FK `RESTRICT` on `products.category_id` | 409 `category_in_use` |

## Photo keys

`product_images.storage_key` starts with `stores/{store_id}/` (CHECK
`product_images_key_in_store_check`). Every file of a store lives under that prefix on the `photos`
disk. A later store-deletion or export job can then find a store's files by prefix alone.
