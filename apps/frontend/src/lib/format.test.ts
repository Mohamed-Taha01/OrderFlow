import { describe, expect, it } from 'vitest'
import { formatDateTime, formatMoney, formatYear } from './format'

describe('format', () => {
  it('shows money from its string, with the pound', () => {
    expect(formatMoney('250.00', 'en')).toMatch(/EGP\s?250\.00/)
    expect(formatMoney('250.5', 'ar')).toContain('ج.م')
  })

  it('shows times in Cairo', () => {
    // 22:00 UTC is midnight in Cairo (UTC+2 in December).
    expect(formatDateTime('2026-12-16T22:00:00Z', 'en')).toMatch(/Dec 17, 2026/)
  })
})

describe('formatYear', () => {
  it('gives the Cairo year in the locale digits', () => {
    // 22:30 UTC on 31 December is already the new year in Cairo.
    const now = new Date('2026-12-31T22:30:00Z')
    expect(formatYear('en', now)).toBe('2027')
    expect(formatYear('ar', now)).toBe('٢٠٢٧')
  })
})
