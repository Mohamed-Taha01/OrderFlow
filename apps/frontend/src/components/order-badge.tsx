import type { StaffBadge } from '@orderflow/shared';
import { Badge } from '@/components/ui/badge';
import { type Locale, useUiStore } from '@/stores/ui-store';

/**
 * The employee badge (plan.md §6.5), computed by the API from the shared
 * rule. Shared by the order and fulfillment screens, so it carries its own
 * text (specs/008-ready-list-picking research.md R15).
 */

const TEXT: Record<Locale, Record<StaffBadge, string>> = {
  ar: {
    cancelled: 'ملغي',
    delivered: 'تم التسليم',
    on_hold: 'معلّق',
    delivery_failed: 'فشل التوصيل',
    partially_shipped: 'شُحن جزئيًا',
    out_for_delivery: 'خرج للتوصيل',
    in_fulfillment: 'جاري التجهيز',
    ready: 'جاهز للتجهيز',
    awaiting_deposit: 'بانتظار العربون',
    awaiting_confirmation: 'بانتظار التأكيد',
    draft: 'مسودة',
  },
  en: {
    cancelled: 'Cancelled',
    delivered: 'Delivered',
    on_hold: 'On hold',
    delivery_failed: 'Delivery failed',
    partially_shipped: 'Partially shipped',
    out_for_delivery: 'Out for delivery',
    in_fulfillment: 'In fulfillment',
    ready: 'Ready for fulfillment',
    awaiting_deposit: 'Awaiting deposit',
    awaiting_confirmation: 'Awaiting confirmation',
    draft: 'Draft',
  },
};

const VARIANT: Record<StaffBadge, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  cancelled: 'outline',
  delivered: 'secondary',
  on_hold: 'destructive',
  delivery_failed: 'destructive',
  partially_shipped: 'default',
  out_for_delivery: 'default',
  in_fulfillment: 'default',
  ready: 'default',
  awaiting_deposit: 'secondary',
  awaiting_confirmation: 'secondary',
  draft: 'outline',
};

function badgeText(locale: Locale, badge: StaffBadge): string {
  return TEXT[locale][badge];
}

export function OrderBadge({ badge }: { badge: StaffBadge }) {
  const locale = useUiStore((state) => state.locale);
  return <Badge variant={VARIANT[badge]}>{badgeText(locale, badge)}</Badge>;
}
