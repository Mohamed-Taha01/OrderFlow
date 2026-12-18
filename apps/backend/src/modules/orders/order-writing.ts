import type { Prisma } from '../../generated/prisma/client';
import type { HistorySubject } from '../../generated/prisma/enums';
import { isUniqueViolation } from '../../common/errors/api-error';
import type { TenantService } from '../../common/tenant/tenant.service';
import type { Tx } from '../../common/tenant/with-tenant';

/**
 * The writing steps every order creation shares, storefront or staff
 * (specs/006-admin-orders research.md R1, R8, R9). Each runs inside the
 * caller's `withTenant` transaction.
 */

/** The unique index that makes one checkout key one order (E-15, research.md R9). */
export const CHECKOUT_KEY_UNIQUE = 'orders_store_id_checkout_key_key';

/**
 * Who decides the customer's name when the phone is already known:
 * - `keepName`: a storefront order never changes it (specs/005-storefront-checkout FR-022);
 * - `staffName`: the name staff typed wins (specs/006-admin-orders Clarifications).
 */
export type NameMode = 'keepName' | 'staffName';

/**
 * The store's customer for `phone`, created with `name` when none exists
 * (plan.md §11.1). The upsert locks the row until commit, so two orders with
 * one new phone end with one customer.
 *
 * With no name (a staff draft), an existing customer is attached and keeps
 * their name; with no existing customer, nothing is created and the answer
 * is null (research.md R8).
 */
export async function attachCustomer(
  tx: Tx,
  storeId: string,
  name: string | null,
  phone: string,
  mode: NameMode,
): Promise<string | null> {
  if (name === null) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM customers
       WHERE store_id = ${storeId}::uuid AND phone_e164 = ${phone}
         FOR UPDATE`;
    return rows[0]?.id ?? null;
  }
  const rows =
    mode === 'staffName'
      ? await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO customers (store_id, full_name, phone_e164)
          VALUES (${storeId}::uuid, ${name}, ${phone})
          ON CONFLICT (store_id, phone_e164) DO UPDATE SET full_name = EXCLUDED.full_name
          RETURNING id`
      : await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO customers (store_id, full_name, phone_e164)
          VALUES (${storeId}::uuid, ${name}, ${phone})
          ON CONFLICT (store_id, phone_e164) DO UPDATE SET phone_e164 = EXCLUDED.phone_e164
          RETURNING id`;
  return rows[0].id;
}

/** The public number from the store's locked monthly counter (E-07). Never `MAX + 1`. */
export async function allocateNumber(tx: Tx, storeId: string): Promise<string> {
  const [{ number }] = await tx.$queryRaw<{ number: string }[]>`
    SELECT allocate_order_number(${storeId}::uuid, now()) AS number`;
  return number;
}

/** A line as it is stored: the snapshot taken when it is added (constitution IV). */
export interface NewLine {
  variantId: string;
  productName: string;
  sku: string;
  size: string | null;
  color: string | null;
  catalogUnitPrice: string;
  unitPrice: string;
  priceOverrideReason: string | null;
  quantity: number;
  lineTotal: string;
}

/**
 * The `order_items` rows for `lines`, each `Open` (data-model.md Order
 * line). With `at`, line N is stamped `at + N` ms, so rows written together
 * read back in the order they were typed (the detail sorts by `created_at`).
 */
export function lineRows(
  storeId: string,
  orderId: string,
  lines: readonly (NewLine & { id?: string })[],
  at?: Date,
): Prisma.OrderItemCreateManyInput[] {
  return lines.map((line, index) => ({
    // A line made with its id keeps it, so its history row can name it.
    ...('id' in line && typeof line.id === 'string' ? { id: line.id } : {}),
    ...(at ? { createdAt: new Date(at.getTime() + index) } : {}),
    storeId,
    orderId,
    variantId: line.variantId,
    productName: line.productName,
    sku: line.sku,
    size: line.size,
    color: line.color,
    catalogUnitPrice: line.catalogUnitPrice,
    unitPrice: line.unitPrice,
    priceOverrideReason: line.priceOverrideReason,
    quantity: line.quantity,
    lineTotal: line.lineTotal,
    lineStatus: 'Open' as const,
  }));
}

/** One `order_status_history` row (research.md R10). */
export interface HistoryRow {
  subject: HistorySubject;
  subjectId: string;
  field: string;
  oldStatus: string | null;
  newStatus: string;
  reason?: string | null;
}

/** Appends history rows for an order. Insert-only: the table has no UPDATE or DELETE grant (E-05). */
export async function insertHistory(
  tx: Tx,
  storeId: string,
  orderId: string,
  changedById: string | null,
  rows: readonly HistoryRow[],
): Promise<void> {
  if (rows.length === 0) return;
  await tx.orderStatusHistory.createMany({
    data: rows.map((row) => ({
      storeId,
      orderId,
      subject: row.subject,
      subjectId: row.subjectId,
      field: row.field,
      oldStatus: row.oldStatus,
      newStatus: row.newStatus,
      reason: row.reason ?? null,
      changedById,
    })),
  });
}

/**
 * Runs `create` in one tenant transaction, so one checkout key makes one
 * order (research.md R9). `create` looks for the key first. When two sends
 * with one key race, the second waits on the unique index and loses; it is
 * then answered with what the first one made, read by `existing`.
 */
export async function createOnce<T>(
  tenant: TenantService,
  storeId: string,
  create: (tx: Tx) => Promise<T>,
  existing: (tx: Tx) => Promise<T | null>,
): Promise<T> {
  try {
    return await tenant.withTenant(storeId, create);
  } catch (error) {
    if (!isUniqueViolation(error, CHECKOUT_KEY_UNIQUE)) throw error;
    const found = await tenant.withTenant(storeId, existing);
    if (!found) throw error;
    return found;
  }
}
