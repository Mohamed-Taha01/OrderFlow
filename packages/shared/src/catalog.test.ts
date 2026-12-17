import { describe, expect, it } from 'vitest';
import {
  addVariantsSchema,
  categoryInputSchema,
  categoryUpdateSchema,
  createProductSchema,
  IMAGE_RULES,
  isForSale,
  moneySchema,
  orderedIdsSchema,
  skuSchema,
  suggestSkus,
  updateProductSchema,
  updateVariantSchema,
  variantOptionSchema,
  variantPairs,
} from './catalog';

describe('moneySchema', () => {
  it.each([
    ['120', '120.00'],
    ['120.5', '120.50'],
    ['120.50', '120.50'],
    [' 0 ', '0.00'],
    ['007.1', '7.10'],
    [250, '250.00'],
    [19.99, '19.99'],
  ])('normalizes %j to %s', (input, expected) => {
    expect(moneySchema.parse(input)).toBe(expected);
  });

  it.each([
    ['-1', 'money_negative'],
    [-5, 'money_negative'],
    ['1.234', 'money_too_many_decimals'],
    ['abc', 'money_invalid'],
    ['', 'money_invalid'],
    ['1,000', 'money_invalid'],
    ['12345678901', 'money_invalid'],
  ])('refuses %j with %s', (input, code) => {
    const result = moneySchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(code);
  });
});

describe('skuSchema', () => {
  it('trims and uppercases, so spellings of one SKU are equal', () => {
    expect(skuSchema.parse(' ts-blk-m ')).toBe('TS-BLK-M');
  });

  it.each([
    ['empty', ''],
    ['a space inside', 'TS BLK'],
    ['Arabic letters', 'تيشيرت'],
    ['too long', 'A'.repeat(41)],
  ])('refuses %s', (_why, sku) => {
    expect(skuSchema.safeParse(sku).success).toBe(false);
  });

  it.each(['TS-BLK-M', 'A_1.2', '42'])('accepts %s', (sku) => {
    expect(skuSchema.parse(sku)).toBe(sku);
  });
});

describe('variantOptionSchema', () => {
  it('trims, and turns an empty value into null', () => {
    expect(variantOptionSchema.parse('  Black ')).toBe('Black');
    expect(variantOptionSchema.parse('   ')).toBeNull();
    expect(variantOptionSchema.parse(undefined)).toBeNull();
    expect(variantOptionSchema.parse(null)).toBeNull();
  });

  it('refuses a value over 40 characters', () => {
    expect(variantOptionSchema.safeParse('x'.repeat(41)).success).toBe(false);
  });
});

describe('variantPairs', () => {
  it('crosses every size with every color', () => {
    expect(variantPairs(['S', 'M'], ['Black', 'White'])).toEqual([
      { size: 'S', color: 'Black' },
      { size: 'S', color: 'White' },
      { size: 'M', color: 'Black' },
      { size: 'M', color: 'White' },
    ]);
  });

  it('treats an empty side as none', () => {
    expect(variantPairs([], ['Black', 'White'])).toEqual([
      { size: null, color: 'Black' },
      { size: null, color: 'White' },
    ]);
    expect(variantPairs(['S'], [])).toEqual([{ size: 'S', color: null }]);
  });

  it('gives one variant when the product has no sizes and no colors', () => {
    expect(variantPairs([], [])).toEqual([{ size: null, color: null }]);
  });

  it('drops blanks and repeats that differ only in case or spaces', () => {
    expect(variantPairs([' M', 'm ', ''], ['Black', 'black'])).toEqual([
      { size: 'M', color: 'Black' },
    ]);
  });
});

describe('suggestSkus', () => {
  it('builds name, color, and size into a valid SKU', () => {
    const skus = suggestSkus('Cotton T-shirt', [
      { size: 'M', color: 'Black' },
      { size: null, color: null },
    ]);
    expect(skus).toEqual(['COTTONTS-BLA-M', 'COTTONTS']);
    for (const sku of skus) expect(skuSchema.safeParse(sku).success).toBe(true);
  });

  it('writes Arabic names, colors, sizes, and digits in Latin letters', () => {
    const skus = suggestSkus('تيشيرت قطن', [
      { size: 'S', color: 'أسود' },
      { size: 'S', color: 'أبيض' },
      { size: 'صغير', color: 'أسود' },
      { size: '٤٢', color: null },
    ]);
    expect(skus).toEqual([
      'TYSHYRTQ-ASW-S',
      'TYSHYRTQ-ABY-S',
      'TYSHYRTQ-ASW-SGHYR',
      'TYSHYRTQ-42',
    ]);
    for (const sku of skus) expect(skuSchema.safeParse(sku).success).toBe(true);
  });

  it('gives two Arabic names different SKUs', () => {
    const pair = [{ size: 'M', color: 'أسود' }];
    expect(suggestSkus('قميص كتان', pair)).not.toEqual(
      suggestSkus('تيشيرت قطن', pair),
    );
  });

  it('uses positions for parts with no letters or digits at all', () => {
    expect(
      suggestSkus('★', [
        { size: '★', color: '☆' },
        { size: '★', color: '♥' },
      ]),
    ).toEqual(['ITEM-C1-S1', 'ITEM-C2-S1']);
  });

  it('skips SKUs already taken', () => {
    expect(
      suggestSkus(
        'Tee',
        [{ size: 'M', color: 'Black' }],
        ['tee-bla-m', 'TEE-BLA-M-2'],
      ),
    ).toEqual(['TEE-BLA-M-3']);
  });

  it('makes repeats unique within the product', () => {
    expect(
      suggestSkus('Tee', [
        { size: 'M', color: 'Blue' },
        { size: 'M', color: 'Blush' },
      ]),
    ).toEqual(['TEE-BLU-M', 'TEE-BLU-M-2']);
  });
});

