import type { OrderQueue } from '@orderflow/shared';
import { Prisma } from '../../generated/prisma/client';

/**
 * specs/011-daily-dashboard research.md R1: the dashboard's six order
 * counters. Each name has one SQL condition over `orders o`, used both to
 * count (`OrderRegisterService.queueCounts`) and to filter the list
 * (`?queue=`), so a counter always equals the list it opens (SC-001).
 *
 * "Requested and not received" is `deposit_status = 'AwaitingTransfer'`
 * (plan.md §6.4). On hold overlaps the status queues: an order with a held
 * line is also in its status queue (spec Assumptions).
 */
const PREDICATES: Record<OrderQueue, Prisma.Sql> = {
  awaiting_confirmation: Prisma.sql`(o.order_status = 'AwaitingConfirmation' AND o.deposit_status <> 'AwaitingTransfer')`,
  awaiting_deposit: Prisma.sql`(o.order_status = 'AwaitingConfirmation' AND o.deposit_status = 'AwaitingTransfer')`,
  ready: Prisma.sql`(o.order_status = 'Ready')`,
  in_fulfillment: Prisma.sql`(o.order_status = 'InFulfillment')`,
  on_hold: Prisma.sql`(o.order_status NOT IN ('Delivered', 'Cancelled') AND EXISTS (
    SELECT 1 FROM order_items i
     WHERE i.store_id = o.store_id AND i.order_id = o.id AND i.line_status = 'Held'))`,
  out_for_delivery: Prisma.sql`(o.order_status = 'OutForDelivery')`,
};

/** The statuses any queue can hold: drafts and closed orders are on no counter. */
export const OPEN_STATUSES = ['AwaitingConfirmation', 'Ready', 'InFulfillment', 'OutForDelivery'] as const;

export function queuePredicate(queue: OrderQueue): Prisma.Sql {
  const predicate = PREDICATES[queue];
  if (!predicate) throw new Error(`Unknown order queue ${String(queue)}.`);
  return predicate;
}
