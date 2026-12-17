import type { CartVariant } from '../catalog/storefront.service';
import { changeReasons, fromPiastres, piastres, quoteLines, toConfirmation } from './checkout-rules';

function variant(extra: Partial<CartVariant> = {}): CartVariant {
  return {
    variantId: 'v1',
    productId: 'p1',
    name: 'Shirt',
    sku: 'SH-1',
    size: 'M',
    color: 'Black',
    imageUrl: '/black.jpg',
    unitPrice: '450.00',
    available: 10,
    stock: { state: 'in_stock' },
    ...extra,
  };
}

describe('checkout rules', () => {
  describe('money in piastres', () => {
    it('round-trips and never uses floats', () => {
      expect(piastres('450.00')).toBe(45000n);
      expect(piastres('0.1')).toBe(10n);
      expect(fromPiastres(45000n)).toBe('450.00');
      expect(fromPiastres(5n)).toBe('0.05');
    });

    it('sums 3 × 0.10 to exactly 0.30', () => {
      const quote = quoteLines([{ variantId: 'v1', quantity: 3 }], [variant({ unitPrice: '0.10' })], '0.00');
      expect(quote).toMatchObject({ subtotal: '0.30', total: '0.30' });
    });
  });

  describe('quote (FR-003, FR-006, research.md R4)', () => {
    it('prices each line, then subtotal and subtotal plus the fee', () => {
      const quote = quoteLines(
        [
          { variantId: 'v1', quantity: 2 },
          { variantId: 'v2', quantity: 1 },
        ],
        [variant(), variant({ variantId: 'v2', unitPrice: '300.00' })],
        '50.00',
      );
      expect(quote.lines.map((line) => line.lineTotal)).toEqual(['900.00', '300.00']);
      expect(quote).toMatchObject({ subtotal: '1200.00', shippingFee: '50.00', total: '1250.00', ready: true });
    });

    it('marks an unknown or foreign variant unavailable, with nothing about it', () => {
      const quote = quoteLines([{ variantId: 'gone', quantity: 1 }], [], '0.00');
      expect(quote.lines[0]).toEqual({
        variantId: 'gone',
        productId: null,
        name: null,
        size: null,
        color: null,
        imageUrl: null,
        quantity: 1,
        unitPrice: null,
        lineTotal: null,
        stock: null,
        problem: 'unavailable',
      });
      expect(quote).toMatchObject({ subtotal: '0.00', total: '0.00', ready: false });
    });

    it('marks sold out and not enough, and leaves them out of the subtotal', () => {
      const quote = quoteLines(
        [
          { variantId: 'v1', quantity: 1 },
          { variantId: 'v2', quantity: 5 },
          { variantId: 'v3', quantity: 1 },
        ],
        [
          variant({ available: 0, stock: { state: 'sold_out' } }),
          variant({ variantId: 'v2', available: 3, stock: { state: 'low', left: 3 } }),
          variant({ variantId: 'v3' }),
        ],
        '0.00',
      );
      expect(quote.lines.map((line) => line.problem)).toEqual(['sold_out', 'not_enough', null]);
      expect(quote.lines[1].stock).toEqual({ state: 'low', left: 3 });
      expect(quote).toMatchObject({ subtotal: '450.00', ready: false });
    });

    it('says not enough without a number when the stock is above the threshold', () => {
      const quote = quoteLines([{ variantId: 'v1', quantity: 9 }], [variant({ available: 7 })], '0.00');
      expect(quote.lines[0]).toMatchObject({ problem: 'not_enough', stock: { state: 'in_stock' } });
      expect(JSON.stringify(quote)).not.toContain('7');
      expect(quote.lines[0]).not.toHaveProperty('available');
    });
  });

  describe('change reasons (FR-016, research.md R8)', () => {
    const quote = quoteLines(
      [
        { variantId: 'v1', quantity: 1 },
        { variantId: 'v2', quantity: 1 },
      ],
      [variant(), variant({ variantId: 'v2', unitPrice: '300.00' })],
      '50.00',
    );
    const shown = {
      lines: [
        { variantId: 'v1', unitPrice: '450.00' },
        { variantId: 'v2', unitPrice: '300.00' },
      ],
      shippingFee: '50.00',
    };

    it('is empty when everything matches what the customer saw', () => {
      expect(changeReasons(quote, shown)).toEqual([]);
    });

    it('catches a raise on one line offset by a cut on another', () => {
      const offset = {
        ...shown,
        lines: [
          { variantId: 'v1', unitPrice: '400.00' },
          { variantId: 'v2', unitPrice: '350.00' },
        ],
      };
      expect(changeReasons(quote, offset)).toEqual(['price_changed']);
    });

    it('catches a changed fee', () => {
      expect(changeReasons(quote, { ...shown, shippingFee: '0.00' })).toEqual(['fee_changed']);
    });

    it('turns line problems into reasons', () => {
      const problems = quoteLines(
        [
          { variantId: 'gone', quantity: 1 },
          { variantId: 'v1', quantity: 1 },
        ],
        [variant({ available: 0, stock: { state: 'sold_out' } })],
        '0.00',
      );
      expect(
        changeReasons(problems, {
          lines: [
            { variantId: 'gone', unitPrice: '1.00' },
            { variantId: 'v1', unitPrice: '450.00' },
          ],
          shippingFee: '0.00',
        }).sort(),
      ).toEqual(['sold_out', 'unavailable']);
    });
  });

  describe('confirmation (FR-025, FR-031)', () => {
    it('is built from the stored order, in a stable line order, with no personal data', () => {
      const confirmation = toConfirmation(
        {
          orderNumber: 'RUNX-2612-0042',
          createdAt: new Date('2026-12-17T13:05:00Z'),
          subtotal: '1200.00',
          shippingFee: '50.00',
          total: '1250.00',
        },
        [
          { productName: 'Trousers', size: null, color: null, quantity: 1, unitPrice: '300.00', lineTotal: '300.00' },
          { productName: 'Shirt', size: 'M', color: 'Black', quantity: 2, unitPrice: '450.00', lineTotal: '900.00' },
        ],
      );
      expect(confirmation).toEqual({
        orderNumber: 'RUNX-2612-0042',
        createdAt: '2026-12-17T13:05:00.000Z',
        lines: [
          { name: 'Shirt', size: 'M', color: 'Black', quantity: 2, unitPrice: '450.00', lineTotal: '900.00' },
          { name: 'Trousers', size: null, color: null, quantity: 1, unitPrice: '300.00', lineTotal: '300.00' },
        ],
        subtotal: '1200.00',
        shippingFee: '50.00',
        total: '1250.00',
        paymentMethod: 'Cod',
      });
    });
  });
});
