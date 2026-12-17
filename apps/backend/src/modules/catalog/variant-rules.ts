/**
 * What may change on a variant once it has history (research.md R9, R15,
 * FR-010, FR-012). Pure functions; the service locks the variant row and
 * counts its history before asking them.
 */

export interface VariantHistory {
  stockMovements: number;
  reservations: number;
  orderItems: number;
}

export function hasHistory(history: VariantHistory): boolean {
  return history.stockMovements + history.reservations + history.orderItems > 0;
}

type Option = string | null;

/**
 * `variant_frozen` when a variant with history would get another size or
 * color. Any change of the stored text counts, case included: order lines
 * and the ledger already name the variant as it is. SKU, price, and status
 * stay editable.
 */
export function checkVariantChange(
  current: { size: Option; color: Option },
  change: { size?: Option; color?: Option },
  history: VariantHistory,
): 'variant_frozen' | null {
  const sizeChanges = change.size !== undefined && change.size !== current.size;
  const colorChanges = change.color !== undefined && change.color !== current.color;
  return (sizeChanges || colorChanges) && hasHistory(history) ? 'variant_frozen' : null;
}

/** A variant can be deleted only when nothing refers to it: no movement, reservation, or order line. */
export function canDeleteVariant(history: VariantHistory): boolean {
  return !hasHistory(history);
}
