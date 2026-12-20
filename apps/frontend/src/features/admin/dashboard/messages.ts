import type { Locale } from '@/stores/ui-store'

/** specs/011-daily-dashboard: the daily counters. Queue names live in `components/order-queue.ts`. */
const copy = {
  ar: {
    title: 'لوحة التحكم',
    description: 'ما ينتظر العمل اليوم في متجرك. اضغط أي رقم لفتح قائمته.',
    orders: 'الطلبات',
    stock: 'المخزون',
    lowStock: 'أصناف مخزونها منخفض',
    lowStockHint: (threshold: string) => `المتاح ${threshold} أو أقل`,
    open: 'فتح القائمة',
    refreshHint: 'تتحدث الأرقام كل دقيقة',
  },
  en: {
    title: 'Dashboard',
    description: 'What needs work in your store today. Select a number to open its list.',
    orders: 'Orders',
    stock: 'Stock',
    lowStock: 'Low-stock variants',
    lowStockHint: (threshold: string) => `${threshold} or fewer available`,
    open: 'Open the list',
    refreshHint: 'The numbers refresh every minute',
  },
} as const

export function dashboardMessages(locale: Locale) {
  return copy[locale]
}
