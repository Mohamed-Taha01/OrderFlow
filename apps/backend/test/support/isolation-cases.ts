import { randomUUID } from 'node:crypto';
import type { CategorySummary, Page, ProductRow, VariantPick } from '@orderflow/shared';
import type { TestApp } from './app';
import { PNG, type SeededStore } from './two-stores';

/**
 * specs/012-release-candidate research.md R9, R10: every route the API serves
 * is either here, with how it is proven that store A cannot read or change
 * store B through it, or in STORELESS_ROUTES with the reason it carries no
 * store data. test/route-inventory.e2e-spec.ts fails on a route in neither.
 */

export interface IsolationContext {
  t: TestApp;
  /** The caller. */
  a: SeededStore;
  /** The store that must stay out of reach. */
  b: SeededStore;
}

/** Proven by an existing test, named exactly, in a file that names the route. */
export interface SeeAlso {
  seeAlso: { file: string; test: string };
}

/**
 * Run by test/scenario-12-route-isolation.e2e-spec.ts, between two
 * fingerprints of store B that must be equal.
 * - `list`: answers 200 with nothing of B in it.
 * - `singleton`: acts on A only, whatever the request names.
 */
export interface RunCase {
  kind: 'list' | 'singleton';
  run(context: IsolationContext): Promise<void>;
}

export type IsolationCase = SeeAlso | RunCase;

const S12 = 'test/scenario-12-tenant-isolation.e2e-spec.ts';
const s12 = (test: string): SeeAlso => ({ seeAlso: { file: S12, test } });

const MEMBERS = "A's owner gets 404 for B's member, and B's member is unchanged";
const MEMBERS_BODY = "a body or query carrying B's slug or store id changes nothing";
const WEEK_3 = "every week-3 route given B's ids answers 404 to A's owner, and B's catalog is unchanged (FR-028, SC-006)";
const STOREFRONT = "store A's address never shows store B's product, variant, category, or photo (specs/004 FR-023, FR-026)";
const CHECKOUT =
  "a checkout under store A's address naming store B's variant is refused like an unknown id, writing nothing (specs/005 FR-035)";
const ORDER_LIST = "the list never shows B's orders, by number, phone, or SKU (US1)";
const ORDER_DETAIL = "B's order id answers 404, like an unknown id (US2)";
const ORDER_CREATE = "quote and create naming B's variant answer 404 and write nothing (US3)";
const ORDER_EDIT = "an edit of B's order, or naming B's line on A's order, answers 404 and writes nothing (US5)";
const WEEK_7 = "the six week-7 actions on B's order answer 404 like an unknown id and write nothing in B (specs/007 FR-039)";
const WEEK_8 =
  "the five week-8 routes on B's order or line answer 404 like an unknown id and write nothing in B (specs/008 FR-019)";
const WEEK_9 =
  "the week-9 routes on B's order or line answer 404, its in-progress list hides B, and nothing is written in B (specs/009 FR-024)";
const WEEK_10 =
  "the week-10 routes on B's order, shipment, or line answer 404, and B's couriers never show under A (specs/010 FR-025)";
const CUSTOMERS = "B's customer phone looks like a new customer under A (US6)";
const DASHBOARD = "B's orders and low variants never reach A's counters or lists";
const SETTINGS = "A's settings change, carrying B's store id and slug, changes A only";

/** Every assertion of a list case: none of B's names, ids, or SKUs anywhere in the answer. */
function expectNothingOf(b: SeededStore, body: unknown): void {
  const text = JSON.stringify(body);
  for (const marker of [b.storeId, b.slug, b.categoryId, b.categoryName, b.productId, b.productName, b.variantId, b.sku]) {
    expect(text).not.toContain(marker);
  }
}

