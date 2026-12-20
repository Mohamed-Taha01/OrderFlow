import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { asApp, attempt, closePool, expectPgError, inTransaction } from './support/db';
import {
  createOrder,
  createStore,
  createUser,
  createVariantWithStock,
} from './support/factories';

/**
 * Money, quantity, and shape rules shared by every story (FR-025, FR-026,
 * data-model.md). Each rule is shown rejecting one write and accepting one.
 */

interface Fixture {
  storeId: string;
  userId: string;
  productId: string;
  variantId: string;
  orderId: string;
  itemId: string;
  shipmentId: string;
  shipmentItemId: string;
  pickingId: string;
  discrepancyId: string;
}

async function fixture(client: PoolClient): Promise<Fixture> {
  const store = await createStore(client);
  const userId = await createUser(client);
  const variant = await createVariantWithStock(client, store, { physical: 5 });
  const order = await createOrder(client, store, {
    lines: [{ variantId: variant.variantId, quantity: 2 }],
    shippingFee: '50.00',
  });
  const [itemId] = order.itemIds;

  const shipment = await client.query<{ id: string }>(
    `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by)
     VALUES ($1, $2, 'Bosta', $3) RETURNING id`,
    [store.id, order.orderId, userId],
  );
  const shipmentItem = await client.query<{ id: string }>(
    `INSERT INTO shipment_items (store_id, shipment_id, order_item_id, quantity)
     VALUES ($1, $2, $3, 2) RETURNING id`,
    [store.id, shipment.rows[0].id, itemId],
  );
  const picking = await client.query<{ id: string }>(
    `INSERT INTO picking_records (store_id, order_item_id, expected_quantity, picked_quantity, status, picked_by)
     VALUES ($1, $2, 2, 2, 'Picked', $3) RETURNING id`,
    [store.id, itemId, userId],
  );
  const discrepancy = await client.query<{ id: string }>(
    `INSERT INTO stock_discrepancies (store_id, order_item_id, variant_id, expected_quantity, actual_quantity, reason, reported_by)
     VALUES ($1, $2, $3, 2, 1, 'shelf short', $4) RETURNING id`,
    [store.id, itemId, variant.variantId, userId],
  );

  return {
    storeId: store.id,
    userId,
    productId: variant.productId,
    variantId: variant.variantId,
    orderId: order.orderId,
    itemId,
    shipmentId: shipment.rows[0].id,
    shipmentItemId: shipmentItem.rows[0].id,
    pickingId: picking.rows[0].id,
    discrepancyId: discrepancy.rows[0].id,
  };
}

type Case = [name: string, sql: (f: Fixture) => [string, unknown[]]];

