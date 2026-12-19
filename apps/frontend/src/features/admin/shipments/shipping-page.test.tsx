import type { PermissionKey, ShippingLineView, ShippingView } from '@orderflow/shared';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { testShipment } from '@/test/shipment';
import { ShippingPage } from './shipping-page';

afterEach(() => vi.unstubAllGlobals());

const ORDER = '00000000-0000-4000-8000-000000000010';
const L1 = '00000000-0000-4000-8000-0000000000a1';
const L2 = '00000000-0000-4000-8000-0000000000a2';

const line = (extra: Partial<ShippingLineView> = {}): ShippingLineView => ({
  orderItemId: L1,
  productName: 'قميص كتان',
  sku: 'SHIRT-M-BLK',
  size: 'M',
  color: 'أسود',
  quantity: 2,
  lineStatus: 'Open',
  reviewed: true,
  packed: true,
  shippable: true,
  partialAgreementNote: null,
  ...extra,
});

const view = (extra: Partial<ShippingView> = {}): ShippingView => ({
  orderId: ORDER,
  orderNumber: 'RUNX-2612-0010',
  orderStatus: 'InFulfillment',
  badge: 'in_fulfillment',
  updatedAt: '2026-12-20T09:00:00.000Z',
  lines: [line()],
  shipments: [],
  ...extra,
});

type Answer = [number, unknown];

