import type {
  ManualOrderQuote,
  OrderDetail,
  VariantPick,
} from '@orderflow/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '@/lib/format';
import { renderPage } from '@/test/render';
import { EditOrderPage, NewOrderPage } from './order-form-page';

afterEach(() => vi.unstubAllGlobals());

const SHIRT = '00000000-0000-4000-8000-0000000000a1';
const ORDER_ID = '00000000-0000-4000-8000-000000000001';
const LINE_ID = '00000000-0000-4000-8000-0000000000b1';

const pick: VariantPick = {
  id: SHIRT,
  sku: 'SHIRT-M',
  productName: 'قميص كتان',
  size: 'M',
  color: null,
  physical: 8,
  status: 'Published',
  unitPrice: '450.00',
  available: 6,
};

const quote = (lines: ManualOrderQuote['lines']): ManualOrderQuote => {
  const subtotal = lines.reduce(
    (sum, line) => sum + Number(line.lineTotal ?? 0),
    0,
  );
  return {
    lines,
    subtotal: subtotal.toFixed(2),
    shippingFee: '50.00',
    total: (subtotal + 50).toFixed(2),
  };
};

const saved = { id: ORDER_ID, orderNumber: 'RUNX-2612-0050' } as OrderDetail;

type Handler = (
  url: string,
  init: RequestInit | undefined,
) => { status: number; body: unknown } | undefined;