export const ISOLATION_CASES: Record<string, IsolationCase> = {
  // Members (week 2)
  'GET /api/admin/members': s12(MEMBERS_BODY),
  'POST /api/admin/members': s12(MEMBERS_BODY),
  'PATCH /api/admin/members/:id': s12(MEMBERS),
  'POST /api/admin/members/:id/invitation': s12(MEMBERS),

  // Catalog and stock (week 3)
  'GET /api/admin/categories': {
    kind: 'list',
    async run({ a, b }) {
      const body = (await a.owner.agent.get(`/api/admin/categories?storeId=${b.storeId}`).expect(200)).body as CategorySummary[];
      expect(body.map((category) => category.id)).toContain(a.categoryId);
      expectNothingOf(b, body);
    },
  },
  'POST /api/admin/categories': {
    kind: 'singleton',
    async run({ t, a, b }) {
      const created = await a.owner.agent
        .post('/api/admin/categories')
        .send({ name: `Mine ${randomUUID().slice(0, 8)}`, storeId: b.storeId, slug: b.slug })
        .expect(201);
      const { rows } = await t.db.query<{ store_id: string }>('SELECT store_id FROM categories WHERE id = $1', [
        (created.body as CategorySummary).id,
      ]);
      expect(rows[0].store_id).toBe(a.storeId);
    },
  },
  'PATCH /api/admin/categories/:id': s12(WEEK_3),
  'DELETE /api/admin/categories/:id': s12(WEEK_3),
  'PUT /api/admin/categories/order': s12(WEEK_3),
  'GET /api/admin/products': {
    kind: 'list',
    async run({ a, b }) {
      for (const query of ['', `?q=${encodeURIComponent(b.productName)}`, `?categoryId=${b.categoryId}`]) {
        const body = (await a.owner.agent.get(`/api/admin/products${query}`).expect(200)).body as Page<ProductRow>;
        expectNothingOf(b, body);
      }
      const own = (await a.owner.agent.get('/api/admin/products').expect(200)).body as Page<ProductRow>;
      expect(own.items.map((product) => product.id)).toContain(a.productId);
    },
  },
  'POST /api/admin/products': s12(WEEK_3),
  'GET /api/admin/products/:id': s12(WEEK_3),
  'PATCH /api/admin/products/:id': s12(WEEK_3),
  'DELETE /api/admin/products/:id': s12(WEEK_3),
  'POST /api/admin/products/:id/variants': s12(WEEK_3),
  'GET /api/admin/variants': {
    kind: 'list',
    async run({ a, b }) {
      for (const query of ['', `?q=${encodeURIComponent(b.sku)}`, `?q=${encodeURIComponent(b.productName)}&forSale=true`]) {
        const body = (await a.owner.agent.get(`/api/admin/variants${query}`).expect(200)).body as VariantPick[];
        expectNothingOf(b, body);
      }
      const own = (await a.owner.agent.get(`/api/admin/variants?q=${encodeURIComponent(a.sku)}`).expect(200))
        .body as VariantPick[];
      expect(JSON.stringify(own)).toContain(a.variantId);
    },
  },
  'PATCH /api/admin/variants/:id': s12(WEEK_3),
  'DELETE /api/admin/variants/:id': s12(WEEK_3),
  'GET /api/admin/variants/:id/stock': s12(WEEK_3),
  'POST /api/admin/variants/:id/opening': s12(WEEK_3),
  'POST /api/admin/variants/:id/adjustments': s12(WEEK_3),
  'POST /api/admin/stock/receipts': s12(WEEK_3),
  'POST /api/admin/products/:id/images': s12(WEEK_3),
  'PATCH /api/admin/images/:id': s12(WEEK_3),
  'DELETE /api/admin/images/:id': s12(WEEK_3),
  'PUT /api/admin/products/:id/images/order': s12(WEEK_3),

  // Storefront (weeks 4, 5, 10)
  'GET /api/public/stores/:slug': {
    seeAlso: { file: 'test/public-stores.e2e-spec.ts', test: "a signed-in member of A gets nothing extra from B's slug" },
  },
  'GET /api/public/stores/:slug/categories': s12(STOREFRONT),
  'GET /api/public/stores/:slug/products': s12(STOREFRONT),
  'GET /api/public/stores/:slug/products/:productId': s12(STOREFRONT),
  'POST /api/public/stores/:slug/cart': s12(CHECKOUT),
  'POST /api/public/stores/:slug/orders': s12(CHECKOUT),
  'POST /api/public/stores/:slug/tracking': {
    seeAlso: {
      file: 'test/tracking.e2e-spec.ts',
      test: 'answers byte-identical 404s for an unknown number, another store’s number, a wrong phone, and a malformed phone',
    },
  },

  // Orders (weeks 6, 7, 10)
  'GET /api/admin/orders': s12(ORDER_LIST),
  'GET /api/admin/orders/:id': s12(ORDER_DETAIL),
  'POST /api/admin/orders/quote': s12(ORDER_CREATE),
  'POST /api/admin/orders': s12(ORDER_CREATE),
  'PATCH /api/admin/orders/:id': s12(ORDER_EDIT),
  'POST /api/admin/orders/:id/contact-attempts': s12(WEEK_7),
  'POST /api/admin/orders/:id/reservation': s12(WEEK_7),
  'PUT /api/admin/orders/:id/deposit': s12(WEEK_7),
  'POST /api/admin/orders/:id/deposit/withdraw': s12(WEEK_7),
  'POST /api/admin/orders/:id/deposit/receive': s12(WEEK_7),
  'POST /api/admin/orders/:id/cancel': s12(WEEK_7),
  'POST /api/admin/orders/:id/lines/:lineId/cancel': s12(WEEK_10),
  'GET /api/admin/customers/lookup': s12(CUSTOMERS),

  // Fulfillment (weeks 8, 9)
  'GET /api/admin/fulfillment/ready': s12(WEEK_8),
  'GET /api/admin/fulfillment/orders/:id': s12(WEEK_8),
  'POST /api/admin/fulfillment/orders/:id/start': s12(WEEK_8),
  'POST /api/admin/fulfillment/orders/:id/takeover': s12(WEEK_8),
  'POST /api/admin/fulfillment/orders/:id/lines/:lineId/pick': s12(WEEK_8),
  'GET /api/admin/fulfillment/in-progress': s12(WEEK_9),
  'POST /api/admin/fulfillment/orders/:id/lines/:lineId/review': s12(WEEK_9),
  'POST /api/admin/fulfillment/orders/:id/lines/:lineId/pack': s12(WEEK_9),
  'POST /api/admin/fulfillment/orders/:id/lines/:lineId/return': s12(WEEK_9),
  'POST /api/admin/fulfillment/orders/:id/lines/:lineId/adjust': s12(WEEK_9),
  'POST /api/admin/fulfillment/orders/:id/lines/:lineId/partial-shipment': s12(WEEK_9),
  'POST /api/admin/fulfillment/orders/:id/lines/:lineId/cancel': s12(WEEK_9),

  // Shipments (week 10)
  'GET /api/admin/shipments/orders/:orderId': s12(WEEK_10),
  'POST /api/admin/shipments/orders/:orderId': s12(WEEK_10),
  'POST /api/admin/shipments/:shipmentId/status': s12(WEEK_10),
  'GET /api/admin/shipments/couriers': s12(WEEK_10),

  // Dashboard and settings (weeks 11, 12)
  'GET /api/admin/dashboard': s12(DASHBOARD),
  'GET /api/admin/stock/low': s12(DASHBOARD),
  'GET /api/admin/settings': s12(SETTINGS),
  'PATCH /api/admin/settings': s12(SETTINGS),
  'PUT /api/admin/settings/logo': {
    kind: 'singleton',
    async run({ t, a, b }) {
      const before = await logoOf(t, b.storeId);
      await a.owner.agent
        .put(`/api/admin/settings/logo?storeId=${b.storeId}&slug=${b.slug}`)
        .field('storeId', b.storeId)
        .attach('file', PNG, 'logo.png')
        .expect(200);
      const mine = await logoOf(t, a.storeId);
      expect(mine.key).toMatch(new RegExp(`^stores/${a.storeId}/logo/`));
      expect(t.photos.keys()).toContain(mine.key);
      expect(await logoOf(t, b.storeId)).toEqual(before);
      expect(t.photos.keys()).toContain(before.key);
    },
  },
  'DELETE /api/admin/settings/logo': {
    kind: 'singleton',
    async run({ t, a, b }) {
      const before = await logoOf(t, b.storeId);
      await a.owner.agent.delete(`/api/admin/settings/logo?storeId=${b.storeId}`).send({ storeId: b.storeId }).expect(204);
      expect(await logoOf(t, a.storeId)).toEqual({ url: null, key: null });
      expect(await logoOf(t, b.storeId)).toEqual(before);
      expect(t.photos.keys()).toContain(before.key);
    },
  },
};

