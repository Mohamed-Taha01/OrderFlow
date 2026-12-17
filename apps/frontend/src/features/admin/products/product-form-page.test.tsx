import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerFetch, renderPage } from '@/test/render';
import { ProductFormPage } from './product-form-page';

afterEach(() => vi.unstubAllGlobals());

/** The product POST among the page's requests (it also loads the categories). */
function posted(fetch: ReturnType<typeof answerFetch>) {
  const calls = fetch.mock.calls.filter(
    ([, init]) => (init as RequestInit | undefined)?.method === 'POST',
  );
  expect(calls).toHaveLength(1);
  const [url, init] = calls[0] as [string, RequestInit];
  return { url, body: JSON.parse(init.body as string) };
}

function rows() {
  return screen.getAllByRole('row').slice(1); // the header row first
}

describe('ProductFormPage', () => {
  it('proposes one variant per size and color, with suggested SKUs, right to left', async () => {
    answerFetch(200, []);
    const user = userEvent.setup();
    renderPage(<ProductFormPage canSetOpening={false} />, {
      path: '/products/new',
    });

    expect(document.documentElement.dir).toBe('rtl');
    await user.type(screen.getByLabelText('اسم المنتج'), 'تيشيرت قطن');
    await user.type(screen.getByLabelText('المقاسات'), 'S, M');
    await user.type(screen.getByLabelText('الألوان'), 'أسود, أبيض');

    expect(rows()).toHaveLength(4);
    expect(screen.getByLabelText('SKU S / أسود')).toHaveValue('TYSHYRTQ-ASW-S');
    expect(screen.getByLabelText('SKU M / أبيض')).toHaveValue('TYSHYRTQ-ABY-M');
    expect(screen.queryByText('الرصيد الافتتاحي')).not.toBeInTheDocument();
  });

  it('drops a removed pair, and sends the kept ones', async () => {
    const fetch = answerFetch(500);
    const user = userEvent.setup();
    renderPage(<ProductFormPage canSetOpening={false} />, {
      path: '/products/new',
    });

    await user.type(screen.getByLabelText('اسم المنتج'), 'Tee');
    await user.type(screen.getByLabelText('السعر الأساسي'), '250');
    await user.type(screen.getByLabelText('المقاسات'), 'S, L');
    await user.type(screen.getByLabelText('الألوان'), 'Black, White');
    const whiteLarge = rows().find((row) =>
      within(row).queryByLabelText('SKU L / White'),
    )!;
    await user.click(within(whiteLarge).getByRole('button', { name: 'إزالة' }));
    await user.type(screen.getByLabelText('سعر خاص L / Black'), '275');
    await user.click(screen.getByRole('button', { name: 'إنشاء المنتج' }));

    const { url, body } = posted(fetch);
    expect(url).toBe('/api/admin/products');
    expect(body).toMatchObject({ name: 'Tee', basePrice: '250.00' });
    expect(body.variants).toEqual([
      { sku: 'TEE-BLA-S', size: 'S', color: 'Black', priceOverride: null },
      { sku: 'TEE-WHI-S', size: 'S', color: 'White', priceOverride: null },
      { sku: 'TEE-BLA-L', size: 'L', color: 'Black', priceOverride: '275.00' },
    ]);
  });

  it('marks the row whose SKU the store already uses, in English left to right', async () => {
    answerFetch(409, {
      code: 'taken',
      message: 'taken',
      fields: { 'variants.1.sku': 'taken' },
    });
    const user = userEvent.setup();
    renderPage(<ProductFormPage canSetOpening={false} />, {
      path: '/products/new',
      locale: 'en',
    });

    expect(document.documentElement.dir).toBe('ltr');
    await user.type(screen.getByLabelText('Product name'), 'Cap');
    await user.type(screen.getByLabelText('Base price'), '90');
    await user.type(screen.getByLabelText('Colors'), 'Red, Blue');
    await user.click(screen.getByRole('button', { name: 'Create product' }));

    const blue = screen.getByLabelText('SKU Blue');
    expect(await screen.findByText('Already taken')).toBeInTheDocument();
    expect(blue).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('SKU Red')).not.toHaveAttribute(
      'aria-invalid',
    );
  });

  it('offers opening quantities to a member who can receive stock, and sends them', async () => {
    const fetch = answerFetch(500);
    const user = userEvent.setup();
    renderPage(<ProductFormPage canSetOpening />, { path: '/products/new' });

    await user.type(screen.getByLabelText('اسم المنتج'), 'Tee');
    await user.type(screen.getByLabelText('السعر الأساسي'), '250');
    await user.type(screen.getByLabelText('المقاسات'), 'M, L');
    expect(screen.getByText('الرصيد الافتتاحي')).toBeInTheDocument();
    await user.type(screen.getByLabelText('الرصيد الافتتاحي M'), '10');
    await user.click(screen.getByRole('button', { name: 'إنشاء المنتج' }));

    const { body } = posted(fetch);
    expect(body.variants).toEqual([
      {
        sku: 'TEE-M',
        size: 'M',
        color: null,
        priceOverride: null,
        openingQuantity: 10,
      },
      { sku: 'TEE-L', size: 'L', color: null, priceOverride: null },
    ]);
  });

  it('refuses a negative opening quantity on its row', async () => {
    const fetch = answerFetch(500);
    const user = userEvent.setup();
    renderPage(<ProductFormPage canSetOpening />, { path: '/products/new' });

    await user.type(screen.getByLabelText('اسم المنتج'), 'Tee');
    await user.type(screen.getByLabelText('السعر الأساسي'), '250');
    await user.type(screen.getByLabelText('الرصيد الافتتاحي'), '-3');
    await user.click(screen.getByRole('button', { name: 'إنشاء المنتج' }));

    expect(
      await screen.findByText('اكتب عددًا صحيحًا من 0 إلى 100,000'),
    ).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(
        ([, init]) => (init as RequestInit | undefined)?.method === 'POST',
      ),
    ).toBe(false);
  });
});