/** Answers each request by its address, so the picker, the quote, and the save can differ. */
function routeFetch(handler: Handler) {
  const fetch = vi
    .fn()
    .mockImplementation((input: RequestInfo, init?: RequestInit) => {
      const answer = handler(String(input), init) ?? {
        status: 404,
        body: { code: 'not_found' },
      };
      return Promise.resolve(
        new Response(JSON.stringify(answer.body), {
          status: answer.status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const sent = (fetch: ReturnType<typeof routeFetch>, path: string) =>
  fetch.mock.calls
    .filter(
      ([url, init]) =>
        String(url) === path &&
        (init as RequestInit | undefined)?.method === 'POST',
    )
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)));

function shopFetch(
  save: () => { status: number; body: unknown } = () => ({
    status: 201,
    body: saved,
  }),
) {
  return routeFetch((url, init) => {
    if (url.startsWith('/api/admin/variants'))
      return { status: 200, body: [pick] };
    if (url === '/api/admin/orders/quote') {
      const body = JSON.parse(String(init?.body)) as {
        lines: {
          variantId: string;
          quantity: number;
          unitPrice: string | null;
        }[];
      };
      return {
        status: 200,
        body: quote(
          body.lines.map((line) => {
            const unit = line.unitPrice ?? '450.00';
            return {
              variantId: line.variantId,
              quantity: line.quantity,
              catalogUnitPrice: '450.00',
              unitPrice: unit,
              lineTotal: (Number(unit) * line.quantity).toFixed(2),
              available: 6,
              problem: null,
            };
          }),
        ),
      };
    }
    if (url === '/api/admin/orders') return save();
    return undefined;
  });
}

async function addShirt(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    screen.getByRole('searchbox', { name: 'إضافة منتج' }),
    'قميص',
  );
  const option = await screen.findByRole('button', { name: /قميص كتان/ });
  expect(option.textContent).toContain(formatMoney('450.00', 'ar'));
  expect(option).toHaveTextContent('متاح ٦');
  await user.click(option);
}

async function fillCustomer(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(screen.getByLabelText('المصدر'), 'WhatsApp');
  await user.type(screen.getByLabelText('رقم الموبايل'), '01012345678');
  await user.type(screen.getByLabelText('الاسم بالكامل'), 'منى أحمد');
  await user.selectOptions(screen.getByLabelText('المحافظة'), 'Cairo');
  await user.type(screen.getByLabelText('المنطقة'), 'مدينة نصر');
  await user.type(screen.getByLabelText('الشارع'), '12 شارع مكرم عبيد');
}

describe('NewOrderPage', () => {
  it('offers every manual source and never the storefront', () => {
    shopFetch();
    renderPage(<NewOrderPage />, { path: '/orders/new' });
    const options = within(screen.getByLabelText('المصدر'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual([
      'اختر المصدر',
      'واتساب',
      'إنستجرام',
      'فيسبوك',
      'مكالمة هاتفية',
      'أخرى',
    ]);
  });

  it('picks a line with its price and availability, and shows the totals from the store', async () => {
    shopFetch();
    const user = userEvent.setup();
    renderPage(<NewOrderPage />, { path: '/orders/new' });
    await addShirt(user);
    const totals = await screen.findByRole('region', {
      name: 'الحساب كما يحسبه المتجر',
    });
    await waitFor(() =>
      expect(totals.textContent).toContain(formatMoney('500.00', 'ar')),
    );
  });

  it('lists what is missing and offers to save a draft, then a complete order', async () => {
    shopFetch();
    const user = userEvent.setup();
    renderPage(<NewOrderPage />, { path: '/orders/new' });
    const missing = screen.getByRole('region', { name: /سيُحفظ كمسودة/ });
    expect(within(missing).getByText('الاسم')).toBeInTheDocument();
    expect(within(missing).getByText('بند واحد على الأقل')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'حفظ كمسودة' }),
    ).toBeInTheDocument();
    await fillCustomer(user);
    await addShirt(user);
    expect(
      screen.queryByRole('region', { name: /سيُحفظ كمسودة/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'حفظ الطلب' }),
    ).toBeInTheDocument();
  });

  it('asks for the reason of a manual price on its line, and sends nothing', async () => {
    const fetch = shopFetch();
    const user = userEvent.setup();
    renderPage(<NewOrderPage />, { path: '/orders/new' });
    await fillCustomer(user);
    await addShirt(user);
    await user.click(screen.getByRole('checkbox', { name: 'سعر مختلف' }));
    await user.type(screen.getByLabelText('سعر القطعة'), '300');
    await user.click(screen.getByRole('button', { name: 'حفظ الطلب' }));
    expect(
      await screen.findByText('اكتب سبب السعر المختلف'),
    ).toBeInTheDocument();
    expect(sent(fetch, '/api/admin/orders')).toEqual([]);
  });

  it('sends the order with one creation key and opens its detail', async () => {
    const fetch = shopFetch();
    const user = userEvent.setup();
    renderPage(<NewOrderPage />, { path: '/orders/new' });
    await fillCustomer(user);
    await addShirt(user);
    await user.click(screen.getByRole('checkbox', { name: 'سعر مختلف' }));
    await user.type(screen.getByLabelText('سعر القطعة'), '300');
    await user.type(screen.getByLabelText('سبب السعر'), 'عميلة دائمة');
    await user.click(screen.getByRole('button', { name: 'حفظ الطلب' }));
    expect(await screen.findByText('navigated')).toBeInTheDocument();
    const [body] = sent(fetch, '/api/admin/orders');
    expect(body).toMatchObject({
      source: 'WhatsApp',
      customer: {
        fullName: 'منى أحمد',
        phone: '+201012345678',
        governorate: 'Cairo',
      },
      lines: [
        {
          variantId: SHIRT,
          quantity: 1,
          unitPrice: '300.00',
          priceReason: 'عميلة دائمة',
        },
      ],
    });
    expect(body.creationKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.lines[0]).not.toHaveProperty('id');
  });

  it('shows a refusal from the store on the line it names', async () => {
    shopFetch(() => ({
      status: 404,
      body: {
        code: 'variant_not_found',
        fields: { 'lines.0.variantId': 'variant_not_found' },
      },
    }));
    const user = userEvent.setup();
    renderPage(<NewOrderPage />, { path: '/orders/new' });
    await fillCustomer(user);
    await addShirt(user);
    await user.click(screen.getByRole('button', { name: 'حفظ الطلب' }));
    expect(
      await screen.findAllByText('هذا المنتج لم يعد معروضًا للبيع'),
    ).not.toHaveLength(0);
    expect(screen.queryByText('navigated')).not.toBeInTheDocument();
  });
});

describe('NewOrderPage drafts (US4)', () => {
  it('updates the missing list as fields are filled, and saves a draft with items missing', async () => {
    const fetch = shopFetch(() => ({
      status: 201,
      body: { ...saved, orderStatus: 'Draft' },
    }));
    const user = userEvent.setup();
    renderPage(<NewOrderPage />, { path: '/orders/new' });
    const missing = () =>
      within(screen.getByRole('region', { name: /سيُحفظ كمسودة/ }));
    expect(missing().getByText('رقم الموبايل')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('المصدر'), 'Instagram');
    await user.type(screen.getByLabelText('رقم الموبايل'), '01012345678');
    expect(missing().queryByText('رقم الموبايل')).not.toBeInTheDocument();
    expect(missing().getByText('الشارع')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'حفظ كمسودة' }));
    expect(await screen.findByText('navigated')).toBeInTheDocument();
    expect(sent(fetch, '/api/admin/orders')[0]).toMatchObject({
      source: 'Instagram',
      customer: { phone: '+201012345678', fullName: null, street: null },
      lines: [],
    });
  });
});

const stored = (extra: Partial<OrderDetail> = {}): OrderDetail => ({
  id: ORDER_ID,
  orderNumber: 'RUNX-2612-0042',
  source: 'WhatsApp',
  orderStatus: 'AwaitingConfirmation',
  badge: 'awaiting_confirmation',
  missingFields: [],
  createdAt: '2026-12-18T10:00:00.000Z',
  updatedAt: '2026-12-18T10:05:00.000Z',
  createdBy: { email: 'mona@example.com' },
  customer: {
    fullName: 'منى أحمد',
    phone: '+201012345678',
    governorate: 'Cairo',
    area: 'مدينة نصر',
    street: '12 شارع',
    landmark: null,
  },
  notes: null,
  preparation: null,
  lines: [
    {
      id: LINE_ID,
      variantId: SHIRT,
      imageUrl: null,
      productName: 'قميص كتان',
      sku: 'SHIRT-M',
      size: 'M',
      color: null,
      quantity: 3,
      catalogUnitPrice: '450.00',
      unitPrice: '450.00',
      priceReason: null,
      lineTotal: '1350.00',
      lineStatus: 'Open',
      forSale: true,
      available: null,
      reviewed: false,
      packed: false,
      cancellable: false,
    },
  ],
  subtotal: '1350.00',
  shippingFee: '50.00',
  total: '1400.00',
  balanceDue: '1400.00',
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
  hasShipment: false,
  hasDeliveredShipment: false,
  collection: { status: 'Pending' },
  shipments: [],
  timeline: [],
  editable: true,
  ...extra,
});

