import type { Locale } from '@/stores/ui-store'

const copy = {
  ar: {
    notFound: 'المتجر غير موجود',
    notFoundHint: 'تأكد من الرابط، أو تواصل مع المتجر.',
  },
  en: {
    notFound: 'Store not found',
    notFoundHint: 'Check the address, or contact the store.',
  },
} as const

export function storefrontMessages(locale: Locale) {
  return copy[locale]
}