/** Answers by method and path; a POST answers from `posts` in turn. Returns the mock. */
function serve({ shipping, couriers = ['بوسطة', 'J&T'], posts = [] }: { shipping: ShippingView; couriers?: string[]; posts?: Answer[] }) {
  let post = 0;
  const fetch = vi.fn().mockImplementation((url: string, init: RequestInit = {}) => {
    const [status, body]: Answer =
      init.method === 'POST'
        ? posts[Math.min(post++, posts.length - 1)]
        : url.endsWith('/couriers')
          ? [200, { items: couriers }]
          : [200, shipping];
    return Promise.resolve(
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
    );
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const posted = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
    .map(([url, init]) => ({ url: url as string, body: JSON.parse((init as RequestInit).body as string) as unknown }));

const ALL: PermissionKey[] = ['shipping.handover', 'shipping.update'];

function open(permissions: PermissionKey[] = ALL, locale: 'ar' | 'en' = 'ar') {
  return renderPage(<ShippingPage permissions={permissions} />, {
    path: `/shipments/orders/${ORDER}`,
    route: '/shipments/orders/:id',
    locale,
  });
}

describe('ShippingPage', () => {
  it('ticks every ready line, offers the store’s couriers, and hands over without a note when nothing stays', async () => {
    const after = view({
      orderStatus: 'OutForDelivery',
      badge: 'out_for_delivery',
      lines: [line({ lineStatus: 'Shipped', shippable: false })],
      shipments: [testShipment()],
    });
    const fetch = serve({ shipping: view(), posts: [[200, { outcome: 'handed_over', shipmentId: 's1', shipping: after }]] });
    open();

    const form = await screen.findByRole('form', { name: 'تسليم لشركة الشحن' });
    expect(within(form).getByRole('checkbox')).toBeChecked();
    expect(within(form).queryByLabelText('موافقة العميل على الشحن الجزئي')).not.toBeInTheDocument();
    const courier = within(form).getByLabelText('شركة الشحن');
    const list = document.getElementById(courier.getAttribute('list') ?? '');
    await waitFor(() => expect(list?.querySelectorAll('option')).toHaveLength(2));

    await userEvent.type(courier, 'بوسطة');
    await userEvent.type(within(form).getByLabelText('رقم التتبع (اختياري)'), 'BST-1');
    await userEvent.click(within(form).getByRole('button', { name: 'تسليم لشركة الشحن' }));

    expect(await screen.findByText('سُلّمت الشحنة لشركة الشحن وخُصمت الكمية من المخزون.')).toBeInTheDocument();
    expect(posted(fetch)[0]).toEqual({
      url: `/api/admin/shipments/orders/${ORDER}`,
      body: {
        courier: 'بوسطة',
        trackingNumber: 'BST-1',
        lines: [{ orderItemId: L1, quantity: 2 }],
        customerAgreementNote: null,
        expectedUpdatedAt: '2026-12-20T09:00:00.000Z',
      },
    });
    expect(screen.getByRole('article', { name: 'بوسطة' })).toBeInTheDocument();
  });

  it('asks for the agreement only when a line stays behind, pre-filled from a partial-shipment case', async () => {
    serve({
      shipping: view({
        lines: [
          line(),
          line({ orderItemId: L2, productName: 'بنطلون', lineStatus: 'Held', shippable: false, partialAgreementNote: 'العميل وافق تليفونيًا' }),
        ],
      }),
    });
    open();
    const form = await screen.findByRole('form', { name: 'تسليم لشركة الشحن' });
    expect(within(form).getByLabelText('موافقة العميل على الشحن الجزئي')).toHaveValue('العميل وافق تليفونيًا');
    expect(screen.getByRole('list', { name: 'يبقى في التجهيز' })).toHaveTextContent('بنطلون');
  });

  it('shows the note once a ready line is unticked, and the server’s agreement_required on the field', async () => {
    serve({
      shipping: view({ lines: [line(), line({ orderItemId: L2, productName: 'بنطلون' })] }),
      posts: [[400, { code: 'invalid_input', message: 'x', fields: { customerAgreementNote: 'required' } }]],
    });
    open();
    const form = await screen.findByRole('form', { name: 'تسليم لشركة الشحن' });
    expect(within(form).queryByLabelText('موافقة العميل على الشحن الجزئي')).not.toBeInTheDocument();
    await userEvent.click(within(form).getByRole('checkbox', { name: /بنطلون/ }));
    const note = within(form).getByLabelText('موافقة العميل على الشحن الجزئي');
    await userEvent.type(note, 'x');
    await userEvent.type(within(form).getByLabelText('شركة الشحن'), 'J&T');
    await userEvent.click(within(form).getByRole('button', { name: 'تسليم لشركة الشحن' }));
    expect(await within(form).findByText('بنود ستبقى بعد هذه الشحنة: سجّل موافقة العميل')).toBeInTheDocument();
  });

  it('hides the handover without shipping.handover, and offers Delivered and Failed by shipmentStatusActions', async () => {
    serve({
      shipping: view({
        orderStatus: 'OutForDelivery',
        lines: [line({ lineStatus: 'Shipped', shippable: false }), line({ orderItemId: L2, lineStatus: 'Shipped', shippable: false })],
        shipments: [
          testShipment(),
          testShipment({ id: 's2', courier: 'J&T', status: 'Failed' }),
          testShipment({ id: 's3', courier: 'Aramex', status: 'Delivered' }),
        ],
      }),
    });
    open(['shipping.update']);
    const out = await screen.findByRole('article', { name: 'بوسطة' });
    expect(screen.queryByRole('form', { name: 'تسليم لشركة الشحن' })).not.toBeInTheDocument();
    expect(within(out).getByRole('button', { name: 'تم التسليم للعميل' })).toBeInTheDocument();
    expect(within(out).getByRole('button', { name: 'فشل التوصيل' })).toBeInTheDocument();
    const failed = screen.getByRole('article', { name: 'J&T' });
    expect(within(failed).getByRole('button', { name: 'تم التسليم للعميل' })).toBeInTheDocument();
    expect(within(failed).queryByRole('button', { name: 'فشل التوصيل' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('article', { name: 'Aramex' })).queryByRole('button')).not.toBeInTheDocument();
  });

  it('records a status after a confirmation step, and shows no status button without shipping.update', async () => {
    const shipping = view({ orderStatus: 'OutForDelivery', lines: [line({ lineStatus: 'Shipped', shippable: false })], shipments: [testShipment()] });
    const fetch = serve({
      shipping,
      posts: [[200, { outcome: 'delivered', shipmentId: 's1', shipping: { ...shipping, orderStatus: 'Delivered', shipments: [testShipment({ status: 'Delivered' })] } }]],
    });
    open();
    const record = await screen.findByRole('article', { name: 'بوسطة' });
    await userEvent.click(within(record).getByRole('button', { name: 'تم التسليم للعميل' }));
    expect(within(record).getByText('تأكيد التسليم؟ لا يمكن تغييره بعد ذلك.')).toBeInTheDocument();
    expect(posted(fetch)).toHaveLength(0);
    await userEvent.click(within(record).getByRole('button', { name: 'تأكيد' }));
    expect(await screen.findByText('سُجّل التسليم.')).toBeInTheDocument();
    expect(posted(fetch)[0]).toEqual({ url: '/api/admin/shipments/s1/status', body: { status: 'Delivered' } });

    cleanup();
    vi.unstubAllGlobals();
    serve({ shipping });
    open(['shipping.handover']);
    const again = await screen.findByRole('article', { name: 'بوسطة' });
    expect(within(again).queryByRole('button')).not.toBeInTheDocument();
  });

  it('reads in English, left to right', async () => {
    serve({ shipping: view() });
    open(ALL, 'en');
    expect(await screen.findByRole('form', { name: 'Hand to the courier' })).toBeInTheDocument();
    expect(screen.getByText('Ship order RUNX-2612-0010')).toBeInTheDocument();
  });
});
