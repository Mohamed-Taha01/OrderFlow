import { describe, expect, it } from 'vitest'
import { createStoreSchema, RESERVED_SLUGS, slugSchema, storeCodeSchema } from './store'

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