describe('ProductFormPage photos', () => {
  const png = (name: string) =>
    new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });

  /** Categories answer empty, the product is created as p1, and each photo upload answers `photoStatus(n)`. */
  function serve(photoStatus: (n: number) => number = () => 201) {
    let uploads = 0;
    const fetch = vi
      .fn()
      .mockImplementation((url: string, init?: RequestInit) => {
        let status = 200;
        let body: unknown = [];
        if (url === '/api/admin/products' && init?.method === 'POST') {
          status = 201;
          body = {
            id: 'p1',
            name: 'Tee',
            variants: [],
            images: [],
            colors: [],
          };
        } else if (url === '/api/admin/products/p1/images') {
          uploads += 1;
          status = photoStatus(uploads);
          body =
            status === 201
              ? { id: `i${uploads}` }
              : { code: 'internal', message: 'x' };
        }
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

  const uploads = (fetch: ReturnType<typeof serve>) =>
    fetch.mock.calls
      .filter(([url]) => url === '/api/admin/products/p1/images')
      .map(([, init]) => {
        const form = (init as RequestInit).body as FormData;
        return [(form.get('file') as File).name, form.get('color')];
      });

  async function fillProduct(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('اسم المنتج'), 'Tee');
    await user.type(screen.getByLabelText('السعر الأساسي'), '250');
    await user.type(screen.getByLabelText('الألوان'), 'Black, White');
  }

  it('creates the product, then uploads the photos in order with their colors', async () => {
    const fetch = serve();
    const user = userEvent.setup();
    renderPage(<ProductFormPage canSetOpening={false} />, {
      path: '/products/new',
    });
    await fillProduct(user);

    await user.upload(screen.getByLabelText('اختيار صور'), [
      png('black.png'),
      png('white.png'),
      png('extra.png'),
    ]);
    // Each new photo takes the next color without one; then general.
    expect(screen.getByLabelText('لون الصورة 1')).toHaveValue('Black');
    expect(screen.getByLabelText('لون الصورة 2')).toHaveValue('White');
    expect(screen.getByLabelText('لون الصورة 3')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'تحريك لأسفل 1' }));
    await user.click(screen.getByRole('button', { name: 'إنشاء المنتج' }));

    expect(await screen.findByText('navigated')).toBeInTheDocument();
    const order = fetch.mock.calls.map(
      ([url, init]) =>
        `${(init as RequestInit | undefined)?.method ?? 'GET'} ${url}`,
    );
    expect(order.indexOf('POST /api/admin/products')).toBeLessThan(
      order.indexOf('POST /api/admin/products/p1/images'),
    );
    expect(uploads(fetch)).toEqual([
      ['white.png', 'White'],
      ['black.png', 'Black'],
      ['extra.png', null],
    ]);
  });

  it('flags a photo whose color left the list, and saves nothing until it is fixed', async () => {
    const fetch = serve();
    const user = userEvent.setup();
    renderPage(<ProductFormPage canSetOpening={false} />, {
      path: '/products/new',
    });
    await fillProduct(user);
    await user.upload(screen.getByLabelText('اختيار صور'), [
      png('a.png'),
      png('b.png'),
    ]);

    const colors = screen.getByLabelText('الألوان');
    await user.clear(colors);
    await user.type(colors, 'Black');
    expect(screen.getByLabelText('لون الصورة 2')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'إنشاء المنتج' }));
    expect(
      await screen.findByText('صحّح الصور المعلَّمة قبل الحفظ.'),
    ).toBeInTheDocument();
    expect(
      fetch.mock.calls.some(
        ([, init]) => (init as RequestInit | undefined)?.method === 'POST',
      ),
    ).toBe(false);

    await user.selectOptions(
      screen.getByLabelText('لون الصورة 2'),
      'صورة عامة',
    );
    await user.click(screen.getByRole('button', { name: 'إنشاء المنتج' }));
    expect(await screen.findByText('navigated')).toBeInTheDocument();
    expect(uploads(fetch)).toEqual([
      ['a.png', 'Black'],
      ['b.png', null],
    ]);
  });

  it('refuses a file that is not a photo, before anything is sent', async () => {
    serve();
    const user = userEvent.setup({ applyAccept: false });
    renderPage(<ProductFormPage canSetOpening={false} />, {
      path: '/products/new',
    });
    await user.upload(
      screen.getByLabelText('اختيار صور'),
      new File(['x'], 'notes.txt', { type: 'text/plain' }),
    );
    expect(
      screen.getByText('لم تُضف notes.txt: استخدم صورة JPEG أو PNG أو WebP'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('لون الصورة 1')).not.toBeInTheDocument();
  });

  it('still opens the product when a photo fails, and keeps uploading the rest', async () => {
    const fetch = serve((n) => (n === 1 ? 500 : 201));
    const user = userEvent.setup();
    renderPage(<ProductFormPage canSetOpening={false} />, {
      path: '/products/new',
    });
    await fillProduct(user);
    await user.upload(screen.getByLabelText('اختيار صور'), [
      png('broken.png'),
      png('fine.png'),
    ]);
    await user.click(screen.getByRole('button', { name: 'إنشاء المنتج' }));

    expect(await screen.findByText('navigated')).toBeInTheDocument();
    expect(uploads(fetch).map(([name]) => name)).toEqual([
      'broken.png',
      'fine.png',
    ]);
  });
});
