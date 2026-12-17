import {
  available,
  type CardEntry,
  filterCards,
  listedCategories,
  type Money,
  normalizeForSearch,
  pageOf,
  sortCards,
  stockLabel,
  type StorefrontRow,
  type StorefrontVariantRow,
  toCard,
  toCartVariants,
  toProduct,
  variantPrice,
} from './storefront-rules';

const money = (value: string): Money => ({ toFixed: (dp: number) => Number(value).toFixed(dp) });

let seq = 0;
function variant(extra: Partial<StorefrontVariantRow> & { stock?: [number, number] } = {}): StorefrontVariantRow {
  seq += 1;
  const [physical, reserved] = extra.stock ?? [10, 0];
  return {
    id: `v${String(seq).padStart(3, '0')}`,
    size: 'M',
    color: 'Black',
    priceOverride: null,
    createdAt: new Date(2026, 11, 1, 0, 0, seq),
    inventory: [{ physicalQuantity: physical, reservedQuantity: reserved }],
    ...extra,
  };
}

function row(extra: Partial<StorefrontRow> = {}): StorefrontRow {
  seq += 1;
  return {
    id: `p${String(seq).padStart(3, '0')}`,
    name: 'Tee',
    description: null,
    categoryId: null,
    basePrice: money('250'),
    createdAt: new Date(2026, 11, 1, 0, 0, seq),
    variants: [variant()],
    images: [],
    ...extra,
  };
}

