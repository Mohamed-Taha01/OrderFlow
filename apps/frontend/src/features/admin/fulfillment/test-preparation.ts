import type {
  OrderDetail,
  OrderLineView,
  PreparationActionResult,
  PreparationLineView,
  PreparationView,
} from '@orderflow/shared';
import { vi } from 'vitest';

/** Fixtures for the preparation screen tests: an order in fulfillment and its lines. */

export const ORDER_ID = '00000000-0000-4000-8000-000000000008';
export const ME = 'user-me';
export const OTHER = 'user-other';
const AT = '2026-12-19T09:00:00.000Z';

export const line = (extra: Partial<OrderLineView> = {}): OrderLineView => ({
  id: 'l1',
  variantId: 'v1',
  imageUrl: null,
  productName: 'قميص كتان',
  sku: 'SHIRT-M-BLK',
  size: 'M',
  color: 'أسود',
  quantity: 3,
  catalogUnitPrice: '350.00',
  unitPrice: '350.00',
  priceReason: null,
  lineTotal: '1050.00',
  lineStatus: 'Open',
  forSale: true,
  available: null,
  reviewed: false,
  packed: false,
  cancellable: false,
  ...extra,
});

export const order = (extra: Partial<OrderDetail> = {}): OrderDetail => ({
  id: ORDER_ID,
  orderNumber: 'RUNX-2612-0008',
  source: 'WhatsApp',
  orderStatus: 'InFulfillment',
  badge: 'in_fulfillment',
  missingFields: [],
  createdAt: AT,
  updatedAt: AT,
  createdBy: null,
  customer: {
    fullName: 'منى أحمد',
    phone: '+201012345678',
    governorate: 'Cairo',
    area: 'مدينة نصر',
    street: '12 شارع مكرم عبيد',
    landmark: null,
  },
  notes: null,
  lines: [line()],
  subtotal: '1050.00',
  shippingFee: '50.00',
  total: '1100.00',
  balanceDue: '1100.00',
  deposit: {
    status: 'NotRequested',
    amount: null,
    channel: null,
    reference: null,
    receivedBy: null,
    receivedAt: null,
    disposition: null,
  },
  contact: { confirmed: true, latest: null },
  collection: { status: 'Pending' },
  shipments: [],
  hasShipment: false,
  hasDeliveredShipment: false,
  preparation: { by: { id: ME, email: 'me@example.com' }, since: AT },
  timeline: [],
  editable: false,
  ...extra,
});

export const lineState = (extra: Partial<PreparationLineView> = {}): PreparationLineView => ({
  orderItemId: 'l1',
  latestPick: null,
  picked: false,
  case: null,
  review: null,
  packing: null,
  stock: null,
  ...extra,
});

export const view = (orderExtra: Partial<OrderDetail> = {}, lines = [lineState()]): PreparationView => ({
  order: order(orderExtra),
  lines,
  reviewerMustDiffer: false,
});

export const result = (outcome: PreparationActionResult['outcome'], preparation: PreparationView) => ({
  outcome,
  preparation,
});

/** Answers each `fetch` in turn with the next `[status, body]`; the last one repeats. */
export function answerInTurn(...answers: [number, unknown][]) {
  let call = 0;
  const fetch = vi.fn().mockImplementation(() => {
    const [status, body] = answers[Math.min(call++, answers.length - 1)];
    return Promise.resolve(
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
    );
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/** The method, path, and JSON body of the `index`th request. */
export function sent(fetch: ReturnType<typeof vi.fn>, index: number) {
  const [url, init] = fetch.mock.calls[index] as [string, RequestInit];
  return {
    method: init.method,
    url,
    body: init.body ? (JSON.parse(init.body as string) as unknown) : undefined,
  };
}
