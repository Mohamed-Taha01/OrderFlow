import type { Locale } from '@/stores/ui-store'

const copy = {
  ar: {
    notFound: 'المتجر غير موجود',
    notFoundHint: 'تأكد من الرابط، أو تواصل مع المتجر.',
    soon: 'المنتجات تظهر هنا قريبًا.',
  },
  en: {
    notFound: 'Store not found',
    notFoundHint: 'Check the address, or contact the store.',
    soon: 'Products will appear here soon.',
  },
} as const

export function storefrontMessages(locale: Locale) {
  return copy[locale]
}
