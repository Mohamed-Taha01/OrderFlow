import { ORDER_QUEUES, type DashboardView, type LowStockRow, type OrderRow, type Page } from '@orderflow/shared';
import { employeeOf, ownerWithStore } from './support/accounts';
import { bootApp, type TestApp } from './support/app';
import { seedDashboardStore } from './support/dashboard';

/**
 * specs/011-daily-dashboard contracts/http-api.md § DashboardAdminController,
 * the `queue` filter, and the low-stock list, as orderflow_api. SC-001: every
 * counter equals the `total` of the list it opens.
 */
describe('Dashboard (e2e)', () => {
  let t: TestApp;
  let owner: Awaited<ReturnType<typeof ownerWithStore>>;
  let expected: Awaited<ReturnType<typeof seedDashboardStore>>;

  beforeAll(async () => {
    t = await bootApp();
    owner = await ownerWithStore(t);
    expected = await seedDashboardStore(t.db, owner.storeId, owner.userId);
  });

  afterAll(async () => {
    await t.close();
  });

  it('counts each queue and the low-stock variants of the store (US1 scenarios 1–5)', async () => {
    const response = await owner.agent.get('/api/admin/dashboard').expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body as DashboardView).toEqual({
      queues: expected.queues,
      lowStock: expected.lowStock,
      lowStockThreshold: 3,
    });
  });

  it.each(ORDER_QUEUES)('lists exactly as many %s orders as the counter says (SC-001)', async (queue) => {
    const list = await owner.agent.get(`/api/admin/orders?queue=${queue}`).expect(200);
    expect((list.body as Page<OrderRow>).total).toBe(expected.queues[queue]);
  });

  it('lists exactly the low-stock variants, lowest available first', async () => {
    const list = await owner.agent.get('/api/admin/stock/low').expect(200);
    expect(list.headers['cache-control']).toBe('no-store');
    const page = list.body as Page<LowStockRow>;
    expect(page.total).toBe(expected.lowStock);
    expect(page.items.map((row) => row.available)).toEqual([0, 0, 2, 3]);
    expect(page.items[2]).toMatchObject({ physical: 5, reserved: 3, available: 2, size: 'M' });
  });

  it('combines the queue with the other filters', async () => {
    const list = await owner.agent.get('/api/admin/orders?queue=ready&status=Delivered').expect(200);
    expect((list.body as Page<OrderRow>).total).toBe(0);
  });

  it('refuses an unknown queue on its field', async () => {
    const response = await owner.agent.get('/api/admin/orders?queue=Shipped').expect(400);
    expect(response.body).toMatchObject({ code: 'invalid_input', fields: { queue: expect.any(String) } });
  });

  it('shows the counters and both lists to a member with no permission box (research.md R5)', async () => {
    const staff = await employeeOf(t, owner, []);
    const dashboard = await staff.agent.get('/api/admin/dashboard').expect(200);
    expect((dashboard.body as DashboardView).queues).toEqual(expected.queues);
    await staff.agent.get('/api/admin/orders?queue=on_hold').expect(200);
    await staff.agent.get('/api/admin/stock/low').expect(200);
  });

  it('follows the threshold the store holds', async () => {
    await t.db.query('UPDATE stores SET low_stock_threshold = 0 WHERE id = $1', [owner.storeId]);
    try {
      const response = await owner.agent.get('/api/admin/dashboard').expect(200);
      expect(response.body).toMatchObject({ lowStock: 2, lowStockThreshold: 0 });
    } finally {
      await t.db.query('UPDATE stores SET low_stock_threshold = 3 WHERE id = $1', [owner.storeId]);
    }
  });
});
