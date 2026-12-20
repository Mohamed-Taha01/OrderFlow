import { describe, expect, it } from 'vitest'
import {
  createStoreSchema,
  LOW_STOCK_THRESHOLD_MAX,
  RESERVED_SLUGS,
  slugSchema,
  storeCodeSchema,
  STORE_ADDRESS_MAX,
  STORE_DESCRIPTION_MAX,
  storeIdentityUpdateFields,
  storeSettingsUpdateSchema,
  whatsappLink,
} from './store'
import { z } from 'zod'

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
      storeSettingsUpdateSchema.parse({ shippingFee: '5', storeId: 'x', slug: 'other', storeCode: 'ABCD' }),
    ).toEqual({ shippingFee: '5.00' })
    expect(codes({ storeId: 'x' })).toEqual([['_', 'no_change']])
  })
})

describe('store identity in storeSettingsUpdateSchema (specs/012-release-candidate contracts/shared.md)', () => {
  const codes = (input: unknown) =>
    storeSettingsUpdateSchema.safeParse(input).error?.issues.map((issue) => [issue.path.join('.'), issue.message]) ?? []
  const parse = (input: unknown) => storeSettingsUpdateSchema.parse(input)

  it('takes a full identity', () => {
    expect(
      parse({
        name: '  Nour Shoes ',
        primaryColor: '#0F766E',
        defaultLanguage: 'en',
        description: ' أحذية مصنوعة في مصر ',
        contactPhone: '01012345678',
        contactEmail: ' Hello@Nour.Example ',
        contactAddress: ' Nasr City ',
      }),
    ).toEqual({
      name: 'Nour Shoes',
      primaryColor: '#0f766e',
      defaultLanguage: 'en',
      description: 'أحذية مصنوعة في مصر',
      contactPhone: '+201012345678',
      contactEmail: 'hello@nour.example',
      contactAddress: 'Nasr City',
    })
  })

  it.each(['01012345678', '+20 10 1234 5678', '٠١٠١٢٣٤٥٦٧٨'])('stores the phone %p as +201012345678', (contactPhone) => {
    expect(parse({ contactPhone })).toEqual({ contactPhone: '+201012345678' })
  })

  it.each([
    [{ name: '' }, 'name', 'required'],
    [{ name: 'x'.repeat(81) }, 'name', 'store_name_too_long'],
    [{ primaryColor: 'teal' }, 'primaryColor', 'color_invalid'],
    [{ primaryColor: '#abc' }, 'primaryColor', 'color_invalid'],
    [{ defaultLanguage: 'fr' }, 'defaultLanguage', 'invalid'],
    [{ description: 'x'.repeat(STORE_DESCRIPTION_MAX + 1) }, 'description', 'description_too_long'],
    [{ contactPhone: '+447700900000' }, 'contactPhone', 'invalid_phone'],
    [{ contactPhone: null }, 'contactPhone', 'required'],
    [{ contactPhone: '' }, 'contactPhone', 'required'],
    [{ contactPhone: '   ' }, 'contactPhone', 'required'],
    [{ contactEmail: 'not-an-email' }, 'contactEmail', 'email_invalid'],
    [{ contactEmail: `${'x'.repeat(250)}@x.eg` }, 'contactEmail', 'email_invalid'],
    [{ contactAddress: 'x'.repeat(STORE_ADDRESS_MAX + 1) }, 'contactAddress', 'address_too_long'],
  ])('refuses %j at %s with %s', (input, path, code) => {
    expect(codes(input)).toEqual([[path, code]])
  })

  it('clears the optional texts and the color with empty values', () => {
    expect(parse({ description: '  ', contactEmail: '', contactAddress: '', primaryColor: null })).toEqual({
      description: null,
      contactEmail: null,
      contactAddress: null,
      primaryColor: null,
    })
  })

  it('accepts a save without the phone (required in the form only, spec FR-002)', () => {
    expect(parse({ name: 'Nour' })).toEqual({ name: 'Nour' })
  })

  it('strips what is fixed at creation and the logo, which has its own route', () => {
    expect(
      parse({ name: 'Nour', slug: 'x', storeCode: 'ABCD', currency: 'USD', timezone: 'UTC', logoUrl: 'http://x' }),
    ).toEqual({ name: 'Nour' })
  })

  it('makes the identity fields usable alone, for the identity form', () => {
    expect(z.object(storeIdentityUpdateFields).parse({ name: 'Nour' })).toEqual({ name: 'Nour' })
  })
})

describe('whatsappLink', () => {
  it('drops the plus of the E.164 number', () => {
    expect(whatsappLink('+201012345678')).toBe('https://wa.me/201012345678')
  })
})