describe('storefront rules', () => {
  describe('price (FR-008, FR-009)', () => {
    it('is the override when set, otherwise the base price, with two decimals', () => {
      expect(variantPrice({ basePrice: money('250') }, { priceOverride: null })).toBe('250.00');
      expect(variantPrice({ basePrice: money('250') }, { priceOverride: money('275.5') })).toBe('275.50');
    });

    it('shows the lowest price on the card, as a starting price only when prices differ', () => {
      const mixed = toCard(row({ variants: [variant({ priceOverride: money('300') }), variant()] }));
      expect(mixed.card).toMatchObject({ price: '250.00', priceFrom: true });

      const same = toCard(row({ variants: [variant(), variant({ priceOverride: money('250.00') })] }));
      expect(same.card).toMatchObject({ price: '250.00', priceFrom: false });
    });

    it('compares prices as money, not text (99 < 100)', () => {
      const entry = toCard(
        row({ variants: [variant({ priceOverride: money('100') }), variant({ priceOverride: money('99') })] }),
      );
      expect(entry.card.price).toBe('99.00');
    });
  });

  describe('availability (FR-010, FR-011)', () => {
    it('is physical minus reserved, never below zero, and zero with no stock row', () => {
      expect(available(variant({ stock: [5, 2] }))).toBe(3);
      expect(available(variant({ stock: [5, 5] }))).toBe(0);
      expect(available({ inventory: [] })).toBe(0);
      expect(available({ inventory: [{ physicalQuantity: 1, reservedQuantity: 3 }] })).toBe(0);
    });

    it('marks a card sold out only when every for-sale variant has nothing available', () => {
      expect(toCard(row({ variants: [variant({ stock: [5, 5] }), variant({ stock: [0, 0] })] })).card.soldOut).toBe(
        true,
      );
      expect(toCard(row({ variants: [variant({ stock: [0, 0] }), variant({ stock: [1, 0] })] })).card.soldOut).toBe(
        false,
      );
    });
  });

  describe('stock label (clarification, FR-012)', () => {
    it.each([
      [0, 3, { state: 'sold_out' }],
      [1, 3, { state: 'low', left: 1 }],
      [3, 3, { state: 'low', left: 3 }],
      [4, 3, { state: 'in_stock' }],
      [5, 5, { state: 'low', left: 5 }],
      [6, 5, { state: 'in_stock' }],
    ])('%i available with threshold %i', (quantity, threshold, expected) => {
      expect(stockLabel(quantity, threshold)).toEqual(expected);
    });

    it('never carries a number above the threshold', () => {
      expect(stockLabel(10, 3)).not.toHaveProperty('left');
    });
  });

  describe('card photo (FR-013)', () => {
    it('is the first general photo, then the first photo of a color, then none', () => {
      const images = [
        { id: 'i1', url: 'black.jpg', color: 'black', sortOrder: 0 },
        { id: 'i2', url: 'general-2.jpg', color: null, sortOrder: 2 },
        { id: 'i3', url: 'general-1.jpg', color: null, sortOrder: 1 },
      ];
      expect(toCard(row({ images })).card.imageUrl).toBe('general-1.jpg');
      expect(toCard(row({ images: [images[0]] })).card.imageUrl).toBe('black.jpg');
      expect(toCard(row()).card.imageUrl).toBeNull();
    });
  });

  describe('order and pages (FR-014)', () => {
    it('puts products with stock first, newest first, then sold out, newest first', () => {
      const oldIn = toCard(row({ createdAt: new Date('2026-12-01') }));
      const newIn = toCard(row({ createdAt: new Date('2026-12-10') }));
      const oldOut = toCard(row({ createdAt: new Date('2026-11-01'), variants: [variant({ stock: [0, 0] })] }));
      const newOut = toCard(row({ createdAt: new Date('2026-12-20'), variants: [variant({ stock: [0, 0] })] }));
      const sorted = sortCards([oldOut, oldIn, newOut, newIn]).map((entry: CardEntry) => entry.card.id);
      expect(sorted).toEqual([newIn.card.id, oldIn.card.id, newOut.card.id, oldOut.card.id]);
    });

    it('cuts pages of 24, and a page past the end is empty with the real total', () => {
      const items = Array.from({ length: 25 }, (_, i) => i);
      expect(pageOf(items, 1)).toMatchObject({ page: 1, pageSize: 24, total: 25 });
      expect(pageOf(items, 1).items).toHaveLength(24);
      expect(pageOf(items, 2).items).toEqual([24]);
      expect(pageOf(items, 9)).toEqual({ items: [], page: 9, pageSize: 24, total: 25 });
    });
  });

  describe('search (FR-015)', () => {
    it.each([
      ['أبيض', 'ابيض'],
      ['إبيض', 'ابيض'],
      ['آبيض', 'ابيض'],
      ['قميصة', 'قميصه'],
      ['مستشفى', 'مستشفي'],
      ['قَمِيص', 'قميص'],
      ['قمـــيص', 'قميص'],
      ['Shirt', 'SHIRT'],
      ['  red   shirt ', 'red shirt'],
    ])('treats %j like %j', (a, b) => {
      expect(normalizeForSearch(a)).toBe(normalizeForSearch(b));
    });

    it('filters by category and by a part of the name', () => {
      const shirts = toCard(row({ name: 'قميص أبيض', categoryId: 'c1' }));
      const pants = toCard(row({ name: 'Linen pants', categoryId: 'c2' }));
      expect(filterCards([shirts, pants], { category: 'c1' })).toEqual([shirts]);
      expect(filterCards([shirts, pants], { q: 'ابيض' })).toEqual([shirts]);
      expect(filterCards([shirts, pants], { q: 'PANTS' })).toEqual([pants]);
      expect(filterCards([shirts, pants], { category: 'c2', q: 'قميص' })).toEqual([]);
      expect(filterCards([shirts, pants], {})).toEqual([shirts, pants]);
    });
  });

  describe('categories (FR-007)', () => {
    it('lists active categories that hold a shown product, by display order then name', () => {
      const categories = [
        { id: 'c1', name: 'بناطيل', status: 'Active', sortOrder: 2 },
        { id: 'c2', name: 'قمصان', status: 'Active', sortOrder: 1 },
        { id: 'c3', name: 'تخفيضات', status: 'Hidden', sortOrder: 0 },
        { id: 'c4', name: 'فارغ', status: 'Active', sortOrder: 0 },
        { id: 'c5', name: 'أحذية', status: 'Active', sortOrder: 2 },
      ];
      const rows = [{ categoryId: 'c1' }, { categoryId: 'c2' }, { categoryId: 'c3' }, { categoryId: 'c5' }];
      expect(listedCategories(categories, rows).map((c) => c.id)).toEqual(['c2', 'c5', 'c1']);
    });
  });

  describe('product page (FR-017, FR-018)', () => {
    it('lists sizes and colors in variant order, and labels each pair', () => {
      const t0 = new Date('2026-12-01T00:00:00Z').getTime();
      const at = (s: number) => new Date(t0 + s * 1000);
      const product = toProduct(
        row({
          variants: [
            variant({ size: 'M', color: 'White', createdAt: at(3), stock: [0, 0] }),
            variant({ size: 'S', color: 'Black', createdAt: at(1), stock: [10, 0] }),
            variant({ size: 'M', color: 'Black', createdAt: at(2), stock: [4, 2], priceOverride: money('300') }),
          ],
        }),
        3,
      );
      expect(product.sizes).toEqual(['S', 'M']);
      expect(product.colors).toEqual(['Black', 'White']);
      expect(product.variants.map((v) => [v.size, v.color, v.price, v.stock])).toEqual([
        ['S', 'Black', '250.00', { state: 'in_stock' }],
        ['M', 'Black', '300.00', { state: 'low', left: 2 }],
        ['M', 'White', '250.00', { state: 'sold_out' }],
      ]);
      expect(product.soldOut).toBe(false);
    });

    it('has empty option lists for a product without sizes or colors', () => {
      const product = toProduct(row({ variants: [variant({ size: null, color: null })] }), 3);
      expect(product.sizes).toEqual([]);
      expect(product.colors).toEqual([]);
    });

    it('orders photos general first, then by color, and spells their color like the variants', () => {
      const product = toProduct(
        row({
          variants: [variant({ color: 'Black' }), variant({ color: 'White' })],
          images: [
            { id: 'w1', url: 'w1', color: 'white', sortOrder: 0 },
            { id: 'b1', url: 'b1', color: 'BLACK', sortOrder: 3 },
            { id: 'g1', url: 'g1', color: null, sortOrder: 5 },
            { id: 'r1', url: 'r1', color: 'Red', sortOrder: 1 },
          ],
        }),
        3,
      );
      expect(product.images).toEqual([
        { id: 'g1', url: 'g1', color: null },
        { id: 'b1', url: 'b1', color: 'Black' },
        { id: 'w1', url: 'w1', color: 'White' },
      ]);
    });
  });

  describe('cart variants (specs/005-storefront-checkout R1)', () => {
    it('prices each variant, counts what is available, and picks its color photo', () => {
      const product = row({
        name: 'Shirt',
        basePrice: money('450'),
        variants: [
          variant({ sku: 'SH-BLK-M', color: 'Black', stock: [5, 2] }),
          variant({ sku: 'SH-WHT-S', color: 'White', priceOverride: money('480'), stock: [0, 0] }),
        ],
        images: [
          { id: 'i1', url: '/general.jpg', color: null, sortOrder: 0 },
          { id: 'i2', url: '/black.jpg', color: 'black', sortOrder: 1 },
        ],
      });
      const [black, white] = toCartVariants([product], 3);
      expect(black).toMatchObject({ name: 'Shirt', sku: 'SH-BLK-M', unitPrice: '450.00', available: 3, imageUrl: '/black.jpg', stock: { state: 'low', left: 3 } });
      expect(white).toMatchObject({ unitPrice: '480.00', available: 0, imageUrl: '/general.jpg', stock: { state: 'sold_out' } });
    });
  });
});