describe('isForSale', () => {
  it.each([
    ['Published', 'Published', true],
    ['Published', 'Archived', false],
    ['Archived', 'Published', false],
    ['Archived', 'Archived', false],
  ] as const)('product %s, variant %s: %s', (product, variant, expected) => {
    expect(isForSale({ status: product }, { status: variant })).toBe(expected);
  });
});

describe('IMAGE_RULES', () => {
  it('allows JPEG, PNG, and WebP up to 5 MB, 20 per product', () => {
    expect(IMAGE_RULES).toEqual({
      maxBytes: 5 * 1024 * 1024,
      maxPerProduct: 20,
      contentTypes: ['image/jpeg', 'image/png', 'image/webp'],
    });
  });
});

describe('createProductSchema', () => {
  const valid = {
    name: ' Cotton tee ',
    basePrice: '250',
    variants: [
      { sku: 'tee-blk-m', size: 'M', color: 'Black' },
      { sku: 'TEE-BLK-L', size: 'L', color: 'Black', priceOverride: '275.5' },
    ],
  };

  it('normalizes the product and its variants', () => {
    expect(createProductSchema.parse(valid)).toEqual({
      name: 'Cotton tee',
      description: null,
      categoryId: null,
      basePrice: '250.00',
      variants: [
        { sku: 'TEE-BLK-M', size: 'M', color: 'Black', priceOverride: null },
        {
          sku: 'TEE-BLK-L',
          size: 'L',
          color: 'Black',
          priceOverride: '275.50',
        },
      ],
    });
  });

  it('marks a SKU repeated in the list, after normalization', () => {
    const result = createProductSchema.safeParse({
      ...valid,
      variants: [
        { sku: 'TEE-1', size: 'M' },
        { sku: ' tee-1', size: 'L' },
      ],
    });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        message: 'sku_duplicate',
        path: ['variants', 1, 'sku'],
      }),
    ]);
  });

  it('marks a size and color pair repeated ignoring case', () => {
    const result = createProductSchema.safeParse({
      ...valid,
      variants: [
        { sku: 'A', size: 'M', color: 'Black' },
        { sku: 'B', size: 'm', color: 'BLACK ' },
      ],
    });
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        message: 'pair_duplicate',
        path: ['variants', 1, 'size'],
      }),
    ]);
  });

  it.each([
    ['no variants', { ...valid, variants: [] }, 'variants_required'],
    ['a blank name', { ...valid, name: '  ' }, 'required'],
    ['a negative price', { ...valid, basePrice: '-1' }, 'money_negative'],
    [
      'a category that is not a uuid',
      { ...valid, categoryId: 'shoes' },
      undefined,
    ],
  ])('refuses %s', (_why, input, code) => {
    const result = createProductSchema.safeParse(input);
    expect(result.success).toBe(false);
    if (code) expect(result.error?.issues[0].message).toBe(code);
  });
});

describe('addVariantsSchema', () => {
  it('applies the same duplicate rules to the added rows', () => {
    const result = addVariantsSchema.safeParse({
      variants: [
        { sku: 'X', color: 'Red' },
        { sku: 'X', color: 'Blue' },
      ],
    });
    expect(result.error?.issues[0]).toMatchObject({
      message: 'sku_duplicate',
      path: ['variants', 1, 'sku'],
    });
  });
});

describe('updateProductSchema', () => {
  it('leaves out what is not sent, and clears with null', () => {
    expect(updateProductSchema.parse({})).toEqual({});
    expect(
      updateProductSchema.parse({ description: null, categoryId: null }),
    ).toEqual({
      description: null,
      categoryId: null,
    });
    expect(
      updateProductSchema.parse({ basePrice: '99.5', status: 'Archived' }),
    ).toEqual({
      basePrice: '99.50',
      status: 'Archived',
    });
  });

  it('refuses an empty name and an unknown status', () => {
    expect(
      updateProductSchema.safeParse({ name: ' ' }).error?.issues[0].message,
    ).toBe('required');
    expect(updateProductSchema.safeParse({ status: 'Draft' }).success).toBe(
      false,
    );
  });
});

describe('updateVariantSchema', () => {
  it('normalizes the SKU and clears an own price with null', () => {
    expect(
      updateVariantSchema.parse({ sku: ' ts-blk-m ', priceOverride: null }),
    ).toEqual({
      sku: 'TS-BLK-M',
      priceOverride: null,
    });
    expect(updateVariantSchema.parse({ color: '' })).toEqual({ color: null });
  });
});

describe('categoryInputSchema', () => {
  it('trims, and takes 1 to 60 characters', () => {
    expect(categoryInputSchema.parse({ name: ' Shirts ' })).toEqual({
      name: 'Shirts',
      description: null,
    });
    expect(
      categoryInputSchema.safeParse({ name: '' }).error?.issues[0].message,
    ).toBe('required');
    expect(
      categoryInputSchema.safeParse({ name: 'x'.repeat(61) }).error?.issues[0]
        .message,
    ).toBe('name_too_long');
  });

  it('leaves fields out of an update', () => {
    expect(categoryUpdateSchema.parse({ status: 'Hidden' })).toEqual({
      status: 'Hidden',
    });
  });
});

describe('orderedIdsSchema', () => {
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  it('refuses a repeated id', () => {
    expect(orderedIdsSchema.parse({ ids: [id(1), id(2)] })).toEqual({
      ids: [id(1), id(2)],
    });
    expect(
      orderedIdsSchema.safeParse({ ids: [id(1), id(1)] }).error?.issues[0]
        .message,
    ).toBe('ids_repeated');
  });
});
