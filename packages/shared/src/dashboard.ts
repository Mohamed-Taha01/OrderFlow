import type { OrderQueue } from './orders';

/**
 * `GET /api/admin/dashboard` (specs/011-daily-dashboard contracts/shared.md):
 * the seven counters of plan.md §13.2 for the member's store, all read in one
 * transaction. Each order queue equals the `total` of
 * `GET /api/admin/orders?queue=<queue>`; `lowStock` equals the `total` of
 * `GET /api/admin/stock/low`.
 */
export interface DashboardView {
  queues: Record<OrderQueue, number>;
  lowStock: number;
  lowStockThreshold: number;
}
