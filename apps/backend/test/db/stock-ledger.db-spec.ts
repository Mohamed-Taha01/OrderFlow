import type { PoolClient } from 'pg';
import { asApp, attempt, closePool, committed, expectPgError, getPool, inTransaction } from './support/db';
import { balance, createStore, createUser, createVariantWithStock, type TestStore } from './support/factories';

/**
 * The stock ledger (specs/003-product-catalog/data-model.md § Stock movement,
 * contracts/database.md): every movement changes physical quantity through
 * the stock_movements_apply_to_inventory trigger, and a variant has at most
 * one opening balance. Statements run as orderflow_app, the API's role.
 */

afterAll(closePool);

interface Ledger {
  store: TestStore;
  userId: string;
  variantId: string;
}

/** A store, a person, and one variant whose balance row the trigger made (physical 0). */
async function ledger(client: PoolClient): Promise<Ledger> {
  const store = await createStore(client);
  const userId = await createUser(client);
  const { rows: products } = await client.query<{ id: string }>(
    `INSERT INTO products (store_id, name, base_price) VALUES ($1, 'Tee', 100) RETURNING id`,
    [store.id],
  );
  const { rows: variants } = await client.query<{ id: string }>(
    `INSERT INTO product_variants (store_id, product_id, sku) VALUES ($1, $2, $3) RETURNING id`,
    [store.id, products[0].id, `SKU-${Date.now()}-${Math.floor(Math.random() * 1e6)}`],
  );
  return { store, userId, variantId: variants[0].id };
}

function move(client: PoolClient, l: Ledger, type: string, quantity: number, reason = 'Test') {
  return attempt(
    client,
    `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [l.store.id, l.variantId, type, quantity, reason, l.userId],
  );
}

async function stock(client: PoolClient, variantId: string) {
  const { rows } = await client.query<{ physical: number; reserved: number; total: number }>(
    `SELECT i.physical_quantity AS physical, i.reserved_quantity AS reserved,
            COALESCE((SELECT SUM(m.quantity) FROM stock_movements m WHERE m.variant_id = i.variant_id), 0)::int AS total
       FROM inventory i WHERE i.variant_id = $1`,
    [variantId],
  );
  return rows[0];
}

describe('User Story 2: opening balance (Stock movement, Opening)', () => {
  it('raises physical quantity and leaves reserved alone', async () => {
    await inTransaction(async (client) => {
      const l = await ledger(client);
      await asApp(client, l.store.id);
      await move(client, l, 'Opening', 10, 'Opening balance');
      expect(await stock(client, l.variantId)).toEqual({ physical: 10, reserved: 0, total: 10 });
    });
  });

  it('refuses a second opening on the same variant', async () => {
    await inTransaction(async (client) => {
      const l = await ledger(client);
      await asApp(client, l.store.id);
      await move(client, l, 'Opening', 10);
      await expectPgError(move(client, l, 'Opening', 4), '23505', 'stock_movements_one_opening_uq');
      expect((await stock(client, l.variantId)).physical).toBe(10);
    });
  });

  it.each([
    [0, 'stock_movements_quantity_nonzero_check'],
    [-3, 'stock_movements_sign_check'],
  ])('refuses an opening of %i (%s)', async (quantity, constraint) => {
    await inTransaction(async (client) => {
      const l = await ledger(client);
      await asApp(client, l.store.id);
      await expectPgError(move(client, l, 'Opening', quantity), '23514', constraint);
    });
  });

  it('refuses an empty reason', async () => {
    await inTransaction(async (client) => {
      const l = await ledger(client);
      await asApp(client, l.store.id);
      await expectPgError(move(client, l, 'Opening', 1, '  '), '23514', 'stock_movements_reason_not_empty_check');
    });
  });

  it('raises when the variant has no balance row', async () => {
    await inTransaction(async (client) => {
      const l = await ledger(client);
      // Only the owner role can remove a balance row; the app never does.
      await client.query('DELETE FROM inventory WHERE variant_id = $1', [l.variantId]);
      await asApp(client, l.store.id);
      await expectPgError(move(client, l, 'Opening', 1), '23514');
    });
  });

  it('keeps exactly one of 20 concurrent openings (SC-005)', async () => {
    const l = await committed(ledger);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        committed(async (client) => {
          await asApp(client, l.store.id);
          await move(client, l, 'Opening', index + 1);
        }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const result of results) {
      if (result.status === 'rejected') expect((result.reason as { code?: string }).code).toBe('23505');
    }
    const client = await getPool().connect();
    try {
      const { rows } = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM stock_movements WHERE variant_id = $1`,
        [l.variantId],
      );
      expect(rows[0].n).toBe(1);
      const balance = await stock(client, l.variantId);
      expect(balance.physical).toBe(balance.total);
    } finally {
      client.release();
    }
  });
});

