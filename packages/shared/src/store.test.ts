import { describe, expect, it } from 'vitest'
import {
  createStoreSchema,
  LOW_STOCK_THRESHOLD_MAX,
  RESERVED_SLUGS,
  slugSchema,
  storeCodeSchema,
  storeSettingsUpdateSchema,
} from './store'

describe('slugSchema', () => {
  it.each(['runx', 'run-x', 'r2d2', 'my-store-1'])('accepts %s', (slug) => {
    expect(slugSchema.safeParse(slug).success).toBe(true)
  })

  it.each([
    ['uppercase', 'RunX'],
    ['a space', 'run x'],
    ['a leading dash', '-runx'],
    ['a trailing dash', 'runx-'],
    ['a double dash', 'run--x'],
    ['Arabic letters', 'متجر'],
    ['an underscore', 'run_x'],
    ['too short', 'ab'],
    ['too long', 'a'.repeat(41)],
  ])('refuses %s', (_why, slug) => {
    expect(slugSchema.safeParse(slug).success).toBe(false)
  })

  it.each([...RESERVED_SLUGS].filter((slug) => slug.length >= 3))(
    'refuses the reserved word %s with its own code',
    (slug) => {
      const result = slugSchema.safeParse(slug)
      expect(result.success).toBe(false)
      expect(result.error?.issues[0].message).toBe('slug_reserved')
    },
  )

  it('lists the reserved words of research.md R8', () => {
    expect([...RESERVED_SLUGS].sort()).toEqual(
      ['admin', 'api', 'app', 'assets', 'mail', 's', 'static', 'www'].sort(),
    )
  })
})

describe('storeCodeSchema', () => {
  it('uppercases what is typed', () => {
    expect(storeCodeSchema.parse(' runx ')).toBe('RUNX')
  })

  it.each(['RUN', 'RUNXX', 'RUN1', 'ابجد', ''])('refuses %s', (code) => {
    expect(storeCodeSchema.safeParse(code).success).toBe(false)
  })
})

describe('createStoreSchema', () => {
  it('trims the name and normalizes the code', () => {
    expect(createStoreSchema.parse({ name: '  Run X ', slug: 'runx', storeCode: 'runx' })).toEqual({
      name: 'Run X',
      slug: 'runx',
      storeCode: 'RUNX',
    })
  })

  it('needs a name of 1 to 80 characters', () => {
    expect(createStoreSchema.safeParse({ name: '  ', slug: 'runx', storeCode: 'RUNX' }).success).toBe(false)
    expect(
      createStoreSchema.safeParse({ name: 'a'.repeat(81), slug: 'runx', storeCode: 'RUNX' }).success,
    ).toBe(false)
  })
})

describe('storeSettingsUpdateSchema (specs/011-daily-dashboard contracts/shared.md)', () => {
  const codes = (input: unknown) =>
    storeSettingsUpdateSchema.safeParse(input).error?.issues.map((issue) => [issue.path.join('.'), issue.message]) ?? []

  it.each([
    ['0', '0.00'],
    ['60', '60.00'],
    ['60.5', '60.50'],
    [75, '75.00'],
  ])('takes the fee %p as %s', (shippingFee, expected) => {
    expect(storeSettingsUpdateSchema.parse({ shippingFee })).toEqual({ shippingFee: expected })
  })

  it.each([
    ['-1', 'money_negative'],
    ['1.234', 'money_too_many_decimals'],
    ['abc', 'money_invalid'],
    ['99999999999', 'money_invalid'],
  ])('refuses the fee %p with %s', (shippingFee, code) => {
    expect(codes({ shippingFee })).toEqual([['shippingFee', code]])
  })

  it.each([0, 3, 1000])('takes the threshold %p', (lowStockThreshold) => {
    expect(storeSettingsUpdateSchema.parse({ lowStockThreshold })).toEqual({ lowStockThreshold })
  })

  it('caps the threshold at LOW_STOCK_THRESHOLD_MAX', () => {
    expect(LOW_STOCK_THRESHOLD_MAX).toBe(1000)
  })

  it.each([-1, 1.5, 1001, true, '5', null])('refuses the threshold %p as threshold_invalid', (lowStockThreshold) => {
    expect(codes({ lowStockThreshold })).toEqual([['lowStockThreshold', 'threshold_invalid']])
  })

  it('takes the reviewer setting as a boolean only', () => {
    expect(storeSettingsUpdateSchema.parse({ requireDifferentReviewer: true })).toEqual({ requireDifferentReviewer: true })
    expect(codes({ requireDifferentReviewer: 'yes' })).toEqual([['requireDifferentReviewer', 'invalid']])
  })

  it('refuses an empty change with no_change', () => {
    expect(codes({})).toEqual([['_', 'no_change']])
  })

  it('strips keys it does not know, so no store id or slug can ride along', () => {
    expect(
      storeSettingsUpdateSchema.parse({ shippingFee: '5', storeId: 'x', slug: 'other', name: 'X' }),
    ).toEqual({ shippingFee: '5.00' })
    expect(codes({ storeId: 'x' })).toEqual([['_', 'no_change']])
  })
})