function editFetch(
  patch: (body: Record<string, unknown>) => { status: number; body: unknown },
) {
  return routeFetch((url, init) => {
    if (url === `/api/admin/orders/${ORDER_ID}` && init?.method === 'PATCH')
      return patch(JSON.parse(String(init.body)));
    if (url === `/api/admin/orders/${ORDER_ID}`)
      return { status: 200, body: stored() };
    if (url === '/api/admin/orders/quote')
      return { status: 200, body: quote([]) };
    return undefined;
  });
}

const patched = (fetch: ReturnType<typeof routeFetch>) =>
  fetch.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)));

describe('EditOrderPage (US5)', () => {
  const open = () =>
    renderPage(<EditOrderPage />, {
      path: `/orders/${ORDER_ID}/edit`,
      route: '/orders/:id/edit',
    });

  it('loads the order and sends its lines with their ids and the time it was loaded', async () => {
    const fetch = editFetch(() => ({ status: 200, body: stored() }));
    const user = userEvent.setup();
    open();
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'تعديل الطلب RUNX-2612-0042',
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('رقم الموبايل')).toHaveValue('+201012345678');
    const quantity = screen.getByLabelText('الكمية');
    await user.clear(quantity);
    await user.type(quantity, '1');
    await user.clear(screen.getByLabelText('الشارع'));
    await user.type(screen.getByLabelText('الشارع'), '7 شارع جديد');
    await user.click(screen.getByRole('button', { name: 'حفظ الطلب' }));
    expect(await screen.findByText('navigated')).toBeInTheDocument();
    expect(patched(fetch)[0]).toMatchObject({
      expectedUpdatedAt: '2026-12-18T10:05:00.000Z',
      customer: { street: '7 شارع جديد' },
      lines: [{ id: LINE_ID, variantId: SHIRT, quantity: 1, unitPrice: null }],
    });
  });

  it('shows the current order when someone saved first', async () => {
    const current = stored({
      updatedAt: '2026-12-18T10:09:00.000Z',
      notes: 'من زميل',
      customer: { ...stored().customer, street: 'شارع الزميل' },
    });
    editFetch(() => ({
      status: 409,
      body: { code: 'order_stale', order: current },
    }));
    const user = userEvent.setup();
    open();
    await screen.findByRole('heading', { level: 1 });
    await user.type(screen.getByLabelText('ملاحظات (اختياري)'), 'ملاحظتي');
    await user.click(screen.getByRole('button', { name: 'حفظ الطلب' }));
    expect(await screen.findByText(/تغيّر الطلب منذ فتحته/)).toBeInTheDocument();
    expect(screen.getByLabelText('الشارع')).toHaveValue('شارع الزميل');
    expect(screen.getByLabelText('ملاحظات (اختياري)')).toHaveValue('من زميل');
  });

  it('explains why the last line of an order awaiting confirmation cannot go', async () => {
    editFetch(() => ({ status: 409, body: { code: 'last_line' } }));
    const user = userEvent.setup();
    open();
    await screen.findByRole('heading', { level: 1 });
    await user.click(screen.getByRole('button', { name: 'إزالة قميص كتان' }));
    await user.click(screen.getByRole('button', { name: 'حفظ الطلب' }));
    expect(
      await screen.findByText('لا يمكن حذف آخر بند في طلب بانتظار التأكيد'),
    ).toBeInTheDocument();
  });
});

describe('EditOrderPage', () => {
  it('shows loading while the order loads, then an error with retry', async () => {
    routeFetch(() => ({ status: 500, body: { code: 'unknown' } }));
    renderPage(<EditOrderPage />, {
      path: `/orders/${ORDER_ID}/edit`,
      route: '/orders/:id/edit',
    });
    expect(screen.getByRole('status')).toBeInTheDocument();
    // The query client retries once, a second later.
    expect(
      await screen.findByRole('alert', {}, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'إعادة المحاولة' }),
    ).toBeInTheDocument();
  });

  it('reads in English: labels, sources, governorates, and the missing list', () => {
    shopFetch();
    renderPage(<NewOrderPage />, { path: '/orders/new', locale: 'en' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'New order' }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Source')).getByRole('option', {
        name: 'Phone call',
      }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Governorate')).getByRole('option', {
        name: 'Cairo',
      }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Mobile number')).toHaveAttribute(
      'dir',
      'ltr',
    );
    expect(
      screen.getByRole('button', { name: 'Save as draft' }),
    ).toBeInTheDocument();
  });
});