describe('The ledger explains every balance (SC-003)', () => {
  it('keeps physical quantity equal to the sum of the movements', async () => {
    await inTransaction(async (client) => {
      const l = await ledger(client);
      await asApp(client, l.store.id);
      await move(client, l, 'Opening', 5);
      await move(client, l, 'Receipt', 3);
      await move(client, l, 'Adjustment', -2);
      await move(client, l, 'Receipt', 7);
      expect(await stock(client, l.variantId)).toEqual({ physical: 13, reserved: 0, total: 13 });
    });
  });

  it('refuses a receipt that is not positive', async () => {
    await inTransaction(async (client) => {
      const l = await ledger(client);
      await asApp(client, l.store.id);
      await expectPgError(move(client, l, 'Receipt', -1), '23514', 'stock_movements_sign_check');
    });
  });
});

describe('User Story 3: goods receipt (Stock movement, Receipt)', () => {
  it('raises physical by exactly 20 after 20 concurrent receipts of 1 (SC-004)', async () => {
    const l = await committed(ledger);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        committed(async (client) => {
          await asApp(client, l.store.id);
          await move(client, l, 'Receipt', 1, 'Supplier A');
        }),
      ),
    );
    expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
    const client = await getPool().connect();
    try {
      expect(await stock(client, l.variantId)).toEqual({ physical: 20, reserved: 0, total: 20 });
    } finally {
      client.release();
    }
  });

  it('leaves reserved unchanged', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const userId = await createUser(client);
      const variant = await createVariantWithStock(client, store, { physical: 5, reserved: 3 });
      await asApp(client, store.id);
      await move(client, { store, userId, variantId: variant.variantId }, 'Receipt', 4);
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 9, reserved: 3, available: 6 });
    });
  });

  it('keeps neither line when one line of the transaction fails', async () => {
    const l = await committed(ledger);
    await expect(
      committed(async (client) => {
        await asApp(client, l.store.id);
        await move(client, l, 'Receipt', 5);
        await move(client, l, 'Receipt', -1);
      }),
    ).rejects.toMatchObject({ code: '23514' });
    const client = await getPool().connect();
    try {
      expect(await stock(client, l.variantId)).toEqual({ physical: 0, reserved: 0, total: 0 });
    } finally {
      client.release();
    }
  });
});

describe('User Story 7: adjustment (Stock movement, Adjustment)', () => {
  it('refuses going below reserved, and keeps no movement', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const userId = await createUser(client);
      const variant = await createVariantWithStock(client, store, { physical: 5, reserved: 4 });
      await asApp(client, store.id);
      const l = { store, userId, variantId: variant.variantId };
      await expectPgError(move(client, l, 'Adjustment', -2, 'Damaged'), '23514', 'inventory_physical_gte_reserved_check');
      expect(await balance(client, variant.inventoryId)).toEqual({ physical: 5, reserved: 4, available: 1 });
      const { rows } = await client.query(`SELECT 1 FROM stock_movements WHERE variant_id = $1`, [variant.variantId]);
      expect(rows).toHaveLength(0);
    });
  });
});
