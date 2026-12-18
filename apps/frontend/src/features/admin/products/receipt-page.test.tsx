import type { VariantPick } from '@orderflow/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { ReceiptPage } from './receipt-page';

afterEach(() => vi.unstubAllGlobals());

const picks: VariantPick[] = [
  {
    id: '00000000-0000-4000-8000-000000000001',
    sku: 'TEE-BLA-M',
    productName: 'Tee',
    size: 'M',
    color: 'Black',
    physical: 4,
    status: 'Published',
    unitPrice: '250.00',
    available: 4,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    sku: 'TEE-WHI-S',
    productName: 'Tee',
    size: 'S',
    color: 'White',
    physical: 0,
    status: 'Published',
    unitPrice: '250.00',
    available: 0,
  },
];

/** Answers the picker's search with `picks`, and the receipt with `receipt`. */
function serve(receipt: { status: number; body: unknown }) {
  const fetch = vi.fn().mockImplementation((url: string) => {
    const [status, body] = url.startsWith('/api/admin/variants')
      ? [200, picks]
      : [receipt.status, receipt.body];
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

async function pick(user: ReturnType<typeof userEvent.setup>, sku: string) {
  await user.type(screen.getByRole('searchbox'), 'tee');
  await user.click(
    await screen.findByRole('button', { name: new RegExp(`^${sku}`) }),
  );
}

describe('ReceiptPage', () => {
  it('adds lines through the picker and sends them with the note', async () => {
    const fetch = serve({
      status: 201,
      body: { receiptId: 'r1', movements: 2 },
    });
    const user = userEvent.setup();
    renderPage(<ReceiptPage />, { path: '/stock/receipts/new' });

    await user.type(screen.getByLabelText('ملاحظة'), 'Supplier A #118');
    await pick(user, 'TEE-BLA-M');
    await pick(user, 'TEE-WHI-S');
    await user.type(screen.getByLabelText('الكمية TEE-BLA-M'), '5');
    await user.type(screen.getByLabelText('الكمية TEE-WHI-S'), '3');
    await user.click(screen.getByRole('button', { name: 'تسجيل الاستلام' }));

    expect(
      await screen.findByText('تم تسجيل الاستلام: 2 أصناف'),
    ).toBeInTheDocument();
    const post = fetch.mock.calls.find(
      ([url]) => url === '/api/admin/stock/receipts',
    ) as [string, RequestInit];
    expect(JSON.parse(post[1].body as string)).toEqual({
      note: 'Supplier A #118',
      lines: [
        { variantId: picks[0].id, quantity: 5 },
        { variantId: picks[1].id, quantity: 3 },
      ],
    });
  });

  it('refuses the same variant twice on screen', async () => {
    serve({ status: 201, body: {} });
    const user = userEvent.setup();
    renderPage(<ReceiptPage />, { path: '/stock/receipts/new' });

    await pick(user, 'TEE-BLA-M');
    await pick(user, 'TEE-BLA-M');

    expect(screen.getByText('هذا الصنف مضاف بالفعل')).toBeInTheDocument();
    expect(screen.getAllByLabelText(/^الكمية/)).toHaveLength(1);
  });

  it('asks for at least one line before sending', async () => {
    const fetch = serve({ status: 201, body: {} });
    const user = userEvent.setup();
    renderPage(<ReceiptPage />, { path: '/stock/receipts/new' });

    await user.click(screen.getByRole('button', { name: 'تسجيل الاستلام' }));

    expect(
      await screen.findByText('أضف صنفًا واحدًا على الأقل'),
    ).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(([url]) => url === '/api/admin/stock/receipts'),
    ).toBe(false);
  });

  it('shows a server refusal in the screen’s language', async () => {
    serve({
      status: 404,
      body: { code: 'not_found', message: 'No such variant.' },
    });
    const user = userEvent.setup();
    renderPage(<ReceiptPage />, { path: '/stock/receipts/new', locale: 'en' });

    await pick(user, 'TEE-BLA-M');
    await user.type(screen.getByLabelText('Quantity TEE-BLA-M'), '1');
    await user.click(screen.getByRole('button', { name: 'Record receipt' }));

    expect(await screen.findByText('Not found')).toBeInTheDocument();
  });
});
