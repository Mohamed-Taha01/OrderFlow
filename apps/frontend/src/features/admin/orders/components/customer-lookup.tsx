import { normalizeEgyptianPhone } from '@orderflow/shared';
import { UserCheckIcon, UserPlusIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatNumber } from '@/lib/format';
import { useUiStore } from '@/stores/ui-store';
import { useCustomerLookup } from '../api';
import { orderMessages } from '../messages';

/**
 * Under the phone field (US6, FR-023): once the typed phone is a valid
 * Egyptian mobile, says whether the store knows this customer and offers
 * their name. Shown only to a member with `customers.read`; the store
 * decides who the order belongs to when it is saved.
 */
export function CustomerLookup({
  phone,
  onUseName,
}: {
  phone: string;
  onUseName: (name: string) => void;
}) {
  const locale = useUiStore((state) => state.locale);
  const t = orderMessages(locale).form.lookup;
  const normalized = normalizeEgyptianPhone(phone ?? '');
  const lookup = useCustomerLookup(normalized, normalized !== null);

  if (normalized === null || lookup.isError) return null;
  if (lookup.isPending) {
    return (
      <p className="text-xs text-muted-foreground" role="status">
        {t.checking}
      </p>
    );
  }
  if (!lookup.data.found) {
    return (
      <p
        className="flex items-center gap-1.5 text-xs text-muted-foreground"
        role="status"
      >
        <UserPlusIcon className="size-3.5" aria-hidden />
        {t.new}
      </p>
    );
  }
  const { fullName, orderCount } = lookup.data;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" role="status">
      <UserCheckIcon className="size-3.5 text-emerald-600" aria-hidden />
      <span>
        {t.found(fullName, orderCount, formatNumber(orderCount, locale))}
      </span>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0 text-xs"
        onClick={() => onUseName(fullName)}
      >
        {t.fill}
      </Button>
    </div>
  );
}
