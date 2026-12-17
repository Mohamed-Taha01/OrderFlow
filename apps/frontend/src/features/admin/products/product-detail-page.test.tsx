import type {
  ProductDetail,
  VariantDetail,
  VariantStock,
} from '@orderflow/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from '@/test/render';
import {
  ProductDetailPage,
  type ProductPermissions,
} from './product-detail-page';

afterEach(() => vi.unstubAllGlobals());

const variant = (
  id: string,
  sku: string,
  extra: Partial<VariantDetail> = {},
): VariantDetail => ({
  id,
  sku,
  size: 'M',
  color: 'Black',
  priceOverride: null,
  price: '250.00',
  status: 'Published',
  forSale: true,
  physical: 0,
  reserved: 0,
  available: 0,
  hasHistory: false,
  hasOpening: false,
  ...extra,
});

function product(variants: VariantDetail[]): ProductDetail {
  return {
    id: 'p1',
    name: 'Tee',
    description: null,
    categoryId: null,
    basePrice: '250.00',
    status: 'Published',
    colors: [{ color: 'Black', hasImage: false }],
    variants,
    images: [],
  };
}

const stock = (variantId: string, physical: number): VariantStock => ({
  variantId,
  sku: 'TEE-M',
  physical,
  reserved: 0,
  available: physical,
  movements: { items: [], page: 1, pageSize: 20, total: 0 },
});

function serve(detail: ProductDetail) {
  const fetch = vi.fn().mockImplementation((url: string) => {
    const body = url.startsWith('/api/admin/products/p1')
      ? detail
      : url.includes('/stock')
        ? stock(detail.variants[0].id, detail.variants[0].physical)
        : [];
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const all: ProductPermissions = {
  canManage: true,
  canReceive: true,
  canAdjust: true,
};

describe('ProductDetailPage', () => {
  it('offers delete only while no variant has history, and freezes size and color after use', async () => {
    serve(
      product([
        variant('v1', 'TEE-M', { hasHistory: true, physical: 4 }),
        variant('v2', 'TEE-L', { size: 'L' }),
      ]),
    );
    const user = userEvent.setup();
    renderPage(<ProductDetailPage permissions={all} />, {
      path: '/products/p1',
      route: '/products/:id',
    });

    expect(
      await screen.findByRole('heading', { name: 'Tee' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'حذف المنتج' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'أرشفة' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'تعديل TEE-M' }));
    const used = screen.getByRole('form', { name: 'تعديل TEE-M' });
    expect(within(used).getByLabelText('المقاس')).toBeDisabled();
    expect(within(used).getByLabelText('اللون')).toBeDisabled();
    expect(
      within(used).queryByRole('button', { name: 'حذف' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'تعديل TEE-L' }));
    const unused = screen.getByRole('form', { name: 'تعديل TEE-L' });
    expect(within(unused).getByLabelText('المقاس')).toBeEnabled();
    expect(
      within(unused).getByRole('button', { name: 'حذف' }),
    ).toBeInTheDocument();
  });

  it('offers the opening balance only to a member who can receive, on a variant without movements', async () => {
    serve(product([variant('v1', 'TEE-M')]));
    const user = userEvent.setup();
    const { unmount } = renderPage(
      <ProductDetailPage
        permissions={{ canManage: false, canReceive: false, canAdjust: false }}
      />,
      { path: '/products/p1', route: '/products/:id' },
    );
    await user.click(
      await screen.findByRole('button', { name: 'المخزون TEE-M' }),
    );
    expect(
      await screen.findByText('لا توجد حركة مخزون بعد.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'تسجيل الرصيد الافتتاحي' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'تسوية' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'تعديل TEE-M' }),
    ).not.toBeInTheDocument();
    unmount();

    serve(product([variant('v1', 'TEE-M')]));
    renderPage(<ProductDetailPage permissions={all} />, {
      path: '/products/p1',
      route: '/products/:id',
    });
    await user.click(
      await screen.findByRole('button', { name: 'المخزون TEE-M' }),
    );
    expect(
      await screen.findByRole('button', { name: 'تسجيل الرصيد الافتتاحي' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تسوية' })).toBeInTheDocument();
  });
});

describe('ProductDetailPage after creation', () => {
  it('names the photos that did not upload', async () => {
    serve(product([variant('v1', 'TEE-M')]));
    renderPage(<ProductDetailPage permissions={all} />, {
      path: '/products/p1',
      route: '/products/:id',
      state: { photoFailures: ['broken.png'] },
    });
    expect(
      await screen.findByText(
        'تم إنشاء المنتج، لكن هذه الصور لم تُرفع: broken.png. ارفعها من قسم الصور.',
      ),
    ).toBeInTheDocument();
  });
});
