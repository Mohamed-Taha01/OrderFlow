import type { DiscrepancyView, LineAction } from '@orderflow/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import { answerInTurn, ORDER_ID, result, sent, view } from '../test-preparation';
import { ResolveLinePanel } from './resolve-line-panel';

afterEach(() => vi.unstubAllGlobals());

const AT = '2026-12-19T09:00:00.000Z';
const openCase: DiscrepancyView = {
  expectedQuantity: 3,
  actualQuantity: 1,
  reason: 'قطعة واحدة على الرف',
  reportedBy: { email: 'picker@example.com' },
  reportedAt: AT,
  status: 'Open',
  resolution: null,
  resolvedBy: null,
  resolvedAt: null,
  note: null,
};

const ALL: LineAction[] = ['return', 'adjust', 'agreePartial', 'cancelLine'];

function open({
  allowed = ALL,
  found = openCase,
  lastLine = false,
  depositReceived = false,
  cancelledOrder = false,
  locale,
}: {
  allowed?: LineAction[];
  found?: DiscrepancyView;
  lastLine?: boolean;
  depositReceived?: boolean;
  cancelledOrder?: boolean;
  locale?: 'ar' | 'en';
} = {}) {
  return renderPage(
    <ResolveLinePanel
      orderId={ORDER_ID}
      lineId="l1"
      found={found}
      stock={found.status === 'Open' ? { physical: 5, reserved: 3, available: 2 } : null}
      allowed={new Set(allowed)}
      lastLine={lastLine}
      depositReceived={depositReceived}
      cancelledOrder={cancelledOrder}
      held
    />,
    { path: '/resolve', locale },
  );
}

const choose = (name: string) => userEvent.click(screen.getByRole('radio', { name }));
const save = () => userEvent.click(screen.getByRole('button', { name: 'حفظ القرار' }));
const url = (action: string) => `/api/admin/fulfillment/orders/${ORDER_ID}/lines/l1/${action}`;

describe('ResolveLinePanel (specs/009-fulfillment-close US1)', () => {
  it('shows the case facts and the variant balance', () => {
    open();
    expect(screen.getByText('قطعة واحدة على الرف', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('الفعلي').nextElementSibling).toHaveTextContent('٥');
    expect(screen.getByText('المحجوز').nextElementSibling).toHaveTextContent('٣');
    expect(screen.getByText('المتاح').nextElementSibling).toHaveTextContent('٢');
  });

  it('offers only the decisions the rules allow', () => {
    const first = open({ allowed: ['return', 'agreePartial'] });
    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toEqual([
      'return',
      'agreePartial',
    ]);
    first.unmount();
    open({ allowed: [] });
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('returns the line with an empty body', async () => {
    const fetch = answerInTurn([200, result('returned', view())]);
    open();
    await save();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0)).toEqual({ method: 'POST', url: url('return'), body: {} });
  });

  it('asks an adjustment for a signed whole quantity and a reason', async () => {
    const fetch = answerInTurn([200, result('adjusted', view())]);
    open();
    await choose('تسوية المخزون');
    await save();
    expect(await screen.findByText('أدخل عددًا صحيحًا غير الصفر')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('التغيير في الكمية الفعلية (سالب للنقص)'), '-2');
    await userEvent.type(screen.getByLabelText('السبب'), 'جرد');
    await save();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0)).toEqual({ method: 'POST', url: url('adjust'), body: { quantity: -2, reason: 'جرد' } });
  });

  it('shows a refused adjustment with the stock the server returned', async () => {
    answerInTurn([
      409,
      { code: 'adjustment_below_reserved', message: 'x', stock: { physical: 3, reserved: 3, available: 0 } },
    ]);
    open();
    await choose('تسوية المخزون');
    await userEvent.type(screen.getByLabelText('التغيير في الكمية الفعلية (سالب للنقص)'), '-1');
    await userEvent.type(screen.getByLabelText('السبب'), 'جرد');
    await save();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('التسوية تنزل الكمية الفعلية تحت المحجوز');
    expect(alert).toHaveTextContent('الفعلي ٣ · المحجوز ٣');
  });

  it('asks a partial shipment for the customer’s agreement', async () => {
    const fetch = answerInTurn([200, result('partial_agreed', view())]);
    open();
    await choose('شحن جزئي بموافقة العميل');
    await save();
    expect(await screen.findByText('هذا الحقل مطلوب')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('ملاحظة موافقة العميل'), 'وافق بالهاتف');
    await save();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0)).toEqual({ method: 'POST', url: url('partial-shipment'), body: { note: 'وافق بالهاتف' } });
  });

  it('asks a cancellation for a reason, with no disposition on a line that is not the last', async () => {
    const fetch = answerInTurn([200, result('line_cancelled', view())]);
    open();
    await choose('إلغاء البند');
    expect(screen.queryByText('مصير العربون المستلم')).toBeNull();
    await userEvent.type(screen.getByLabelText('سبب الإلغاء'), 'نفد');
    await save();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0).body).toEqual({ reason: 'نفد', disposition: null, dispositionNote: null });
  });

  it('asks for a disposition on the last line of an order with a received deposit', async () => {
    const fetch = answerInTurn([200, result('order_cancelled', view())]);
    open({ allowed: ['return', 'cancelLine'], lastLine: true, depositReceived: true });
    await choose('إلغاء البند');
    expect(screen.getByText('هذا آخر بند في الطلب: إلغاؤه يلغي الطلب كله.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('سبب الإلغاء'), 'نفد');
    await save();
    expect(await screen.findByText('حدّد مصير العربون المستلم')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('radio', { name: 'احتُفظ به' }));
    await save();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(sent(fetch, 0).body).toMatchObject({ reason: 'نفد', disposition: 'Kept' });
  });

  it('shows a partial shipment’s resolved case with its note, and names closing on a cancelled order', () => {
    const resolved = open({
      allowed: ['return', 'cancelLine'],
      found: {
        ...openCase,
        status: 'Resolved',
        resolution: 'PartialShipment',
        resolvedBy: { email: 'lead@example.com' },
        resolvedAt: AT,
        note: 'وافق بالهاتف',
      },
    });
    expect(screen.getByText('حُسم الفرق: شحن جزئي بموافقة العميل')).toBeInTheDocument();
    expect(screen.getByText('وافق بالهاتف')).toBeInTheDocument();
    expect(screen.queryByText('الفعلي')).toBeNull();

    resolved.unmount();
    open({ allowed: ['adjust', 'cancelLine'], cancelledOrder: true });
    expect(screen.getByRole('radio', { name: 'إغلاق الفرق بلا تسوية' })).toBeInTheDocument();
  });

  it('reads in English left to right', () => {
    open({ locale: 'en' });
    expect(screen.getByText('Resolve the stock discrepancy')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Back to preparation' })).toBeChecked();
  });
});