const rejected: Case[] = [
  [
    'store name is empty',
    (f) => [`UPDATE stores SET name = '' WHERE id = $1`, [f.storeId]],
  ],
  [
    'store shipping fee is negative',
    (f) => [`UPDATE stores SET shipping_fee = -1 WHERE id = $1`, [f.storeId]],
  ],
  [
    'store low-stock threshold is negative',
    (f) => [
      `UPDATE stores SET low_stock_threshold = -1 WHERE id = $1`,
      [f.storeId],
    ],
  ],
  [
    'store language is not ar or en',
    (f) => [
      `UPDATE stores SET default_language = 'fr' WHERE id = $1`,
      [f.storeId],
    ],
  ],
  [
    'product base price is negative',
    (f) => [`UPDATE products SET base_price = -1 WHERE id = $1`, [f.productId]],
  ],
  [
    'variant price override is negative',
    (f) => [
      `UPDATE product_variants SET price_override = -1 WHERE id = $1`,
      [f.variantId],
    ],
  ],
  [
    'stock movement quantity is zero',
    (f) => [
      `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
       VALUES ($1, $2, 'Adjustment', 0, 'count', $3)`,
      [f.storeId, f.variantId, f.userId],
    ],
  ],
  [
    'order subtotal is negative',
    (f) => [
      `UPDATE orders SET subtotal = -50, shipping_fee = 50, total = 0, balance_due = 0 WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'order balance due is negative',
    (f) => [`UPDATE orders SET balance_due = -1 WHERE id = $1`, [f.orderId]],
  ],
  [
    'order total is not subtotal plus shipping fee',
    (f) => [`UPDATE orders SET total = total + 1 WHERE id = $1`, [f.orderId]],
  ],
  [
    'requested deposit is zero',
    (f) => [
      `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'AwaitingTransfer', deposit_amount = 0, deposit_channel = 'Vodafone Cash' WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'requested deposit is above the total',
    (f) => [
      `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'AwaitingTransfer', deposit_amount = total + 1, deposit_channel = 'Vodafone Cash' WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'payment method says Cod while a deposit is requested',
    (f) => [
      `UPDATE orders SET deposit_status = 'AwaitingTransfer', deposit_amount = 10, deposit_channel = 'Vodafone Cash' WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'payment method says CodWithDeposit with no deposit',
    (f) => [
      `UPDATE orders SET payment_method = 'CodWithDeposit' WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'non-draft order has no street',
    (f) => [`UPDATE orders SET street = NULL WHERE id = $1`, [f.orderId]],
  ],
  [
    'non-draft order has no customer',
    (f) => [`UPDATE orders SET customer_id = NULL WHERE id = $1`, [f.orderId]],
  ],
  [
    'line catalog price is negative',
    (f) => [
      `UPDATE order_items SET catalog_unit_price = -1 WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'line price differs from catalog without a reason',
    (f) => [
      `UPDATE order_items SET unit_price = 90, line_total = 180 WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'line quantity is zero',
    (f) => [
      `UPDATE order_items SET quantity = 0, line_total = 0 WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'line total is not unit price times quantity',
    (f) => [
      `UPDATE order_items SET line_total = line_total + 1 WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'line is packed before it is reviewed',
    (f) => [
      `UPDATE order_items SET packed_by = $2, packed_at = now() WHERE id = $1`,
      [f.itemId, f.userId],
    ],
  ],
  [
    'picking expects no units',
    (f) => [
      `UPDATE picking_records SET expected_quantity = 0 WHERE id = $1`,
      [f.pickingId],
    ],
  ],
  [
    'picking picked a negative count',
    (f) => [
      `UPDATE picking_records SET picked_quantity = -1 WHERE id = $1`,
      [f.pickingId],
    ],
  ],
  [
    'discrepancy expected quantity is negative',
    (f) => [
      `UPDATE stock_discrepancies SET expected_quantity = -1 WHERE id = $1`,
      [f.discrepancyId],
    ],
  ],
  [
    'discrepancy actual quantity is negative',
    (f) => [
      `UPDATE stock_discrepancies SET actual_quantity = -1 WHERE id = $1`,
      [f.discrepancyId],
    ],
  ],
  [
    'discrepancy is resolved with no resolution',
    (f) => [
      `UPDATE stock_discrepancies SET status = 'Resolved' WHERE id = $1`,
      [f.discrepancyId],
    ],
  ],
  [
    'discrepancy has a resolution while still open',
    (f) => [
      `UPDATE stock_discrepancies SET resolution = 'Adjusted' WHERE id = $1`,
      [f.discrepancyId],
    ],
  ],
  [
    'shipment agreement is half recorded',
    (f) => [
      // A second shipment: week 10 freezes a recorded handover (shipments_record_rules).
      `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by, customer_agreed_by)
       VALUES ($1, $2, 'Bosta', $3, $3)`,
      [f.storeId, f.orderId, f.userId],
    ],
  ],
  [
    'shipment item quantity is zero',
    (f) => [
      `UPDATE shipment_items SET quantity = 0 WHERE id = $1`,
      [f.shipmentItemId],
    ],
  ],
];

const accepted: Case[] = [
  [
    'a free shipping fee',
    (f) => [`UPDATE stores SET shipping_fee = 0 WHERE id = $1`, [f.storeId]],
  ],
  [
    'English as the store language',
    (f) => [
      `UPDATE stores SET default_language = 'en' WHERE id = $1`,
      [f.storeId],
    ],
  ],
  [
    'a negative stock movement',
    (f) => [
      `INSERT INTO stock_movements (store_id, variant_id, movement_type, quantity, reason, created_by)
       VALUES ($1, $2, 'Adjustment', -1, 'count', $3)`,
      [f.storeId, f.variantId, f.userId],
    ],
  ],
  [
    'a deposit equal to the total',
    (f) => [
      `UPDATE orders SET payment_method = 'CodWithDeposit', deposit_status = 'AwaitingTransfer', deposit_amount = total, deposit_channel = 'Vodafone Cash' WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'a draft with no street and no customer',
    (f) => [
      `UPDATE orders SET order_status = 'Draft', missing_fields = ARRAY['street'], street = NULL, customer_id = NULL WHERE id = $1`,
      [f.orderId],
    ],
  ],
  [
    'a manual price with a reason',
    (f) => [
      `UPDATE order_items SET unit_price = 90, line_total = 180, price_override_reason = 'loyal customer' WHERE id = $1`,
      [f.itemId],
    ],
  ],
  [
    'packing after review',
    (f) => [
      `UPDATE order_items SET review_result = 'Passed', reviewed_by = $2, reviewed_at = now(), packed_by = $2, packed_at = now() WHERE id = $1`,
      [f.itemId, f.userId],
    ],
  ],
  [
    'a resolved discrepancy with its resolution',
    (f) => [
      `UPDATE stock_discrepancies SET status = 'Resolved', resolution = 'Adjusted', resolved_by = $2, resolved_at = now() WHERE id = $1`,
      [f.discrepancyId, f.userId],
    ],
  ],
  [
    'a fully recorded shipment agreement',
    (f) => [
      `INSERT INTO shipments (store_id, order_id, shipping_company, handed_over_by,
                              customer_agreed_by, customer_agreed_at, customer_agreement_note)
       VALUES ($1, $2, 'Bosta', $3, $3, now(), 'ok by phone')`,
      [f.storeId, f.orderId, f.userId],
    ],
  ],
];

describe('record rules', () => {
  afterAll(closePool);

  it.each(rejected)('rejects: %s', async (_name, build) => {
    await inTransaction(async (client) => {
      const [sql, params] = build(await fixture(client));
      await expectPgError(attempt(client, sql, params), '23514');
    });
  });

  it.each(accepted)('accepts: %s', async (_name, build) => {
    await inTransaction(async (client) => {
      const [sql, params] = build(await fixture(client));
      await attempt(client, sql, params);
    });
  });
});

/**
 * Week 2 (specs/002-store-onboarding/data-model.md): `stores.slug` reserved
 * words, one store per account (`store_memberships.user_id`), and the
 * permission keys and owner rule on `store_memberships.permissions`.
 */
describe('store and membership rules (week 2)', () => {
  afterAll(closePool);

  it('caps the low-stock threshold at 1000 (specs/011-daily-dashboard data-model.md)', async () => {
    await inTransaction(async (client) => {
      const { storeId } = await fixture(client);
      await client.query(`UPDATE stores SET low_stock_threshold = 0 WHERE id = $1`, [storeId]);
      await client.query(`UPDATE stores SET low_stock_threshold = 1000 WHERE id = $1`, [storeId]);
      await expectPgError(
        attempt(client, `UPDATE stores SET low_stock_threshold = 1001 WHERE id = $1`, [storeId]),
        '23514',
        'stores_low_stock_threshold_max_check',
      );
    });
  });

  describe('store identity (specs/012-release-candidate data-model.md § Migration store_identity)', () => {
    const refused: [string, string, unknown][] = [
      ['stores_description_length_check', 'description', 'x'.repeat(501)],
      ['stores_description_length_check', 'description', ''],
      ['stores_contact_phone_check', 'contact_phone', '+447700900000'],
      ['stores_contact_phone_check', 'contact_phone', '01012345678'],
      ['stores_contact_email_check', 'contact_email', 'HELLO@X.COM'],
      ['stores_contact_email_check', 'contact_email', 'no-at-sign'],
      ['stores_contact_address_length_check', 'contact_address', 'x'.repeat(201)],
      ['stores_primary_color_check', 'primary_color', '#ABCDEF'],
      ['stores_primary_color_check', 'primary_color', 'teal'],
      ['stores_logo_pair_check', 'logo_url', 'http://files.test/logo.png'],
      ['stores_name_length_check', 'name', 'x'.repeat(81)],
    ];

    it.each(refused)('%s refuses %s = %j', async (constraint, column, value) => {
      await inTransaction(async (client) => {
        const { storeId } = await fixture(client);
        await expectPgError(
          attempt(client, `UPDATE stores SET ${column} = $2 WHERE id = $1`, [storeId, value]),
          '23514',
          constraint,
        );
      });
    });

    it('accepts a full identity written as orderflow_app under its own store', async () => {
      await inTransaction(async (client) => {
        const { storeId } = await fixture(client);
        await asApp(client, storeId);
        const updated = await client.query(
          `UPDATE stores SET name = $2, description = $3, contact_phone = $4, contact_email = $5,
             contact_address = $6, primary_color = $7, logo_url = $8, logo_storage_key = $9
           WHERE id = $1`,
          [
            storeId,
            'x'.repeat(80),
            'x'.repeat(500),
            '+201012345678',
            'hello@nour.example',
            'x'.repeat(200),
            '#0f766e',
            'http://files.test/stores/s/logo/a.png',
            'stores/s/logo/a.png',
          ],
        );
        expect(updated.rowCount).toBe(1);
        await client.query(
          `UPDATE stores SET logo_url = NULL, logo_storage_key = NULL, description = NULL,
             contact_email = NULL, contact_address = NULL, primary_color = NULL WHERE id = $1`,
          [storeId],
        );
      });
    });

    it.each(['slug', 'currency', 'timezone', 'store_code'])(
      'orderflow_app cannot change %s (R2)',
      async (column) => {
        await inTransaction(async (client) => {
          const { storeId } = await fixture(client);
          await asApp(client, storeId);
          await expectPgError(
            attempt(client, `UPDATE stores SET ${column} = ${column} WHERE id = $1`, [storeId]),
            '42501',
          );
        });
      },
    );
  });

  it('refuses a reserved word as a slug', async () => {
    await inTransaction(async (client) => {
      for (const slug of ['www', 'api', 'admin', 'app', 'static', 'assets', 'mail']) {
        await expectPgError(
          attempt(
            client,
            `INSERT INTO stores (name, slug, store_code) VALUES ('X', $1, 'RSVD')`,
            [slug],
          ),
          '23514',
          'stores_slug_reserved_check',
        );
      }
    });
  });

  it('lets one account belong to one store only', async () => {
    await inTransaction(async (client) => {
      const a = await createStore(client);
      const b = await createStore(client);
      const userId = await createUser(client);
      await attempt(
        client,
        'INSERT INTO store_memberships (store_id, user_id) VALUES ($1, $2)',
        [a.id, userId],
      );
      await expectPgError(
        attempt(
          client,
          'INSERT INTO store_memberships (store_id, user_id) VALUES ($1, $2)',
          [b.id, userId],
        ),
        '23505',
        'store_memberships_user_id_key',
      );
    });
  });

  it('refuses a permission key that plan.md §10 does not list', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const userId = await createUser(client);
      await expectPgError(
        attempt(
          client,
          `INSERT INTO store_memberships (store_id, user_id, permissions)
           VALUES ($1, $2, ARRAY['orders.confirm', 'orders.delete'])`,
          [store.id, userId],
        ),
        '23514',
        'store_memberships_permissions_check',
      );
      await attempt(
        client,
        `INSERT INTO store_memberships (store_id, user_id, permissions)
         VALUES ($1, $2, ARRAY['orders.confirm', 'customers.read'])`,
        [store.id, userId],
      );
    });
  });

  it('gives the owner every key, and keeps them when an update tries to remove one', async () => {
    await inTransaction(async (client) => {
      const store = await createStore(client);
      const userId = await createUser(client);
      const inserted = await client.query<{ permissions: string[] }>(
        `INSERT INTO store_memberships (store_id, user_id, is_owner)
         VALUES ($1, $2, true) RETURNING permissions`,
        [store.id, userId],
      );
      expect(inserted.rows[0].permissions).toHaveLength(17);

      const updated = await client.query<{ permissions: string[] }>(
        `UPDATE store_memberships SET permissions = ARRAY['orders.confirm']
          WHERE store_id = $1 AND user_id = $2 RETURNING permissions`,
        [store.id, userId],
      );
      expect(updated.rows[0].permissions).toHaveLength(17);
    });
  });
});

describe('member invitation rules (week 2, E-12)', () => {
  afterAll(closePool);

  /** A store, an employee membership, and the owner who invites them. */
  async function invitee(client: PoolClient) {
    const store = await createStore(client);
    const ownerId = await createUser(client);
    const userId = await createUser(client);
    const { rows } = await client.query<{ id: string }>(
      'INSERT INTO store_memberships (store_id, user_id) VALUES ($1, $2) RETURNING id',
      [store.id, userId],
    );
    return { store, ownerId, membershipId: rows[0].id };
  }

  async function invite(
    client: PoolClient,
    w: Awaited<ReturnType<typeof invitee>>,
    { token = randomBytes(32), expiresIn = '72 hours' } = {},
  ) {
    const hash = createHash('sha256').update(token).digest();
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO member_invitations (store_id, membership_id, token_hash, expires_at, created_by)
       VALUES ($1, $2, $3, now() + $4::interval, $5) RETURNING id`,
      [w.store.id, w.membershipId, hash, expiresIn, w.ownerId],
    );
    return { id: rows[0].id, hash };
  }

  it('allows one open invitation per membership', async () => {
    await inTransaction(async (client) => {
      const w = await invitee(client);
      const first = await invite(client, w);
      await expectPgError(
        attempt(
          client,
          `INSERT INTO member_invitations (store_id, membership_id, token_hash, expires_at, created_by)
           VALUES ($1, $2, $3, now() + interval '72 hours', $4)`,
          [w.store.id, w.membershipId, randomBytes(32), w.ownerId],
        ),
        '23505',
        'member_invitations_one_open',
      );

      // Once the first is revoked, a new one may open.
      await client.query('UPDATE member_invitations SET revoked_at = now() WHERE id = $1', [first.id]);
      await invite(client, w);
    });
  });

  it('never sets used_at and revoked_at together', async () => {
    await inTransaction(async (client) => {
      const w = await invitee(client);
      const { id } = await invite(client, w);
      await expectPgError(
        attempt(
          client,
          'UPDATE member_invitations SET used_at = now(), revoked_at = now() WHERE id = $1',
          [id],
        ),
        '23514',
        'member_invitations_used_or_revoked_check',
      );
    });
  });

  it('lets the application mark an invitation but never delete it or change its token', async () => {
    await inTransaction(async (client) => {
      const w = await invitee(client);
      const { id } = await invite(client, w);
      await asApp(client, w.store.id);

      await attempt(client, 'UPDATE member_invitations SET used_at = now() WHERE id = $1', [id]);
      await expectPgError(attempt(client, 'DELETE FROM member_invitations WHERE id = $1', [id]), '42501');
      await expectPgError(
        attempt(client, `UPDATE member_invitations SET expires_at = now() + interval '1 year' WHERE id = $1`, [id]),
        '42501',
      );
    });
  });

  it('find_invitation returns only an open, unexpired invitation, to the application role without a store', async () => {
    await inTransaction(async (client) => {
      const w = await invitee(client);
      const open = await invite(client, w);
      const other = await invitee(client);
      const expired = await invite(client, other, { expiresIn: '-1 second' });
      const used = await invitee(client);
      const usedInvite = await invite(client, used);
      await client.query('UPDATE member_invitations SET used_at = now() WHERE id = $1', [usedInvite.id]);
      const revoked = await invitee(client);
      const revokedInvite = await invite(client, revoked);
      await client.query('UPDATE member_invitations SET revoked_at = now() WHERE id = $1', [revokedInvite.id]);

      await asApp(client);
      const find = async (hash: Buffer) =>
        (await client.query('SELECT * FROM find_invitation($1)', [hash])).rows;

      expect(await find(open.hash)).toEqual([{ id: open.id, store_id: w.store.id }]);
      expect(await find(expired.hash)).toEqual([]);
      expect(await find(usedInvite.hash)).toEqual([]);
      expect(await find(revokedInvite.hash)).toEqual([]);
      expect(await find(randomBytes(32))).toEqual([]);
      // Without the store, the table itself shows nothing.
      const { rowCount } = await client.query('SELECT 1 FROM member_invitations WHERE id = $1', [open.id]);
      expect(rowCount).toBe(0);
    });
  });
});
