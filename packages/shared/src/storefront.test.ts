import { describe, expect, it } from 'vitest'
import { STOREFRONT_SEARCH_MAX, storefrontQuerySchema } from './storefront'

const parse = (input: Record<string, unknown>) => storefrontQuerySchema.parse(input)
const UUID = '6f1c1d2e-8b0a-4c39-9a51-3f3b8f1d2c4e'

describe('storefrontQuerySchema', () => {
  it('defaults to page 1 with no filter', () => {
    expect(parse({})).toEqual({ page: 1 })
  })

  it.each(['0', '-1', 'abc', '1.5', ''])('falls back to page 1 for %j', (page) => {
    expect(parse({ page }).page).toBe(1)
  })

  it('reads a page number from the address', () => {
    expect(parse({ page: '3' }).page).toBe(3)
  })

  it('keeps a uuid category, lowercased, and drops anything else', () => {
    expect(parse({ category: UUID.toUpperCase() }).category).toBe(UUID)
    expect(parse({ category: 'shirts' }).category).toBeUndefined()
    expect(parse({ category: 42 }).category).toBeUndefined()
  })

  it('trims the search and cuts it to 100 characters', () => {
    expect(parse({ q: '  قميص  ' }).q).toBe('قميص')
    expect(parse({ q: 'x'.repeat(150) }).q).toHaveLength(STOREFRONT_SEARCH_MAX)
  })

  it('drops an empty search', () => {
    expect(parse({ q: '   ' }).q).toBeUndefined()
    expect(parse({ q: '' }).q).toBeUndefined()
  })

  it('never throws on a hand-edited address', () => {
    expect(() => parse({ page: [], category: {}, q: 7 })).not.toThrow()
  })
})