async function logoOf(t: TestApp, storeId: string): Promise<{ url: string | null; key: string | null }> {
  const { rows } = await t.db.query<{ url: string | null; key: string | null }>(
    'SELECT logo_url AS url, logo_storage_key AS key FROM stores WHERE id = $1',
    [storeId],
  );
  return rows[0];
}

/**
 * Routes that carry no store data, each with why. A store is created, a
 * person signs in, or a public file is served, before any store is known.
 */
export const STORELESS_ROUTES: Record<string, string> = {
  'GET /api/health': 'Liveness of the API and its services; no store data.',
  'GET /api/files/*key':
    'Serves photo and logo files by their unguessable key on the local disk. Those files are public by design: the storefront shows them to anyone (specs/003 R1).',
  'POST /api/auth/register': 'Creates a person, before any store.',
  'POST /api/auth/sign-in': 'Signs a person in; the store comes later, from their membership.',
  'POST /api/auth/sign-out': 'Ends the caller’s own session.',
  'GET /api/auth/me': 'The caller’s own account and membership, read through withUser.',
  'POST /api/auth/email/resend': 'Resends the caller’s own confirmation email.',
  'POST /api/auth/email/verify': 'Confirms an email by a single-use token.',
  'POST /api/auth/password/forgot': 'Mails a reset link; answers the same for any address.',
  'POST /api/auth/password/reset': 'Sets a password by a single-use token.',
  'POST /api/auth/invitations/accept':
    'Accepts an invitation by its token; find_invitation returns ids only, then withTenant of that store.',
  'POST /api/admin/stores': 'Creates the caller’s own store; refused when they already belong to one (scenario 14).',
};

/** Routes allowed without ActiveMemberGuard's membership check under /api/admin. */
export const ADMIN_WITHOUT_STORE = new Set(['POST /api/admin/stores']);

export const isSeeAlso = (value: IsolationCase): value is SeeAlso => 'seeAlso' in value;

/** For the disabled-member sweep: a path with random UUIDs in place of its parameters. */
export function withRandomParams(path: string): string {
  return path.replace(/:[A-Za-z]+/g, () => randomUUID()).replace('*key', 'stores/x/logo/x.png');
}

