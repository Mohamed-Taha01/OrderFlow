import type { StaffBadge } from '@orderflow/shared';
import { Badge } from '@/components/ui/badge';
import { useUiStore } from '@/stores/ui-store';
import { orderMessages } from '../messages';

const VARIANT: Record<
  StaffBadge,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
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

/** The employee badge (plan.md §6.5), computed by the API from the shared rule. */
export function OrderBadge({ badge }: { badge: StaffBadge }) {
  const t = orderMessages(useUiStore((state) => state.locale));
  return <Badge variant={VARIANT[badge]}>{t.badges[badge]}</Badge>;
}
