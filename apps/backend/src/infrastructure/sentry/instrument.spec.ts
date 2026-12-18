import type { ErrorEvent } from '@sentry/nestjs';

/**
 * What leaves for Sentry when a checkout fails (specs/005-storefront-checkout
 * research.md R12, FR-032): the event passes through the `beforeSend` this
 * file installs, and no name, phone, address, or note survives it. The same
 * holds for the admin order create and edit (specs/006-admin-orders T067).
 */

const init = jest.fn();
jest.mock('@sentry/nestjs', () => ({ init: (options: unknown) => init(options) }));

type BeforeSend = (event: ErrorEvent) => ErrorEvent | null;

function beforeSend(): BeforeSend {
  jest.isolateModules(() => {
    require('./instrument');
  });
  const options = init.mock.calls.at(-1)?.[0] as { beforeSend: BeforeSend };
  return options.beforeSend;
}

describe('Sentry instrument', () => {
  it('scrubs a checkout body and its headers before sending', () => {
    const event = {
      type: undefined,
      message: 'checkout failed',
      request: {
        url: '/api/public/stores/runx/orders',
        method: 'POST',
        headers: { cookie: 'sid=1', authorization: 'Bearer x', 'content-type': 'application/json' },
        cookies: { sid: '1' },
        data: {
          checkoutKey: '7c1e4d2a-0000-4000-8000-000000000000',
          lines: [{ variantId: '7c1e4d2a-0000-4000-8000-000000000001', quantity: 2, unitPrice: '250.00' }],
          shippingFee: '50.00',
          customer: {
            fullName: 'منى أحمد',
            phone: '+201012345678',
            governorate: 'Giza',
            area: 'الدقي',
            street: '12 شارع التحرير',
            landmark: 'بجوار المسجد',
          },
          notes: 'اتصل على 01112345678 بعد الخامسة',
        },
      },
    } as unknown as ErrorEvent;

    const sent = beforeSend()(event);
    const text = JSON.stringify(sent);

    for (const secret of ['منى أحمد', '1012345678', '01112345678', 'الدقي', 'التحرير', 'المسجد', 'الخامسة', 'sid=1', 'Bearer']) {
      expect(text).not.toContain(secret);
    }
    // What helps debugging stays.
    expect(text).toContain('/api/public/stores/runx/orders');
    expect(text).toContain('250.00');
  });

  it('scrubs an admin order create and an edit answer, customerPhone included', () => {
    const customer = {
      fullName: 'ريم سامي',
      phone: '01155556666',
      governorate: 'Alexandria',
      area: 'سموحة',
      street: '3 شارع فوزي معاذ',
      landmark: 'أمام النادي',
    };
    const create = {
      message: 'manual order failed',
      request: {
        url: '/api/admin/orders',
        method: 'POST',
        data: {
          creationKey: '7c1e4d2a-0000-4000-8000-000000000002',
          source: 'Instagram',
          customer,
          notes: 'تسليم بعد العصر',
          lines: [{ variantId: '7c1e4d2a-0000-4000-8000-000000000003', quantity: 1, unitPrice: '300.00', priceReason: 'خصم' }],
        },
      },
    } as unknown as ErrorEvent;
    const edit = {
      message: 'order edit failed',
      request: { url: '/api/admin/orders/7c1e4d2a-0000-4000-8000-000000000004', method: 'PATCH', data: { customer } },
      extra: {
        order: { orderNumber: 'RUNX-2612-0042', customerName: 'ريم سامي', customerPhone: '+201155556666', street: '3 شارع فوزي معاذ' },
      },
    } as unknown as ErrorEvent;

    for (const event of [create, edit]) {
      const text = JSON.stringify(beforeSend()(event));
      for (const secret of ['ريم', '1155556666', 'سموحة', 'فوزي', 'النادي', 'العصر']) {
        expect(text).not.toContain(secret);
      }
    }
    expect(JSON.stringify(beforeSend()(create))).toContain('/api/admin/orders');
    expect(JSON.stringify(beforeSend()(edit))).toContain('RUNX-2612-0042');
  });
});
