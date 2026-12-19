import { z } from 'zod';
import type { CustomerLabel } from './status/display';

/**
 * Customer tracking (specs/010-shipping-tracking contracts/shared.md
 * § tracking.ts, research.md R11, R13). The schema checks shape only: the API
 * normalises the phone itself, so a malformed phone gets the same "not found"
 * answer as a wrong one and never confirms that a number exists.
 */

export const trackingLookupSchema = z.object({
  orderNumber: z
    .string({ message: 'required' })
    .trim()
    .min(1, { message: 'required' })
    .max(40, { message: 'too_long' })
    .transform((value) => value.replace(/\s+/g, '').toUpperCase()),
  phone: z
    .string({ message: 'required' })
    .trim()
    .min(1, { message: 'required' })
    .max(40, { message: 'too_long' }),
});
export type TrackingLookupInput = z.input<typeof trackingLookupSchema>;
export type TrackingLookup = z.output<typeof trackingLookupSchema>;

export interface TrackingLineView {
  productName: string;
  size: string | null;
  color: string | null;
  quantity: number;
  unitPrice: string;
}

export interface TrackingShipmentView {
  courier: string;
  trackingNumber: string | null;
  lines: TrackingLineView[];
}

export interface TrackingView {
  orderNumber: string;
  createdAt: string;
  label: CustomerLabel;
  governorate: string | null;
  maskedPhone: string;
  total: string;
  /** The deposit amount when one was requested. */
  deposit: string | null;
  balanceDue: string;
  /** Lines still `Open` or `Held`, with no status (§6.6). */
  preparing: TrackingLineView[];
  /** Each shipment with its lines; a failure is not shown to the customer. */
  shipments: TrackingShipmentView[];
}
