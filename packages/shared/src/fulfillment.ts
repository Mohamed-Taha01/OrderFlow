import { z } from 'zod';
import { MANUAL_LINE_MAX_QUANTITY, type OrderDetail } from './orders';
import type { DepositStatus, PickingStatus } from './status/values';
import { optionalText } from './text';

/**
 * The ready list and picking per line (specs/008-ready-list-picking
 * contracts/shared.md). The admin validates the shape; the database decides
 * whether the quantity is short and whether a reason is then required.
 */

/** One pick on one line: whole pieces, 0 up to the line quantity (checked by the API). */
export const recordPickSchema = z.object({
  pickedQuantity: z
    .number({ message: 'invalid' })
    .int({ message: 'invalid' })
    .min(0, { message: 'invalid' })
    .max(MANUAL_LINE_MAX_QUANTITY, { message: 'invalid' }),
  reason: optionalText(200),
});
export type RecordPickInput = z.input<typeof recordPickSchema>;
export type RecordPickBody = z.output<typeof recordPickSchema>;

export const readyListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type ReadyListQuery = z.output<typeof readyListQuerySchema>;

export interface ReadyOrderRow {
  id: string;
  orderNumber: string;
  customerName: string | null;
  activeLineCount: number;
  pieceCount: number;
  depositStatus: DepositStatus;
  /** When the order became `Ready`: the list is oldest first by this time. */
  readyAt: string;
}

export interface PickingView {
  status: PickingStatus;
  expectedQuantity: number;
  pickedQuantity: number;
  by: { email: string };
  at: string;
}

export interface DiscrepancyView {
  expectedQuantity: number;
  actualQuantity: number;
  reason: string;
  reportedBy: { email: string };
  reportedAt: string;
}

export interface PreparationLineView {
  orderItemId: string;
  latestPick: PickingView | null;
  /** A `Picked` record exists: the line is final for picking. */
  picked: boolean;
  openDiscrepancy: DiscrepancyView | null;
}

export interface PreparationView {
  order: OrderDetail;
  lines: PreparationLineView[];
}

export type PreparationOutcome = 'started' | 'taken_over' | 'picked' | 'held';

export interface PreparationActionResult {
  outcome: PreparationOutcome;
  preparation: PreparationView;
}
