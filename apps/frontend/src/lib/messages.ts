import type { Locale } from '@/stores/ui-store'

const copy = {
  ar: {
    title: 'OrderFlow',
    tagline: 'تشغيل الطلبات والمخزون من مكان واحد',
    language: 'English',
    apiChecking: 'جار التحقق من الخدمة',
    apiUp: 'الخدمة متصلة',
    apiDown: 'الخدمة غير متصلة',
  },
  en: {
    title: 'OrderFlow',
    tagline: 'Orders and inventory in one place',
    language: 'العربية',
    apiChecking: 'Checking the service',
    apiUp: 'Service connected',
    apiDown: 'Service unavailable',
  },
} as const

export function messages(locale: Locale) {
  return copy[locale]
}
