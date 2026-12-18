import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerFetch, renderPage } from '@/test/render';
import { NewOrderPage } from '../order-form-page';
import { CustomerLookup } from './customer-lookup';

afterEach(() => vi.unstubAllGlobals());

const urls = (fetch: ReturnType<typeof answerFetch>) =>
  fetch.mock.calls.map(([url]) => String(url));

describe('CustomerLookup', () => {
  it('asks the store about the normalized phone and offers the name it knows', async () => {
    const fetch = answerFetch(200, {
      found: true,
      fullName: 'منى أحمد',
      orderCount: 3,
    });
    const onUseName = vi.fn();
    const user = userEvent.setup();
    renderPage(<CustomerLookup phone="010 1234 5678" onUseName={onUseName} />);
    expect(await screen.findByText(/منى أحمد/)).toHaveTextContent(
      '٣ طلبات سابقة',
    );
    expect(urls(fetch)).toContain(
      '/api/admin/customers/lookup?phone=%2B201012345678',
    );
    await user.click(screen.getByRole('button', { name: 'استخدام الاسم' }));
    expect(onUseName).toHaveBeenCalledWith('منى أحمد');
  });

  it('says a phone the store does not know is a new customer', async () => {
    answerFetch(200, { found: false });
    renderPage(<CustomerLookup phone="01012345678" onUseName={() => {}} />);
    expect(await screen.findByText('عميل جديد')).toBeInTheDocument();
  });

  it('asks nothing while the phone is not a valid mobile yet', () => {
    const fetch = answerFetch(200, { found: false });
    renderPage(<CustomerLookup phone="0101" onUseName={() => {}} />);
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('fills the order form name, and is absent from the form without customers.read', async () => {
    const fetch = answerFetch(200, {
      found: true,
      fullName: 'منى أحمد',
      orderCount: 1,
    });
    const user = userEvent.setup();
    const { unmount } = renderPage(<NewOrderPage canLookup />, {
      path: '/orders/new',
    });
    await user.type(screen.getByLabelText('رقم الموبايل'), '01012345678');
    await user.click(
      await screen.findByRole('button', { name: 'استخدام الاسم' }),
    );
    expect(screen.getByLabelText('الاسم بالكامل')).toHaveValue('منى أحمد');
    unmount();

    fetch.mockClear();
    renderPage(<NewOrderPage />, { path: '/orders/new' });
    await user.type(screen.getByLabelText('رقم الموبايل'), '01012345678');
    await waitFor(() =>
      expect(screen.getByLabelText('رقم الموبايل')).toHaveValue('01012345678'),
    );
    expect(urls(fetch).some((url) => url.includes('/customers/lookup'))).toBe(
      false,
    );
    expect(
      screen.queryByRole('button', { name: 'استخدام الاسم' }),
    ).not.toBeInTheDocument();
  });
});
