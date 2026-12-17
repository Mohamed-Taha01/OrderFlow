import type { Locale } from '@/stores/ui-store'

/**
 * Display of server values (apps/frontend/AGENTS.md: lib holds EGP and
 * Africa/Cairo formatting). These only format: prices and dates come from
 * the API as they are.
 */

const TAGS: Record<Locale, string> = { ar: 'ar-EG', en: 'en-EG' }

/** `"250.00"` → `250.00 ج.م` / `EGP 250.00`. The API sends money as a string (research.md R10). */
export function formatMoney(amount: string, locale: Locale): string {
  return new Intl.NumberFormat(TAGS[locale], {
    style: 'currency',
    currency: 'EGP',
    minimumFractionDigits: 2,
  }).format(Number(amount))
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(TAGS[locale]).format(value)
}

/** A timestamp in the store's timezone, Africa/Cairo (plan.md §13.1). */
export function formatDateTime(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(TAGS[locale], {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  }).format(new Date(iso))
}

/** The current year in Cairo, for a footer. */
export function formatYear(locale: Locale, now: Date = new Date()): string {
  return new Intl.DateTimeFormat(TAGS[locale], { year: 'numeric', timeZone: 'Africa/Cairo' }).format(now)
}
