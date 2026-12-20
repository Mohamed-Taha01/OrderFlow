import { type Me, ORDER_QUEUES, type OrderQueue } from '@orderflow/shared'
import type { LucideIcon } from 'lucide-react'
import {
  BanknoteIcon,
  CircleAlertIcon,
  ClipboardCheckIcon,
  PackageMinusIcon,
  PackageOpenIcon,
  PhoneCallIcon,
  TruckIcon,
} from 'lucide-react'
import { Link } from 'react-router'
import { orderQueueLabel } from '@/components/order-queue'
import { PageError, PageLoading } from '@/components/page-state'
import { PageHeader } from '@/components/page-header'
import { StoreOverview } from '@/components/store-overview'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { useDashboard } from './api'
import { dashboardMessages } from './messages'

const ICONS: Record<OrderQueue, LucideIcon> = {
  awaiting_confirmation: PhoneCallIcon,
  awaiting_deposit: BanknoteIcon,
  ready: ClipboardCheckIcon,
  in_fulfillment: PackageOpenIcon,
  on_hold: CircleAlertIcon,
  out_for_delivery: TruckIcon,
}

/**
 * The admin home (plan.md §13.2, specs/011-daily-dashboard US1): seven
 * counters of the member's store, computed by the API. Each opens the list
 * holding exactly what it counts. No charts and no money (FR-008).
 */
export function DashboardPage({ membership }: { membership: NonNullable<Me['membership']> }) {
  const locale = useUiStore((state) => state.locale)
  const t = dashboardMessages(locale)
  const dashboard = useDashboard()

  return (
    <div className="grid gap-8">
      <PageHeader title={membership.storeName} description={t.description} />

      {dashboard.isPending ? (
        <PageLoading />
      ) : dashboard.isError ? (
        <PageError onRetry={() => void dashboard.refetch()} />
      ) : (
        <div className="grid gap-6">
          <section className="grid gap-3" aria-labelledby="dashboard-orders">
            <h2 id="dashboard-orders" className="text-sm font-medium text-muted-foreground">
              {t.orders}
            </h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {ORDER_QUEUES.map((queue) => (
                <Counter
                  key={queue}
                  to={`/orders?queue=${queue}`}
                  icon={ICONS[queue]}
                  label={orderQueueLabel(locale, queue)}
                  value={formatNumber(dashboard.data.queues[queue], locale)}
                  alert={queue === 'on_hold' && dashboard.data.queues.on_hold > 0}
                />
              ))}
            </div>
          </section>
          <section className="grid gap-3" aria-labelledby="dashboard-stock">
            <h2 id="dashboard-stock" className="text-sm font-medium text-muted-foreground">
              {t.stock}
            </h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Counter
                to="/stock/low"
                icon={PackageMinusIcon}
                label={t.lowStock}
                value={formatNumber(dashboard.data.lowStock, locale)}
                hint={t.lowStockHint(formatNumber(dashboard.data.lowStockThreshold, locale))}
                alert={dashboard.data.lowStock > 0}
              />
            </div>
          </section>
          <p className="text-xs text-muted-foreground">{t.refreshHint}</p>
        </div>
      )}

      <StoreOverview membership={membership} />
    </div>
  )
}

function Counter({
  to,
  icon: Icon,
  label,
  value,
  hint,
  alert = false,
}: {
  to: string
  icon: LucideIcon
  label: string
  value: string
  hint?: string
  alert?: boolean
}) {
  return (
    <Link
      to={to}
      className="grid gap-2 rounded-xl border bg-card p-4 text-card-foreground transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon className={cn('size-4', alert && 'text-destructive')} aria-hidden />
        {label}
      </span>
      <span className={cn('text-3xl font-semibold tabular-nums', alert && 'text-destructive')}>{value}</span>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </Link>
  )
}
