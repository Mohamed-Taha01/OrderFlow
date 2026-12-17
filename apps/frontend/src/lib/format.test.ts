import { describe, expect, it } from 'vitest'
import { formatDateTime, formatMoney } from './format'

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
