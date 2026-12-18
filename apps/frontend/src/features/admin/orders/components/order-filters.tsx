import {
  ORDER_SOURCES,
  ORDER_STATUSES,
  type OrderSource,
  type OrderStatus,
} from '@orderflow/shared';
import { SearchIcon, XIcon } from 'lucide-react';
import { selectClass } from '@/components/field-styles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUiStore } from '@/stores/ui-store';
import { isFiltered, NO_FILTERS, type OrderFilters as Filters } from '../api';
import { orderMessages } from '../messages';

/**
 * One search box (number, phone, or SKU), status and source, and a date
 * range read in the store's time zone (FR-003, FR-004). The page keeps the
 * state in its address, so a filtered list can be shared and reloaded.
 */
export function OrderFilters({
  value,
  onChange,
}: {
  value: Filters;
  onChange: (next: Filters) => void;
}) {
  const t = orderMessages(useUiStore((state) => state.locale));
  const set = (patch: Partial<Filters>) =>
    onChange({ ...value, ...patch, page: 1 });
  const draftsOnly = value.status.length === 1 && value.status[0] === 'Draft';

  return (
    <div className="grid gap-3">
      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="search"
          aria-label={t.list.searchLabel}
          placeholder={t.list.searchPlaceholder}
          className="ps-9"
          value={value.q}
          onChange={(event) => set({ q: event.target.value })}
        />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <Label htmlFor="orders-status">{t.list.status}</Label>
          <select
            id="orders-status"
            className={selectClass}
            value={value.status.length === 1 ? value.status[0] : ''}
            onChange={(event) =>
              set({
                status: event.target.value
                  ? [event.target.value as OrderStatus]
                  : [],
              })
            }
          >
            <option value="">{t.list.all}</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t.statuses[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="orders-source">{t.list.source}</Label>
          <select
            id="orders-source"
            className={selectClass}
            value={value.source.length === 1 ? value.source[0] : ''}
            onChange={(event) =>
              set({
                source: event.target.value
                  ? [event.target.value as OrderSource]
                  : [],
              })
            }
          >
            <option value="">{t.list.all}</option>
            {ORDER_SOURCES.map((source) => (
              <option key={source} value={source}>
                {t.sources[source]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="orders-from">{t.list.from}</Label>
          <Input
            id="orders-from"
            type="date"
            className="w-40"
            value={value.from}
            onChange={(event) => set({ from: event.target.value })}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="orders-to">{t.list.to}</Label>
          <Input
            id="orders-to"
            type="date"
            className="w-40"
            value={value.to}
            onChange={(event) => set({ to: event.target.value })}
          />
        </div>
        <Button
          type="button"
          variant={draftsOnly ? 'default' : 'outline'}
          aria-pressed={draftsOnly}
          onClick={() => set({ status: draftsOnly ? [] : ['Draft'] })}
        >
          {t.list.drafts}
        </Button>
        {isFiltered(value) ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => onChange(NO_FILTERS)}
          >
            <XIcon aria-hidden />
            {t.list.clear}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
