import type {
  OrderActionResult,
  OrderDetail,
  OrderLineView,
} from '@orderflow/shared';
import { vi } from 'vitest';

/** Fixtures for the order screen tests: a waiting order and its parts. */

export const ORDER_ID = '00000000-0000-4000-8000-000000000001';
export const UPDATED_AT = '2026-12-18T10:05:00.000Z';

export const testLine = (
  extra: Partial<OrderLineView> = {},
): OrderLineView => ({
  id: 'l1',
  variantId: 'v1',
  imageUrl: null,
  productName: 'قميص كتان',
  sku: 'SHIRT-M-BLK',
  size: 'M',
  color: 'أسود',
  quantity: 2,
  catalogUnitPrice: '350.00',
  unitPrice: '350.00',
  priceReason: null,
  lineTotal: '700.00',
  lineStatus: 'Open',
  forSale: true,
  available: 5,
  reviewed: false,
  packed: false,
  cancellable: false,
  ...extra,
});

export const testOrder = (extra: Partial<OrderDetail> = {}): OrderDetail => ({
  id: ORDER_ID,
  orderNumber: 'RUNX-2612-0042',
  source: 'WhatsApp',
  orderStatus: 'AwaitingConfirmation',
  badge: 'awaiting_confirmation',
  missingFields: [],
  createdAt: '2026-12-18T10:00:00.000Z',
  updatedAt: UPDATED_AT,
  createdBy: { email: 'mona@example.com' },
  customer: {
    fullName: 'منى أحمد',
    phone: '+201012345678',
    governorate: 'Cairo',
    area: 'مدينة نصر',
    street: '12 شارع مكرم عبيد',
    landmark: null,
  },
  notes: null,
  preparation: null,
  lines: [testLine()],
  subtotal: '700.00',
  shippingFee: '50.00',
  total: '750.00',
  balanceDue: '750.00',
  deposit: {
    status: 'NotRequested',
    amount: null,
    channel: null,
    reference: null,
    receivedBy: null,
    receivedAt: null,
    disposition: null,
  },
  contact: { confirmed: false, latest: null },
  collection: { status: 'Pending' },
  shipments: [],
  hasShipment: false,
  hasDeliveredShipment: false,
  timeline: [],
  editable: true,
  ...extra,
});

export const actionResult = (
  outcome: OrderActionResult['outcome'],
  order: OrderDetail,
  lines: OrderActionResult['lines'] = [],
): OrderActionResult => ({ outcome, lines, order });

/**
 * Answers each `fetch` in turn with the next `[status, body]`; the last one
 * repeats. Returns the mock, to read what was sent.
 */
export function answerInTurn(...answers: [number, unknown][]) {
  let call = 0;
  const fetch = vi.fn().mockImplementation(() => {
    const [status, body] = answers[Math.min(call++, answers.length - 1)];
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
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
