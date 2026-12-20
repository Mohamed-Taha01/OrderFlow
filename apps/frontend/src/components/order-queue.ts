import type { OrderQueue } from '@orderflow/shared'
import type { Locale } from '@/stores/ui-store'

/**
 * The dashboard's order counters (plan.md §13.2), named once for the
 * dashboard and the order list's queue chip, so the two never disagree
 * (specs/011-daily-dashboard research.md R1, R13). The words follow the
 * employee badge in `order-badge.tsx`.
 */
const TEXT: Record<Locale, Record<OrderQueue, string>> = {
  ar: {
    awaiting_confirmation: 'بانتظار التأكيد',
    awaiting_deposit: 'بانتظار العربون',
    ready: 'جاهز للتجهيز',
    in_fulfillment: 'جاري التجهيز',
    on_hold: 'معلّق',
    out_for_delivery: 'خرج للتوصيل',
  },
  en: {
    awaiting_confirmation: 'Awaiting confirmation',
    awaiting_deposit: 'Awaiting deposit',
    ready: 'Ready for fulfillment',
    in_fulfillment: 'In fulfillment',
    on_hold: 'On hold',
    out_for_delivery: 'Out for delivery',
  },
}

export function orderQueueLabel(locale: Locale, queue: OrderQueue): string {
  return TEXT[locale][queue]
}
