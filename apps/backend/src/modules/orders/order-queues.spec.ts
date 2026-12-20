import { ORDER_QUEUES } from '@orderflow/shared';
import { OPEN_STATUSES, queuePredicate } from './order-queues';

/** specs/011-daily-dashboard research.md R1: one rule per queue, for the count and the list alike. */
describe('order queues', () => {
  it.each(ORDER_QUEUES)('has a predicate for %s', (queue) => {
    const sql = queuePredicate(queue);
    expect(sql.sql.length).toBeGreaterThan(0);
  });

  it('refuses a name that is not a queue', () => {
    expect(() => queuePredicate('shipped' as never)).toThrow();
  });

  it('splits AwaitingConfirmation on the pending deposit, with no overlap', () => {
    expect(queuePredicate('awaiting_confirmation').sql).toContain("deposit_status <> 'AwaitingTransfer'");
    expect(queuePredicate('awaiting_deposit').sql).toContain("deposit_status = 'AwaitingTransfer'");
  });

  it('counts on hold by a held line, outside delivered and cancelled orders', () => {
    const sql = queuePredicate('on_hold').sql;
    expect(sql).toContain("line_status = 'Held'");
    expect(sql).toContain("NOT IN ('Delivered', 'Cancelled')");
  });

  it('reads only the open statuses, which leave drafts and closed orders out', () => {
    expect([...OPEN_STATUSES]).toEqual(['AwaitingConfirmation', 'Ready', 'InFulfillment', 'OutForDelivery']);
  });
});
